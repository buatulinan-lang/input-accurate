import React, { useState } from 'react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { ArrowRight, CheckCircle2, FileCheck2, Recycle } from 'lucide-react';
import { BRANCHES, formatDateTime, formatRp, makeDocId, SCRAP_GRADES } from '../constants';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { BranchName, ScrapGrade, ScrapOrder, UserProfile } from '../types';

interface Props {
  user: UserProfile;
  scrapOrders: ScrapOrder[];
}

const GRADE_MULTIPLIER: Record<ScrapGrade, number> = {
  'Grade A - Fungsi Sebagian': 1.0,
  'Grade B - Mati Total / Kanibal': 0.75,
  'Grade C - Limbah PCB / Logam': 0.45,
};

export const ScrapFlowView: React.FC<Props> = ({ user, scrapOrders }) => {
  const [branch, setBranch] = useState<BranchName>(user.branch);
  const [itemName, setItemName] = useState('');
  const [grade, setGrade] = useState<ScrapGrade>('Grade B - Mati Total / Kanibal');
  const [qty, setQty] = useState('1');
  const [unitEstimate, setUnitEstimate] = useState('300000');
  const [handlingCost, setHandlingCost] = useState('25000');
  const [buyerName, setBuyerName] = useState('');
  const [notes, setNotes] = useState('');

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const parsedQty = Math.max(1, Math.round(Number(qty) || 1));
  const grossSalvage = Math.round(
    parsedQty * (Math.max(0, Number(unitEstimate) || 0)) * GRADE_MULTIPLIER[grade]
  );
  const parsedHandling = Math.max(0, Number(handlingCost) || 0);
  const netValue = Math.max(0, grossSalvage - parsedHandling);

  async function handleSubmitScrap(e: React.FormEvent) {
    e.preventDefault();
    if (itemName.trim().length < 2 || buyerName.trim().length < 2) return;
    setSaving(true);
    setFeedback(null);

    const id = makeDocId('scr');
    const scrapNumber = `SCR-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;

    try {
      await setDoc(doc(db, 'scrapOrders', id), {
        scrapNumber,
        fpNumber: '',
        branch,
        itemName: itemName.trim().toUpperCase().slice(0, 120),
        grade,
        qty: parsedQty,
        salvageValue: grossSalvage,
        handlingCost: parsedHandling,
        netValue,
        buyerName: buyerName.trim().slice(0, 80),
        notes: notes.trim().slice(0, 300),
        status: 'PENDING_SL',
        createdByUid: user.uid,
        createdByName: user.displayName,
        reviewedByUid: '',
        reviewedByName: '',
        reviewNote: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setItemName('');
      setBuyerName('');
      setNotes('');
      setFeedback(
        `Pengajuan Scrap ${scrapNumber} (${formatRp(netValue)}) berhasil dikirim ke Store Leader untuk approval.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `scrapOrders/${id}`);
    } finally {
      setSaving(false);
    }
  }

  async function advanceScrap(order: ScrapOrder, nextStatus: 'IN_PROCESS' | 'INVOICED') {
    setSaving(true);
    setFeedback(null);
    try {
      if (nextStatus === 'IN_PROCESS') {
        await updateDoc(doc(db, 'scrapOrders', order.id), {
          status: 'IN_PROCESS',
          notes: `${order.notes ? order.notes + ' | ' : ''}Proses bongkar & serah terima dimulai oleh ${user.displayName}`.slice(0, 300),
          updatedAt: serverTimestamp(),
        });
        setFeedback(`${order.scrapNumber} masuk tahap Proses Scrap / Serah Terima Fisik.`);
      } else {
        const fpNumber = `FP-SCR-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;
        await updateDoc(doc(db, 'scrapOrders', order.id), {
          status: 'INVOICED',
          fpNumber,
          updatedAt: serverTimestamp(),
        });
        setFeedback(
          `Faktur Penjualan Scrap ${fpNumber} berhasil diterbitkan untuk ${order.scrapNumber} (${formatRp(order.netValue)}).`
        );
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `scrapOrders/${order.id}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium text-slate-500">
          Crew Store · Kalkulator Scrap &amp; Flow Hingga Faktur Penjualan
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">
          Aplikasi Scrap &amp; Konversi Faktur Penjualan
        </h1>
      </div>

      {/* 4-stage Flow Reference */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div>
          <div className="font-bold text-slate-900">01. Kalkulator &amp; Pengajuan</div>
          <div className="text-slate-500 mt-0.5">Hitung nilai salvage bersih &amp; ajukan</div>
        </div>
        <div>
          <div className="font-bold text-slate-900">02. Approval Store Leader</div>
          <div className="text-slate-500 mt-0.5">SL verifikasi grade &amp; nilai scrap</div>
        </div>
        <div>
          <div className="font-bold text-slate-900">03. Proses Bongkar / Serah Terima</div>
          <div className="text-slate-500 mt-0.5">Crew Store eksekusi fisik ke pembeli</div>
        </div>
        <div>
          <div className="font-bold text-slate-900">04. Faktur Penjualan Scrap</div>
          <div className="text-slate-500 mt-0.5">Terbit nomor FP-SCR di pembukuan</div>
        </div>
      </div>

      {feedback && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Calculator & Submission Form */}
      <form
        onSubmit={handleSubmitScrap}
        className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
      >
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-bold text-slate-900">Kalkulator Valuasi Scrap</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Deskripsi Unit / Lot Barang Scrap
              </label>
              <input
                type="text"
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
                placeholder="Mis. LOT 4 LCD PECAH + 2 LOGIC BOARD MATI TOTAL"
                required
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:outline-2 focus:outline-slate-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Cabang</label>
              <select
                value={branch}
                onChange={(e) => setBranch(e.target.value as BranchName)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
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
                Grade Kondisi Scrap
              </label>
              <select
                value={grade}
                onChange={(e) => setGrade(e.target.value as ScrapGrade)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {SCRAP_GRADES.map((g) => (
                  <option key={g} value={g}>
                    {g} ({Math.round(GRADE_MULTIPLIER[g] * 100)}%)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Jumlah Unit / Lot (Qty)
              </label>
              <input
                type="number"
                min={1}
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                required
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Nilai Dasar per Unit (Rp)
              </label>
              <input
                type="number"
                min={0}
                value={unitEstimate}
                onChange={(e) => setUnitEstimate(e.target.value)}
                required
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Biaya Bongkar / Handling (Rp)
              </label>
              <input
                type="number"
                min={0}
                value={handlingCost}
                onChange={(e) => setHandlingCost(e.target.value)}
                required
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Pembeli / Pengepul / Salvage Internal
              </label>
              <input
                type="text"
                value={buyerName}
                onChange={(e) => setBuyerName(e.target.value)}
                placeholder="Nama pembeli scrap"
                required
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Catatan Berita Acara Scrap
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Referensi nomor PP lama, alasan scrap, atau kondisi fisik…"
                className="w-full p-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
          </div>
        </div>

        {/* Live Calculation Summary */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-bold text-slate-900">Ringkasan Nilai Scrap</h2>
          <div className="space-y-2.5 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-500">Faktor Grade</span>
              <span className="font-mono font-semibold text-slate-900">
                {Math.round(GRADE_MULTIPLIER[grade] * 100)}%
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Nilai Salvage Bruto</span>
              <span className="font-mono tabular-nums text-slate-900">
                {formatRp(grossSalvage)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Biaya Handling</span>
              <span className="font-mono tabular-nums text-red-700">
                − {formatRp(parsedHandling)}
              </span>
            </div>
            <div className="border-t border-slate-200 pt-3 flex justify-between text-base font-bold">
              <span className="text-slate-900">Nilai Bersih Faktur</span>
              <span className="font-mono tabular-nums text-slate-900">{formatRp(netValue)}</span>
            </div>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="w-full h-11 rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 inline-flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <Recycle className="w-4 h-4" />
            {saving ? 'Mengajukan…' : 'Ajukan Flow Scrap ke Store Leader'}
          </button>
        </div>
      </form>

      {/* Active Scrap Pipeline */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-bold text-slate-900">
            Tracking Flow Proses Scrap ({scrapOrders.length})
          </h2>
        </div>
        {scrapOrders.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Belum ada transaksi scrap yang tercatat.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {scrapOrders.map((s) => (
              <div key={s.id} className="p-5 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-slate-900">
                      {s.scrapNumber}
                    </span>
                    <span className="font-semibold text-sm text-slate-900">{s.itemName}</span>
                    {s.fpNumber && (
                      <span className="font-mono text-xs font-semibold text-emerald-700">
                        · {s.fpNumber}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500">
                    Cabang {s.branch} · {s.grade} · {s.qty} unit · Pembeli: {s.buyerName} · Nilai
                    Bersih <strong className="font-mono text-slate-900">{formatRp(s.netValue)}</strong>
                  </div>
                  <div className="text-xs text-slate-500">
                    Diajukan {s.createdByName} ({formatDateTime(s.createdAt)})
                    {s.reviewedByName ? ` · Review SL: ${s.reviewedByName}` : ''}
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <span
                    className={`text-xs font-semibold ${
                      s.status === 'INVOICED'
                        ? 'text-emerald-700'
                        : s.status === 'REJECTED'
                        ? 'text-red-700'
                        : s.status === 'PENDING_SL'
                        ? 'text-amber-700'
                        : 'text-blue-700'
                    }`}
                  >
                    {s.status === 'PENDING_SL'
                      ? 'Menunggu Approval SL'
                      : s.status === 'APPROVED_SL'
                      ? 'Disetujui SL · Siap Proses'
                      : s.status === 'IN_PROCESS'
                      ? 'Sedang Proses Scrap'
                      : s.status === 'INVOICED'
                      ? 'Faktur Penjualan Terbit'
                      : 'Ditolak SL'}
                  </span>

                  {s.status === 'APPROVED_SL' && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => advanceScrap(s, 'IN_PROCESS')}
                      className="h-9 px-3.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      Mulai Proses Scrap <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {s.status === 'IN_PROCESS' && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => advanceScrap(s, 'INVOICED')}
                      className="h-9 px-3.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <FileCheck2 className="w-3.5 h-3.5" />
                      Terbitkan Faktur Penjualan
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
