import { getSupabaseAccessToken, SUPABASE_KEY, SUPABASE_URL } from './supabase';

export interface AccurateCustomer {
  no: string;
  nama: string;
  hp?: string;
}

export interface InaccMeRecord {
  role: 'SL' | 'ADMIN' | string;
  cabang: string;
}

export interface InaccKredStatusItem {
  kunci: string;
  terisi: boolean;
  dari?: string;
  diubah_oleh?: string;
  diubah?: string;
}

export interface InaccKredStatusResponse {
  uji?: boolean;
  kunci: InaccKredStatusItem[];
}

export interface InaccSubmitPPResult {
  no?: string;
  id?: string;
  menunggu?: boolean;
  dok?: { id?: string };
  dp?: { no?: string; galat?: string } | null;
  pp?: { no?: string; id?: string; dok?: { id?: string }; dp?: { no?: string; galat?: string } | null };
  faktur?: { no?: string; menunggu?: boolean };
}

function getInaccConfig(): { apiUrl: string; anonKey: string } {
  const win = typeof window !== 'undefined' ? (window as Window & { INACC?: { API?: string; SUPABASE_KEY?: string } }) : undefined;
  const runtimeApi = (win?.INACC?.API || '').trim();
  const envUrl = ((import.meta.env.VITE_SUPABASE_URL as string | undefined) || SUPABASE_URL || '').trim();
  const fallbackApi = envUrl ? `${envUrl.replace(/\/+$/, '')}/functions/v1/inacc-api` : '';

  const envKey = ((import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || '').trim();
  const runtimeKey = (win?.INACC?.SUPABASE_KEY || '').trim();

  return {
    apiUrl: runtimeApi || fallbackApi,
    anonKey: envKey || runtimeKey || SUPABASE_KEY,
  };
}

function isAllowedInaccUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' && parsed.hostname.toLowerCase().endsWith('.supabase.co');
  } catch {
    return false;
  }
}

export function isInaccApiConfigured(): boolean {
  const { apiUrl, anonKey } = getInaccConfig();
  return Boolean(apiUrl && anonKey && isAllowedInaccUrl(apiUrl));
}

export async function callInaccApi<T = Record<string, unknown>>(
  aksi: string,
  data: Record<string, unknown> = {}
): Promise<T> {
  const { apiUrl, anonKey } = getInaccConfig();
  if (!apiUrl || !anonKey || !isAllowedInaccUrl(apiUrl)) {
    throw new Error('Endpoint inacc-api Supabase belum terkonfigurasi.');
  }

  const token = await getSupabaseAccessToken();
  if (!token) {
    throw new Error('Sesi login tidak ditemukan. Silakan masuk ulang.');
  }

  const res = await fetch(apiUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      apikey: anonKey,
    },
    body: JSON.stringify({ aksi, data }),
  });

  const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const msg =
      typeof payload.error === 'string' && payload.error.trim()
        ? payload.error.trim()
        : `Server Accurate mengembalikan galat (${res.status}).`;
    throw new Error(msg);
  }
  return payload as T;
}

export async function searchAccurateCustomers(q: string, cabang?: string): Promise<AccurateCustomer[]> {
  const trimmed = q.trim();
  if (trimmed.length < 2) return [];
  // cabang = database Accurate tujuan (pelanggan tiap database berbeda); server hanya mengizinkan superadmin memilih cabang lain
  const res = await callInaccApi<{ hasil?: AccurateCustomer[] }>('cari_pelanggan', { q: trimmed, ...(cabang ? { cabang } : {}) });
  return Array.isArray(res.hasil) ? res.hasil : [];
}

export async function getAccurateCredentialStatus(): Promise<InaccKredStatusResponse> {
  return callInaccApi<InaccKredStatusResponse>('kred_status', {});
}

export async function saveAccurateServerCredentials(
  payload: Record<string, string>
): Promise<{ diubah: string[] }> {
  return callInaccApi<{ diubah: string[] }>('kred_simpan', payload);
}
