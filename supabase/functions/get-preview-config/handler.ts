import { z } from 'npm:zod@3';
import { corsHeaders } from 'npm:@supabase/supabase-js@2.120.1/cors';

const querySchema = z.object({
  // Required: only these content types can ever be read as drafts.
  content_type: z.enum(['helpDeskArticle', 'product', 'productType']),
  include: z.number().int().min(0).max(3).optional(),
  limit: z.number().int().min(1).max(1000).optional(),
  skip: z.number().int().min(0).optional(),
  'fields.slug': z.string().max(200).optional(),
  'sys.id': z.string().regex(/^[a-zA-Z0-9_-]+$/).max(100).optional(),
}).strict();
// Drafts open without an access code (owner's choice, so the Contentful preview
// button works in one click). `token` is accepted and ignored so older links
// that still carry one keep working.
const bodySchema = z.object({ token: z.string().max(512).optional(), query: querySchema }).strict();

export function createPreviewHandler(env: (name: string) => string | undefined, fetcher: typeof fetch = fetch) {
  const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
    status, headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
  return async (req: Request) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
    if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);
    let input;
    try { input = bodySchema.safeParse(await req.json()); }
    catch { return reply({ error: 'Invalid request' }, 400); }
    if (!input.success) return reply({ error: 'Invalid preview request' }, 400);
    // Keep the existing Contentful credential intact. Legacy VITE-prefixed
    // server secrets remain supported; no credential is returned to the browser.
    const credential = env('CONTENTFUL_PREVIEW_API_TOKEN') || env('VITE_CONTENTFUL_PREVIEW_TOKEN');
    const space = env('CONTENTFUL_SPACE_ID') || env('VITE_CONTENTFUL_SPACE_ID');
    const environment = env('CONTENTFUL_ENVIRONMENT_ID') || env('VITE_CONTENTFUL_ENVIRONMENT_ID') || 'master';
    if (!credential || !space) return reply({ error: 'Contentful preview access is not configured' }, 503);
    const url = new URL(`https://preview.contentful.com/spaces/${encodeURIComponent(space)}/environments/${encodeURIComponent(environment)}/entries`);
    for (const [key, value] of Object.entries(input.data.query)) url.searchParams.set(key, String(value));
    // A full collection is necessary for title-based help-article slug matching.
    if (!url.searchParams.has('limit')) url.searchParams.set('limit', '1000');
    try {
      const response = await fetcher(url, { headers: { Authorization: `Bearer ${credential}` } });
      if (!response.ok) return reply({ error: 'Contentful could not load the draft', status: response.status }, response.status);
      return reply(await response.json());
    } catch { return reply({ error: 'Could not connect to Contentful' }, 502); }
  };
}
