import React, { useState } from 'react';
import { MessageSquare, Send } from 'lucide-react';
import { formatDateTime, makeDocId, ROLE_LABELS } from '../constants';
import { formatDbError, patchRecord } from '../dbClient';
import type { CatalogRequest, CatalogRequestMessage, UserProfile } from '../types';

interface Props {
  request: CatalogRequest;
  currentUser: UserProfile;
  placeholder?: string;
}

export const RequestDiscussionThread: React.FC<Props> = ({
  request,
  currentUser,
  placeholder = 'Tulis pesan diskusi atau permintaan revisi…',
}) => {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const messages = Array.isArray(request.messages) ? request.messages : [];
  const canReply = request.status === 'PENDING_SL';

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    const cleanText = draft.trim();
    if (!cleanText || !canReply || sending) return;

    setSending(true);
    setErrorMsg(null);
    const nextMessage: CatalogRequestMessage = {
      id: makeDocId('msg'),
      senderUid: currentUser.uid,
      senderName: currentUser.displayName,
      senderRole: currentUser.role,
      text: cleanText.slice(0, 600),
      createdAtIso: new Date().toISOString(),
    };

    try {
      await patchRecord('catalogRequests', request.id, {
        messages: [...messages, nextMessage],
      });
      setDraft('');
    } catch (err) {
      setErrorMsg(formatDbError(err, 'Gagal mengirim pesan diskusi.'));
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
          <MessageSquare className="w-3.5 h-3.5 text-slate-700 shrink-0" />
          <span>Diskusi Pengajuan (Pemohon ↔ Store Leader)</span>
          <span className="font-mono tabular-nums font-medium text-slate-500">
            ({messages.length})
          </span>
        </div>
        {!canReply && (
          <span className="text-[11px] text-slate-500">
            Diskusi selesai ({request.status === 'APPROVED' ? 'Disetujui' : request.status === 'REJECTED' ? 'Ditolak' : 'Dibatalkan'})
          </span>
        )}
      </div>

      {messages.length === 0 ? (
        <p className="text-xs text-slate-500 py-2">
          Belum ada pesan diskusi. Gunakan kolom ini bila ada detail barang, harga, atau barcode yang perlu diubah sebelum Store Leader menyetujui.
        </p>
      ) : (
        <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
          {messages.map((m) => {
            const isMine = m.senderUid === currentUser.uid;
            return (
              <div
                key={m.id}
                className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
              >
                <div className="text-[11px] text-slate-500 mb-0.5 px-1">
                  <span className="font-semibold text-slate-700">{m.senderName}</span> ·{' '}
                  {ROLE_LABELS[m.senderRole] || m.senderRole} ·{' '}
                  <span className="font-mono tabular-nums">
                    {formatDateTime(m.createdAtIso)}
                  </span>
                </div>
                <div
                  className={`max-w-[85%] rounded-xl px-3.5 py-2 text-xs leading-relaxed whitespace-pre-wrap break-words ${
                    isMine
                      ? 'bg-slate-900 text-white'
                      : 'bg-white border border-slate-200 text-slate-800'
                  }`}
                >
                  {m.text}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {errorMsg && (
        <p className="text-xs text-red-700">{errorMsg}</p>
      )}

      {canReply && (
        <form onSubmit={handleSend} className="flex items-center gap-2 pt-1">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={placeholder}
            maxLength={600}
            className="flex-1 min-w-0 h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:outline-2 focus:outline-slate-900"
          />
          <button
            type="submit"
            disabled={sending || draft.trim().length === 0}
            className="h-9 px-3.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Send className="w-3.5 h-3.5 shrink-0" />
            <span>{sending ? 'Mengirim…' : 'Kirim'}</span>
          </button>
        </form>
      )}
    </div>
  );
};
