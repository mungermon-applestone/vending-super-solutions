import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import { createPreviewHandler } from './handler.ts';

const env = (name: string) => ({ CONTENTFUL_PREVIEW_TOKEN: 'test-gate', VITE_CONTENTFUL_PREVIEW_TOKEN: 'test-api-credential', CONTENTFUL_SPACE_ID: 'test-space' }[name]);
const request = (body: unknown) => new Request('https://example.test', { method: 'POST', body: JSON.stringify(body) });

Deno.test('missing or invalid access code cannot fetch draft content', async () => {
  let calls = 0;
  const handler = createPreviewHandler(env, (() => { calls++; throw new Error('Unexpected request'); }) as typeof fetch);
  assertEquals((await handler(request({ query: {} }))).status, 400);
  assertEquals((await handler(request({ token: 'wrong', query: {} }))).status, 401);
  assertEquals(calls, 0);
});

Deno.test('valid access code fetches draft content without returning credentials', async () => {
  let calls = 0;
  const handler = createPreviewHandler(env, ((url: URL, options: RequestInit) => {
    calls++;
    assertEquals(url.hostname, 'preview.contentful.com');
    assertEquals(url.searchParams.get('content_type'), 'helpDeskArticle');
    assertEquals(options.headers, { Authorization: 'Bearer test-api-credential' });
    return Promise.resolve(new Response(JSON.stringify({ items: [{ fields: { articleTitle: 'Draft article' } }], total: 1 })));
  }) as typeof fetch);
  const response = await handler(request({ token: 'test-gate', query: { content_type: 'helpDeskArticle', include: 2 } }));
  assertEquals(response.status, 200);
  assertEquals(await response.json(), { items: [{ fields: { articleTitle: 'Draft article' } }], total: 1 });
  assertEquals(response.headers.get('Cache-Control'), 'no-store');
  assertEquals(calls, 1);
});

Deno.test('invalid content query is rejected before contacting Contentful', async () => {
  const handler = createPreviewHandler(env);
  assertEquals((await handler(request({ token: 'test-gate', query: { content_type: 'admin', include: 99 } }))).status, 400);
});
