import { createClient } from '@supabase/supabase-js';

// Kunci publik (publishable) Supabase: aman di browser, akses data dijaga RLS di server.
export const SUPABASE_URL = 'https://zxfyzkibbhtxbkqytllh.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_5TdTd0gy3lmvnV6Oq5nVbg_slrZLrzx';

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_KEY);

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true },
});

export async function getSupabaseAccessToken(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? '';
}
