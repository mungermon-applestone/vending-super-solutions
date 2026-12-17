/**
 * Knowledge-base handoff package types (manifest formatVersion 2).
 * Pure data: no network, file-system or Contentful SDK access in this folder.
 */

export interface ManifestArticle {
  path: string;
  title: string;
  slug: string;
  category: string;
  heading: string;
  order: number;
  action: string;
  contentfulEntryId: string | null;
  currentTitle?: string | null;
  currentUrl?: string | null;
  url: string;
  reviewReasons?: string[];
  sha256: string;
}

export interface ManifestCapture {
  id: string;
  article: string;
  file: string;
  alt: string;
  path: string;
  sha256: string;
}

export interface Manifest {
  formatVersion: number;
  batchSha256?: string;
  articles: ManifestArticle[];
  captures: ManifestCapture[];
}

/** A helpDeskArticle that already exists in Contentful (draft or published). */
export interface ExistingArticle {
  id: string;
  title: string;
  category?: string;
  heading?: string;
  order?: number;
  published: boolean;
}

export interface LedgerRecord {
  entryId: string;
  sha256: string;
  batchSha256?: string;
  importedAt: string;
  captures: Record<string, { assetId: string; sha256: string }>;
}

/** Record of earlier imports, keyed by the manifest slug of each article. */
export interface Ledger {
  imports: Record<string, LedgerRecord>;
}

export type PlanStatus = 'Create' | 'Update' | 'Unchanged' | 'Needs review' | 'Blocked';

export interface PlanRow {
  slug: string;
  title: string;
  status: PlanStatus;
  action: string;
  /** Exact Contentful entry to update; null for a create. */
  entryId: string | null;
  currentUrl: string | null;
  intendedUrl: string;
  category: string;
  heading: string;
  order: number;
  reviewReasons: string[];
  blockers: string[];
  notes: string[];
}

export interface ImportPlan {
  rows: PlanRow[];
  /** Every blocker in the package; any entry here stops the import before a write. */
  blockers: string[];
}

export type LocalizedFields = Record<string, { 'en-US': unknown }>;

/**
 * Everything the importer may do in Contentful. There is deliberately no
 * publish, unpublish, archive or delete call: an import can only save drafts.
 */
export interface KbImportClient {
  createDraftAsset(input: {
    title: string;
    fileName: string;
    contentType: string;
    bytes: Uint8Array;
  }): Promise<string>;
  createDraftEntry(fields: LocalizedFields): Promise<string>;
  getEntry(id: string): Promise<{ version: number; fields: Record<string, any> }>;
  updateDraftEntry(id: string, version: number, fields: Record<string, any>): Promise<void>;
}
