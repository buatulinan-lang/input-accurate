// Pengganti 'firebase/auth' memakai Supabase Auth (email + kata sandi, akun yang dibuat pengelola).
import { supabase } from '../supabase';

export interface User {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
  isAnonymous: boolean;
  tenantId: string | null;
  providerData: Array<{ providerId: string; email: string | null }>;
  getIdToken: () => Promise<string>;
}
export type Auth = { currentUser: User | null };

const AUTH: Auth = { currentUser: null };
export const getAuth = (..._a: unknown[]) => AUTH;
export class GoogleAuthProvider {}

function ubah(u: { id: string; email?: string | null } | null | undefined): User | null {
  if (!u) return null;
  return {
    uid: u.id,
    email: u.email ?? null,
    displayName: (u.email ?? '').split('@')[0] || null,
    emailVerified: true,
    isAnonymous: false,
    tenantId: null,
    providerData: [{ providerId: 'password', email: u.email ?? null }],
    getIdToken: async () => (await supabase.auth.getSession()).data.session?.access_token ?? '',
  };
}

export function onAuthStateChanged(_auth: Auth, cb: (u: User | null) => void) {
  let terakhir: string | null | undefined;
  const kirim = (u: User | null) => {
    AUTH.currentUser = u;
    const k = u?.uid ?? null;
    if (k === terakhir) return;
    terakhir = k;
    cb(u);
  };
  supabase.auth.getSession().then(({ data }) => kirim(ubah(data.session?.user)));
  const { data } = supabase.auth.onAuthStateChange((_e, s) => kirim(ubah(s?.user)));
  return () => data.subscription.unsubscribe();
}

export async function signInWithEmailAndPassword(_auth: Auth, email: string, password: string) {
  const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
  if (error) throw new Error(error.message === 'Invalid login credentials' ? 'Email atau kata sandi salah' : error.message);
  return { user: ubah(data.user) };
}
export async function signInWithPopup(): Promise<never> {
  throw new Error('Masuk dengan Google tidak dipakai. Gunakan email dan kata sandi.');
}
export async function signOut(_auth: Auth) {
  await supabase.auth.signOut();
}
