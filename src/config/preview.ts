/**
 * Preview configuration for Contentful draft content.
 * Preview links need no access code.
 */

/** Builds the address of a draft preview page. */
export function generatePreviewUrl(contentType: string, slug: string): string {
  return `${window.location.origin}/preview/${contentType}/${encodeURIComponent(slug)}`;
}
