import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Content-Type': 'application/json',
}

/**
 * Returns the Contentful Preview API configuration to a browser that already
 * holds a valid preview gate token.
 *
 * The gate token (CONTENTFUL_PREVIEW_TOKEN) is the only thing a visitor needs;
 * the Contentful preview credential itself never leaves the server until the
 * gate token checks out.
 */
serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders })
  }

  try {
    const { token } = await req.json()

    const gateToken = Deno.env.get('CONTENTFUL_PREVIEW_TOKEN')

    if (!gateToken) {
      console.error('[get-preview-config] CONTENTFUL_PREVIEW_TOKEN not configured')
      return new Response(
        JSON.stringify({ error: 'Preview service not configured' }),
        { status: 500, headers: corsHeaders },
      )
    }

    if (!token || typeof token !== 'string' || token !== gateToken) {
      return new Response(
        JSON.stringify({ error: 'Invalid preview token' }),
        { status: 401, headers: corsHeaders },
      )
    }

    const previewToken =
      Deno.env.get('VITE_CONTENTFUL_PREVIEW_TOKEN') ||
      Deno.env.get('CONTENTFUL_PREVIEW_API_TOKEN')

    if (!previewToken) {
      console.error('[get-preview-config] No Contentful preview credential configured')
      return new Response(
        JSON.stringify({ error: 'Preview content access not configured' }),
        { status: 500, headers: corsHeaders },
      )
    }

    return new Response(
      JSON.stringify({
        space: Deno.env.get('VITE_CONTENTFUL_SPACE_ID') || Deno.env.get('CONTENTFUL_SPACE_ID') || '',
        environment:
          Deno.env.get('VITE_CONTENTFUL_ENVIRONMENT_ID') ||
          Deno.env.get('CONTENTFUL_ENVIRONMENT_ID') ||
          'master',
        previewToken,
      }),
      { status: 200, headers: corsHeaders },
    )
  } catch (error) {
    console.error('[get-preview-config] Error:', error)
    return new Response(
      JSON.stringify({ error: 'Preview configuration failed' }),
      { status: 500, headers: corsHeaders },
    )
  }
})
