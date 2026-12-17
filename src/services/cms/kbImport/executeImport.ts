import { listMarkdownImages, markdownToRichText, resolvePackagePath } from './markdownToRichText';
import type { ImportPlan, KbImportClient, Ledger, LocalizedFields, Manifest } from './types';

export interface ExecuteInput {
  plan: ImportPlan;
  manifest: Manifest;
  /** Manifest slugs approved after the dry run. Nothing else is written. */
  approved: string[];
  /** Slugs whose category or address change was explicitly accepted. */
  reviewApproved?: string[];
  readText: (packagePath: string) => Promise<string>;
  readBytes: (packagePath: string) => Promise<Uint8Array>;
  client: KbImportClient;
  ledger?: Ledger;
  now?: () => string;
}

export interface ExecuteResult {
  ledger: Ledger;
  results: { slug: string; outcome: 'created' | 'updated' | 'skipped'; entryId: string | null; reason?: string }[];
}

/**
 * Saves the approved articles as Contentful drafts. It refuses to start while the
 * plan has any blocker, and it has no way to publish: the client offers no such call.
 */
export async function executeImport(input: ExecuteInput): Promise<ExecuteResult> {
  const { plan, manifest, approved, reviewApproved = [], client } = input;
  if (plan.blockers.length) {
    throw new Error(`Import stopped before any change:\n- ${plan.blockers.join('\n- ')}`);
  }

  const ledger: Ledger = { imports: { ...(input.ledger?.imports ?? {}) } };
  const results: ExecuteResult['results'] = [];
  const now = input.now ?? (() => new Date().toISOString());

  for (const row of plan.rows) {
    const skip = (reason: string) => results.push({ slug: row.slug, outcome: 'skipped', entryId: row.entryId, reason });
    if (row.status === 'Unchanged') { skip('Unchanged since the last import'); continue; }
    if (!approved.includes(row.slug)) { skip('Not approved'); continue; }
    if (row.status === 'Needs review' && !reviewApproved.includes(row.slug)) { skip('Needs review'); continue; }

    const article = manifest.articles.find((candidate) => candidate.slug === row.slug)!;
    const markdown = await input.readText(article.path);
    const previous = ledger.imports[row.slug];
    const captureRecords: Record<string, { assetId: string; sha256: string }> = {};
    const assetByPath = new Map<string, string>();

    for (const image of listMarkdownImages(markdown)) {
      const path = resolvePackagePath(article.path, image.src);
      const capture = manifest.captures.find(
        (candidate) => candidate.article === article.slug && candidate.path === path,
      );
      if (!capture) throw new Error(`${article.title}: image ${image.src} is not listed in the package`);
      if (capture.alt !== image.alt) {
        throw new Error(`${article.title}: alternative text for ${capture.file} differs between the article and the package list`);
      }
      const earlier = previous?.captures[capture.id];
      const assetId =
        earlier && earlier.sha256 === capture.sha256
          ? earlier.assetId
          : await client.createDraftAsset({
              // The knowledge base reads an image's alternative text from the asset title.
              title: capture.alt,
              fileName: capture.file,
              contentType: 'image/png',
              bytes: await input.readBytes(capture.path),
            });
      captureRecords[capture.id] = { assetId, sha256: capture.sha256 };
      assetByPath.set(path, assetId);
    }

    const fields: LocalizedFields = {
      articleTitle: { 'en-US': article.title },
      articleContent: {
        'en-US': markdownToRichText(markdown, {
          title: article.title,
          assetIdFor: (image) => assetByPath.get(resolvePackagePath(article.path, image.src))!,
        }),
      },
      sectionCategory: { 'en-US': article.category },
      headingCategory: { 'en-US': article.heading },
      orderWithinSection: { 'en-US': article.order },
    };

    let entryId: string;
    if (row.action === 'update' && row.entryId) {
      entryId = row.entryId;
      const current = await client.getEntry(entryId);
      // Keep every field the package does not own exactly as it is.
      await client.updateDraftEntry(entryId, current.version, { ...current.fields, ...fields });
      results.push({ slug: row.slug, outcome: 'updated', entryId });
    } else {
      entryId = await client.createDraftEntry(fields);
      results.push({ slug: row.slug, outcome: 'created', entryId });
    }

    ledger.imports[row.slug] = {
      entryId,
      sha256: article.sha256,
      batchSha256: manifest.batchSha256,
      importedAt: now(),
      captures: captureRecords,
    };
  }

  return { ledger, results };
}
