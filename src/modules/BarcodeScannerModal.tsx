import React, { useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { AlertCircle, Camera, ImageUp, RefreshCw, X } from 'lucide-react';

interface Props {
  open: boolean;
  onClose: () => void;
  onDetected: (code: string) => void;
}

const SUPPORTED_FORMATS = [
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.CODE_93,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.ITF,
  Html5QrcodeSupportedFormats.CODABAR,
  Html5QrcodeSupportedFormats.QR_CODE,
];

export const BarcodeScannerModal: React.FC<Props> = ({ open, onClose, onDetected }) => {
  const reactId = useId();
  const readerId = `barcode-reader-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const detectedRef = useRef(false);
  const onDetectedRef = useRef(onDetected);
  const onCloseRef = useRef(onClose);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [starting, setStarting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [scanningFile, setScanningFile] = useState(false);

  onDetectedRef.current = onDetected;
  onCloseRef.current = onClose;

  async function stopScannerSafely() {
    const inst = scannerRef.current;
    if (!inst) return;
    try {
      if (inst.isScanning) {
        await inst.stop();
      }
    } catch {
      // Abaikan jika stream kamera sudah berhenti
    }
    try {
      inst.clear();
    } catch {
      // Abaikan error pembersihan DOM
    }
    scannerRef.current = null;
  }

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    detectedRef.current = false;
    setErrorMsg(null);
    setStarting(true);

    const startCamera = async () => {
      await stopScannerSafely();
      if (cancelled) return;

      try {
        const scanner = new Html5Qrcode(readerId, {
          formatsToSupport: SUPPORTED_FORMATS,
          verbose: false,
        });
        scannerRef.current = scanner;

        await scanner.start(
          { facingMode },
          {
            fps: 10,
            qrbox: { width: 260, height: 140 },
            aspectRatio: 1.5,
          },
          (decodedText) => {
            if (detectedRef.current) return;
            const clean = decodedText.trim();
            if (!clean) return;
            detectedRef.current = true;
            void stopScannerSafely().finally(() => {
              onDetectedRef.current(clean);
              onCloseRef.current();
            });
          },
          () => {
            // Frame tanpa barcode, lanjutkan pemindaian
          }
        );

        if (!cancelled) {
          setStarting(false);
        }
      } catch (err) {
        if (cancelled) return;
        setStarting(false);
        const msg = err instanceof Error ? err.message : String(err || '');
        if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('notallowed')) {
          setErrorMsg(
            'Izin kamera ditolak oleh browser. Izinkan akses kamera di pengaturan browser atau gunakan tombol "Foto Barcode" di bawah.'
          );
        } else if (msg.toLowerCase().includes('notfound') || msg.toLowerCase().includes('no camera')) {
          setErrorMsg(
            'Kamera tidak ditemukan pada perangkat ini. Gunakan tombol "Foto Barcode" untuk membaca barcode dari gambar.'
          );
        } else {
          setErrorMsg(
            'Kamera langsung belum bisa dibuka pada perangkat/browser ini. Pastikan halaman memakai HTTPS atau gunakan tombol "Foto Barcode".'
          );
        }
      }
    };

    const timer = setTimeout(() => {
      void startCamera();
    }, 80);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      void stopScannerSafely();
    };
  }, [open, facingMode, readerId]);

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setScanningFile(true);
    setErrorMsg(null);
    try {
      await stopScannerSafely();
      const scanner = new Html5Qrcode(readerId, {
        formatsToSupport: SUPPORTED_FORMATS,
        verbose: false,
      });
      scannerRef.current = scanner;
      const decoded = await scanner.scanFile(file, false);
      await stopScannerSafely();
      const clean = decoded.trim();
      if (clean) {
        onDetected(clean);
        onClose();
      } else {
        setErrorMsg('Barcode tidak terbaca dari foto. Pastikan gambar jelas dan tidak buram.');
      }
    } catch {
      setErrorMsg(
        'Barcode tidak terdeteksi pada foto tersebut. Coba foto ulang dengan pencahayaan terang dan fokus ke garis barcode.'
      );
    } finally {
      setScanningFile(false);
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/70 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Scan Barcode Kamera"
    >
      <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full overflow-hidden shadow-xl">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Camera className="w-4 h-4 text-slate-900 shrink-0" />
            <h3 className="text-sm font-bold text-slate-900 truncate">
              Scan Barcode dengan Kamera
            </h3>
          </div>
          <button
            type="button"
            aria-label="Tutup scanner"
            onClick={() => {
              void stopScannerSafely().finally(onClose);
            }}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="relative rounded-xl overflow-hidden bg-slate-950 min-h-[240px] flex items-center justify-center">
            <div id={readerId} className="w-full" />
            {starting && !errorMsg && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/80 text-white text-xs">
                <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                <span>Mengaktifkan kamera belakang…</span>
              </div>
            )}
          </div>

          <p className="text-xs text-slate-600 text-center">
            Arahkan kamera ke garis barcode produk (EAN-13, Code 128, UPC, atau QR). Hasil akan otomatis masuk ke kolom Barcode.
          </p>

          {errorMsg && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))}
              className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Ganti Kamera
            </button>

            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleFileUpload}
                className="hidden"
              />
              <button
                type="button"
                disabled={scanningFile}
                onClick={() => fileInputRef.current?.click()}
                className="h-9 px-3 rounded-lg border border-slate-300 bg-slate-50 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <ImageUp className="w-3.5 h-3.5" />
                {scanningFile ? 'Membaca Foto…' : 'Foto Barcode'}
              </button>

              <button
                type="button"
                onClick={() => {
                  void stopScannerSafely().finally(onClose);
                }}
                className="h-9 px-3.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 whitespace-nowrap"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
