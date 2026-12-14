import React, { useMemo, useState } from 'react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { Check, CheckCircle2, Plus, Trash2, AlertCircle } from 'lucide-react';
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
import { db, handleFirestoreError, OperationType } from '../firebase';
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
  const [scanInput, setScanInput] = useState('');
  const [notes, setNotes] = useState('');

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ ok?: boolean; text: string } | null>(null);

  const openPps = useMemo(
    () => serviceOrders.filter((s) => s.status === 'OPEN_PP' || s.status === 'REJECTED'),
    [serviceOrders]
  );

  const technicians = useMemo(() => {
    const names = staffProfiles.filter((s) => s.role === 'TEKNISI' && s.active).map((s) => s.displayName);
    return names.length > 0 ? names : ['Andi Saputra', 'Bayu Wijaya', 'Dedi Kurniawan'];
  }, [staffProfiles]);

  const activePreset = DAMAGE_PRESETS.find((d) => d.label === damageType) || DAMAGE_PRESETS[0];

  const calc = useMemo(() => {
    const serviceFee = activePreset.fee;
    const rawQc = calcQcFee(activePreset);
    let partsTotal = 0;
    let bundlingTotal = 0;
    let benefitDiscount = 0;
    let hasSparepart = false;
    let hasBundling = false;

    for (const sku of scannedSkus) {
      const item = inventory.find((i) => i.sku === sku);
      if (!item) continue;
      if (item.category === 'SPAREPART') {
        partsTotal += item.price;
        hasSparepart = true;
      } else if (item.category === 'AKSESORIS') {
        const isBen =
          (category === 'SERVICE HP' && item.price < 5000) ||
          (category === 'SERVICE LAPTOP' && item.price < 10000);
        if (isBen) {
          benefitDiscount += item.price;
        } else {
          bundlingTotal += item.price;
          hasBundling = true;
        }
      }
    }

    const qcFee = Math.max(0, rawQc - benefitDiscount);
    const totalAmount = serviceFee + qcFee + partsTotal + bundlingTotal + benefitDiscount;
    return {
      serviceFee,
      rawQc,
      qcFee,
      partsTotal,
      bundlingTotal,
      benefitDiscount,
      totalAmount,
      hasSparepart,
      hasBundling,
    };
  }, [activePreset, scannedSkus, inventory, category]);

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
    ];
    if (needFakturChecks) {
      if (activePreset.requiresPart) {
        checks.push([calc.hasSparepart, `Sparepart untuk ${activePreset.label} sudah dimasukkan`]);
      }
      if (calc.totalAmount > 50000) {
        checks.push([calc.hasBundling, 'Bundling aksesoris SOP (nota > Rp 50.000)']);
      }
      checks.push([
        (Number(dpAmount) || 0) <= calc.totalAmount,
        'DP tidak melebihi total nota',
      ]);
    }
    return checks;
  }, [
    customerName,
    customerPhone,
    unitModel,
    technicianName,
    dueDate,
    accessories,
    tab,
    submitMode,
    activePreset,
    calc,
    dpAmount,
  ]);

  const allSopPass = sopChecks.every((c) => c[0]);

  function addSku(skuVal: string) {
    const clean = skuVal.trim().toUpperCase();
    if (!clean) return;
    const found = inventory.find((i) => i.sku === clean);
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
    setTechnicianName(order.technicianName);
    setWorkStatus(order.workStatus);
    setDueDate(order.dueDate);
    setDpAmount(String(order.dpAmount));
    setAccessories(order.accessories.length > 0 ? order.accessories : ['Unit saja']);
    setScannedSkus(order.scannedSkus || []);
    setNotes(order.notes || '');
    setFeedback(null);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!allSopPass) return;
    setSaving(true);
    setFeedback(null);

    try {
      if (tab === 'CONTINUE_PP' && selectedPpId) {
        await updateDoc(doc(db, 'serviceOrders', selectedPpId), {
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
          notes: notes.trim().slice(0, 400),
          status: 'PENDING_SL',
          updatedAt: serverTimestamp(),
        });
        setFeedback({
          ok: true,
          text: 'Pengiriman Pesanan berhasil dilanjutkan dan diajukan ke approval Store Leader untuk menjadi Faktur Penjualan.',
        });
        setSelectedPpId('');
      } else {
        const id = makeDocId('svc');
        const ppNumber = `PP-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;
        await setDoc(doc(db, 'serviceOrders', id), {
          ppNumber,
          fpNumber: '',
          branch,
          customerName: customerName.trim().slice(0, 80),
          customerPhone: customerPhone.replace(/\D/g, '').slice(0, 20),
          unitBrand: unitBrand.trim().slice(0, 40),
          unitModel: unitModel.trim().slice(0, 80),
          category,
          damageType,
          technicianName,
          adminName: user.displayName,
          workStatus,
          dueDate,
          dpAmount: Math.max(0, Number(dpAmount) || 0),
          serviceFee: calc.serviceFee,
          qcFee: calc.qcFee,
          partsTotal: calc.partsTotal,
          bundlingTotal: calc.bundlingTotal,
          benefitDiscount: calc.benefitDiscount,
          totalAmount: calc.totalAmount,
          scannedSkus,
          accessories,
          notes: notes.trim().slice(0, 400),
          techNotes: '',
          status: submitMode,
          createdByUid: user.uid,
          createdByName: user.displayName,
          reviewedByUid: '',
          reviewedByName: '',
          reviewNote: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setFeedback({
          ok: true,
          text:
            submitMode === 'PENDING_SL'
              ? `${ppNumber} dibuat dan Faktur Penjualan langsung diajukan ke antrean approval Store Leader.`
              : `${ppNumber} dibuat sebagai Pengiriman Pesanan terbuka dan masuk daftar pending unit Teknisi ${technicianName}.`,
        });
      }

      setCustomerName('');
      setCustomerPhone('');
      setUnitModel('');
      setScannedSkus([]);
      setNotes('');
      setDpAmount('0');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'serviceOrders');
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

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Cabang</label>
                  <select
                    value={branch}
                    onChange={(e) => setBranch(e.target.value as BranchName)}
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
                      onClick={() => setDamageType(d.label)}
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

              <div className="flex gap-2">
                <select
                  value={scanInput}
                  onChange={(e) => setScanInput(e.target.value)}
                  className="flex-1 h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  <option value="">Pilih SKU sparepart / aksesoris bundling…</option>
                  {inventory
                    .filter((i) => i.active)
                    .map((i) => (
                      <option key={i.id} value={i.sku}>
                        {i.sku} — {i.name} ({formatRp(i.price)} · Stok {branch}:{' '}
                        {i.stockByBranch[branch] ?? 0})
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  onClick={() => addSku(scanInput)}
                  disabled={!scanInput}
                  className="h-10 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" /> Tambah Item
                </button>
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
                    <td className="py-2.5 text-xs text-slate-500">Kalkulator MFlash · Terkunci</td>
                    <td className="py-2.5 text-right font-mono tabular-nums">
                      {formatRp(calc.serviceFee)}
                    </td>
                  </tr>
                  {calc.rawQc > 0 && (
                    <tr>
                      <td className="py-2.5 font-semibold text-slate-900">JASA QC MFLASH CARE</td>
                      <td className="py-2.5 text-xs text-slate-500">
                        {activePreset.isZSeries ? 'Otomatis 30% Z-Series' : 'Otomatis 10% jasa'}
                        {calc.benefitDiscount > 0
                          ? ` − Benefit ${formatRp(calc.benefitDiscount)}`
                          : ''}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums">
                        {formatRp(calc.qcFee)}
                      </td>
                    </tr>
                  )}
                  {scannedSkus.map((sku) => {
                    const item = inventory.find((i) => i.sku === sku);
                    if (!item) return null;
                    return (
                      <tr key={sku}>
                        <td className="py-2.5 font-semibold text-slate-900">
                          {item.name}
                          <div className="text-xs font-mono text-slate-500">{item.sku}</div>
                        </td>
                        <td className="py-2.5 text-xs text-slate-600">{item.category}</td>
                        <td className="py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatRp(item.price)}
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
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-200 font-bold text-base">
                    <td className="pt-3" colSpan={2}>
                      Total Estimasi Nota
                    </td>
                    <td className="pt-3 text-right font-mono tabular-nums">
                      {formatRp(calc.totalAmount)}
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
              {sopChecks.map(([ok, label]) => (
                <div
                  key={label}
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
                <span className="text-slate-500">Total Nota</span>
                <span className="font-mono font-bold text-slate-900">
                  {formatRp(calc.totalAmount)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">DP Dibayar</span>
                <span className="font-mono text-slate-700">{formatRp(Number(dpAmount) || 0)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Sisa Pelunasan</span>
                <span className="font-mono font-bold text-slate-900">
                  {formatRp(Math.max(0, calc.totalAmount - (Number(dpAmount) || 0)))}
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
