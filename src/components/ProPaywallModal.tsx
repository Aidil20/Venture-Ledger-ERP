import React, { useEffect, useState } from 'react';
import { CheckCircle2, Clock, CreditCard, Lock, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { navigateToPath } from '../lib/legal-navigation';
import { PRO_MONTHLY_PRICE_IDR, formatSubscriptionExpiryID } from '../shared/subscription';
import { formatIDR } from '../shared/erp-engine';

export const ProPaywallModal: React.FC = () => {
  const {
    mode,
    activeCompany,
    subscription,
    paywallOpen,
    paywallFeature,
    closePaywall,
    startProCheckout,
    verifyProPayment,
  } = useErp();

  const [processing, setProcessing] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [pendingOrderId, setPendingOrderId] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [pendingNote, setPendingNote] = useState<string | null>(null);
  const [starterTierMode, setStarterTierMode] = useState(false);

  useEffect(() => {
    if (!paywallOpen) {
      setModalError(null);
      setPendingNote(null);
      return;
    }
    let cancelled = false;
    void fetch('/api/v1/billing/config')
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg: { starterTierMode?: boolean } | null) => {
        if (!cancelled && cfg) {
          setStarterTierMode(Boolean(cfg.starterTierMode));
        }
      })
      .catch(() => {
        // ignore config check errors
      });
    return () => {
      cancelled = true;
    };
  }, [paywallOpen]);

  if (!paywallOpen || mode !== 'auth' || !activeCompany) return null;

  const isRenewal = subscription.isProActive;

  const handlePay = async () => {
    setProcessing(true);
    setModalError(null);
    setPendingNote(null);
    try {
      const result = await startProCheckout();
      if (result.status === 'PENDING') {
        setPendingOrderId(result.orderId);
        setPendingNote(
          `Pembayaran order ${result.orderId} masih menunggu penyelesaian. Setelah transfer berhasil, klik "Verifikasi Status Pembayaran".`,
        );
      } else if (result.status === 'CLOSED') {
        setPendingOrderId(result.orderId);
        setPendingNote(
          'Jendela pembayaran Midtrans ditutup sebelum selesai. Anda dapat melanjutkan pembayaran atau memverifikasi status transaksi.',
        );
      } else {
        setPendingOrderId(null);
      }
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Gagal memulai pembayaran Midtrans.');
    } finally {
      setProcessing(false);
    }
  };

  const handleVerifyPending = async () => {
    if (!pendingOrderId) return;
    setVerifying(true);
    setModalError(null);
    try {
      const paid = await verifyProPayment(pendingOrderId);
      if (paid) {
        setPendingOrderId(null);
        setPendingNote(null);
      } else {
        setPendingNote(
          `Order ${pendingOrderId} belum berstatus lunas di Midtrans. Selesaikan pembayaran terlebih dahulu lalu coba cek ulang.`,
        );
      }
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Gagal memverifikasi transaksi.');
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pro-paywall-title"
    >
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-5 bg-slate-900 text-white flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-sky-500/20 border border-sky-400/30 text-sky-300 shrink-0 mt-0.5">
              {isRenewal ? <ShieldCheck className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
            </div>
            <div>
              <h2 id="pro-paywall-title" className="text-base font-semibold leading-snug">
                {isRenewal
                  ? 'Perpanjang Paket Pro (+30 Hari)'
                  : 'Aktifkan Paket Pro (Rp150.000/bulan)'}
              </h2>
              <p className="text-xs text-slate-300 mt-1">
                Entitas: <span className="font-semibold text-white">{activeCompany.name}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closePaywall}
            aria-label="Tutup jendela langganan Paket Pro"
            className="p-1.5 text-slate-400 hover:text-white rounded-md"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[82vh] overflow-y-auto">
          {/* Context Banner */}
          {!subscription.isProActive && paywallFeature && (
            <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950 leading-relaxed">
              <strong>Akses Read-Only Aktif:</strong> Fitur{' '}
              <span className="font-semibold">"{paywallFeature}"</span> memerlukan langganan Paket
              Pro aktif. Seluruh riwayat data pembukuan Anda tetap aman dan tetap dapat dilihat.
            </div>
          )}

          {/* Current Subscription Status Card */}
          <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-[11px] font-medium text-slate-500">Status Langganan Saat Ini</div>
              <div className="mt-1 flex items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded ${
                    subscription.isProActive
                      ? subscription.isTrial
                        ? 'bg-sky-100 text-sky-800'
                        : 'bg-emerald-100 text-emerald-800'
                      : 'bg-red-100 text-red-800'
                  }`}
                >
                  <Clock className="w-3 h-3" />
                  {subscription.isProActive
                    ? subscription.isTrial
                      ? `Uji Coba Gratis · ${subscription.daysLeft} hari tersisa`
                      : `Paket Pro Aktif · ${subscription.daysLeft} hari tersisa`
                    : 'Masa Aktif Berakhir (Read-Only)'}
                </span>
              </div>
            </div>
            <div className="text-right">
              <div className="text-[11px] text-slate-500">Berlaku s.d.</div>
              <div className="text-xs font-mono font-semibold text-slate-900 mt-0.5">
                {formatSubscriptionExpiryID(subscription.expiresAtIso)}
              </div>
            </div>
          </div>

          {/* Pricing Box */}
          <div className="p-4 rounded-lg border border-sky-200 bg-sky-50/50 space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <div>
                <div className="text-sm font-semibold text-slate-900">VentureLedger ERP Paket Pro</div>
                <div className="text-xs text-slate-600 mt-0.5">
                  Akses penuh 30 hari per entitas usaha · Tanpa biaya tersembunyi
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-lg font-bold font-mono tabular-nums text-slate-900">
                  {formatIDR(PRO_MONTHLY_PRICE_IDR)}
                </div>
                <div className="text-[11px] text-slate-500">/ 30 hari</div>
              </div>
            </div>

            {isRenewal && (
              <div className="text-[11px] text-sky-900 bg-white/80 border border-sky-200 rounded px-3 py-2">
                Perpanjangan awal otomatis menambah <strong>+30 hari</strong> di atas tanggal
                berakhir saat ini sehingga sisa masa aktif Anda tidak terpotong.
              </div>
            )}

            <ul className="space-y-1.5 text-xs text-slate-700 pt-1">
              {[
                'Input transaksi penjualan POS, pembelian FIFO & biaya tanpa batas',
                'Laporan Laba Rugi & Neraca SAK EMKM / SAK EP + Unduh PDF resmi',
                'Rekonsiliasi Fiskal V-Tax & Ekspor CSV/PDF Kertas Kerja Coretax DJP',
                'Kalkulator Tutup Buku & Pembagian Dividen V-Equity Multi-Pemilik',
              ].map((feat) => (
                <li key={feat} className="flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{feat}</span>
                </li>
              ))}
            </ul>
          </div>

          {starterTierMode && (
            <div className="p-3.5 rounded-lg bg-slate-100 border border-slate-300 text-xs text-slate-800 leading-relaxed">
              <strong>Mode Pra-Komersial (Firebase Starter Tier):</strong> Pembayaran dan aktivasi
              otomatis via webhook Midtrans sedang dinonaktifkan sementara hingga proyek di-upgrade ke
              Google Cloud ber-billing untuk peluncuran komersial. Seluruh masa Uji Coba Gratis 14
              hari tetap berjalan normal di database Anda.
            </div>
          )}

          {modalError && (
            <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 leading-relaxed">
              {modalError}
            </div>
          )}

          {pendingNote && (
            <div className="p-3.5 rounded-lg bg-sky-50 border border-sky-200 text-xs text-sky-900 leading-relaxed space-y-2">
              <p>{pendingNote}</p>
              {pendingOrderId && (
                <button
                  type="button"
                  disabled={verifying}
                  onClick={() => void handleVerifyPending()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-md"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${verifying ? 'animate-spin' : ''}`} />
                  {verifying ? 'Memeriksa...' : 'Verifikasi Status Pembayaran'}
                </button>
              )}
            </div>
          )}

          {/* Actions */}
          <div className="space-y-3 pt-1">
            <div className="flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={closePaywall}
                className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 border border-slate-300 rounded-md"
              >
                {subscription.isProActive ? 'Nanti Saja' : 'Lanjut Mode Read-Only'}
              </button>
              <button
                type="button"
                disabled={processing || starterTierMode}
                onClick={() => void handlePay()}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-md shadow-xs"
              >
                <CreditCard className="w-4 h-4" />
                {starterTierMode
                  ? 'Checkout Aktif Saat Produksi Komersial'
                  : processing
                  ? 'Menghubungkan Midtrans...'
                  : isRenewal
                  ? 'Perpanjang Paket Pro (Rp150.000)'
                  : 'Bayar Rp150.000 via Midtrans'}
              </button>
            </div>
            <p className="text-[11px] text-slate-500 text-right leading-relaxed">
              Pembayaran sekali bayar (tanpa auto-debit) melalui Midtrans. Dengan membayar, Anda
              menyetujui{' '}
              <a
                href="/syarat-ketentuan"
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    closePaywall();
                    navigateToPath('/syarat-ketentuan');
                  }
                }}
                className="font-medium text-sky-700 hover:text-sky-900 underline underline-offset-2"
              >
                Syarat &amp; Ketentuan
              </a>{' '}
              dan{' '}
              <a
                href="/kebijakan-refund"
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    closePaywall();
                    navigateToPath('/kebijakan-refund');
                  }
                }}
                className="font-medium text-sky-700 hover:text-sky-900 underline underline-offset-2"
              >
                Kebijakan Pengembalian Dana
              </a>
              .
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
