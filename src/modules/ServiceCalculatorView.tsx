import React, { useEffect, useMemo, useState } from 'react';
import { PRODUK_BUNDLING, cocokProduk, hargaBaris, tierUntuk, type ProdukBundling } from '../bundling';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Link2,
  Plus,
  Search,
  Trash2,
  EyeOff,
  Eye,
  UserCheck,
  X,
} from 'lucide-react';
import {
  ACCESSORIES_OPTIONS,
  BRANCHES,
  calcQcFee,
  DAMAGE_PRESETS,
  formatRp,
  makeDocId,
  SERVICE_CATEGORIES,
  WORK_STATUSES,
} from '../constants';
import { formatDbError, patchRecord, upsertRecord } from '../dbClient';
import { JASA_STANDAR, QC_STANDAR, cariJasaDiCabang, useJasaCabang, useKodeAccurate } from '../kodeAccurate';
import {
  callInaccApi,
  isInaccApiConfigured,
  searchAccurateCustomers,
  type AccurateCustomer,
  type InaccSubmitPPResult,
} from '../inaccApi';
import type {
  BranchName,
  InventoryItem,
  ServiceOrder,
  StaffDirectoryEntry,
  UserProfile,
  WorkStatus,
} from '../types';

interface Props {
  user: UserProfile;
  inventory: InventoryItem[];
  serviceOrders: ServiceOrder[];
  staffProfiles: StaffDirectoryEntry[];
}

function defaultDueDate(): string {
  const d = new Date();
  d.setDate(d.getDate() + 2);
  return d.toISOString().slice(0, 10);
}

// Stok & kode barang di cabang: kunci hasil sinkron = nama database Accurate
// (mis. "017 MFlash Pejaten (AR) 260710"), jadi dicocokkan per kata. Karawang = database Telukjambe.
function kunciCabang(peta: Record<string, unknown>, cabang: string): string | undefined {
  if (cabang in peta) return cabang;
  const cari = (cabang.toLowerCase() === 'karawang' ? 'telukjambe' : cabang).toLowerCase();
  for (const k of Object.keys(peta)) {
    const kunci = k.toLowerCase();
    if (cari !== 'data lama' && /data lama/.test(kunci)) continue;
    const cocok = cari.includes(' ') ? kunci.includes(cari) : kunci.split(/[^a-z0-9]+/).includes(cari);
    if (cocok) return k;
  }
  return undefined;
}
function stokDi(item: InventoryItem | undefined, cabang: string): number {
  if (!item) return 0;
  const peta = item.stockByBranch || {};
  const k = kunciCabang(peta, cabang);
  return k ? Math.max(0, Number(peta[k]) || 0) : 0;
}
// Kode barang milik database Accurate cabang ini (kode tiap database berbeda)
function kodeDi(item: InventoryItem, cabang: string): string {
  const peta = item.skuByBranch || {};
  const k = kunciCabang(peta, cabang);
  return (k && peta[k]) || item.sku;
}
// Cari barang dari kode/barcode: utamakan kode milik cabang ini
function cariItemKode(inventory: InventoryItem[], kode: string, cabang: string): InventoryItem | undefined {
  const c = kode.trim().toUpperCase();
  if (!c) return undefined;
  return (
    inventory.find((i) => kodeDi(i, cabang).toUpperCase() === c) ||
    inventory.find((i) => i.sku.toUpperCase() === c || Object.values(i.skuByBranch || {}).some((v) => v.toUpperCase() === c))
  );
}

const SELISIH_PENGGANTI = 10000; // aksesoris pengganti bundling: selisih harga maksimal Rp 10rb
// Kategori hasil sinkron belum andal (aksesoris LUNA banyak tercatat SPAREPART), jadi aksesoris juga dikenali dari nama
const RE_AKSESORIS = /\b(LUNA|UMAIR|ALPHASCENT|PARFUM|KABEL|CABLE|ADAPTER|ADAPTOR|CHARGER|EARPHONE|HEADSET|HEADPHONE|TWS|POWERBANK|POWER ?BANK|HYDROGEL|TEMPERED|CASE|CASING HP|HOLDER|SPEAKER|MOUSE|MOUSEPAD|OTG|CONVERTER)\b/i;
const RE_BUKAN_AKSESORIS = /\b(LCD|BAT(T|RE|ERAI|ERY)?|FL[A-Z]*|FLEX\w*|IC|MESIN|KONEKTOR|CONNECTOR|KAMERA|CAMERA|BACKDOOR|BACK ?GLASS|SSD|RAM|KEYBOARD)\b/i;
const isAksesoris = (x: InventoryItem) =>
  x.category === 'AKSESORIS' || (RE_AKSESORIS.test(x.name) && !RE_BUKAN_AKSESORIS.test(x.name));

export const ServiceCalculatorView: React.FC<Props> = ({
  user,
  inventory,
  serviceOrders,
  staffProfiles,
}) => {
  const [tab, setTab] = useState<'NEW_PP' | 'CONTINUE_PP'>('NEW_PP');
  const [submitMode, setSubmitMode] = useState<'OPEN_PP' | 'PENDING_SL'>('PENDING_SL');

  // Form fields for new PP or continuing open PP
  const [selectedPpId, setSelectedPpId] = useState('');
  const [branch, setBranch] = useState<BranchName>(user.branch);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [unitBrand, setUnitBrand] = useState('Apple');
  const [unitModel, setUnitModel] = useState('');
  const [category, setCategory] = useState<string>('SERVICE HP');
  const [damageType, setDamageType] = useState<string>('LCD');
  const [technicianName, setTechnicianName] = useState(
    staffProfiles.find((s) => s.role === 'TEKNISI')?.displayName || 'Andi Saputra'
  );
  const [workStatus, setWorkStatus] = useState<WorkStatus>('Belum dikerjakan');
  const [dueDate, setDueDate] = useState(defaultDueDate());
  const [dpAmount, setDpAmount] = useState('0');
  const [accessories, setAccessories] = useState<string[]>(['Unit saja']);
  const [scannedSkus, setScannedSkus] = useState<string[]>([]);
  const [pilihBundling, setPilihBundling] = useState<ProdukBundling[]>([]);
  // Harga jasa boleh diketik manual, tapi tidak boleh di bawah harga kalkulator ('' = pakai harga kalkulator)
  const [jasaManual, setJasaManual] = useState('');
  // Pengganti barang bundling yang stoknya kosong: kunci `${slot}-${produk}` -> SKU aksesoris pengganti
  const [pengganti, setPengganti] = useState<Record<string, string>>({});
  const [scanInput, setScanInput] = useState('');
  const [cariSemua, setCariSemua] = useState(false);
  const [notes, setNotes] = useState('');
  // Faktur: diskon per nota (Rp / %), PPN (harga sudah termasuk PPN), item yang di-hide dari cetakan faktur
  const [diskonMode, setDiskonMode] = useState<'rp' | 'persen'>('rp');
  const [diskonNilai, setDiskonNilai] = useState('');
  const [ppn, setPpn] = useState(false);
  const [sembunyi, setSembunyi] = useState<string[]>([]);
  const toggleSembunyi = (k: string) => setSembunyi((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]));

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ ok?: boolean; text: string } | null>(null);

  // Accurate Online live customer search & sync via inacc-api
  const accurateAvailable = isInaccApiConfigured();
  const kodeAcc = useKodeAccurate();
  // kode jasa tiap database Accurate berbeda → daftar jasa dibaca dari database cabang yang dipilih
  const jasaCabang = useJasaCabang(branch);
  const jasaAcc = cariJasaDiCabang(kodeAcc.jasa[damageType], jasaCabang.daftar, JASA_STANDAR[damageType]);
  const qcAcc = cariJasaDiCabang(kodeAcc.qc, jasaCabang.daftar, QC_STANDAR);
  const [accurateQuery, setAccurateQuery] = useState('');
  const [accurateSearching, setAccurateSearching] = useState(false);
  const [accurateResults, setAccurateResults] = useState<AccurateCustomer[]>([]);
  const [accurateSearchErr, setAccurateSearchErr] = useState<string | null>(null);
  const [selectedAccurateCustomer, setSelectedAccurateCustomer] =
    useState<AccurateCustomer | null>(null);
  const [sendToAccurate, setSendToAccurate] = useState(true);

  useEffect(() => {
    if (!accurateAvailable || tab !== 'NEW_PP' || selectedAccurateCustomer) {
      setAccurateResults([]);
      setAccurateSearchErr(null);
      return;
    }
    const q = accurateQuery.trim();
    if (q.length < 2) {
      setAccurateResults([]);
      setAccurateSearchErr(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setAccurateSearching(true);
      setAccurateSearchErr(null);
      try {
        const list = await searchAccurateCustomers(q, branch);
        if (!cancelled) setAccurateResults(list);
      } catch (err) {
        if (!cancelled) {
          setAccurateResults([]);
          setAccurateSearchErr(
            err instanceof Error ? err.message : 'Gagal mencari pelanggan di Accurate.'
          );
        }
      } finally {
        if (!cancelled) setAccurateSearching(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [accurateAvailable, tab, accurateQuery, selectedAccurateCustomer, branch]);

  const openPps = useMemo(
    () => serviceOrders.filter((s) => s.status === 'OPEN_PP' || s.status === 'REJECTED'),
    [serviceOrders]
  );

  const technicians = useMemo(() => {
    const names = staffProfiles.filter((s) => s.role === 'TEKNISI' && s.active).map((s) => s.displayName);
    return names.length > 0 ? names : ['Andi Saputra', 'Bayu Wijaya', 'Dedi Kurniawan'];
  }, [staffProfiles]);

  const activePreset = DAMAGE_PRESETS.find((d) => d.label === damageType) || DAMAGE_PRESETS[0];

  // Kata kunci nama barang per jenis kerusakan (nama barang di Accurate, mis. "LCD IPH 13", "BATRE ...", "FLCRG ...")
  const KATA_KERUSAKAN: Record<string, RegExp> = {
    'LCD': /\bLCD\b/i,
    'Baterai': /\bBAT(T)?(RE|ERAI|ERY)?\b/i,
    'Konektor cas': /FLCRG|KONEKTOR|CONNECTOR|\bCON\b/i,
    'Kamera': /KAMERA|CAMERA|\bCAM\b/i,
    'Tombol / Flexible': /\bFL[A-Z]*\b|FLEX/i,
    'Flexible Z Series': /\bFL[A-Z]*\b|FLEX/i,
    'Back glass': /BACK ?GLASS|BACKDOOR|\bBG\b/i,
    'Keyboard Laptop': /KEYB|KEYBOARD|\bKBD\b/i,
    'SSD / RAM Upgrade': /\bSSD\b|\bRAM\b|NVME/i,
  };
  const hasilCari = useMemo(() => {
    const q = scanInput.trim().toLowerCase();
    if (q.length < 2) return [];
    // "iphone" di Accurate sering disingkat "IPH"
    const kata = q.split(/\s+/).filter(Boolean).map((k) => (k === 'iphone' ? 'iph' : k));
    const pola = KATA_KERUSAKAN[activePreset.label];
    return inventory
      .filter((i) => i.active !== false)
      .filter((i) => {
        const nama = `${i.name} ${kodeDi(i, branch)}`.toLowerCase();
        if (!kata.every((k) => nama.includes(k) || (k === 'iph' && nama.includes('iphone')))) return false;
        return cariSemua || !pola || pola.test(i.name);
      })
      .sort((a, b) => stokDi(b, branch) - stokDi(a, branch) || a.name.localeCompare(b.name))
      .slice(0, 30);
  }, [scanInput, inventory, activePreset, cariSemua, branch]);


  // Benefit tambahan = aksesoris kecil yang harganya jadi pengurang JASA QC
  const isBenefitItem = (item: InventoryItem) =>
    item.category === 'AKSESORIS' &&
    ((category === 'SERVICE HP' && item.price < 5000) || (category === 'SERVICE LAPTOP' && item.price < 10000));

  const calc = useMemo(() => {
    const jasaMinimal = activePreset.fee;
    const serviceFee = jasaManual.trim() === '' ? jasaMinimal : Math.max(0, Math.round(Number(jasaManual) || 0));
    const jasaKurang = serviceFee < jasaMinimal;
    const rawQc = calcQcFee({ ...activePreset, fee: serviceFee });
    let partsTotal = 0;
    let bundlingTotal = 0;
    let benefitDiscount = 0;
    let hasSparepart = false;
    let hasBundling = false;

    for (const sku of scannedSkus) {
      const item = cariItemKode(inventory, sku, branch);
      if (!item) continue;
      if (item.category === 'SPAREPART') {
        partsTotal += item.price;
        hasSparepart = true;
      } else if (item.category === 'AKSESORIS') {
        if (isBenefitItem(item)) {
          benefitDiscount += item.price;
        } else {
          bundlingTotal += item.price;
          hasBundling = true;
        }
      }
    }

    const qcFee = Math.max(0, rawQc - benefitDiscount);
    // Bundling SOP: paket & up harga ditentukan dari nilai nota sebelum bundling
    const nilaiSebelumBundling = serviceFee + qcFee + partsTotal + bundlingTotal + benefitDiscount;
    const tier = tierUntuk(nilaiSebelumBundling);
    const produkBundling: ProdukBundling[] = tier
      ? tier.slot.map((opsi, i) => (pilihBundling[i] && opsi.includes(pilihBundling[i]) ? pilihBundling[i] : opsi[0]))
      : [];
    const hargaBundling = tier ? hargaBaris(tier, produkBundling) : [];
    const upBundling = tier?.up ?? 0;
    if (tier) hasBundling = true;
    bundlingTotal += upBundling;
    const totalAmount = nilaiSebelumBundling + upBundling;
    return {
      nilaiSebelumBundling,
      tier,
      produkBundling,
      hargaBundling,
      upBundling,
      serviceFee,
      jasaMinimal,
      jasaKurang,
      rawQc,
      qcFee,
      partsTotal,
      bundlingTotal,
      benefitDiscount,
      totalAmount,
      hasSparepart,
      hasBundling,
    };
  }, [activePreset, scannedSkus, inventory, category, pilihBundling, jasaManual, branch]);

  // Nilai faktur setelah diskon per nota
  const nota = useMemo(() => {
    const n = Math.max(0, Math.round(Number(diskonNilai) || 0));
    const persen = diskonMode === 'persen' ? Math.min(100, n) : 0;
    const rp = diskonMode === 'rp' ? Math.min(n, calc.totalAmount) : 0;
    const diskonRp = persen > 0 ? Math.round((calc.totalAmount * persen) / 100) : rp;
    return { persen, rp, diskonRp, totalBersih: Math.max(0, calc.totalAmount - diskonRp), qcDiskon: Math.max(0, calc.rawQc - calc.qcFee) };
  }, [diskonNilai, diskonMode, calc.totalAmount, calc.rawQc, calc.qcFee]);

  // Bundling: cek stok barang utama; kalau kosong boleh diganti aksesoris lain yang harganya selisih ≤ Rp 10rb
  const infoBundling = useMemo(
    () =>
      calc.produkBundling.map((p, i) => {
        // barang dicari dari nama di stok cabang ini (kode tiap database Accurate berbeda); ambil yang stoknya terbanyak
        const cocok = inventory
          .filter((x) => x.active !== false && cocokProduk(p, x.name))
          .sort((a, b) => stokDi(b, branch) - stokDi(a, branch));
        const item = cocok[0] && stokDi(cocok[0], branch) > 0 ? cocok[0] : undefined;
        const kode = item ? kodeDi(item, branch) : '';
        // slot yang memakai produk sama (mis. 2 pcs EJ-4V) butuh stok sebanyak itu
        const ke = calc.produkBundling.slice(0, i + 1).filter((x) => x === p).length;
        const stok = item && stokDi(item, branch) >= ke ? stokDi(item, branch) : 0;
        const contohHarga = cocok.find((x) => x.price > 0)?.price;
        const refHarga = item && item.price > 0 ? item.price : contohHarga ?? calc.hargaBundling[i];
        const kunci = `${i}-${p}`;
        const kandidat = stok > 0
          ? []
          : inventory
              .filter(
                (x) =>
                  x.active !== false &&
                  x.id !== item?.id &&
                  isAksesoris(x) &&
                  x.price > 0 &&
                  Math.abs(x.price - refHarga) <= SELISIH_PENGGANTI &&
                  stokDi(x, branch) > 0
              )
              .sort((a, b) => Math.abs(a.price - refHarga) - Math.abs(b.price - refHarga) || a.name.localeCompare(b.name))
              .slice(0, 40);
        const ganti = stok > 0 ? undefined : kandidat.find((x) => x.id === pengganti[kunci]);
        return { produk: p, kunci, kode, item, stok, refHarga, kandidat, ganti };
      }),
    [calc.produkBundling, calc.hargaBundling, inventory, branch, pengganti]
  );

  const sopChecks = useMemo(() => {
    const cleanHp = customerPhone.replace(/\D/g, '');
    const needFakturChecks = tab === 'CONTINUE_PP' || submitMode === 'PENDING_SL';
    const checks: Array<[boolean, string]> = [
      [customerName.trim().length >= 2, 'Nama customer terisi'],
      [/^08\d{8,12}$/.test(cleanHp), 'No. HP valid (08…, 10–14 digit)'],
      [unitModel.trim().length >= 2, 'Merk & tipe unit lengkap'],
      [Boolean(technicianName), 'Teknisi penanggung jawab dipilih'],
      [Boolean(dueDate), 'Due date pengerjaan terisi'],
      [accessories.length > 0, 'Kelengkapan unit dipilih'],
      [notes.trim().length > 0, 'Keterangan / keluhan customer terisi'],
      [!calc.jasaKurang, `Harga jasa minimal ${formatRp(calc.jasaMinimal)} (sesuai kalkulator)`],
    ];
    const kirimAcc =
      accurateAvailable && sendToAccurate &&
      (tab === 'NEW_PP' || Boolean(serviceOrders.find((o) => o.id === selectedPpId)?.accurateSynced));
    if (kirimAcc) {
      if (tab === 'NEW_PP') checks.push([Boolean(selectedAccurateCustomer), 'Customer dipilih dari daftar pelanggan Accurate']);
      const ketJasa = (ketemu: { name: string } | undefined, apa: string) =>
        ketemu
          ? `${apa}: ${ketemu.name} (Accurate ${branch})`
          : jasaCabang.memuat
          ? `${apa}: memuat daftar jasa Accurate cabang ${branch}…`
          : jasaCabang.galat
          ? `${apa}: daftar jasa Accurate ${branch} gagal dibaca (${jasaCabang.galat})`
          : `${apa} tidak ditemukan di Accurate cabang ${branch}`;
      if (calc.serviceFee > 0) checks.push([Boolean(jasaAcc), ketJasa(jasaAcc, `Jasa ${activePreset.label}`)]);
      if (calc.rawQc > 0) checks.push([Boolean(qcAcc), ketJasa(qcAcc, 'JASA QC')]);
      if (calc.tier) checks.push([infoBundling.every((b) => b.stok > 0 || b.ganti), 'Stok barang bundling ada (atau sudah dipilih pengganti)']);
    }
    if (needFakturChecks) {
      if (activePreset.requiresPart) {
        checks.push([calc.hasSparepart, `Sparepart untuk ${activePreset.label} sudah dimasukkan`]);
      }
      if (calc.totalAmount > 50000) {
        checks.push([calc.hasBundling, 'Bundling aksesoris SOP (nota > Rp 50.000)']);
      }
      checks.push([
        (Number(dpAmount) || 0) <= nota.totalBersih,
        'DP tidak melebihi total nota',
      ]);
    }
    return checks;
  }, [
    customerName,
    customerPhone,
    notes,
    unitModel,
    technicianName,
    dueDate,
    accessories,
    tab,
    submitMode,
    activePreset,
    calc,
    dpAmount,
    nota.totalBersih,
    accurateAvailable,
    sendToAccurate,
    selectedAccurateCustomer,
    kodeAcc,
    infoBundling,
    jasaAcc,
    qcAcc,
    branch,
    jasaCabang.memuat,
    jasaCabang.galat,
    serviceOrders,
    selectedPpId,
  ]);

  const allSopPass = sopChecks.every((c) => c[0]);

  function addSku(skuVal: string) {
    const clean = skuVal.trim().toUpperCase();
    if (!clean) return;
    const found = cariItemKode(inventory, clean, branch);
    if (!found) {
      setFeedback({ text: `Kode ${clean} tidak ditemukan di katalog inventory.` });
      return;
    }
    if (scannedSkus.includes(clean)) {
      setFeedback({ text: `${found.name} sudah masuk daftar.` });
      return;
    }
    setScannedSkus((prev) => [...prev, clean]);
    setScanInput('');
    setFeedback(null);
  }

  function loadOpenPp(order: ServiceOrder) {
    setSelectedPpId(order.id);
    setBranch(order.branch);
    setCustomerName(order.customerName);
    setCustomerPhone(order.customerPhone);
    setUnitBrand(order.unitBrand);
    setUnitModel(order.unitModel);
    setCategory(order.category);
    setDamageType(order.damageType);
    setJasaManual(order.serviceFee ? String(order.serviceFee) : '');
    setTechnicianName(order.technicianName);
    setWorkStatus(order.workStatus);
    setDueDate(order.dueDate);
    setDpAmount(String(order.dpAmount));
    setAccessories(order.accessories.length > 0 ? order.accessories : ['Unit saja']);
    setScannedSkus(order.scannedSkus || []);
    setNotes(order.notes || '');
    const o = order as ServiceOrder & { fakturSembunyi?: string[]; diskonNota?: { rp?: number; persen?: number }; ppn?: boolean };
    setSembunyi(o.fakturSembunyi ?? []);
    setDiskonMode(o.diskonNota?.persen ? 'persen' : 'rp');
    setDiskonNilai(o.diskonNota?.persen ? String(o.diskonNota.persen) : o.diskonNota?.rp ? String(o.diskonNota.rp) : '');
    setPpn(o.ppn === true);
    setFeedback(null);
  }

  // Baris barang untuk Accurate: kode jasa & QC dari pengaturan "Kode Jasa Accurate" (bukan kode karangan),
  // sparepart/aksesoris memakai kode barang Accurate hasil scan.
  // Baris barang untuk Accurate. items = baris Pengiriman Pesanan (semua barang, stok terpotong);
  // itemsFaktur = baris Faktur: JASA QC penuh dengan benefit sebagai diskon baris, item yang di-hide tidak tercetak
  // dan harganya dipindah ke baris jasa (total nota tetap).
  type Baris = { kode: string; nama: string; harga: number; diskon?: number; key?: string };
  function buildBarisAccurate(): { items: Baris[]; itemsFaktur: Baris[] } {
    const pp: Baris[] = [];
    const fk: Baris[] = [];
    let pindah = 0;
    if (calc.serviceFee > 0) {
      if (!jasaAcc) throw new Error(`Jasa untuk "${activePreset.label}" tidak ditemukan di Accurate cabang ${branch} (menu Secret Key & Token → Kode Jasa Accurate).`);
      pp.push({ kode: jasaAcc.no, nama: jasaAcc.name, harga: calc.serviceFee });
      fk.push({ kode: jasaAcc.no, nama: jasaAcc.name, harga: calc.serviceFee, key: 'jasa' });
    }
    if (calc.rawQc > 0) {
      if (!qcAcc) throw new Error(`JASA QC MFLASH CARE tidak ditemukan di Accurate cabang ${branch}.`);
      if (calc.qcFee > 0) pp.push({ kode: qcAcc.no, nama: qcAcc.name, harga: calc.qcFee });
      fk.push({ kode: qcAcc.no, nama: qcAcc.name, harga: calc.rawQc, ...(nota.qcDiskon > 0 ? { diskon: nota.qcDiskon } : {}) });
    }
    // benefit tambahan tepat di bawah JASA QC, lalu sparepart & aksesoris lain
    const urut = scannedSkus
      .map((sku) => ({ sku, item: cariItemKode(inventory, sku, branch) }))
      .filter((x): x is { sku: string; item: InventoryItem } => Boolean(x.item))
      .sort((x, y) => Number(isBenefitItem(y.item)) - Number(isBenefitItem(x.item)));
    for (const { sku, item } of urut) {
      const baris = { kode: kodeDi(item, branch), nama: item.name, harga: item.price };
      pp.push(baris);
      if (sembunyi.includes(sku)) pindah += baris.harga;
      else fk.push(baris);
    }
    calc.produkBundling.forEach((p, i) => {
      // kode = barang di database cabang ini; stok kosong → aksesoris pengganti (harga di nota tetap harga bundling)
      const b = infoBundling[i];
      const pakai = b?.stok > 0 ? b.item : b?.ganti;
      if (!pakai) throw new Error(`Stok "${PRODUK_BUNDLING[p].nama}" di cabang ${branch} kosong — pilih aksesoris pengganti dulu.`);
      const baris = { kode: kodeDi(pakai, branch), nama: pakai.name, harga: calc.hargaBundling[i] };
      pp.push(baris);
      if (sembunyi.includes(`b-${i}`)) pindah += baris.harga;
      else fk.push(baris);
    });
    if (pindah > 0) {
      const jasa = fk.find((x) => x.key === 'jasa');
      if (!jasa) throw new Error('Item yang di-hide butuh baris jasa untuk menampung harganya.');
      jasa.harga += pindah;
    }
    return { items: pp, itemsFaktur: fk.map(({ key: _k, ...r }) => r) };
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!allSopPass) return;
    setSaving(true);
    setFeedback(null);

    try {
      if (tab === 'CONTINUE_PP' && selectedPpId) {
        const currentOrder = serviceOrders.find((o) => o.id === selectedPpId);
        let syncedFpNo = '';
        let accurateNotice = '';

        if (accurateAvailable && sendToAccurate && currentOrder?.accurateSynced) {
          try {
            if (!currentOrder.accurateDocId || !currentOrder.accuratePayload) {
              throw new Error('PP ini dibuat sebelum sambungan Accurate lengkap; buat Faktur langsung di Accurate');
            }
            const accRes = await callInaccApi<InaccSubmitPPResult>('faktur_dari_pp', {
              ...currentOrder.accuratePayload,
              ppId: currentOrder.accurateDocId,
              status: workStatus,
              kerusakan: damageType,
              ...buildBarisAccurate(),
              diskonNota: { rp: nota.rp, persen: nota.persen },
              ppn,
              total: nota.totalBersih,
            });
            syncedFpNo = accRes.faktur?.no || accRes.no || '';
            if (syncedFpNo) {
              accurateNotice = ` Terkirim ke Accurate (${syncedFpNo}).`;
            } else if (accRes.menunggu || accRes.faktur?.menunggu) {
              accurateNotice = ' Pengajuan faktur dikirim ke antrean persetujuan Accurate.';
            }
          } catch (accErr) {
            accurateNotice = ` (Catatan Accurate: ${
              accErr instanceof Error ? accErr.message : 'gagal kirim langsung'
            } — tetap disimpan di Supabase).`;
          }
        }

        await patchRecord('serviceOrders', selectedPpId, {
          damageType,
          workStatus,
          dueDate,
          serviceFee: calc.serviceFee,
          qcFee: calc.qcFee,
          partsTotal: calc.partsTotal,
          bundlingTotal: calc.bundlingTotal,
          benefitDiscount: calc.benefitDiscount,
          totalAmount: calc.totalAmount,
          scannedSkus,
          fakturSembunyi: sembunyi,
          diskonNota: { rp: nota.rp, persen: nota.persen },
          ppn,
          notes: notes.trim().slice(0, 400),
          ...(syncedFpNo ? { fpNumber: syncedFpNo, status: 'INVOICED' } : { status: 'PENDING_SL' }),
        });
        setFeedback({
          ok: true,
          text: syncedFpNo
            ? `Pengiriman Pesanan berhasil dilanjutkan menjadi Faktur Penjualan ${syncedFpNo} di Accurate dan tersimpan di Supabase.`
            : `Pengiriman Pesanan berhasil dilanjutkan dan diajukan ke approval Store Leader untuk menjadi Faktur Penjualan.${accurateNotice}`,
        });
        setSelectedPpId('');
      } else {
        const id = makeDocId('svc');
        const cleanHp = customerPhone.replace(/\D/g, '').slice(0, 20);
        const cleanName = customerName.trim().slice(0, 80);
        const cleanBrand = unitBrand.trim().slice(0, 40);
        const cleanModel = unitModel.trim().slice(0, 80);
        const cleanDp = Math.max(0, Number(dpAmount) || 0);
        const cleanNotes = notes.trim().slice(0, 400);

        let ppNumber = `PP-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;
        let fpNumber = '';
        let finalStatus: ServiceOrder['status'] = submitMode;
        let accurateSynced = false;
        let accurateNotice = '';
        let accurateDocId = '';
        let savedPayload: Record<string, unknown> | undefined;

        if (accurateAvailable && sendToAccurate && selectedAccurateCustomer) {
          const aksi = submitMode === 'PENDING_SL' ? 'buat_pp_faktur' : 'buat_pp';
          const accuratePayload = {
            cabang: branch, // database Accurate tujuan
            pelanggan: {
              no: selectedAccurateCustomer.no,
              nama: selectedAccurateCustomer.nama,
            },
            nama: cleanName,
            hp: cleanHp,
            admin: user.displayName,
            merk: cleanBrand,
            unit: cleanModel,
            kerusakan: damageType,
            teknisi: technicianName,
            status: workStatus,
            kategori: category,
            pin: '',
            tanpaPin: true,
            dp: cleanDp,
            kelengkapan: accessories,
            ket: cleanNotes,
            form: {
              nama: cleanName,
              hp: cleanHp,
              admin: user.displayName,
              merk: cleanBrand,
              unit: cleanModel,
              kr: damageType,
              teknisi: technicianName,
              status: workStatus,
              kategori: category,
              dp: cleanDp,
              kl: accessories,
              ket: cleanNotes,
            },
            ...buildBarisAccurate(),
            diskonNota: { rp: nota.rp, persen: nota.persen },
            ppn,
            total: nota.totalBersih,
          };

          const accRes = await callInaccApi<InaccSubmitPPResult>(aksi, accuratePayload);
          accurateDocId = accRes.pp?.dok?.id || accRes.dok?.id || '';
          savedPayload = { ...accuratePayload, items: undefined, itemsFaktur: undefined, total: undefined, pin: undefined };
          const resolvedPp = accRes.pp?.no || accRes.no || '';
          const resolvedFp = accRes.faktur?.no || '';
          if (resolvedPp) ppNumber = resolvedPp;
          if (resolvedFp) {
            fpNumber = resolvedFp;
            if (!accRes.faktur?.menunggu && !accRes.menunggu) {
              finalStatus = 'INVOICED';
            }
          }
          accurateSynced = true;
          const dpHasil = accRes.pp?.dp ?? accRes.dp;
          const dpNotice = dpHasil?.no ? ` Faktur Uang Muka ${dpHasil.no}.` : dpHasil?.galat ? ` (Faktur Uang Muka gagal: ${dpHasil.galat})` : '';
          accurateNotice = (resolvedFp
            ? ` Terkirim ke Accurate: PP ${ppNumber} & Faktur ${resolvedFp}.`
            : accRes.menunggu || accRes.faktur?.menunggu
            ? ` Terkirim ke Accurate: PP ${ppNumber} (Faktur menunggu persetujuan SL).`
            : ` Terkirim ke Accurate sebagai ${ppNumber}.`) + dpNotice;
        }

        await upsertRecord('serviceOrders', id, {
          ppNumber,
          fpNumber,
          branch,
          customerName: cleanName,
          customerPhone: cleanHp,
          unitBrand: cleanBrand,
          unitModel: cleanModel,
          category,
          damageType,
          technicianName,
          adminName: user.displayName,
          workStatus,
          dueDate,
          dpAmount: cleanDp,
          serviceFee: calc.serviceFee,
          qcFee: calc.qcFee,
          partsTotal: calc.partsTotal,
          bundlingTotal: calc.bundlingTotal,
          benefitDiscount: calc.benefitDiscount,
          totalAmount: calc.totalAmount,
          scannedSkus,
          fakturSembunyi: sembunyi,
          diskonNota: { rp: nota.rp, persen: nota.persen },
          ppn,
          accessories,
          notes: cleanNotes,
          techNotes: '',
          status: finalStatus,
          accurateCustomerNo: selectedAccurateCustomer?.no || '',
          accurateSynced,
          ...(accurateSynced ? { accurateDocId, accuratePayload: JSON.parse(JSON.stringify(savedPayload ?? {})) } : {}),
          createdByUid: user.uid,
          createdByName: user.displayName,
          reviewedByUid: '',
          reviewedByName: '',
          reviewNote: '',
        });

        setFeedback({
          ok: true,
          text: accurateSynced
            ? `Berhasil disimpan ke Supabase & Accurate.${accurateNotice}`
            : submitMode === 'PENDING_SL'
            ? `${ppNumber} dibuat di Supabase dan Faktur Penjualan diajukan ke antrean approval Store Leader.`
            : `${ppNumber} dibuat di Supabase sebagai Pengiriman Pesanan terbuka untuk Teknisi ${technicianName}.`,
        });
      }

      setCustomerName('');
      setCustomerPhone('');
      setUnitModel('');
      setScannedSkus([]);
      setPilihBundling([]);
      setJasaManual('');
      setPengganti({});
      setNotes('');
      setSembunyi([]);
      setDiskonNilai('');
      setPpn(false);
      setDpAmount('0');
      setSelectedAccurateCustomer(null);
      setAccurateQuery('');
      setAccurateResults([]);
    } catch (err) {
      setFeedback({ text: formatDbError(err, 'Gagal menyimpan Pengiriman Pesanan.') });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Crew Store · Kalkulator SOP MFlash &amp; Approval Store Leader
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">
            Kalkulator Pengiriman Pesanan &amp; Faktur Penjualan
          </h1>
        </div>

        <div className="inline-flex p-1 bg-slate-200/70 rounded-xl">
          <button
            type="button"
            onClick={() => {
              setTab('NEW_PP');
              setSelectedPpId('');
            }}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 ${
              tab === 'NEW_PP' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Buat PP Baru / PP + Faktur
          </button>
          <button
            type="button"
            onClick={() => setTab('CONTINUE_PP')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 ${
              tab === 'CONTINUE_PP' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Lanjutkan PP ke Faktur ({openPps.length})
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-4 rounded-xl text-sm border flex items-start gap-2 ${
            feedback.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {feedback.ok ? (
            <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {tab === 'CONTINUE_PP' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h2 className="text-sm font-bold text-slate-900">
              Pilih Pengiriman Pesanan (PP) Terbuka untuk Dilanjutkan ke Faktur Penjualan
            </h2>
          </div>
          {openPps.length === 0 ? (
            <div className="p-6 text-sm text-slate-500 text-center">
              Semua PP sudah diajukan atau difakturkan.
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {openPps.map((o) => (
                <div
                  key={o.id}
                  className={`p-4 flex flex-wrap items-center justify-between gap-3 ${
                    selectedPpId === o.id ? 'bg-slate-50' : ''
                  }`}
                >
                  <div>
                    <div className="font-semibold text-sm text-slate-900">
                      <span className="font-mono">{o.ppNumber}</span> · {o.customerName} ·{' '}
                      {o.unitBrand} {o.unitModel}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      Cabang {o.branch} · Kerusakan: {o.damageType} · Teknisi {o.technicianName} ·
                      Status: {o.workStatus}
                      {o.status === 'REJECTED' ? ` · Ditolak SL (${o.reviewNote})` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => loadOpenPp(o)}
                    className={`h-9 px-4 rounded-lg text-xs font-semibold ${
                      selectedPpId === o.id
                        ? 'bg-slate-900 text-white'
                        : 'border border-slate-300 text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    {selectedPpId === o.id ? 'Sedang Diedit' : 'Pilih PP'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {(tab === 'NEW_PP' || selectedPpId) && (
        <form onSubmit={handleSave} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 space-y-6">
            {/* Customer & Unit Info */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-slate-900">Data Service &amp; Unit</h2>
                {tab === 'NEW_PP' && (
                  <div className="inline-flex p-1 bg-slate-100 rounded-lg text-xs">
                    <button
                      type="button"
                      onClick={() => setSubmitMode('OPEN_PP')}
                      className={`px-3 py-1 rounded-md font-semibold ${
                        submitMode === 'OPEN_PP' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      PP Saja
                    </button>
                    <button
                      type="button"
                      onClick={() => setSubmitMode('PENDING_SL')}
                      className={`px-3 py-1 rounded-md font-semibold ${
                        submitMode === 'PENDING_SL' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      PP + Ajukan Faktur SL
                    </button>
                  </div>
                )}
              </div>

              {/* Accurate Online Live Customer Search */}
              {tab === 'NEW_PP' && accurateAvailable && (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                      <Link2 className="w-3.5 h-3.5 text-emerald-700" />
                      Sambungan Accurate Online (Cari Pelanggan &amp; Kirim PP)
                    </div>
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={sendToAccurate}
                        onChange={(e) => setSendToAccurate(e.target.checked)}
                        className="rounded border-slate-300"
                      />
                      Kirim langsung ke Accurate saat simpan
                    </label>
                  </div>

                  {selectedAccurateCustomer ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs">
                      <div className="flex items-center gap-2 text-emerald-950">
                        <UserCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                        <span>
                          <strong>{selectedAccurateCustomer.nama}</strong>{' '}
                          <span className="font-mono text-emerald-800">
                            ({selectedAccurateCustomer.no})
                          </span>
                          {selectedAccurateCustomer.hp ? ` · ${selectedAccurateCustomer.hp}` : ''}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedAccurateCustomer(null);
                          setAccurateQuery('');
                        }}
                        className="text-xs font-semibold text-emerald-900 hover:underline inline-flex items-center gap-1"
                      >
                        <X className="w-3.5 h-3.5" /> Ganti
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="relative">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={accurateQuery}
                          onChange={(e) => setAccurateQuery(e.target.value)}
                          placeholder="Cari pelanggan Accurate (ketik min. 2 huruf nama / nomor HP / kode)…"
                          className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-xs focus:outline-2 focus:outline-slate-900"
                        />
                      </div>
                      {accurateSearching && (
                        <p className="text-xs text-slate-500">Mencari pelanggan di Accurate…</p>
                      )}
                      {accurateSearchErr && (
                        <p className="text-xs text-amber-800">{accurateSearchErr}</p>
                      )}
                      {accurateResults.length > 0 && (
                        <div className="divide-y divide-slate-200 border border-slate-200 bg-white rounded-lg max-h-44 overflow-y-auto">
                          {accurateResults.map((c) => (
                            <button
                              key={c.no}
                              type="button"
                              onClick={() => {
                                setSelectedAccurateCustomer(c);
                                setCustomerName(c.nama);
                                if (c.hp && !customerPhone) {
                                  setCustomerPhone(c.hp.replace(/\D/g, ''));
                                }
                                setAccurateResults([]);
                                setSendToAccurate(true);
                              }}
                              className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center justify-between gap-2 text-xs"
                            >
                              <span className="font-semibold text-slate-900">{c.nama}</span>
                              <span className="font-mono text-slate-500 shrink-0">
                                {c.no}
                                {c.hp ? ` · ${c.hp}` : ''}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                      {!accurateSearching &&
                        !accurateSearchErr &&
                        accurateQuery.trim().length >= 2 &&
                        accurateResults.length === 0 && (
                          <p className="text-xs text-slate-500">
                            Pelanggan tidak ditemukan di Accurate. Anda tetap bisa isi manual di bawah (tersimpan di Supabase).
                          </p>
                        )}
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Cabang</label>
                  <select
                    value={branch}
                    onChange={(e) => {
                      setBranch(e.target.value as BranchName);
                      setSelectedAccurateCustomer(null); // pelanggan tiap database Accurate berbeda
                      setPengganti({});
                    }}
                    disabled={tab === 'CONTINUE_PP'}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white disabled:bg-slate-50"
                  >
                    {BRANCHES.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Nama Customer
                  </label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    disabled={tab === 'CONTINUE_PP'}
                    placeholder="Nama pelanggan"
                    required
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    No. HP / WhatsApp
                  </label>
                  <input
                    type="tel"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    disabled={tab === 'CONTINUE_PP'}
                    placeholder="0812…"
                    required
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Merk</label>
                  <input
                    type="text"
                    value={unitBrand}
                    onChange={(e) => setUnitBrand(e.target.value)}
                    disabled={tab === 'CONTINUE_PP'}
                    required
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Tipe Unit
                  </label>
                  <input
                    type="text"
                    value={unitModel}
                    onChange={(e) => setUnitModel(e.target.value)}
                    disabled={tab === 'CONTINUE_PP'}
                    placeholder="iPhone 14 / Galaxy A54"
                    required
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Kategori Service
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    disabled={tab === 'CONTINUE_PP'}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white disabled:bg-slate-50"
                  >
                    {SERVICE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Teknisi
                  </label>
                  <select
                    value={technicianName}
                    onChange={(e) => setTechnicianName(e.target.value)}
                    disabled={tab === 'CONTINUE_PP'}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white disabled:bg-slate-50"
                  >
                    {technicians.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Due Date Pengerjaan
                  </label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    required
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Status Pengerjaan
                  </label>
                  <select
                    value={workStatus}
                    onChange={(e) => setWorkStatus(e.target.value as WorkStatus)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
                  >
                    {WORK_STATUSES.map((ws) => (
                      <option key={ws} value={ws}>
                        {ws}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Damage Selector */}
              <div>
                <p className="text-xs font-semibold text-slate-700 mb-2">
                  Kerusakan Utama (Jasa &amp; QC MFlash Care otomatis terkunci)
                </p>
                <div className="flex flex-wrap gap-2">
                  {DAMAGE_PRESETS.map((d) => (
                    <button
                      key={d.label}
                      type="button"
                      onClick={() => {
                        setDamageType(d.label);
                        setJasaManual('');
                      }}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                        damageType === d.label
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Accessories */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <p className="text-xs font-semibold text-slate-700 mb-2">Kelengkapan Unit</p>
                  <div className="flex flex-wrap gap-2">
                    {ACCESSORIES_OPTIONS.map((acc) => {
                      const active = accessories.includes(acc);
                      return (
                        <button
                          key={acc}
                          type="button"
                          onClick={() => {
                            if (acc === 'Unit saja') {
                              setAccessories(['Unit saja']);
                            } else {
                              setAccessories((prev) => {
                                const cleaned = prev.filter((x) => x !== 'Unit saja');
                                return cleaned.includes(acc)
                                  ? cleaned.filter((x) => x !== acc)
                                  : [...cleaned, acc];
                              });
                            }
                          }}
                          className={`px-3 py-1.5 rounded-lg border text-xs font-medium ${
                            active
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-300'
                          }`}
                        >
                          {acc}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    DP (Rp)
                  </label>
                  <p className="text-[11px] text-slate-500 mb-1">Dibuat sebagai Faktur Uang Muka terpisah, lalu dipotongkan di faktur pelunasan.</p>
                  <input
                    type="number"
                    min={0}
                    value={dpAmount}
                    onChange={(e) => setDpAmount(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Keterangan / Keluhan Customer
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Keluhan, kondisi fisik, catatan serah terima…"
                  className="w-full p-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>
            </div>

            {/* Locked Parts & Bundling Calculator */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Kalkulator Jasa, Sparepart &amp; Bundling SOP
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Scan atau pilih SKU sparepart wajib &amp; aksesoris bundling untuk menghitung total faktur otomatis.
                </p>
              </div>

              {/* Scan barcode (kode barang) atau cari nama: hasil diutamakan sesuai kerusakan yang dipilih */}
              <div className="space-y-2">
                <div className="flex gap-2">
                  <input
                    value={scanInput}
                    onChange={(e) => setScanInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const exact = cariItemKode(inventory, scanInput, branch);
                        if (exact) addSku(kodeDi(exact, branch));
                        else if (hasilCari.length === 1) addSku(kodeDi(hasilCari[0], branch));
                      }
                    }}
                    placeholder={`Scan barcode atau ketik nama, mis. "iphone 13" (${activePreset.label})`}
                    className="flex-1 h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setCariSemua((v) => !v)}
                    className={`h-10 px-3 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 ${cariSemua ? 'bg-slate-900 text-white border-slate-900' : 'border-slate-300 text-slate-700'}`}
                    title="Tampilkan semua barang (mis. aksesoris bundling), bukan hanya yang sesuai kerusakan"
                  >
                    {cariSemua ? 'Semua barang' : `Hanya ${activePreset.label}`}
                  </button>
                </div>
                {scanInput.trim().length >= 2 && (
                  <div className="rounded-lg border border-slate-200 divide-y divide-slate-100 max-h-64 overflow-auto">
                    {hasilCari.length === 0 ? (
                      <p className="px-3 py-2 text-xs text-slate-500">
                        Tidak ada barang yang cocok{cariSemua ? '' : ` untuk kerusakan ${activePreset.label}`}. Pastikan data sudah disinkron dari Accurate.
                      </p>
                    ) : (
                      hasilCari.map((i) => (
                        <button
                          key={i.id}
                          type="button"
                          onClick={() => addSku(kodeDi(i, branch))}
                          className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center justify-between gap-3"
                        >
                          <span className="text-xs">
                            <span className="font-semibold text-slate-900">{i.name}</span>
                            <span className="text-slate-500"> · {kodeDi(i, branch)}</span>
                          </span>
                          <span className="text-[11px] text-slate-600 whitespace-nowrap">
                            {formatRp(i.price)} · Stok {branch}: {stokDi(i, branch)}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>

              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-2">Komponen</th>
                    <th className="py-2">Sumber</th>
                    <th className="py-2 text-right">Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80">
                  <tr>
                    <td className="py-2.5 font-semibold text-slate-900">{activePreset.jasaName}</td>
                    <td className="py-2.5 text-xs text-slate-500">
                      Bisa diubah · minimal {formatRp(calc.jasaMinimal)}
                      {calc.jasaKurang && (
                        <div className="text-red-700 font-semibold">Di bawah harga kalkulator</div>
                      )}
                    </td>
                    <td className="py-2.5 text-right">
                      <input
                        type="number"
                        inputMode="numeric"
                        min={calc.jasaMinimal}
                        step={1000}
                        value={jasaManual === '' ? String(calc.jasaMinimal) : jasaManual}
                        onChange={(e) => setJasaManual(e.target.value.replace(/[^\d]/g, ''))}
                        onBlur={() => {
                          if (jasaManual !== '' && Number(jasaManual) === calc.jasaMinimal) setJasaManual('');
                        }}
                        aria-label="Harga jasa"
                        className={`w-32 h-9 rounded-lg border px-2 text-right font-mono tabular-nums text-sm ${
                          calc.jasaKurang ? 'border-red-400 bg-red-50' : 'border-slate-300'
                        }`}
                      />
                    </td>
                  </tr>
                  {calc.rawQc > 0 && (
                    <tr>
                      <td className="py-2.5 font-semibold text-slate-900">JASA QC MFLASH CARE</td>
                      <td className="py-2.5 text-xs text-slate-500">
                        {activePreset.isZSeries ? 'Otomatis 30% Z-Series' : 'Otomatis 10% jasa'}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums">
                        {formatRp(calc.rawQc)}
                      </td>
                    </tr>
                  )}
                  {calc.rawQc > 0 && nota.qcDiskon > 0 && (
                    <tr>
                      <td className="py-1.5 pl-4 text-xs text-slate-700">Benefit tambahan</td>
                      <td className="py-1.5 text-xs text-slate-500">Pengurang JASA QC (diskon baris QC di faktur)</td>
                      <td className="py-1.5 text-right font-mono tabular-nums text-xs text-slate-700">
                        −{formatRp(nota.qcDiskon)}
                      </td>
                    </tr>
                  )}
                  {scannedSkus
                    .map((sku) => ({ sku, item: cariItemKode(inventory, sku, branch) }))
                    .filter((x): x is { sku: string; item: InventoryItem } => Boolean(x.item))
                    .sort((x, y) => Number(isBenefitItem(y.item)) - Number(isBenefitItem(x.item)))
                    .map(({ sku, item }) => {
                    const hide = sembunyi.includes(sku);
                    return (
                      <tr key={sku} className={hide ? 'text-slate-400' : ''}>
                        <td className={`py-2.5 font-semibold ${hide ? 'text-slate-400' : 'text-slate-900'} ${isBenefitItem(item) ? 'pl-4' : ''}`}>
                          {item.name}
                          <div className="text-xs font-mono text-slate-500">{kodeDi(item, branch)}</div>
                          {hide && <div className="text-[11px] font-normal text-slate-500">Tidak dicetak di faktur · harga masuk ke jasa</div>}
                        </td>
                        <td className="py-2.5 text-xs text-slate-600">{isBenefitItem(item) ? 'Benefit tambahan' : item.category}</td>
                        <td className="py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatRp(item.price)}
                          <button
                            type="button"
                            onClick={() => toggleSembunyi(sku)}
                            aria-label={hide ? `Tampilkan ${item.name} di faktur` : `Sembunyikan ${item.name} dari faktur`}
                            title={hide ? 'Tampilkan di faktur' : 'Sembunyikan dari faktur'}
                            className={`ml-2 align-middle ${hide ? 'text-slate-900' : 'text-slate-400 hover:text-slate-900'}`}
                          >
                            {hide ? <EyeOff className="w-3.5 h-3.5 inline" /> : <Eye className="w-3.5 h-3.5 inline" />}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setScannedSkus((prev) => prev.filter((x) => x !== sku))
                            }
                            aria-label={`Hapus ${item.name}`}
                            className="ml-2 text-slate-400 hover:text-red-700 align-middle"
                          >
                            <Trash2 className="w-3.5 h-3.5 inline" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {calc.tier && (
                    <tr className="bg-slate-50">
                      <td className="py-2.5 px-2" colSpan={3}>
                        <div className="text-xs font-semibold text-slate-900">
                          Bundling SOP · nota {formatRp(calc.nilaiSebelumBundling)} → +{formatRp(calc.upBundling)}
                        </div>
                        <div className="mt-2 space-y-1.5">
                          {calc.tier.slot.map((opsi, i) => (
                            <React.Fragment key={i}>
                            <div className="flex items-center justify-between gap-2">
                              {opsi.length > 1 ? (
                                <select
                                  value={calc.produkBundling[i]}
                                  onChange={(e) =>
                                    setPilihBundling((prev) => {
                                      const n = [...calc.produkBundling];
                                      n[i] = e.target.value as ProdukBundling;
                                      return n.length ? n : prev;
                                    })
                                  }
                                  className="h-8 flex-1 rounded-lg border border-slate-300 px-2 text-xs bg-white"
                                >
                                  {opsi.map((p) => (
                                    <option key={p} value={p}>{PRODUK_BUNDLING[p].nama}</option>
                                  ))}
                                </select>
                              ) : (
                                <span className="text-xs text-slate-800">{PRODUK_BUNDLING[calc.produkBundling[i]].nama}</span>
                              )}
                              <span className={`font-mono tabular-nums text-xs whitespace-nowrap ${sembunyi.includes(`b-${i}`) ? 'text-slate-400' : ''}`}>
                                {formatRp(calc.hargaBundling[i])}
                                <button
                                  type="button"
                                  onClick={() => toggleSembunyi(`b-${i}`)}
                                  aria-label={sembunyi.includes(`b-${i}`) ? 'Tampilkan di faktur' : 'Sembunyikan dari faktur'}
                                  title={sembunyi.includes(`b-${i}`) ? 'Tampilkan di faktur' : 'Sembunyikan dari faktur'}
                                  className={`ml-2 align-middle ${sembunyi.includes(`b-${i}`) ? 'text-slate-900' : 'text-slate-400 hover:text-slate-900'}`}
                                >
                                  {sembunyi.includes(`b-${i}`) ? <EyeOff className="w-3.5 h-3.5 inline" /> : <Eye className="w-3.5 h-3.5 inline" />}
                                </button>
                              </span>
                            </div>
                            {sembunyi.includes(`b-${i}`) && (
                              <div className="ml-2 text-[11px] text-slate-500">Tidak dicetak di faktur · harga masuk ke jasa</div>
                            )}
                            {infoBundling[i] && infoBundling[i].stok > 0 && infoBundling[i].item && (
                              <div className="ml-2 mb-1 text-[11px] text-slate-500">
                                {infoBundling[i].item!.name} · kode {infoBundling[i].kode} · stok {branch} {infoBundling[i].stok}
                              </div>
                            )}
                            {infoBundling[i] && infoBundling[i].stok <= 0 && (
                              <div className="ml-2 mb-1 space-y-1">
                                <div className="text-[11px] text-amber-700">
                                  Stok {branch} kosong — pilih aksesoris pengganti (harga {formatRp(infoBundling[i].refHarga - SELISIH_PENGGANTI)}–{formatRp(infoBundling[i].refHarga + SELISIH_PENGGANTI)})
                                </div>
                                {infoBundling[i].kandidat.length ? (
                                  <select
                                    value={infoBundling[i].ganti?.id ?? ''}
                                    onChange={(e) => setPengganti((s) => ({ ...s, [infoBundling[i].kunci]: e.target.value }))}
                                    className={`h-8 w-full rounded-lg border px-2 text-xs bg-white ${infoBundling[i].ganti ? 'border-slate-300' : 'border-amber-400'}`}
                                  >
                                    <option value="">— Pilih pengganti —</option>
                                    {infoBundling[i].kandidat.map((x) => (
                                      <option key={x.id} value={x.id}>
                                        {x.name} · {formatRp(x.price)} · stok {stokDi(x, branch)}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <div className="text-[11px] text-red-700">Tidak ada aksesoris dengan harga serupa yang stoknya tersedia.</div>
                                )}
                              </div>
                            )}
                            </React.Fragment>
                          ))}
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-200 font-bold text-base">
                    <td className="pt-3" colSpan={2}>
                      Subtotal
                    </td>
                    <td className="pt-3 text-right font-mono tabular-nums">
                      {formatRp(calc.totalAmount)}
                    </td>
                  </tr>
                  <tr className="text-sm">
                    <td className="pt-3" colSpan={2}>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-slate-900">Diskon nota</span>
                        <div className="inline-flex rounded-lg border border-slate-300 overflow-hidden text-xs">
                          {(['rp', 'persen'] as const).map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => { setDiskonMode(m); setDiskonNilai(''); }}
                              className={`px-2.5 h-8 ${diskonMode === m ? 'bg-slate-900 text-white' : 'bg-white text-slate-700'}`}
                            >
                              {m === 'rp' ? 'Rp' : '%'}
                            </button>
                          ))}
                        </div>
                        <input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={diskonMode === 'persen' ? 100 : calc.totalAmount}
                          value={diskonNilai}
                          onChange={(e) => setDiskonNilai(e.target.value.replace(/[^\d]/g, ''))}
                          placeholder="0"
                          aria-label="Diskon nota"
                          className="w-28 h-8 rounded-lg border border-slate-300 px-2 text-right font-mono tabular-nums text-sm"
                        />
                      </div>
                    </td>
                    <td className="pt-3 text-right font-mono tabular-nums">
                      {nota.diskonRp > 0 ? `−${formatRp(nota.diskonRp)}` : formatRp(0)}
                    </td>
                  </tr>
                  <tr className="text-sm">
                    <td className="pt-3" colSpan={3}>
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input type="checkbox" checked={ppn} onChange={(e) => setPpn(e.target.checked)} className="w-4 h-4" />
                        <span className="font-semibold text-slate-900">PPN</span>
                        <span className="text-xs text-slate-500">Harga sudah termasuk PPN (dihitung Accurate)</span>
                      </label>
                    </td>
                  </tr>
                  <tr className="border-t border-slate-200 font-bold text-base">
                    <td className="pt-3" colSpan={2}>
                      Total Nota
                    </td>
                    <td className="pt-3 text-right font-mono tabular-nums">
                      {formatRp(nota.totalBersih)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Sticky SOP Checklist Sidebar */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-4 lg:sticky lg:top-6">
            <div>
              <h2 className="text-base font-bold text-slate-900">Cek SOP Sebelum Kirim</h2>
              <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                {sopChecks.filter((c) => c[0]).length} dari {sopChecks.length} syarat terpenuhi
              </p>
            </div>

            <div className="space-y-2.5">
              {sopChecks.map(([ok, label], i) => (
                <div
                  key={`${i}-${label}`}
                  className={`flex items-start gap-2 text-xs ${
                    ok ? 'text-slate-700' : 'text-red-700 font-medium'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 mt-0.5 text-[10px] font-bold ${
                      ok ? 'bg-slate-900 text-white' : 'bg-red-100 text-red-700'
                    }`}
                  >
                    {ok ? <Check className="w-2.5 h-2.5" /> : '!'}
                  </span>
                  <span>{label}</span>
                </div>
              ))}
            </div>

            <div className="border-t border-slate-200 pt-4 text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-500">Total Nota{nota.diskonRp > 0 ? ' (setelah diskon)' : ''}</span>
                <span className="font-mono font-bold text-slate-900">
                  {formatRp(nota.totalBersih)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">DP Dibayar</span>
                <span className="font-mono text-slate-700">{formatRp(Number(dpAmount) || 0)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Sisa Pelunasan</span>
                <span className="font-mono font-bold text-slate-900">
                  {formatRp(Math.max(0, nota.totalBersih - (Number(dpAmount) || 0)))}
                </span>
              </div>
            </div>

            <button
              type="submit"
              disabled={!allSopPass || saving}
              className="w-full h-11 rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-500 transition-colors"
            >
              {saving
                ? 'Menyimpan…'
                : tab === 'CONTINUE_PP'
                ? 'Ajukan Faktur Penjualan ke SL'
                : submitMode === 'PENDING_SL'
                ? 'Buat PP & Ajukan Faktur ke SL'
                : 'Simpan Pengiriman Pesanan (PP)'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
