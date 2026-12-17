import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createPreviewHandler } from './handler.ts';

// Despite the legacy name, return draft content only, never API credentials.
serve(createPreviewHandler((name) => Deno.env.get(name)));
