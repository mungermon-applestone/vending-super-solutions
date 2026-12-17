import { describe, it, expect } from 'vitest';
import {
  executeImport,
  markdownToRichText,
  planImport,
  type ExistingArticle,
  type KbImportClient,
  type Ledger,
  type Manifest,
  type ManifestArticle,
} from '@/services/cms/kbImport';

const MARKDOWN = `---
title: "Saving your work"
---

# Saving your work

Select **Save**.

![Save button](../assets/save.png)
`;

const article = (overrides: Partial<ManifestArticle> = {}): ManifestArticle => ({
  path: 'articles/Overview/saving.md',
  title: 'Saving your work',
  slug: 'saving',
  category: 'Overview',
  heading: 'User Guide',
  order: 3,
  action: 'create',
  contentfulEntryId: null,
  url: '/knowledge-base/saving-your-work',
  reviewReasons: [],
  sha256: 'hash-article',
  ...overrides,
});

const manifest = (articles: ManifestArticle[] = [article()]): Manifest => ({
  formatVersion: 2,
  batchSha256: 'batch',
  articles,
  captures: [
    { id: 'save', article: 'saving', file: 'save.png', alt: 'Save button', path: 'articles/assets/save.png', sha256: 'hash-image' },
  ],
});

const fileHashes = { 'articles/Overview/saving.md': 'hash-article', 'articles/assets/save.png': 'hash-image' };

const existingEntry: ExistingArticle = {
  id: 'entry-1',
  title: 'Saving your work',
  category: 'Overview',
  heading: 'User Guide',
  order: 3,
  published: true,
};

function fakeClient() {
  const calls: string[] = [];
  const saved: Record<string, any>[] = [];
  const client: KbImportClient = {
    async createDraftAsset() { calls.push('createDraftAsset'); return `asset-${calls.length}`; },
    async createDraftEntry(fields) { calls.push('createDraftEntry'); saved.push(fields); return 'new-entry'; },
    async getEntry(id) { calls.push(`getEntry:${id}`); return { version: 7, fields: { legacyField: { 'en-US': 'keep me' } } }; },
    async updateDraftEntry(id, version, fields) { calls.push(`updateDraftEntry:${id}:${version}`); saved.push(fields); },
  };
  return { client, calls, saved };
}

const run = (m: Manifest, existing: ExistingArticle[], ledger?: Ledger, extra: { reviewApproved?: string[] } = {}) => {
  const fake = fakeClient();
  const plan = planImport({ manifest: m, fileHashes, existing, ledger });
  const promise = executeImport({
    plan,
    manifest: m,
    approved: m.articles.map((a) => a.slug),
    ...extra,
    readText: async () => MARKDOWN,
    readBytes: async () => new Uint8Array([1]),
    client: fake.client,
    ledger,
    now: () => '2026-12-17T00:00:00Z',
  });
  return { ...fake, plan, promise };
};

describe('knowledge-base package import', () => {
  it('updates the existing entry instead of creating a second one', async () => {
    const m = manifest([article({ action: 'update', contentfulEntryId: 'entry-1' })]);
    const { plan, promise, calls, saved } = run(m, [existingEntry]);
    const { results } = await promise;

    expect(plan.rows[0].status).toBe('Update');
    expect(results).toEqual([{ slug: 'saving', outcome: 'updated', entryId: 'entry-1' }]);
    expect(calls).toContain('updateDraftEntry:entry-1:7');
    expect(calls).not.toContain('createDraftEntry');
    expect(saved[0].legacyField).toEqual({ 'en-US': 'keep me' });
  });

  it('creates a new entry only for action: create with an unused address', async () => {
    const { plan, promise, calls, saved } = run(manifest(), []);
    const { results, ledger } = await promise;

    expect(plan.rows[0].status).toBe('Create');
    expect(results[0]).toMatchObject({ outcome: 'created', entryId: 'new-entry' });
    expect(calls.filter((call) => call === 'createDraftEntry')).toHaveLength(1);
    expect(saved[0].sectionCategory).toEqual({ 'en-US': 'Overview' });
    expect(saved[0].orderWithinSection).toEqual({ 'en-US': 3 });
    expect(ledger.imports.saving.entryId).toBe('new-entry');
  });

  it('fails before any write when an update names an unknown entry', async () => {
    const m = manifest([article({ action: 'update', contentfulEntryId: 'missing' })]);
    const { plan, promise, calls } = run(m, [existingEntry]);

    expect(plan.rows[0].status).toBe('Blocked');
    await expect(promise).rejects.toThrow(/does not exist/);
    expect(calls).toEqual([]);
  });

  it('fails before any write when the address is already taken', async () => {
    const { plan, promise, calls } = run(manifest(), [existingEntry]);

    expect(plan.rows[0].status).toBe('Blocked');
    await expect(promise).rejects.toThrow(/already used by entry entry-1/);
    expect(calls).toEqual([]);
  });

  it('fails before any write on a missing file or a hash mismatch', () => {
    const missing = planImport({ manifest: manifest(), fileHashes: { 'articles/Overview/saving.md': 'hash-article' }, existing: [] });
    const changed = planImport({ manifest: manifest(), fileHashes: { ...fileHashes, 'articles/Overview/saving.md': 'other' }, existing: [] });

    expect(missing.blockers.join()).toMatch(/missing from the package/);
    expect(changed.blockers.join()).toMatch(/does not match its recorded hash/);
  });

  it('does nothing when the article hash is unchanged since the last import', async () => {
    const ledger: Ledger = {
      imports: {
        saving: { entryId: 'entry-1', sha256: 'hash-article', importedAt: 'earlier', captures: { save: { assetId: 'a1', sha256: 'hash-image' } } },
      },
    };
    const m = manifest([article({ action: 'update', contentfulEntryId: 'entry-1' })]);
    const { plan, promise, calls } = run(m, [existingEntry], ledger);
    const { results } = await promise;

    expect(plan.rows[0].status).toBe('Unchanged');
    expect(results[0].outcome).toBe('skipped');
    expect(calls).toEqual([]);
  });

  it('holds a category or address change for review until it is accepted', async () => {
    const m = manifest([article({ action: 'update', contentfulEntryId: 'entry-1', category: 'Reports' })]);
    const moved = { ...existingEntry, title: 'Saving changes' };

    const held = run(m, [moved]);
    expect(held.plan.rows[0].status).toBe('Needs review');
    expect(held.plan.rows[0].reviewReasons.join()).toMatch(/Category changes/);
    expect(held.plan.rows[0].reviewReasons.join()).toMatch(/Public address changes/);
    expect((await held.promise).results[0].outcome).toBe('skipped');
    expect(held.calls).toEqual([]);

    const accepted = run(m, [moved], undefined, { reviewApproved: ['saving'] });
    expect((await accepted.promise).results[0].outcome).toBe('updated');
  });

  it('never publishes: the client has no publish call and only drafts are saved', async () => {
    const created = run(manifest(), []);
    await created.promise;
    const updated = run(manifest([article({ action: 'update', contentfulEntryId: 'entry-1' })]), [existingEntry]);
    await updated.promise;

    expect(Object.keys(created.client).sort()).toEqual(['createDraftAsset', 'createDraftEntry', 'getEntry', 'updateDraftEntry']);
    expect([...created.calls, ...updated.calls].some((call) => /publish/i.test(call))).toBe(false);
  });

  it('keeps headings, bold text and the image, and drops the repeated title heading', () => {
    const doc = markdownToRichText(MARKDOWN, { title: 'Saving your work', assetIdFor: () => 'asset-9' });

    expect(doc.content.map((node: any) => node.nodeType)).toEqual(['paragraph', 'embedded-asset-block']);
    expect(doc.content[0].content[1]).toMatchObject({ value: 'Save', marks: [{ type: 'bold' }] });
    expect(doc.content[1].data.target.sys.id).toBe('asset-9');
  });
});
