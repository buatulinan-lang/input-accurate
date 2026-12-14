import { BRANCHES, distanceBetweenBranches } from './constants';
import type { BranchName, InventoryItem } from './types';

const SYNONYM_MAP: Record<string, string[]> = {
  ip: ['iphone'],
  ip11: ['iphone', '11'],
  ip12: ['iphone', '12'],
  ip13: ['iphone', '13'],
  ip14: ['iphone', '14'],
  ip15: ['iphone', '15'],
  ip16: ['iphone', '16'],
  batre: ['baterai', 'battery'],
  batrai: ['baterai', 'battery'],
  batt: ['baterai', 'battery'],
  layar: ['lcd', 'oled', 'amoled'],
  screen: ['lcd', 'oled', 'amoled'],
  cas: ['konektor', 'charge', 'charging', 'flex'],
  charger: ['konektor', 'kabel', 'cas'],
  tg: ['tempered', 'glass'],
  kbd: ['keyboard'],
  hp: ['handphone', 'iphone', 'samsung', 'oppo'],
  ori: ['original'],
  flex: ['flexible'],
};

function normalizeTokens(input: string): string[] {
  const base = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2);

  const expanded = new Set<string>();
  for (const token of base) {
    expanded.add(token);
    const syns = SYNONYM_MAP[token];
    if (syns) {
      syns.forEach((s) => expanded.add(s));
    }
    // Split shorthand like "ip14" or "a54"
    const ipMatch = token.match(/^ip(\d{2})$/);
    if (ipMatch) {
      expanded.add('iphone');
      expanded.add(ipMatch[1]);
    }
  }
  return Array.from(expanded);
}

function scoreItemMatch(query: string, item: InventoryItem): { score: number; reason: string } {
  const cleanQuery = query.trim().toLowerCase();
  const haystack = `${item.sku} ${item.name} ${item.brand} ${item.unitCompat}`.toLowerCase();

  if (haystack.includes(cleanQuery)) {
    return { score: 1.0, reason: 'Cocok langsung dengan nama/SKU katalog' };
  }

  const queryTokens = normalizeTokens(cleanQuery);
  if (queryTokens.length === 0) return { score: 0, reason: '' };

  const hayTokens = new Set(normalizeTokens(haystack));
  let hits = 0;
  for (const t of queryTokens) {
    if (hayTokens.has(t) || haystack.includes(t)) {
      hits += 1;
    }
  }

  const ratio = hits / queryTokens.length;
  if (ratio >= 0.5 && hits >= 2) {
    return { score: ratio, reason: `Cocok ${hits} kata kunci/sinonim katalog` };
  }
  if (queryTokens.length === 1 && hits === 1) {
    return { score: 0.7, reason: 'Cocok kata kunci utama katalog' };
  }
  return { score: 0, reason: '' };
}

export interface SmartBranchOption {
  itemId: string;
  sku: string;
  itemName: string;
  branch: string;
  availableStock: number;
  distanceKm: number;
  unitPrice: number;
  supplierName: string;
  matchNote: string;
}

export interface SmartStockSearchResult {
  recommendation: 'TRANSFER_BRANCH' | 'PO_SUPPLIER';
  summary: string;
  matchedItemId: string;
  matchedSku: string;
  matchedName: string;
  recommendedBranch: string;
  branchOptions: SmartBranchOption[];
}

export function runSmartLocalStockSearch(
  query: string,
  targetBranch: BranchName,
  inventory: InventoryItem[]
): SmartStockSearchResult {
  const scored = inventory
    .filter((i) => i.active)
    .map((item) => ({ item, ...scoreItemMatch(query, item) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);

  const options: SmartBranchOption[] = [];
  for (const { item, reason } of scored.slice(0, 8)) {
    const branchKeys = Array.from(
      new Set([...BRANCHES, ...Object.keys(item.stockByBranch || {})])
    );
    for (const br of branchKeys) {
      if (br === targetBranch) continue;
      const avail = Number(item.stockByBranch?.[br] ?? 0);
      if (avail > 0) {
        const dist = BRANCHES.includes(br as BranchName)
          ? distanceBetweenBranches(targetBranch, br as BranchName)
          : 50;
        options.push({
          itemId: item.id,
          sku: item.sku,
          itemName: item.name,
          branch: br,
          availableStock: avail,
          distanceKm: dist,
          unitPrice: item.price,
          supplierName: item.supplierName,
          matchNote: reason,
        });
      }
    }
  }

  options.sort((a, b) => a.distanceKm - b.distanceKm || b.availableStock - a.availableStock);
  const topItem = scored[0]?.item;

  if (options.length > 0) {
    const nearest = options[0];
    return {
      recommendation: 'TRANSFER_BRANCH',
      summary: `Ditemukan stok tersedia di ${options.length} opsi cabang lain. Cabang terdekat adalah ${nearest.branch} (${nearest.distanceKm} km, stok ${nearest.availableStock} unit).`,
      matchedItemId: nearest.itemId,
      matchedSku: nearest.sku,
      matchedName: nearest.itemName,
      recommendedBranch: nearest.branch,
      branchOptions: options,
    };
  }

  return {
    recommendation: 'PO_SUPPLIER',
    summary: `Tidak ditemukan stok tersedia di cabang manapun untuk "${query.trim()}". Otomatis diarahkan ke Pesanan Pembelian (PO) ke pemasok.`,
    matchedItemId: topItem?.id || '',
    matchedSku: topItem?.sku || '',
    matchedName: topItem?.name || query.trim().toUpperCase(),
    recommendedBranch: '',
    branchOptions: [],
  };
}

export interface SmartDuplicateResult {
  hasSimilar: boolean;
  advice: string;
  similarItems: Array<{
    id: string;
    sku: string;
    name: string;
    similarityReason: string;
    branchesWithStock: string[];
  }>;
}

export function runSmartLocalDuplicateCheck(
  proposedName: string,
  inventory: InventoryItem[],
  excludeItemId?: string
): SmartDuplicateResult {
  const scored = inventory
    .filter((i) => i.id !== excludeItemId)
    .map((item) => ({ item, ...scoreItemMatch(proposedName, item) }))
    .filter((x) => x.score >= 0.5)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6);

  if (scored.length > 0) {
    return {
      hasSimilar: true,
      advice: `Ditemukan ${scored.length} barang yang mirip atau sama di katalog lintas cabang. Periksa daftar di bawah sebelum membuat SKU baru agar tidak terjadi duplikasi.`,
      similarItems: scored.map(({ item, reason }) => ({
        id: item.id,
        sku: item.sku,
        name: item.name,
        similarityReason: reason,
        branchesWithStock: Object.entries(item.stockByBranch || {})
          .filter(([, qty]) => Number(qty) > 0)
          .map(([br, qty]) => `${br} (${qty})`),
      })),
    };
  }

  return {
    hasSimilar: false,
    advice: `Tidak ditemukan barang duplikat untuk "${proposedName.trim()}" di katalog lintas cabang. Aman untuk diajukan ke Store Leader.`,
    similarItems: [],
  };
}
