import type {
  ExistingArticle,
  ImportPlan,
  Ledger,
  Manifest,
  ManifestArticle,
  PlanRow,
} from './types';

/** Same rule the knowledge base pages use to turn an article title into its address. */
export function slugFromTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .trim();
}

export const urlFromTitle = (title: string) => `/knowledge-base/${slugFromTitle(title)}`;

export interface PlanInput {
  manifest: Manifest;
  /** SHA-256 of each file actually found in the package, keyed by package path. */
  fileHashes: Record<string, string>;
  /** Every existing helpDeskArticle, drafts included. */
  existing: ExistingArticle[];
  ledger?: Ledger;
}

/**
 * Works out what an import would do without writing anything.
 * Any blocker (missing file, hash mismatch, unknown or ambiguous entry ID,
 * address collision) marks the whole plan as not importable.
 */
export function planImport({ manifest, fileHashes, existing, ledger }: PlanInput): ImportPlan {
  const byId = new Map(existing.map((entry) => [entry.id, entry]));
  const count = <T,>(values: T[]) =>
    values.reduce((map, value) => map.set(value, (map.get(value) ?? 0) + 1), new Map<T, number>());

  const urlCounts = count(manifest.articles.map((article) => urlFromTitle(article.title)));
  const targetCounts = count(
    manifest.articles.map((article) => article.contentfulEntryId).filter((id): id is string => !!id),
  );

  const checkFile = (label: string, path: string, expected: string, blockers: string[]) => {
    const actual = fileHashes[path];
    if (!actual) blockers.push(`${label} is missing from the package: ${path}`);
    else if (actual !== expected) blockers.push(`${label} does not match its recorded hash: ${path}`);
  };

  const rows = manifest.articles.map((article: ManifestArticle): PlanRow => {
    const blockers: string[] = [];
    const notes: string[] = [];
    const reviewReasons = [...(article.reviewReasons ?? [])];
    const intendedUrl = urlFromTitle(article.title);
    const captures = manifest.captures.filter((capture) => capture.article === article.slug);
    const previous = ledger?.imports[article.slug];

    checkFile('Article file', article.path, article.sha256, blockers);
    captures.forEach((capture) => checkFile('Screenshot', capture.path, capture.sha256, blockers));

    if (article.url !== intendedUrl) {
      blockers.push(`Package address ${article.url} differs from the address the title produces (${intendedUrl})`);
    }
    if ((urlCounts.get(intendedUrl) ?? 0) > 1) {
      blockers.push(`More than one article in the package would use ${intendedUrl}`);
    }

    const sameContent =
      !!previous &&
      previous.sha256 === article.sha256 &&
      captures.every((capture) => previous.captures[capture.id]?.sha256 === capture.sha256);

    let entryId: string | null = null;
    let currentUrl: string | null = null;
    let status: PlanRow['status'];

    if (article.action === 'update') {
      entryId = article.contentfulEntryId;
      const target = entryId ? byId.get(entryId) : undefined;
      if (!entryId) blockers.push('Update has no Contentful entry ID');
      else if (!target) blockers.push(`Contentful entry ${entryId} does not exist`);
      else if ((targetCounts.get(entryId) ?? 0) > 1) {
        blockers.push(`More than one article in the package replaces entry ${entryId}`);
      }
      if (target) {
        currentUrl = urlFromTitle(target.title);
        if (currentUrl !== intendedUrl) reviewReasons.push(`Public address changes from ${currentUrl} to ${intendedUrl}`);
        if ((target.category ?? '') !== article.category) {
          reviewReasons.push(`Category changes from "${target.category ?? ''}" to "${article.category}"`);
        }
      }
      status = 'Update';
      if (sameContent && previous?.entryId === entryId) status = 'Unchanged';
    } else if (article.action === 'create') {
      if (article.contentfulEntryId) blockers.push('Create must not name a Contentful entry ID');
      status = 'Create';
      if (sameContent && previous && byId.has(previous.entryId)) {
        status = 'Unchanged';
        entryId = previous.entryId;
        currentUrl = intendedUrl;
      }
    } else {
      blockers.push(`Unknown action "${article.action}"`);
      status = 'Blocked';
    }

    // The address must not belong to any entry other than the one being updated or left unchanged.
    existing
      .filter((entry) => entry.id !== entryId && urlFromTitle(entry.title) === intendedUrl)
      .forEach((entry) =>
        blockers.push(`${intendedUrl} is already used by entry ${entry.id} ("${entry.title.trim()}")`),
      );

    existing
      .filter(
        (entry) =>
          entry.id !== entryId &&
          (entry.category ?? '') === article.category &&
          entry.order === article.order,
      )
      .forEach((entry) =>
        notes.push(`Position ${article.order} in ${article.category} is also used by "${entry.title.trim()}"`),
      );

    if (blockers.length) status = 'Blocked';
    else if (status !== 'Unchanged' && reviewReasons.length) status = 'Needs review';

    return {
      slug: article.slug,
      title: article.title,
      status,
      action: article.action,
      entryId,
      currentUrl,
      intendedUrl,
      category: article.category,
      heading: article.heading,
      order: article.order,
      reviewReasons,
      blockers,
      notes,
    };
  });

  return {
    rows,
    blockers: rows.flatMap((row) => row.blockers.map((blocker) => `${row.title}: ${blocker}`)),
  };
}
