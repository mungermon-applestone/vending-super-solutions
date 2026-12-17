# Contentful draft preview setup

Draft previews open without an access code, so the **Open preview** button in Contentful works in one click. Anyone who has a preview address can read that draft; preview pages are marked noindex and are not linked from the site.

Draft content is fetched through the `get-preview-config` server function, which returns content only, never the Contentful Preview API key (`CONTENTFUL_PREVIEW_API_TOKEN`, or the legacy `VITE_CONTENTFUL_PREVIEW_TOKEN` server setting). Never add that key to frontend files.

## Configure Contentful (once)

In **Settings → Content preview**, add these preview URLs:

- Help Desk Article: `https://applestonesolutions.com/preview/help-desk-articles/{entry.sys.id}`
- Product: `https://applestonesolutions.com/preview/products/{entry.fields.slug}`

Help-article previews also open by title or title slug, e.g. `/preview/help-desk-articles/finding-your-way-around`.

## Troubleshooting

- **Contentful preview access is not configured**: check the server's Contentful Preview API key and space settings.
- **Contentful could not load the draft**: check the Preview API key's access to the environment.
- **Article not found**: the entry was deleted or archived.
