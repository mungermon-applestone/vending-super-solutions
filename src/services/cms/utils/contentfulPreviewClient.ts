/** Draft content is fetched through a server-validated preview access code. */
import { createClient } from 'contentful';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';

// This client is used only to resolve links in an already-fetched response.
// It never makes requests and holds no Contentful credential.
const parser = createClient({ space: 'local-parser', accessToken: 'unused-local-parser' });

async function getEntries(query: Record<string, unknown> = {}) {
  const token = typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('token') || '';
  if (!token) throw new Error('Open the complete preview link, including its access code.');
  const { data, error } = await supabase.functions.invoke('get-preview-config', { body: { token, query } });
  if (error) {
    // Only the server's safe user-facing message is surfaced; never credentials.
    let message = 'Could not load the draft preview.';
    if (error instanceof FunctionsHttpError) {
      try { const body = await error.context.json(); if (typeof body.error === 'string') message = body.error; } catch { /* retain safe fallback */ }
    }
    throw new Error(message);
  }
  return parser.parseEntries(data as any);
}

export const contentfulPreviewClient = {
  getEntries,
  async getEntry(id: string, query: Record<string, unknown> = {}) {
    const response = await getEntries({ ...query, 'sys.id': id });
    if (!response.items.length) throw new Error('Draft not found.');
    return response.items[0];
  },
};

export async function testPreviewConnection(): Promise<{ success: boolean; message: string }> {
  try {
    await getEntries({ limit: 1 });
    return { success: true, message: 'Preview connection successful' };
  } catch (error) {
    return { success: false, message: error instanceof Error ? error.message : 'Preview connection failed' };
  }
}
