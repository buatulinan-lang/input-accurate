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

app.post('/api/accurate-config/seal', (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Autentikasi diperlukan untuk mengenkripsi kredensial.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) {
    res.status(401).json({ error: 'Token sesi tidak valid.' });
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

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MFlash Ops Hub running at http://0.0.0.0:${PORT}`);
  });
}

startServer();
