# Project architecture

- Keep discussion-only pricing data local to its preview feature and gate both lazy imports and route registration with `import.meta.env.DEV`; prospective offers must never ship in production.
- Register website pages under the router's shared Layout without wrapping page content in Layout again; this prevents duplicate headers and footers.- AI-agent files (sitemap.xml, llms-full.txt, per-route readable index.html copies) are generated at build time by the Vite plugin in `scripts/agent-pages.mjs` from published Contentful content; it must never fail the build and must exclude admin/preview/pricing routes — static hosting has no server rendering.

- Help-article packages are imported only through `src/services/cms/kbImport` (plan, then approved draft writes, driven by `scripts/kb-import.mjs`); its Contentful client interface must never gain a publish, unpublish or delete call, so an import cannot change what is live.

- The knowledge-base importer reaches Contentful through the workspace connector gateway; because that gateway only forwards to `api.contentful.com` and has no file-upload endpoint, package screenshots are first published to the project's own media storage with `lovable-assets` and the Contentful asset then points at that address.

- Draft preview reads go through the `get-preview-config` proxy, which needs no access code (owner's choice, for one-click Contentful previews), reads only its allow-listed content types, and returns content only, never Contentful API credentials; this keeps the CMS key server-side.
