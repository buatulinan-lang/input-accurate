import React, { useState } from 'react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { Bell, CheckCheck, Send } from 'lucide-react';
import { BRANCHES, formatDateTime, makeDocId } from '../constants';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { NotificationPriority, PushNotification, UserProfile } from '../types';

interface Props {
  user: UserProfile;
  notifications: PushNotification[];
  canSendBroadcast: boolean;
}

export const NotificationsView: React.FC<Props> = ({
  user,
  notifications,
  canSendBroadcast,
}) => {
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [priority, setPriority] = useState<NotificationPriority>('IMPORTANT');
  const [targetBranch, setTargetBranch] = useState<string>('Semua Cabang');
  const [targetRole, setTargetRole] = useState<string>('Semua Tim');
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [browserPerm, setBrowserPerm] = useState<string>(
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );

  async function enableBrowserPush() {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    const perm = await Notification.requestPermission();
    setBrowserPerm(perm);
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (title.trim().length < 2 || message.trim().length < 2) return;
    setSending(true);
    setFeedback(null);
    const id = makeDocId('notif');
    try {
      await setDoc(doc(db, 'notifications', id), {
        title: title.trim().slice(0, 120),
        message: message.trim().slice(0, 600),
        priority,
        targetBranch,
        targetRole,
        senderUid: user.uid,
        senderName: user.displayName,
        senderRole: user.role,
        readByUids: [user.uid],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setTitle('');
      setMessage('');
      setFeedback(`Notifikasi berhasil dikirim ke ${targetRole} · ${targetBranch}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `notifications/${id}`);
    } finally {
      setSending(false);
    }
  }

  async function markAsRead(notif: PushNotification) {
    if (notif.readByUids.includes(user.uid)) return;
    const updated = [...notif.readByUids, user.uid].slice(0, 50);
    try {
      await updateDoc(doc(db, 'notifications', notif.id), {
        readByUids: updated,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `notifications/${notif.id}`);
    }
  }

  const visibleNotifs = notifications.filter((n) => {
    if (user.role === 'SUPERADMIN' || user.role === 'STORE_LEADER') return true;
    const branchOk = n.targetBranch === 'Semua Cabang' || n.targetBranch === user.branch;
    const roleOk =
      n.targetRole === 'Semua Tim' ||
      (n.targetRole === 'Crew Store' && user.role === 'CREW_STORE') ||
      (n.targetRole === 'Teknisi' && user.role === 'TEKNISI') ||
      (n.targetRole === 'Purchasing' && user.role === 'PURCHASING');
    return branchOk && roleOk;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Komunikasi Manajerial ke Tim Toko · Real-time Push
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">
            Push Notifikasi Manajerial
          </h1>
        </div>
        {browserPerm === 'default' && (
          <button
            type="button"
            onClick={enableBrowserPush}
            className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 inline-flex items-center gap-1.5"
          >
            <Bell className="w-3.5 h-3.5" /> Aktifkan Notifikasi Browser
          </button>
        )}
      </div>

      {canSendBroadcast && (
        <form
          onSubmit={handleSend}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <h2 className="text-base font-bold text-slate-900">
            Kirim Broadcast Push Notifikasi ke Tim Toko
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Prioritas</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as NotificationPriority)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option value="NORMAL">Normal · Informasi</option>
                <option value="IMPORTANT">Penting · Tindak Lanjut</option>
                <option value="URGENT">Darurat · Segera</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Target Cabang
              </label>
              <select
                value={targetBranch}
                onChange={(e) => setTargetBranch(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option value="Semua Cabang">Semua Cabang</option>
                {BRANCHES.map((b) => (
                  <option key={b} value={b}>
                    Cabang {b}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Target Divisi</label>
              <select
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option value="Semua Tim">Semua Tim Toko</option>
                <option value="Crew Store">Crew Store</option>
                <option value="Teknisi">Teknisi</option>
                <option value="Purchasing">Purchasing</option>
              </select>
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Judul Instruksi / Pengumuman
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Mis. Promo Bundling Weekend / Pengingat Penutupan PP Harian"
                required
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Isi Pesan Manajerial
              </label>
              <textarea
                rows={3}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Tulis instruksi operasional yang jelas untuk tim di cabang…"
                required
                className="w-full p-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
          </div>

          {feedback && <p className="text-xs font-semibold text-emerald-700">{feedback}</p>}

          <button
            type="submit"
            disabled={sending}
            className="h-10 px-5 rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 inline-flex items-center gap-2 disabled:opacity-50"
          >
            <Send className="w-4 h-4" />
            {sending ? 'Mengirim…' : 'Kirim Push Notifikasi'}
          </button>
        </form>
      )}

      {/* Notification Feed */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900">
            Kotak Masuk Instruksi Manajerial ({visibleNotifs.length})
          </h2>
        </div>
        {visibleNotifs.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Belum ada notifikasi dari manajerial untuk cabang Anda.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {visibleNotifs.map((n) => {
              const isRead = n.readByUids.includes(user.uid);
              return (
                <div
                  key={n.id}
                  className={`p-5 flex flex-wrap items-start justify-between gap-4 ${
                    isRead ? 'bg-white' : 'bg-slate-50/90'
                  }`}
                >
                  <div className="space-y-1.5 max-w-2xl">
                    <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
                      <span
                        className={
                          n.priority === 'URGENT'
                            ? 'text-red-700 font-bold'
                            : n.priority === 'IMPORTANT'
                            ? 'text-amber-700 font-semibold'
                            : 'text-slate-600 font-medium'
                        }
                      >
                        {n.priority === 'URGENT'
                          ? 'Darurat'
                          : n.priority === 'IMPORTANT'
                          ? 'Penting'
                          : 'Informasi'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{n.targetBranch}</span>
                      <span aria-hidden="true">·</span>
                      <span>{n.targetRole}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatDateTime(n.createdAt)}</span>
                    </div>
                    <h3 className="text-sm font-bold text-slate-900">{n.title}</h3>
                    <p className="text-sm text-slate-700 leading-relaxed">{n.message}</p>
                    <div className="text-xs text-slate-500">
                      Dari: <strong className="text-slate-800">{n.senderName}</strong> ({n.senderRole})
                      · Dibaca oleh <span className="font-mono">{n.readByUids.length}</span> staf
                    </div>
                  </div>

                  <div className="shrink-0">
                    {isRead ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                        <CheckCheck className="w-4 h-4" /> Sudah Dibaca
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => markAsRead(n)}
                        className="h-9 px-3.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 whitespace-nowrap"
                      >
                        Tandai Dibaca &amp; Dipahami
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
