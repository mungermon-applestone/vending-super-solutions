# Contentful draft preview setup

## Two different credentials

- **Website access code (`CONTENTFUL_PREVIEW_TOKEN`)**: protects preview links. Generate it in the secure secret form and copy it for the Contentful preview URL. Never commit it to source code.
- **Contentful Preview API key**: reads unpublished content. Keep the existing key; do not delete or replace it to fix a website access-code error. The server supports `CONTENTFUL_PREVIEW_API_TOKEN` and the existing legacy `VITE_CONTENTFUL_PREVIEW_TOKEN` server setting. Do not add Preview API keys to frontend environment files.

The website verifies the access code server-side. Draft content is fetched through `get-preview-config`, which returns content only, never the Contentful key. The existing admin-only `get-contentful-config` function remains restricted.

## Configure Contentful

1. In Contentful, open **Settings → Content preview**.
2. Add a preview URL for the **Help Desk Article** content type.
3. Use `https://applestonesolutions.com/preview/help-desk-articles/{entry.fields.articleTitle}?token=YOUR_COPIED_ACCESS_CODE`.
4. Replace the final placeholder with the code copied from the secure form, and save. The article title is supported directly; Contentful substitutes it for the entry being previewed.
5. Publish the website changes, not the articles. Open a draft in Contentful and choose **Open preview**.

For products, use `/preview/products/{entry.fields.slug}?token=YOUR_COPIED_ACCESS_CODE`.

## Review the three pilot drafts

The paths are:
- `/preview/help-desk-articles/finding-your-way-around`
- `/preview/help-desk-articles/searching-filtering-and-paging-lists`
- `/preview/help-desk-articles/saving-cancelling-and-unsaved-changes`

Append `?token=` and the copied access code. Keep complete preview URLs private; anyone holding one can access draft content.

## Troubleshooting

- **Access Denied**: the complete URL must contain the website access code, not the Contentful Preview API key.
- **Preview access is not configured**: check the server's `CONTENTFUL_PREVIEW_TOKEN` secret.
- **Contentful preview access is not configured**: check the existing Contentful Preview API credential and space settings.
- **Contentful could not load the draft**: check the Preview API key's access to the correct environment.

A missing or invalid code must not reveal draft content. New Contentful edits are read from the Preview API; no article publication is needed.
