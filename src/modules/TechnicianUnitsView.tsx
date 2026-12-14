import React, { useMemo, useState } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { Clock, Copy, Check, MessageSquare, Wrench } from 'lucide-react';
import { daysRemaining, formatRp, WORK_STATUSES } from '../constants';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { ServiceOrder, UserProfile, WorkStatus } from '../types';

interface Props {
  user: UserProfile;
  serviceOrders: ServiceOrder[];
}

type TemplateKey = 'DIAGNOSA' | 'TUNGGU_PART' | 'PROGRESS' | 'SELESAI';

function buildCustomerMessage(order: ServiceOrder, key: TemplateKey): string {
  const unit = `${order.unitBrand} ${order.unitModel}`;
  const remain = daysRemaining(order.dueDate);
  const dueText =
    remain < 0
      ? `melewati estimasi (${order.dueDate})`
      : remain === 0
      ? `hari ini (${order.dueDate})`
      : `${order.dueDate} (${remain} hari lagi)`;

  switch (key) {
    case 'DIAGNOSA':
      return `Halo Kak ${order.customerName}, kami dari MFlash cabang ${order.branch} menginformasikan unit ${unit} (${order.ppNumber}) sudah selesai tahap diagnosa awal (${order.damageType}). ${order.techNotes ? `Catatan teknisi: ${order.techNotes}. ` : ''}Estimasi total biaya ${formatRp(order.totalAmount)} dengan target selesai ${dueText}. Mohon konfirmasinya untuk lanjut pengerjaan ya Kak.`;
    case 'TUNGGU_PART':
      return `Halo Kak ${order.customerName}, update unit ${unit} (${order.ppNumber}) di MFlash ${order.branch}: saat ini unit berstatus Menunggu Sparepart untuk perbaikan ${order.damageType}. Target penyelesaian kami ${dueText}. Kami akan segera kabari begitu sparepart tiba dan dipasang.`;
    case 'PROGRESS':
      return `Halo Kak ${order.customerName}, update pengerjaan unit ${unit} (${order.ppNumber}) oleh teknisi ${order.technicianName}: status saat ini "${order.workStatus}". ${order.techNotes ? `Detail: ${order.techNotes}. ` : ''}Estimasi selesai ${dueText}. Terima kasih sudah mempercayakan service di MFlash!`;
    case 'SELESAI':
      return `Halo Kak ${order.customerName}, kabar baik! Service unit ${unit} (${order.ppNumber}) di MFlash cabang ${order.branch} sudah SELESAI dan lolos QC. Total nota ${formatRp(order.totalAmount)}${order.dpAmount > 0 ? ` (DP ${formatRp(order.dpAmount)}, sisa pelunasan ${formatRp(Math.max(0, order.totalAmount - order.dpAmount))})` : ''}. Unit sudah dapat diambil di toko ya Kak.`;
  }
}

function toWaUrl(phone: string, text: string): string {
  const digits = phone.replace(/\D/g, '');
  const intl = digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
  return `https://wa.me/${intl}?text=${encodeURIComponent(text)}`;
}

export const TechnicianUnitsView: React.FC<Props> = ({ user, serviceOrders }) => {
  const [techFilter, setTechFilter] = useState<string>(
    user.role === 'TEKNISI' ? user.displayName : 'ALL'
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftStatus, setDraftStatus] = useState<WorkStatus>('Sedang dikerjakan');
  const [draftDueDate, setDraftDueDate] = useState('');
  const [draftNotes, setDraftNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const [templateOrderId, setTemplateOrderId] = useState<string | null>(null);
  const [templateType, setTemplateType] = useState<TemplateKey>('PROGRESS');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const pendingUnits = useMemo(() => {
    const active = serviceOrders.filter((o) => o.status !== 'INVOICED');
    const filtered =
      techFilter === 'ALL'
        ? active
        : active.filter(
            (o) =>
              o.technicianName.toLowerCase().includes(techFilter.toLowerCase()) ||
              (user.role === 'TEKNISI' && o.branch === user.branch)
          );
    return filtered.sort((a, b) => daysRemaining(a.dueDate) - daysRemaining(b.dueDate));
  }, [serviceOrders, techFilter, user]);

  const techList = useMemo(() => {
    return Array.from(new Set(serviceOrders.map((o) => o.technicianName))).sort();
  }, [serviceOrders]);

  const metrics = useMemo(() => {
    let overdue = 0;
    let dueSoon = 0;
    for (const u of pendingUnits) {
      const rem = daysRemaining(u.dueDate);
      if (rem < 0) overdue += 1;
      else if (rem <= 1) dueSoon += 1;
    }
    return { total: pendingUnits.length, overdue, dueSoon };
  }, [pendingUnits]);

  function startEdit(order: ServiceOrder) {
    setEditingId(order.id);
    setDraftStatus(order.workStatus);
    setDraftDueDate(order.dueDate);
    setDraftNotes(order.techNotes || '');
  }

  async function saveUpdate(orderId: string) {
    setSaving(true);
    try {
      await updateDoc(doc(db, 'serviceOrders', orderId), {
        workStatus: draftStatus,
        dueDate: draftDueDate,
        techNotes: draftNotes.trim().slice(0, 400),
        updatedAt: serverTimestamp(),
      });
      setEditingId(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `serviceOrders/${orderId}`);
    } finally {
      setSaving(false);
    }
  }

  async function copyTemplate(order: ServiceOrder, key: TemplateKey) {
    const msg = buildCustomerMessage(order, key);
    try {
      await navigator.clipboard.writeText(msg);
      setCopiedId(order.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Clipboard fallback ignored cleanly
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Teknisi · Due Date, Reminder Sisa Hari &amp; Template Update Customer
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">
            Pending Unit Teknisi
          </h1>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="tech-filter" className="text-xs font-medium text-slate-600">
            Teknisi:
          </label>
          <select
            id="tech-filter"
            value={techFilter}
            onChange={(e) => setTechFilter(e.target.value)}
            className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm"
          >
            <option value="ALL">Semua Teknisi</option>
            {techList.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Reminder KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Total Unit Pending</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {metrics.total}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Melewati Due Date (Terlambat)</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-red-700">
            {metrics.overdue}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Jatuh Tempo Hari Ini / Besok</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-amber-700">
            {metrics.dueSoon}
          </p>
        </div>
      </div>

      {/* Pending Unit List */}
      {pendingUnits.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          Tidak ada unit service pending untuk filter teknisi ini.
        </div>
      ) : (
        <div className="space-y-4">
          {pendingUnits.map((order) => {
            const rem = daysRemaining(order.dueDate);
            const reminderLabel =
              rem < 0
                ? `Terlambat ${Math.abs(rem)} hari`
                : rem === 0
                ? 'Jatuh tempo hari ini'
                : `Sisa ${rem} hari pengerjaan`;
            const reminderColor =
              rem < 0
                ? 'text-red-700 font-bold'
                : rem <= 1
                ? 'text-amber-700 font-semibold'
                : 'text-emerald-700 font-semibold';

            const isEditing = editingId === order.id;
            const showTemplates = templateOrderId === order.id;
            const previewMsg = buildCustomerMessage(order, templateType);

            return (
              <div
                key={order.id}
                className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono font-bold text-slate-900">{order.ppNumber}</span>
                      <span aria-hidden="true">·</span>
                      <span>Cabang {order.branch}</span>
                      <span aria-hidden="true">·</span>
                      <span>Teknisi {order.technicianName}</span>
                      <span aria-hidden="true">·</span>
                      <span className={`inline-flex items-center gap-1 font-mono ${reminderColor}`}>
                        <Clock className="w-3.5 h-3.5" /> {reminderLabel} (Due: {order.dueDate})
                      </span>
                    </div>
                    <h3 className="text-base font-bold text-slate-900 mt-1">
                      {order.unitBrand} {order.unitModel} — {order.damageType}
                    </h3>
                    <p className="text-xs text-slate-600 mt-1">
                      Customer: <strong className="text-slate-900">{order.customerName}</strong> (
                      <span className="font-mono">{order.customerPhone}</span>) · Status Pengerjaan:{' '}
                      <strong className="text-slate-900">{order.workStatus}</strong>
                    </p>
                    {order.techNotes && (
                      <p className="text-xs text-slate-600 mt-1.5">
                        Catatan teknisi: {order.techNotes}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => (isEditing ? setEditingId(null) : startEdit(order))}
                      className="h-9 px-3.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Wrench className="w-3.5 h-3.5" />
                      {isEditing ? 'Tutup Form' : 'Update Pengerjaan'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setTemplateOrderId(showTemplates ? null : order.id)
                      }
                      className="h-9 px-3.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      Template ke Customer
                    </button>
                  </div>
                </div>

                {/* Inline Progress Update Editor */}
                {isEditing && (
                  <div className="border-t border-slate-200 pt-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Status Pengerjaan
                      </label>
                      <select
                        value={draftStatus}
                        onChange={(e) => setDraftStatus(e.target.value as WorkStatus)}
                        className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm bg-white"
                      >
                        {WORK_STATUSES.map((ws) => (
                          <option key={ws} value={ws}>
                            {ws}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Update Due Date
                      </label>
                      <input
                        type="date"
                        value={draftDueDate}
                        onChange={(e) => setDraftDueDate(e.target.value)}
                        className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm font-mono"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Catatan Progres Teknis
                      </label>
                      <textarea
                        rows={2}
                        value={draftNotes}
                        onChange={(e) => setDraftNotes(e.target.value)}
                        placeholder="Hasil pengecekan mesin, kendala sparepart, atau hasil uji QC…"
                        className="w-full p-2.5 rounded-lg border border-slate-300 text-sm"
                      />
                    </div>
                    <div className="sm:col-span-3 flex gap-2">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => saveUpdate(order.id)}
                        className="h-9 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50"
                      >
                        {saving ? 'Menyimpan…' : 'Simpan Update Pengerjaan'}
                      </button>
                    </div>
                  </div>
                )}

                {/* Direct Customer WhatsApp Template Panel */}
                {showTemplates && (
                  <div className="border-t border-slate-200 pt-4 space-y-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          ['DIAGNOSA', 'Konfirmasi Diagnosa'],
                          ['TUNGGU_PART', 'Info Tunggu Sparepart'],
                          ['PROGRESS', 'Update Progress'],
                          ['SELESAI', 'Unit Selesai & Siap Ambil'],
                        ] as const
                      ).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setTemplateType(key)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                            templateType === key
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-800 leading-relaxed">
                      {previewMsg}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={toWaUrl(order.customerPhone, previewMsg)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-9 px-4 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        Kirim Langsung ke WhatsApp Customer
                      </a>
                      <button
                        type="button"
                        onClick={() => copyTemplate(order, templateType)}
                        className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        {copiedId === order.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-700" /> Tersalin
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" /> Salin Pesan
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
