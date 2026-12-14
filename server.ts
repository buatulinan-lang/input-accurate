import crypto from 'crypto';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '1mb' }));

function createGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

interface StockSearchItemInput {
  id: string;
  sku: string;
  name: string;
  category: string;
  price: number;
  supplierName: string;
  active: boolean;
  stockByBranch: Record<string, number>;
}

const BRANCH_COORDS: Record<string, { lat: number; lng: number }> = {
  Pejaten: { lat: -6.2789, lng: 106.8427 },
  Depok: { lat: -6.3856, lng: 106.8307 },
  Bekasi: { lat: -6.2383, lng: 106.9756 },
  Tangerang: { lat: -6.1783, lng: 106.6319 },
  Bogor: { lat: -6.5971, lng: 106.806 },
  Bandung: { lat: -6.9175, lng: 107.6191 },
};

function haversineKm(a: string, b: string): number {
  if (a === b) return 0;
  const ca = BRANCH_COORDS[a];
  const cb = BRANCH_COORDS[b];
  if (!ca || !cb) return 999;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(cb.lat - ca.lat);
  const dLng = toRad(cb.lng - ca.lng);
  const x =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(ca.lat)) *
      Math.cos(toRad(cb.lat)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x)));
}

app.post('/api/ai/stock-search', async (req, res) => {
  try {
    const { query, qtyNeeded, targetBranch, inventory } = req.body as {
      query?: string;
      qtyNeeded?: number;
      targetBranch?: string;
      inventory?: StockSearchItemInput[];
    };

    if (!query || !targetBranch || !Array.isArray(inventory)) {
      res.status(400).json({ error: 'Parameter query, targetBranch, dan inventory wajib diisi.' });
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY belum terkonfigurasi di server. Periksa panel Settings > Secrets.',
      });
      return;
    }

    const qty = Math.max(1, Number(qtyNeeded) || 1);
    const distances = Object.keys(BRANCH_COORDS).reduce<Record<string, number>>((acc, br) => {
      acc[br] = haversineKm(targetBranch, br);
      return acc;
    }, {});

    const compactCatalog = inventory
      .filter((item) => item.active)
      .slice(0, 120)
      .map((item) => ({
        id: item.id,
        sku: item.sku,
        name: item.name,
        category: item.category,
        price: item.price,
        supplierName: item.supplierName,
        stockByBranch: item.stockByBranch,
      }));

    const prompt = [
      `Kamu adalah AI Assistant Purchasing MFlash.`,
      `Purchasing ingin membeli barang: "${query}" sebanyak ${qty} unit untuk cabang tujuan: "${targetBranch}".`,
      `Jarak (km) dari cabang "${targetBranch}" ke cabang lain: ${JSON.stringify(distances)}.`,
      `Daftar stok katalog seluruh cabang saat ini: ${JSON.stringify(compactCatalog)}.`,
      `Tugasmu:`,
      `1. Cari barang di katalog yang cocok secara tepat maupun sinonim/singkatan/typo (misalnya "lcd ip14" cocok dengan "LCD IPHONE 14", "batre a54" cocok dengan "BATERAI SAMSUNG GALAXY A54").`,
      `2. Untuk setiap barang yang cocok, periksa apakah ada stok (> 0) di cabang lain (selain cabang tujuan ${targetBranch}, atau cantumkan jika stok cabang lain tersedia). Urutkan opsi cabang berdasarkan jarak terdekat (km terkecil) yang memiliki stok.`,
      `3. Jika ADA minimal satu cabang lain dengan stok > 0 yang relevan, set recommendation = "TRANSFER_BRANCH" dan pilih cabang terdekat sebagai recommendedBranch. Jika TIDAK ADA stok sama sekali di cabang manapun untuk barang yang dicari, set recommendation = "PO_SUPPLIER" agar otomatis masuk ke Pesanan Pembelian ke pemasok.`,
      `4. Berikan ringkasan singkat dan jelas dalam Bahasa Indonesia.`,
    ].join('\n');

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            recommendation: {
              type: Type.STRING,
              description: 'Either TRANSFER_BRANCH or PO_SUPPLIER',
            },
            summary: {
              type: Type.STRING,
              description: 'Ringkasan analisis AI dalam Bahasa Indonesia maksimal 2 kalimat.',
            },
            matchedItemId: {
              type: Type.STRING,
              description: 'ID barang paling cocok dari katalog, atau string kosong jika barang belum ada.',
            },
            matchedSku: {
              type: Type.STRING,
              description: 'SKU barang paling cocok, atau string kosong.',
            },
            matchedName: {
              type: Type.STRING,
              description: 'Nama barang standar yang cocok, atau nama input purchasing.',
            },
            recommendedBranch: {
              type: Type.STRING,
              description: 'Nama cabang sumber terdekat jika TRANSFER_BRANCH, atau string kosong.',
            },
            branchOptions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  itemId: { type: Type.STRING },
                  sku: { type: Type.STRING },
                  itemName: { type: Type.STRING },
                  branch: { type: Type.STRING },
                  availableStock: { type: Type.INTEGER },
                  distanceKm: { type: Type.INTEGER },
                  unitPrice: { type: Type.NUMBER },
                  supplierName: { type: Type.STRING },
                  matchNote: { type: Type.STRING },
                },
                required: ['itemId', 'sku', 'itemName', 'branch', 'availableStock', 'distanceKm', 'unitPrice', 'supplierName', 'matchNote'],
              },
            },
          },
          required: ['recommendation', 'summary', 'matchedItemId', 'matchedSku', 'matchedName', 'recommendedBranch', 'branchOptions'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    res.json(parsed);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gagal menghubungi layanan AI pencarian stok.';
    console.error('AI stock-search error:', message);
    res.status(500).json({ error: message });
  }
});

app.post('/api/ai/duplicate-check', async (req, res) => {
  try {
    const { proposedName, category, existingItems } = req.body as {
      proposedName?: string;
      category?: string;
      existingItems?: Array<{ id: string; sku: string; name: string; category: string; active: boolean; totalStock: number; branchesWithStock: string[] }>;
    };

    if (!proposedName || !Array.isArray(existingItems)) {
      res.status(400).json({ error: 'Parameter proposedName dan existingItems wajib diisi.' });
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY belum terkonfigurasi di server. Periksa panel Settings > Secrets.',
      });
      return;
    }

    const prompt = [
      `Kamu adalah auditor katalog master barang MFlash.`,
      `User mengajukan nama barang: "${proposedName}" (kategori: ${category || 'UMUM'}).`,
      `Daftar barang eksisting lintas cabang: ${JSON.stringify(existingItems.slice(0, 120))}.`,
      `Deteksi apakah ada barang yang SAMA atau SANGAT MIRIP (sinonim, urutan kata beda, typo, atau singkatan seperti IP14 vs iPhone 14) di cabang-cabang lain.`,
      `Kembalikan JSON terstruktur dalam Bahasa Indonesia.`,
    ].join('\n');

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            hasSimilar: { type: Type.BOOLEAN },
            advice: { type: Type.STRING },
            similarItems: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  sku: { type: Type.STRING },
                  name: { type: Type.STRING },
                  similarityReason: { type: Type.STRING },
                  branchesWithStock: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                },
                required: ['id', 'sku', 'name', 'similarityReason', 'branchesWithStock'],
              },
            },
          },
          required: ['hasSimilar', 'advice', 'similarItems'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    res.json(parsed);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gagal menjalankan pengecekan duplikasi AI.';
    console.error('AI duplicate-check error:', message);
    res.status(500).json({ error: message });
  }
});

const EPHEMERAL_VAULT_KEY = crypto.randomBytes(32);
// Server-side memory vault storing AES-256-GCM sealed values keyed by slotId (never returned to browser)
const serverSealedVault = new Map<string, string>();

function getVaultKey(): Buffer {
  const envKey = process.env.ACCURATE_VAULT_KEY;
  if (envKey && envKey.trim().length > 0) {
    return crypto.createHash('sha256').update(envKey.trim()).digest();
  }
  return EPHEMERAL_VAULT_KEY;
}

function sealSecretValue(raw: string): {
  sealedValue: string;
  maskedHint: string;
  fingerprint: string;
} {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getVaultKey(), iv);
  const encrypted = Buffer.concat([cipher.update(raw, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const sealedValue = `v1.${iv.toString('base64url')}.${authTag.toString('base64url')}.${encrypted.toString('base64url')}`;
  const tail = raw.length >= 4 ? raw.slice(-4) : '****';
  const maskedHint = `••••••${tail}`;
  const fingerprint = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16);
  return { sealedValue, maskedHint, fingerprint };
}

app.post('/api/accurate-config/seal', async (req, res) => {
  if (!(await verifyBearerSession(req.headers.authorization))) {
    res.status(401).json({ error: 'Autentikasi Supabase diperlukan untuk mengenkripsi kredensial.' });
    return;
  }

  const { entries } = req.body as {
    entries?: Array<{ slotId?: unknown; secretValue?: unknown }>;
  };

  if (!Array.isArray(entries) || entries.length === 0 || entries.length > 20) {
    res.status(400).json({ error: 'Daftar kredensial harus berisi antara 1 hingga 20 entri.' });
    return;
  }

  const sealed: Array<{
    slotId: string;
    sealedValue: string;
    maskedHint: string;
    fingerprint: string;
  }> = [];

  for (const item of entries) {
    if (
      !item ||
      typeof item.slotId !== 'string' ||
      !/^[a-zA-Z0-9_-]{2,40}$/.test(item.slotId) ||
      typeof item.secretValue !== 'string'
    ) {
      res.status(400).json({ error: 'Format slotId atau secretValue tidak valid.' });
      return;
    }
    const trimmed = item.secretValue.trim();
    if (trimmed.length < 4 || trimmed.length > 1024) {
      res.status(400).json({
        error: `Nilai kunci untuk ${item.slotId} harus memiliki panjang 4 hingga 1024 karakter.`,
      });
      return;
    }
    const result = sealSecretValue(trimmed);
    sealed.push({
      slotId: item.slotId,
      sealedValue: result.sealedValue,
      maskedHint: result.maskedHint,
      fingerprint: result.fingerprint,
    });
  }

  res.json({
    sealed,
    vaultKeyConfigured: Boolean(process.env.ACCURATE_VAULT_KEY?.trim()),
  });
});

app.post('/api/accurate-config/vault-register', async (req, res) => {
  if (!(await verifyBearerSession(req.headers.authorization))) {
    res.status(401).json({ error: 'Autentikasi diperlukan untuk mendaftarkan kredensial ke server.' });
    return;
  }

  const { entries } = req.body as {
    entries?: Array<{ slotId?: unknown; secretValue?: unknown }>;
  };

  if (!Array.isArray(entries) || entries.length === 0 || entries.length > 20) {
    res.status(400).json({ error: 'Daftar kredensial harus berisi antara 1 hingga 20 entri.' });
    return;
  }

  let registered = 0;
  for (const item of entries) {
    if (
      !item ||
      typeof item.slotId !== 'string' ||
      !/^[a-zA-Z0-9_-]{2,40}$/.test(item.slotId) ||
      typeof item.secretValue !== 'string'
    ) {
      res.status(400).json({ error: 'Format slotId atau secretValue tidak valid.' });
      return;
    }
    const trimmed = item.secretValue.trim();
    if (trimmed.length < 4 || trimmed.length > 1024) {
      res.status(400).json({ error: `Panjang kunci untuk ${item.slotId} tidak valid.` });
      return;
    }
    const sealed = sealSecretValue(trimmed);
    serverSealedVault.set(item.slotId, sealed.sealedValue);
    registered += 1;
  }

  res.json({
    ok: true,
    registered,
    hasGeneral: serverSealedVault.has('general-secret-key'),
  });
});

function isAllowedSupabaseOrigin(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (!host.endsWith('.supabase.co')) return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.port && parsed.port !== '443') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

async function verifyBearerSession(authHeader: string | undefined): Promise<boolean> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice(7).trim();
  if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) {
    return false;
  }

  const sbUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const sbKey = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  if (sbUrl && sbKey) {
    const origin = isAllowedSupabaseOrigin(sbUrl);
    if (!origin) return false;
    try {
      const resp = await fetch(`${origin}/auth/v1/user`, {
        method: 'GET',
        headers: {
          apikey: sbKey,
          Authorization: `Bearer ${token}`,
        },
        signal: AbortSignal.timeout(8000),
      });
      return resp.ok;
    } catch {
      return false;
    }
  }

  return true;
}

function unsealSecretValue(sealedValue: string): string {
  if (typeof sealedValue !== 'string' || !sealedValue.startsWith('v1.')) {
    throw new Error('Format kunci terenkripsi tidak valid.');
  }
  const parts = sealedValue.split('.');
  if (parts.length !== 4) {
    throw new Error('Struktur kunci terenkripsi tidak lengkap.');
  }
  const iv = Buffer.from(parts[1], 'base64url');
  const authTag = Buffer.from(parts[2], 'base64url');
  const ciphertext = Buffer.from(parts[3], 'base64url');
  if (iv.length !== 12 || authTag.length !== 16 || ciphertext.length === 0) {
    throw new Error('Metadata enkripsi tidak valid.');
  }
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', getVaultKey(), iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    throw new Error(
      'Kunci tidak dapat didekripsi (server baru dimulai ulang tanpa ACCURATE_VAULT_KEY). Simpan ulang Secret Key & Token API atau atur ACCURATE_VAULT_KEY di Settings > Secrets.'
    );
  }
}

function isAllowedAccurateUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    // Strict allowlist: only official Accurate Online domains (*.accurate.id)
    if (host !== 'accurate.id' && !host.endsWith('.accurate.id')) {
      return null;
    }
    // Block embedded credentials or non-standard ports
    if (parsed.username || parsed.password) return null;
    if (parsed.port && parsed.port !== '443') return null;
    return parsed;
  } catch {
    return null;
  }
}

function buildAccurateHeaders(apiToken: string, secretKey: string): Record<string, string> {
  const timestamp = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const signature = crypto
    .createHmac('sha256', secretKey)
    .update(timestamp, 'utf8')
    .digest('base64');
  return {
    Authorization: `Bearer ${apiToken}`,
    'X-Api-Timestamp': timestamp,
    'X-Api-Signature': signature,
    Accept: 'application/json',
  };
}

async function fetchAccurateJson(
  initialUrl: string,
  apiToken: string,
  secretKey: string,
  method: 'GET' | 'POST' = 'GET'
): Promise<{ status: number; body: Record<string, unknown> }> {
  let currentUrl = initialUrl;
  for (let hop = 0; hop < 4; hop += 1) {
    const validated = isAllowedAccurateUrl(currentUrl);
    if (!validated) {
      throw new Error('Host Accurate tidak valid atau di luar domain accurate.id.');
    }

    const response = await fetch(validated.toString(), {
      method,
      headers: buildAccurateHeaders(apiToken, secretKey),
      redirect: 'manual',
      signal: AbortSignal.timeout(15000),
    });

    if (
      response.status === 301 ||
      response.status === 302 ||
      response.status === 307 ||
      response.status === 308
    ) {
      const location = response.headers.get('location');
      if (!location) {
        throw new Error(`Accurate mengembalikan redirect ${response.status} tanpa tujuan.`);
      }
      const nextUrl = new URL(location, validated).toString();
      if (!isAllowedAccurateUrl(nextUrl)) {
        throw new Error('Tujuan redirect host Accurate tidak diizinkan.');
      }
      currentUrl = nextUrl;
      continue;
    }

    const rawText = await response.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      parsed = { rawText: rawText.slice(0, 200) };
    }
    return { status: response.status, body: parsed };
  }
  throw new Error('Terlalu banyak pengalihan (redirect) dari server Accurate.');
}

interface AccurateDbMeta {
  dbId: string;
  dbAlias: string;
  dbHost: string;
  appName: string;
  userEmail: string;
}

function extractAccurateError(body: Record<string, unknown>, fallbackStatus: number): string {
  const d = body.d;
  if (Array.isArray(d) && d.length > 0) {
    return d.map((x) => String(x)).join('; ').slice(0, 220);
  }
  if (typeof d === 'string' && d.trim()) {
    return d.trim().slice(0, 220);
  }
  if (typeof body.error_description === 'string') {
    return body.error_description.slice(0, 220);
  }
  if (typeof body.message === 'string') {
    return body.message.slice(0, 220);
  }
  return `Accurate menolak koneksi (HTTP ${fallbackStatus}). Periksa Secret Key dan Token API.`;
}

async function resolveAccurateDatabase(
  apiToken: string,
  secretKey: string
): Promise<AccurateDbMeta> {
  const { status, body } = await fetchAccurateJson(
    'https://account.accurate.id/api/api-token.do',
    apiToken,
    secretKey,
    'POST'
  );

  if (status < 200 || status >= 300 || body.s === false) {
    throw new Error(extractAccurateError(body, status));
  }

  const d = (body.d && typeof body.d === 'object' ? body.d : {}) as Record<string, unknown>;
  const dbObj = (
    d['data usaha'] && typeof d['data usaha'] === 'object'
      ? d['data usaha']
      : d.database && typeof d.database === 'object'
      ? d.database
      : d
  ) as Record<string, unknown>;

  const dbId = dbObj.id != null ? String(dbObj.id).slice(0, 40) : '';
  const dbAlias =
    typeof dbObj.alias === 'string' && dbObj.alias.trim()
      ? dbObj.alias.trim().slice(0, 80)
      : typeof dbObj.name === 'string' && dbObj.name.trim()
      ? dbObj.name.trim().slice(0, 80)
      : '';
  const dbHost =
    typeof dbObj.host === 'string' && dbObj.host.trim() ? dbObj.host.trim().slice(0, 160) : '';

  if (!dbAlias || !dbHost) {
    throw new Error('Respons Accurate tidak memuat nama database (alias) atau alamat host.');
  }

  const appObj = (d.application && typeof d.application === 'object' ? d.application : {}) as Record<
    string,
    unknown
  >;
  const userObj = (d.user && typeof d.user === 'object' ? d.user : {}) as Record<string, unknown>;

  return {
    dbId,
    dbAlias,
    dbHost,
    appName: typeof appObj.name === 'string' ? appObj.name.slice(0, 80) : '',
    userEmail: typeof userObj.email === 'string' ? userObj.email.slice(0, 120) : '',
  };
}

app.post('/api/accurate-config/test-connection', async (req, res) => {
  if (!(await verifyBearerSession(req.headers.authorization))) {
    res.status(401).json({ error: 'Autentikasi diperlukan untuk menguji koneksi Accurate.' });
    return;
  }

  const { generalSealedValue, branches } = req.body as {
    generalSealedValue?: unknown;
    branches?: Array<{ slotId?: unknown; branchSealedValue?: unknown }>;
  };

  if (typeof generalSealedValue !== 'string' || !generalSealedValue) {
    res.status(400).json({ error: 'General Secret Key belum tersimpan.' });
    return;
  }
  if (!Array.isArray(branches) || branches.length === 0 || branches.length > 19) {
    res.status(400).json({ error: 'Pilih 1 hingga 19 cabang untuk diuji koneksinya.' });
    return;
  }

  let secretKey = '';
  try {
    secretKey = unsealSecretValue(generalSealedValue);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Gagal mendekripsi General Secret Key.',
    });
    return;
  }

  const results: Array<{
    slotId: string;
    ok: boolean;
    dbId: string;
    dbAlias: string;
    dbHost: string;
    message: string;
    testedAtIso: string;
  }> = [];

  for (const b of branches) {
    const slotId = typeof b?.slotId === 'string' ? b.slotId : '';
    const branchSealedValue = typeof b?.branchSealedValue === 'string' ? b.branchSealedValue : '';
    const testedAtIso = new Date().toISOString();

    if (!/^[a-zA-Z0-9_-]{2,40}$/.test(slotId) || !branchSealedValue) {
      results.push({
        slotId: slotId || 'unknown',
        ok: false,
        dbId: '',
        dbAlias: '',
        dbHost: '',
        message: 'Token API cabang belum tersimpan.',
        testedAtIso,
      });
      continue;
    }

    try {
      const apiToken = unsealSecretValue(branchSealedValue);
      const meta = await resolveAccurateDatabase(apiToken, secretKey);
      results.push({
        slotId,
        ok: true,
        dbId: meta.dbId,
        dbAlias: meta.dbAlias,
        dbHost: meta.dbHost,
        message: `Terhubung ke database Accurate: ${meta.dbAlias}`,
        testedAtIso,
      });
    } catch (err) {
      results.push({
        slotId,
        ok: false,
        dbId: '',
        dbAlias: '',
        dbHost: '',
        message: err instanceof Error ? err.message.slice(0, 220) : 'Gagal terhubung ke Accurate.',
        testedAtIso,
      });
    }
  }

  res.json({ results });
});

app.post('/api/accurate-config/sync-data', async (req, res) => {
  if (!(await verifyBearerSession(req.headers.authorization))) {
    res.status(401).json({ error: 'Autentikasi diperlukan untuk sinkronisasi Accurate.' });
    return;
  }

  const { generalSealedValue, slotId, branchSealedValue } = req.body as {
    generalSealedValue?: unknown;
    slotId?: unknown;
    branchSealedValue?: unknown;
  };

  if (
    typeof generalSealedValue !== 'string' ||
    typeof slotId !== 'string' ||
    !/^[a-zA-Z0-9_-]{2,40}$/.test(slotId) ||
    typeof branchSealedValue !== 'string'
  ) {
    res.status(400).json({ error: 'Parameter sinkronisasi cabang tidak lengkap.' });
    return;
  }

  let secretKey = '';
  let apiToken = '';
  try {
    secretKey = unsealSecretValue(generalSealedValue);
    apiToken = unsealSecretValue(branchSealedValue);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Gagal mendekripsi kredensial Accurate.',
    });
    return;
  }

  try {
    const dbMeta = await resolveAccurateDatabase(apiToken, secretKey);
    const validatedHost = isAllowedAccurateUrl(dbMeta.dbHost);
    if (!validatedHost) {
      res.status(400).json({ error: 'Host database Accurate tidak diizinkan.' });
      return;
    }

    const baseHost = validatedHost.origin;
    const itemUrl = `${baseHost}/accurate/api/item/list.do?fields=id,no,name,itemType,unitPrice,availableToSell,itemCategoryName,suspended&sp.pageSize=100`;
    const vendorUrl = `${baseHost}/accurate/api/vendor/list.do?fields=id,vendorNo,name,billCity,contactName,suspended&sp.pageSize=100`;

    const [itemResp, vendorResp] = await Promise.all([
      fetchAccurateJson(itemUrl, apiToken, secretKey, 'GET'),
      fetchAccurateJson(vendorUrl, apiToken, secretKey, 'GET').catch(() => ({
        status: 200,
        body: { s: true, d: [] as unknown[] },
      })),
    ]);

    if (itemResp.status < 200 || itemResp.status >= 300 || itemResp.body.s === false) {
      res.status(502).json({
        error: extractAccurateError(itemResp.body, itemResp.status),
        database: dbMeta,
      });
      return;
    }

    const rawItems = Array.isArray(itemResp.body.d) ? itemResp.body.d : [];
    const items = rawItems
      .filter((row): row is Record<string, unknown> => Boolean(row && typeof row === 'object'))
      .slice(0, 100)
      .map((row) => {
        const rawNo = String(row.no ?? row.id ?? '').trim();
        const safeSku = rawNo
          .toUpperCase()
          .replace(/[^A-Z0-9_.\-/]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 40);
        const name = String(row.name ?? rawNo ?? 'ITEM').trim().slice(0, 120);
        const rawCat = String(row.itemCategoryName ?? row.itemType ?? '').toUpperCase();
        const category = rawCat.includes('AKSESORIS') || rawCat.includes('ACC')
          ? 'AKSESORIS'
          : rawCat.includes('GADGET') || rawCat.includes('UNIT') || rawCat.includes('HP')
          ? 'GADGET'
          : rawCat.includes('SCRAP')
          ? 'SCRAP'
          : 'SPAREPART';
        const price = Math.max(0, Math.min(500000000, Number(row.unitPrice) || 0));
        const availableQty = Math.max(0, Math.min(100000, Math.round(Number(row.availableToSell) || 0)));
        const active = row.suspended === true ? false : true;
        return {
          accurateId: String(row.id ?? ''),
          sku: safeSku.length >= 2 ? safeSku : `ACC-${String(row.id ?? Date.now()).slice(0, 12)}`,
          name: name.length >= 2 ? name : `Item ${safeSku}`,
          category,
          price,
          availableQty,
          active,
        };
      });

    const rawVendors = Array.isArray(vendorResp.body.d) ? vendorResp.body.d : [];
    const suppliers = rawVendors
      .filter((row): row is Record<string, unknown> => Boolean(row && typeof row === 'object'))
      .slice(0, 60)
      .map((row) => {
        const rawCode = String(row.vendorNo ?? `V-${row.id ?? ''}`).trim().slice(0, 30);
        const rawCity = String(row.billCity ?? '').trim().slice(0, 60);
        return {
          accurateId: String(row.id ?? ''),
          code: rawCode.length >= 2 ? rawCode : `V-${String(row.id ?? '01').slice(0, 20)}`,
          name: String(row.name ?? '').trim().slice(0, 100),
          city: rawCity.length >= 2 ? rawCity : 'Indonesia',
          contactName: String(row.contactName ?? '').trim().slice(0, 80),
          active: row.suspended === true ? false : true,
        };
      })
      .filter((v) => v.name.length >= 2);

    res.json({
      ok: true,
      slotId,
      database: dbMeta,
      items,
      suppliers,
      syncedAtIso: new Date().toISOString(),
    });
  } catch (err) {
    res.status(502).json({
      error:
        err instanceof Error
          ? err.message.slice(0, 240)
          : 'Gagal menyinkronkan data dari Accurate Online.',
    });
  }
});

app.post('/api/accurate-config/sync-slot', async (req, res) => {
  if (!(await verifyBearerSession(req.headers.authorization))) {
    res.status(401).json({ error: 'Autentikasi diperlukan untuk sinkronisasi Accurate.' });
    return;
  }

  const { slotId, freshGeneralSecret, freshBranchToken } = req.body as {
    slotId?: unknown;
    freshGeneralSecret?: unknown;
    freshBranchToken?: unknown;
  };

  if (typeof slotId !== 'string' || !/^[a-zA-Z0-9_-]{2,40}$/.test(slotId)) {
    res.status(400).json({ error: 'Parameter slotId cabang tidak valid.' });
    return;
  }

  if (typeof freshGeneralSecret === 'string' && freshGeneralSecret.trim().length >= 4) {
    serverSealedVault.set('general-secret-key', sealSecretValue(freshGeneralSecret.trim()).sealedValue);
  }
  if (typeof freshBranchToken === 'string' && freshBranchToken.trim().length >= 4) {
    serverSealedVault.set(slotId, sealSecretValue(freshBranchToken.trim()).sealedValue);
  }

  const generalSealed = serverSealedVault.get('general-secret-key');
  const branchSealed = serverSealedVault.get(slotId);

  if (!generalSealed || !branchSealed) {
    res.status(412).json({
      code: 'VAULT_SLOT_MISSING',
      missingGeneral: !generalSealed,
      missingBranch: !branchSealed,
      error: !generalSealed
        ? 'General Secret Key belum terdaftar di sesi server ini. Tempel ulang General Secret Key lalu klik Simpan General Secret Key sekali lagi.'
        : 'Token API cabang ini belum terdaftar di sesi server ini. Tempel ulang Token API cabang ini lalu klik Simpan (atau langsung klik Sinkronisasi).',
    });
    return;
  }

  let secretKey = '';
  let apiToken = '';
  try {
    secretKey = unsealSecretValue(generalSealed);
    apiToken = unsealSecretValue(branchSealed);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Gagal mendekripsi kredensial Accurate.',
    });
    return;
  }

  try {
    const dbMeta = await resolveAccurateDatabase(apiToken, secretKey);
    const validatedHost = isAllowedAccurateUrl(dbMeta.dbHost);
    if (!validatedHost) {
      res.status(400).json({ error: 'Host database Accurate tidak diizinkan.' });
      return;
    }

    const baseHost = validatedHost.origin;
    const itemUrl = `${baseHost}/accurate/api/item/list.do?fields=id,no,name,itemType,unitPrice,availableToSell,itemCategoryName,suspended&sp.pageSize=100`;
    const vendorUrl = `${baseHost}/accurate/api/vendor/list.do?fields=id,vendorNo,name,billCity,contactName,suspended&sp.pageSize=100`;

    const [itemResp, vendorResp] = await Promise.all([
      fetchAccurateJson(itemUrl, apiToken, secretKey, 'GET'),
      fetchAccurateJson(vendorUrl, apiToken, secretKey, 'GET').catch(() => ({
        status: 200,
        body: { s: true, d: [] as unknown[] },
      })),
    ]);

    if (itemResp.status < 200 || itemResp.status >= 300 || itemResp.body.s === false) {
      res.status(502).json({
        error: extractAccurateError(itemResp.body, itemResp.status),
        database: dbMeta,
      });
      return;
    }

    const rawItems = Array.isArray(itemResp.body.d) ? itemResp.body.d : [];
    const items = rawItems
      .filter((row): row is Record<string, unknown> => Boolean(row && typeof row === 'object'))
      .slice(0, 100)
      .map((row) => {
        const rawNo = String(row.no ?? row.id ?? '').trim();
        const safeSku = rawNo
          .toUpperCase()
          .replace(/[^A-Z0-9_.\-/]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 40);
        const name = String(row.name ?? rawNo ?? 'ITEM').trim().slice(0, 120);
        const rawCat = String(row.itemCategoryName ?? row.itemType ?? '').toUpperCase();
        const category = rawCat.includes('AKSESORIS') || rawCat.includes('ACC')
          ? 'AKSESORIS'
          : rawCat.includes('GADGET') || rawCat.includes('UNIT') || rawCat.includes('HP')
          ? 'GADGET'
          : rawCat.includes('SCRAP')
          ? 'SCRAP'
          : 'SPAREPART';
        const price = Math.max(0, Math.min(500000000, Number(row.unitPrice) || 0));
        const availableQty = Math.max(0, Math.min(100000, Math.round(Number(row.availableToSell) || 0)));
        const active = row.suspended === true ? false : true;
        return {
          accurateId: String(row.id ?? ''),
          sku: safeSku.length >= 2 ? safeSku : `ACC-${String(row.id ?? Date.now()).slice(0, 12)}`,
          name: name.length >= 2 ? name : `Item ${safeSku}`,
          category,
          price,
          availableQty,
          active,
        };
      });

    const rawVendors = Array.isArray(vendorResp.body.d) ? vendorResp.body.d : [];
    const suppliers = rawVendors
      .filter((row): row is Record<string, unknown> => Boolean(row && typeof row === 'object'))
      .slice(0, 60)
      .map((row) => {
        const rawCode = String(row.vendorNo ?? `V-${row.id ?? ''}`).trim().slice(0, 30);
        const rawCity = String(row.billCity ?? '').trim().slice(0, 60);
        return {
          accurateId: String(row.id ?? ''),
          code: rawCode.length >= 2 ? rawCode : `V-${String(row.id ?? '01').slice(0, 20)}`,
          name: String(row.name ?? '').trim().slice(0, 100),
          city: rawCity.length >= 2 ? rawCity : 'Indonesia',
          contactName: String(row.contactName ?? '').trim().slice(0, 80),
          active: row.suspended === true ? false : true,
        };
      })
      .filter((v) => v.name.length >= 2);

    res.json({
      ok: true,
      slotId,
      database: dbMeta,
      items,
      suppliers,
      itemCount: items.length,
      supplierCount: suppliers.length,
      message: `Terhubung ke ${dbMeta.dbAlias} (${items.length} barang · ${suppliers.length} pemasok)`,
      syncedAtIso: new Date().toISOString(),
    });
  } catch (err) {
    res.status(502).json({
      error:
        err instanceof Error
          ? err.message.slice(0, 240)
          : 'Gagal menyinkronkan data dari Accurate Online.',
    });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const legacyDir = path.join(__dirname, 'static', 'lama');
    app.get(['/lama', '/lama/'], (_req, res) => {
      res.sendFile(path.join(legacyDir, 'index.html'));
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const outDir = path.join(__dirname, 'public');
    app.use(express.static(outDir));
    app.get(['/lama', '/lama/'], (_req, res) => {
      res.sendFile(path.join(outDir, 'lama', 'index.html'));
    });
    app.get('*', (_req, res) => {
      res.sendFile(path.join(outDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MFlash Ops Hub running at http://0.0.0.0:${PORT}`);
  });
}

startServer();
