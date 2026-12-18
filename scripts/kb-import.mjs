#!/usr/bin/env bun
/**
 * Knowledge-base handoff importer (run with bun).
 *
 *   bun scripts/kb-import.mjs <package.zip|folder>                 dry run, writes nothing
 *   bun scripts/kb-import.mjs <package> --inventory entries.json   dry run against a saved entry list
 *   bun scripts/kb-import.mjs <package> --apply --approve slug-a,slug-b
 *
 * --apply saves the approved articles as Contentful drafts. Nothing here can publish.
 * The rules live in src/services/cms/kbImport and are covered by src/test/services/kbImport.
 *
 * Contentful is reached through the workspace's "Contentful Management" connector gateway
 * when LOVABLE_API_KEY and UDC_CONTENTFUL_MANAGEMENT_API_KEY are present; otherwise the
 * script falls back to a direct CONTENTFUL_MANAGEMENT_TOKEN.
 *
 * The gateway only forwards to api.contentful.com, which has no file-upload endpoint, so in
 * gateway mode a screenshot is first published to the project's own media storage with
 * `lovable-assets` and the Contentful asset then points at that address.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { executeImport, planImport } from '../src/services/cms/kbImport/index.ts';

const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const source = args.find((arg) => !arg.startsWith('--') && arg !== flag('--inventory') && arg !== flag('--approve') && arg !== flag('--approve-review'));
if (!source) {
  console.error('Usage: bun scripts/kb-import.mjs <package.zip|folder> [--inventory file] [--apply --approve slugs]');
  process.exit(2);
}

const HERE = dirname(fileURLToPath(import.meta.url));
// The project's .env is the source of truth for the public settings; a stale shell variable must not override it.
const envFile = Object.fromEntries(
  (existsSync(join(HERE, '../.env')) ? readFileSync(join(HERE, '../.env'), 'utf8') : '')
    .split('\n')
    .map((line) => line.match(/^([A-Z0-9_]+)="?([^"]*)"?$/))
    .filter(Boolean)
    .map((match) => [match[1], match[2]]),
);
const setting = (name) => envFile[name] || process.env[name];
const SPACE = setting('VITE_CONTENTFUL_SPACE_ID') || process.env.CONTENTFUL_SPACE_ID;
const ENV = setting('VITE_CONTENTFUL_ENVIRONMENT_ID') || 'master';
const MANAGEMENT_TOKEN = process.env.CONTENTFUL_MANAGEMENT_TOKEN;
const DELIVERY_TOKEN = setting('VITE_CONTENTFUL_DELIVERY_TOKEN');
const LEDGER_PATH = join(HERE, 'kb-import-ledger.json');

// ── Contentful access ──
// Gateway mode is preferred: the connector's own key never leaves the gateway.
const GATEWAY_BASE = 'https://connector-gateway.lovable.dev/udc_contentful_management';
const GATEWAY_CONNECTION_KEY = process.env.UDC_CONTENTFUL_MANAGEMENT_API_KEY;
const USE_GATEWAY = Boolean(process.env.LOVABLE_API_KEY && GATEWAY_CONNECTION_KEY);
const API_BASE = USE_GATEWAY
  ? `${GATEWAY_BASE}/spaces/${SPACE}/environments/${ENV}`
  : `https://api.contentful.com/spaces/${SPACE}/environments/${ENV}`;
const AUTH = USE_GATEWAY
  ? { Authorization: `Bearer ${process.env.LOVABLE_API_KEY}`, 'X-Connection-Api-Key': GATEWAY_CONNECTION_KEY }
  : { Authorization: `Bearer ${MANAGEMENT_TOKEN}` };
const JSON_HEADERS = { ...AUTH, 'Content-Type': 'application/vnd.contentful.management.v1+json' };

// Public address of the project's own media storage, used for screenshots in gateway mode.
const MEDIA_BASE = process.env.KB_ASSET_PUBLIC_BASE || 'https://applestonesolutions.com';

// ── Package ──
let root = resolve(source);
if (statSync(root).isFile()) {
  const target = mkdtempSync(join(tmpdir(), 'kb-import-'));
  execFileSync('unzip', ['-q', root, '-d', target]);
  root = target;
}
if (!existsSync(join(root, 'manifest.json'))) {
  const inner = readdirSync(root).find((name) => existsSync(join(root, name, 'manifest.json')));
  if (!inner) throw new Error('manifest.json not found in the package');
  root = join(root, inner);
}
const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
const fileHashes = {};
for (const path of [...manifest.articles, ...manifest.captures].map((item) => item.path)) {
  const file = join(root, path);
  if (existsSync(file)) fileHashes[path] = createHash('sha256').update(readFileSync(file)).digest('hex');
}

// ── Existing articles ──
const value = (field) => (field && typeof field === 'object' && 'en-US' in field ? field['en-US'] : field);
const normalise = (items) =>
  items.map((item) => ({
    id: item.sys.id,
    title: value(item.fields?.articleTitle) ?? '',
    category: value(item.fields?.sectionCategory),
    heading: value(item.fields?.headingCategory),
    order: value(item.fields?.orderWithinSection),
    published: Boolean(item.sys.publishedVersion ?? item.sys.revision),
  }));

async function fetchAll(base, headers) {
  const items = [];
  for (let skip = 0; ; skip += 500) {
    const response = await fetch(`${base}/entries?content_type=helpDeskArticle&limit=500&skip=${skip}`, { headers });
    if (!response.ok) throw new Error(`Contentful returned ${response.status}: ${await response.text()}`);
    const page = await response.json();
    items.push(...page.items);
    if (items.length >= page.total) return items;
  }
}

let existing;
let draftsChecked = true;
if (flag('--inventory')) {
  const saved = JSON.parse(readFileSync(flag('--inventory'), 'utf8'));
  existing = normalise(saved.items ?? saved);
} else {
  const managed =
    USE_GATEWAY || MANAGEMENT_TOKEN
      ? await fetchAll(API_BASE, AUTH).catch((error) => {
          console.warn(`Contentful refused the article list (${error.message.slice(0, 40)}…); falling back to published articles only.`);
          return null;
        })
      : null;
  if (managed) existing = normalise(managed);
}
if (!existing) {
  draftsChecked = false;
  existing = normalise(
    await fetchAll(`https://cdn.contentful.com/spaces/${SPACE}/environments/${ENV}`, { Authorization: `Bearer ${DELIVERY_TOKEN}` }),
  );
}

const ledger = existsSync(LEDGER_PATH) ? JSON.parse(readFileSync(LEDGER_PATH, 'utf8')) : { imports: {} };
const plan = planImport({ manifest, fileHashes, existing, ledger });

console.log(`Package batch ${manifest.batchSha256 ?? '(none)'} — ${existing.length} existing articles checked${draftsChecked ? ', drafts included' : ' (PUBLISHED ONLY: drafts were not checked)'}`);
for (const row of plan.rows) {
  console.log(`\n${row.status.toUpperCase()}  ${row.title}`);
  console.log(`  entry: ${row.entryId ?? '(new)'}   address: ${row.currentUrl ?? '(none)'} -> ${row.intendedUrl}`);
  console.log(`  category: ${row.category} / ${row.heading} / position ${row.order}`);
  [...row.blockers.map((line) => `BLOCKER: ${line}`), ...row.reviewReasons.map((line) => `REVIEW: ${line}`), ...row.notes.map((line) => `note: ${line}`)].forEach((line) => console.log(`  ${line}`));
}

if (!args.includes('--apply')) {
  console.log('\nDry run only: nothing was written.');
  process.exit(plan.blockers.length ? 1 : 0);
}

// ── Apply: drafts only ──
if (!USE_GATEWAY && !MANAGEMENT_TOKEN) throw new Error('--apply needs the connector gateway credentials or CONTENTFUL_MANAGEMENT_TOKEN');
if (!draftsChecked && !flag('--inventory')) throw new Error('--apply needs a draft-inclusive article list');

const call = async (url, init) => {
  const response = await fetch(url, init);
  if (!response.ok) throw new Error(`${init?.method ?? 'GET'} ${url} failed [${response.status}]: ${await response.text()}`);
  return response.status === 204 ? null : response.json();
};

const scratch = mkdtempSync(join(tmpdir(), 'kb-import-media-'));

/** Publishes one screenshot to the project's own media storage and returns its public address. */
async function publishToMediaStorage(bytes, fileName) {
  const digest = createHash('sha256').update(bytes).digest('hex').slice(0, 8);
  const base = fileName.replace(/[^A-Za-z0-9._-]/g, '-');
  const [stem, ...rest] = base.split('.');
  const publishedName = rest.length ? `${stem}-${digest}.${rest.join('.')}` : `${stem}-${digest}`;
  const localFile = join(scratch, publishedName);
  writeFileSync(localFile, bytes);
  const output = execFileSync('lovable-assets', ['create', '--file', localFile, '--filename', publishedName], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  const jsonStart = output.indexOf('{');
  const jsonEnd = output.lastIndexOf('}');
  if (jsonStart < 0 || jsonEnd < jsonStart) throw new Error(`lovable-assets did not report an address for ${fileName}`);
  const reported = JSON.parse(output.slice(jsonStart, jsonEnd + 1));
  if (!reported.url) throw new Error(`lovable-assets did not report an address for ${fileName}`);
  return reported.url.startsWith('http') ? reported.url : `${MEDIA_BASE}${reported.url}`;
}

const client = USE_GATEWAY
  ? {
      async createDraftAsset({ title, fileName, contentType, bytes }) {
        const url = await publishToMediaStorage(bytes, fileName);
        const asset = await call(`${API_BASE}/assets`, {
          method: 'POST',
          headers: JSON_HEADERS,
          body: JSON.stringify({
            fields: {
              title: { 'en-US': title },
              file: { 'en-US': { contentType, fileName, url } },
            },
          }),
        });
        return asset.sys.id;
      },
      async createDraftEntry(fields) {
        const entry = await call(`${API_BASE}/entries`, {
          method: 'POST',
          headers: { ...JSON_HEADERS, 'X-Contentful-Content-Type': 'helpDeskArticle' },
          body: JSON.stringify({ fields }),
        });
        return entry.sys.id;
      },
      async getEntry(id) {
        const entry = await call(`${API_BASE}/entries/${id}`, { headers: AUTH });
        return { version: entry.sys.version, fields: entry.fields };
      },
      async updateDraftEntry(id, version, fields) {
        await call(`${API_BASE}/entries/${id}`, {
          method: 'PUT',
          headers: { ...JSON_HEADERS, 'X-Contentful-Version': String(version) },
          body: JSON.stringify({ fields }),
        });
      },
    }
  : {
      async createDraftAsset({ title, fileName, contentType, bytes }) {
        const upload = await call(`https://upload.contentful.com/spaces/${SPACE}/uploads`, {
          method: 'POST',
          headers: { ...AUTH, 'Content-Type': 'application/octet-stream' },
          body: bytes,
        });
        const asset = await call(`${API_BASE}/assets`, {
          method: 'POST',
          headers: JSON_HEADERS,
          body: JSON.stringify({
            fields: {
              title: { 'en-US': title },
              file: { 'en-US': { contentType, fileName, uploadFrom: { sys: { type: 'Link', linkType: 'Upload', id: upload.sys.id } } } },
            },
          }),
        });
        await call(`${API_BASE}/assets/${asset.sys.id}/files/en-US/process`, {
          method: 'PUT',
          headers: { ...AUTH, 'X-Contentful-Version': String(asset.sys.version) },
        });
        for (let attempt = 0; attempt < 20; attempt++) {
          await new Promise((done) => setTimeout(done, 1500));
          const current = await call(`${API_BASE}/assets/${asset.sys.id}`, { headers: AUTH });
          if (current.fields?.file?.['en-US']?.url) return asset.sys.id;
        }
        throw new Error(`Image ${fileName} was not processed in time`);
      },
      async createDraftEntry(fields) {
        const entry = await call(`${API_BASE}/entries`, {
          method: 'POST',
          headers: { ...JSON_HEADERS, 'X-Contentful-Content-Type': 'helpDeskArticle' },
          body: JSON.stringify({ fields }),
        });
        return entry.sys.id;
      },
      async getEntry(id) {
        const entry = await call(`${API_BASE}/entries/${id}`, { headers: AUTH });
        return { version: entry.sys.version, fields: entry.fields };
      },
      async updateDraftEntry(id, version, fields) {
        await call(`${API_BASE}/entries/${id}`, {
          method: 'PUT',
          headers: { ...JSON_HEADERS, 'X-Contentful-Version': String(version) },
          body: JSON.stringify({ fields }),
        });
      },
    };

const list = (name) => (flag(name) ?? '').split(',').filter(Boolean);
const outcome = await executeImport({
  plan, manifest, ledger, client,
  approved: list('--approve'),
  reviewApproved: list('--approve-review'),
  readText: async (path) => readFileSync(join(root, path), 'utf8'),
  readBytes: async (path) => new Uint8Array(readFileSync(join(root, path))),
});
writeFileSync(LEDGER_PATH, `${JSON.stringify(outcome.ledger, null, 2)}\n`);
for (const result of outcome.results) {
  console.log(`${result.outcome}  ${result.slug}  ${result.entryId ? `https://app.contentful.com/spaces/${SPACE}/environments/${ENV}/entries/${result.entryId}` : ''}  ${result.reason ?? ''}`);
}
console.log('\nSaved as drafts only. Nothing was published.');
