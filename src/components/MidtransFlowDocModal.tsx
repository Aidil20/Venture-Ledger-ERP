import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  FileDown,
  ImagePlus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { COMPANY_LEGAL_IDENTITY } from '../data/legal-documents';
import {
  type MidtransFlowScreenshotAsset,
  downloadMidtransOnboardingFlowPdf,
} from '../lib/pdf-export';
import { MIDTRANS_PRE_COMMERCIAL_STEPS } from '../shared/erp-engine';

const CHANNEL_PRESETS = [
  'QRIS / BCA Virtual Account',
  'QRIS (Semua e-Wallet & Mobile Banking)',
  'BCA Virtual Account',
  'Mandiri Virtual Account (Bill Payment)',
  'GoPay / QRIS Instan',
  'Kartu Kredit / Debit Online (Visa / Mastercard)',
];

async function readScreenshotAsset(file: File): Promise<MidtransFlowScreenshotAsset> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Gagal membaca berkas gambar.'));
      }
    };
    reader.onerror = () => reject(new Error('Gagal membaca berkas gambar.'));
    reader.readAsDataURL(file);
  });

  const dims = await new Promise<{ width: number; height: number; img: HTMLImageElement }>(
    (resolve, reject) => {
      const img = new Image();
      img.onload = () =>
        resolve({
          width: img.naturalWidth || 1280,
          height: img.naturalHeight || 720,
          img,
        });
      img.onerror = () => reject(new Error('Format gambar tidak valid atau rusak.'));
      img.src = rawDataUrl;
    },
  );

  const mime = file.type.toLowerCase();
  if (mime === 'image/png') {
    return {
      dataUrl: rawDataUrl,
      format: 'PNG',
      width: dims.width,
      height: dims.height,
      fileName: file.name,
    };
  }
  if (mime === 'image/jpeg' || mime === 'image/jpg') {
    return {
      dataUrl: rawDataUrl,
      format: 'JPEG',
      width: dims.width,
      height: dims.height,
      fileName: file.name,
    };
  }

  // Normalize WEBP or other browser-decodable formats to PNG for jsPDF compatibility
  const canvas = document.createElement('canvas');
  canvas.width = dims.width;
  canvas.height = dims.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Gagal mengonversi gambar ke format PNG.');
  }
  ctx.drawImage(dims.img, 0, 0, dims.width, dims.height);
  return {
    dataUrl: canvas.toDataURL('image/png'),
    format: 'PNG',
    width: dims.width,
    height: dims.height,
    fileName: file.name,
  };
}

export const MidtransFlowDocModal: React.FC = () => {
  const {
    activeCompany,
    subscription,
    midtransFlowDocOpen,
    closeMidtransFlowDoc,
    openPaywall,
    notify,
  } = useErp();

  const [appUrl, setAppUrl] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.origin : 'https://ventureledger.ventuream.id',
  );
  const [sampleOrderId, setSampleOrderId] = useState<string>(
    subscription.lastOrderId || 'PRECOM-UMKM-202612-1042',
  );
  const [sampleChannelLabel, setSampleChannelLabel] = useState<string>(CHANNEL_PRESETS[0]);
  const [screenshots, setScreenshots] = useState<
    Partial<Record<1 | 2 | 3 | 4, MidtransFlowScreenshotAsset>>
  >({});
  const [loadingStep, setLoadingStep] = useState<1 | 2 | 3 | 4 | null>(null);
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    if (subscription.lastOrderId) {
      setSampleOrderId(subscription.lastOrderId);
    }
  }, [subscription.lastOrderId]);

  if (!midtransFlowDocOpen) return null;

  const companyName = activeCompany?.name || COMPANY_LEGAL_IDENTITY.brandName;
  const uploadedCount = Object.values(screenshots).filter(Boolean).length;

  const handleUploadStep = async (
    stepNum: 1 | 2 | 3 | 4,
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLoadingStep(stepNum);
    try {
      const asset = await readScreenshotAsset(file);
      setScreenshots((prev) => ({ ...prev, [stepNum]: asset }));
      notify('success', `Screenshot Tahap ${stepNum} (${file.name}) berhasil dilampirkan.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal memuat screenshot.');
    } finally {
      setLoadingStep(null);
    }
  };

  const handleRemoveStep = (stepNum: 1 | 2 | 3 | 4) => {
    setScreenshots((prev) => {
      const next = { ...prev };
      delete next[stepNum];
      return next;
    });
  };

  const handleDownloadPdf = () => {
    setGenerating(true);
    try {
      const fileName = downloadMidtransOnboardingFlowPdf({
        appUrl,
        companyName,
        sampleOrderId,
        sampleChannelLabel,
        screenshots,
      });
      notify(
        'success',
        `Dokumen PDF "${fileName}" berhasil diunduh dan siap diunggah ke Formulir Onboarding Midtrans.`,
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal membuat dokumen PDF flow Midtrans.');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="midtrans-flow-doc-title"
    >
      <div className="w-full max-w-3xl bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-start justify-between gap-4 shrink-0">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="midtrans-flow-doc-title" className="text-base font-semibold">
                Dokumen Flow Transaksi &amp; Checkout Midtrans (PDF)
              </h2>
              <span className="px-2 py-0.5 text-[10px] font-semibold bg-amber-400/20 text-amber-200 border border-amber-400/40 rounded">
                Onboarding Pra-Komersial
              </span>
            </div>
            <p className="text-xs text-slate-300 mt-1">
              Siapkan lampiran resmi step-by-step dari pemesanan hingga pembayaran lunas untuk
              Formulir Data Tambahan Onboarding Midtrans.
            </p>
          </div>
          <button
            type="button"
            onClick={closeMidtransFlowDoc}
            aria-label="Tutup pembuat dokumen flow Midtrans"
            className="p-1.5 text-slate-400 hover:text-white rounded-md shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5 overflow-y-auto flex-1">
          <div className="p-3.5 rounded-lg bg-sky-50 border border-sky-200 text-xs text-sky-950 leading-relaxed flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="space-y-0.5">
              <div className="font-semibold flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                <span>Otomatisasi Pratinjau UI &amp; Lampiran Screenshot Opsional</span>
              </div>
              <p className="text-sky-900">
                Tahap yang belum diunggahi screenshot asli otomatis menampilkan pratinjau layar
                vektor resolusi tinggi. Anda dapat menjalankan Simulator Checkout terlebih dahulu untuk
                mengambil tangkapan layar asli, lalu mengunggahnya di bawah.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                closeMidtransFlowDoc();
                openPaywall('Uji Checkout Midtrans Pra-Komersial');
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md whitespace-nowrap shrink-0"
            >
              <CreditCard className="w-3.5 h-3.5" />
              Buka Simulator Checkout
            </button>
          </div>

          {/* Metadata Parameters */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="flow-app-url" className="block text-xs font-medium text-slate-700 mb-1">
                URL Aplikasi Live
              </label>
              <input
                id="flow-app-url"
                type="url"
                value={appUrl}
                onChange={(e) => setAppUrl(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label
                htmlFor="flow-order-id"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Order ID Contoh / Uji
              </label>
              <input
                id="flow-order-id"
                type="text"
                value={sampleOrderId}
                onChange={(e) => setSampleOrderId(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label
                htmlFor="flow-channel"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Kanal Pembayaran Contoh
              </label>
              <select
                id="flow-channel"
                value={sampleChannelLabel}
                onChange={(e) => setSampleChannelLabel(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                {CHANNEL_PRESETS.map((preset) => (
                  <option key={preset} value={preset}>
                    {preset}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 4 Step Cards */}
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-900">
                4 Tahap Alur Transaksi Step-by-Step ({uploadedCount}/4 screenshot asli terlampir)
              </span>
              <span className="text-slate-500">Format: PNG, JPG, atau WEBP</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {MIDTRANS_PRE_COMMERCIAL_STEPS.map((step) => {
                const asset = screenshots[step.stepNumber];
                const isLoading = loadingStep === step.stepNumber;
                const inputId = `midtrans-step-upload-${step.stepNumber}`;

                return (
                  <div
                    key={step.stepNumber}
                    className="p-4 rounded-lg border border-slate-200 bg-slate-50/70 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="px-2 py-0.5 text-[11px] font-semibold bg-slate-900 text-white rounded">
                          Tahap {step.stepNumber}
                        </span>
                        {asset ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Screenshot Terlampir
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-500">
                            Pratinjau Vektor Otomatis
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-semibold text-slate-900">{step.title}</div>
                      <p className="text-[11px] text-slate-600 leading-relaxed">{step.summary}</p>
                    </div>

                    {asset ? (
                      <div className="space-y-2">
                        <div className="h-28 w-full rounded border border-slate-300 bg-white overflow-hidden flex items-center justify-center">
                          <img
                            src={asset.dataUrl}
                            alt={`Screenshot ${step.title}`}
                            className="max-h-full max-w-full object-contain"
                          />
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600">
                          <span className="truncate font-mono">
                            {asset.fileName || `Tahap-${step.stepNumber}.${asset.format.toLowerCase()}`}{' '}
                            ({asset.width}x{asset.height})
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <label
                              htmlFor={inputId}
                              className="cursor-pointer px-2 py-1 text-[11px] font-medium text-sky-700 bg-sky-50 hover:bg-sky-100 rounded border border-sky-200"
                            >
                              Ganti
                            </label>
                            <button
                              type="button"
                              onClick={() => handleRemoveStep(step.stepNumber)}
                              aria-label={`Hapus screenshot Tahap ${step.stepNumber}`}
                              className="p-1 text-slate-500 hover:text-red-600 rounded"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <label
                        htmlFor={inputId}
                        className="cursor-pointer flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-dashed border-slate-300 rounded-md transition-colors"
                      >
                        <ImagePlus className="w-4 h-4 text-sky-600 shrink-0" />
                        <span>
                          {isLoading
                            ? 'Memuat gambar...'
                            : `Unggah Screenshot Tahap ${step.stepNumber} (Opsional)`}
                        </span>
                      </label>
                    )}

                    <input
                      id={inputId}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => void handleUploadStep(step.stepNumber, e)}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-[11px] text-slate-500">
            Merchant: <strong className="text-slate-800">{COMPANY_LEGAL_IDENTITY.companyLegalName}</strong>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={closeMidtransFlowDoc}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-md"
            >
              Tutup
            </button>
            <button
              type="button"
              disabled={generating}
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-md whitespace-nowrap"
            >
              <FileDown className="w-4 h-4" />
              {generating ? 'Menyusun PDF...' : 'Unduh Dokumen Flow Transaksi (PDF)'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
