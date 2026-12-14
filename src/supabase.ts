import { createClient } from '@supabase/supabase-js';

// Kunci publik (publishable) Supabase: aman di browser, akses data dijaga RLS di server.
export const SUPABASE_URL = 'https://zxfyzkibbhtxbkqytllh.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_5TdTd0gy3lmvnV6Oq5nVbg_slrZLrzx';

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true },
});
