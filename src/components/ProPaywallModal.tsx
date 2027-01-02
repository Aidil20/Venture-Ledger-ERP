import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  FileDown,
  Lock,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { navigateToPath } from '../lib/legal-navigation';
import { PRO_MONTHLY_PRICE_IDR, formatSubscriptionExpiryID } from '../shared/subscription';
import {
  type MidtransPreCommercialChannel,
  type PreCommercialMidtransOrder,
  formatIDR,
} from '../shared/erp-engine';

type FlowStage = 'ORDER' | 'SNAP_SELECT' | 'SNAP_INSTRUCTION' | 'RECEIPT';

const PAYMENT_CHANNELS: Array<{
  id: MidtransPreCommercialChannel;
  label: string;
  subtitle: string;
  kind: 'QR' | 'VA' | 'EWALLET' | 'CARD';
}> = [
  {
    id: 'QRIS',
    label: 'QRIS (Semua e-Wallet & Mobile Banking)',
    subtitle: 'BCA Mobile, Livin, BRImo, GoPay, OVO, Dana, ShopeePay',
    kind: 'QR',
  },
  {
    id: 'BCA_VA',
    label: 'BCA Virtual Account',
    subtitle: 'Transfer otomatis via m-BCA / KlikBCA / ATM BCA',
    kind: 'VA',
  },
  {
    id: 'MANDIRI_VA',
    label: 'Mandiri Virtual Account (Bill Payment)',
    subtitle: 'Transfer otomatis via Livin’ by Mandiri',
    kind: 'VA',
  },
  {
    id: 'GOPAY',
    label: 'GoPay / QRIS Instan',
    subtitle: 'Konfirmasi instan dari aplikasi Gojek / GoPay',
    kind: 'EWALLET',
  },
  {
    id: 'CREDIT_CARD',
    label: 'Kartu Kredit / Debit Online (Visa / Mastercard)',
    subtitle: 'Verifikasi 3DS OTP sekali bayar tanpa auto-debit',
    kind: 'CARD',
  },
];

export const ProPaywallModal: React.FC = () => {
  const {
    mode,
    activeCompany,
    subscription,
    paywallOpen,
    paywallFeature,
    closePaywall,
    openMidtransFlowDoc,
    pendingProOrderId,
    checkingPendingOrder,
    checkPendingProOrder,
    startProCheckout,
    verifyProPayment,
    notify,
  } = useErp();

  const [stage, setStage] = useState<FlowStage>('ORDER');
  const [processing, setProcessing] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [pendingOrderId, setPendingOrderId] = useState<string | null>(null);
  const [simOrder, setSimOrder] = useState<PreCommercialMidtransOrder | null>(null);
  const [selectedChannel, setSelectedChannel] = useState<MidtransPreCommercialChannel>('QRIS');
  const [settledTimestamp, setSettledTimestamp] = useState<string>('');
  const [modalError, setModalError] = useState<string | null>(null);
  const [pendingNote, setPendingNote] = useState<string | null>(null);
  const [midtransConfigured, setMidtransConfigured] = useState(false);
  const [midtransIsProduction, setMidtransIsProduction] = useState(false);
  const [midtransConfigIssue, setMidtransConfigIssue] = useState<string | null>(null);
  const [serverKeyValid, setServerKeyValid] = useState(false);
  const [clientKeyValid, setClientKeyValid] = useState(false);
  const [clientKeyKind, setClientKeyKind] = useState<string>('EMPTY');
  const [configFetchError, setConfigFetchError] = useState<string | null>(null);
  const [lastPaidOrderId, setLastPaidOrderId] = useState<string | null>(null);

  useEffect(() => {
    if (!paywallOpen) {
      setStage('ORDER');
      setSimOrder(null);
      setModalError(null);
      setPendingNote(null);
      setPendingOrderId(null);
      setLastPaidOrderId(null);
      setSettledTimestamp('');
      setConfigFetchError(null);
      return;
    }
    let cancelled = false;
    setConfigFetchError(null);
    void fetch('/api/v1/billing/config')
      .then(async (r) => {
        const raw = await r.text();
        if (!r.ok) {
          throw new Error(`Endpoint API /api/v1/billing/config gagal (HTTP ${r.status}).`);
        }
        return JSON.parse(raw) as {
          configured?: boolean;
          isProduction?: boolean;
          configIssue?: string | null;
          serverKeyValid?: boolean;
          clientKeyValid?: boolean;
          clientKeyKind?: string;
        };
      })
      .then((cfg) => {
        if (!cancelled && cfg) {
          setMidtransConfigured(Boolean(cfg.configured));
          setMidtransIsProduction(Boolean(cfg.isProduction));
          setMidtransConfigIssue(cfg.configIssue ?? null);
          setServerKeyValid(Boolean(cfg.serverKeyValid));
          setClientKeyValid(Boolean(cfg.clientKeyValid));
          setClientKeyKind(cfg.clientKeyKind ?? 'EMPTY');
          setConfigFetchError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setConfigFetchError(
            err instanceof Error
              ? err.message
              : 'Gagal menghubungi endpoint server (/api/v1/billing/config).',
          );
        }
      });

    if (mode === 'auth') {
      void checkPendingProOrder({ silent: true }).then((result) => {
        if (cancelled) return;
        if (result.status === 'PAID' && result.orderId) {
          setLastPaidOrderId(result.orderId);
          setPendingOrderId(null);
          setPendingNote(null);
          setSettledTimestamp(new Date().toLocaleString('id-ID'));
          setStage('RECEIPT');
        } else if (result.status === 'PENDING' && result.orderId) {
          setPendingOrderId(result.orderId);
          setPendingNote(
            `Pembayaran order ${result.orderId} masih menunggu penyelesaian di Midtrans. Setelah transfer berhasil, klik "Verifikasi Status Pembayaran".`,
          );
        }
      });
    }

    return () => {
      cancelled = true;
    };
  }, [paywallOpen, mode, checkPendingProOrder]);

  useEffect(() => {
    if (!paywallOpen) return;
    if (pendingProOrderId && !pendingOrderId && stage === 'ORDER') {
      setPendingOrderId(pendingProOrderId);
      setPendingNote(
        `Pembayaran order ${pendingProOrderId} masih menunggu penyelesaian di Midtrans. Setelah transfer berhasil, klik "Verifikasi Status Pembayaran".`,
      );
    }
  }, [paywallOpen, pendingProOrderId, pendingOrderId, stage]);

  if (!paywallOpen || !activeCompany) return null;

  const isSandboxLiveReady = mode === 'auth' && midtransConfigured;
  const isSandboxAwaitingKeys = mode === 'auth' && !midtransConfigured && !configFetchError;
  const isDemoLocal = mode !== 'auth';
  const isRenewal = subscription.isProActive;
  const activeChannelMeta =
    PAYMENT_CHANNELS.find((c) => c.id === selectedChannel) ?? PAYMENT_CHANNELS[0];

  const handlePay = async () => {
    setProcessing(true);
    setModalError(null);
    setPendingNote(null);
    try {
      const result = await startProCheckout();
      if (result.status === 'SIMULATOR' && result.simulationOrder) {
        setSimOrder(result.simulationOrder);
        setStage('SNAP_SELECT');
      } else if (result.status === 'PAID') {
        setLastPaidOrderId(result.orderId);
        setSettledTimestamp(new Date().toLocaleString('id-ID'));
        setStage('RECEIPT');
      } else if (result.status === 'PENDING') {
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
        setLastPaidOrderId(pendingOrderId);
        setPendingOrderId(null);
        setPendingNote(null);
        setSettledTimestamp(new Date().toLocaleString('id-ID'));
        setStage('RECEIPT');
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

  const handleSimulateSettlement = async () => {
    if (!simOrder) return;
    setVerifying(true);
    setModalError(null);
    try {
      const paid = await verifyProPayment(simOrder.orderId, activeChannelMeta.label);
      if (paid) {
        setSettledTimestamp(new Date().toLocaleString('id-ID'));
        setStage('RECEIPT');
      }
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : 'Gagal memverifikasi simulasi pembayaran.',
      );
    } finally {
      setVerifying(false);
    }
  };

  const handleCopyCode = (val: string) => {
    void navigator.clipboard
      ?.writeText(val)
      .then(() => notify('info', `Kode pembayaran ${val} disalin.`))
      .catch(() => undefined);
  };

  const stepIndex =
    stage === 'ORDER' ? 1 : stage === 'SNAP_SELECT' ? 2 : stage === 'SNAP_INSTRUCTION' ? 3 : 4;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pro-paywall-title"
    >
      <div className="w-full max-w-xl bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-sky-500/20 border border-sky-400/30 text-sky-300 shrink-0 mt-0.5">
              {stage === 'RECEIPT' ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-300" />
              ) : isRenewal ? (
                <ShieldCheck className="w-5 h-5" />
              ) : (
                <Lock className="w-5 h-5" />
              )}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="pro-paywall-title" className="text-base font-semibold leading-snug">
                  {stage === 'ORDER'
                    ? isRenewal
                      ? 'Perpanjang Paket Pro (+30 Hari)'
                      : 'Aktifkan Paket Pro (Rp150.000/bulan)'
                    : stage === 'SNAP_SELECT'
                    ? 'Midtrans Snap — Pilih Metode Pembayaran'
                    : stage === 'SNAP_INSTRUCTION'
                    ? `Instruksi Bayar — ${activeChannelMeta.label}`
                    : 'Pembayaran Lunas (Settlement)'}
                </h2>
                <span
                  className={`px-2 py-0.5 text-[10px] font-semibold border rounded ${
                    isSandboxLiveReady
                      ? 'bg-emerald-400/20 text-emerald-200 border-emerald-400/40'
                      : 'bg-amber-400/20 text-amber-200 border-amber-400/40'
                  }`}
                >
                  {isSandboxLiveReady
                    ? midtransIsProduction
                      ? 'Midtrans Live'
                      : 'Mode Sandbox'
                    : isSandboxAwaitingKeys
                    ? midtransIsProduction
                      ? 'Live (Perlu Kunci)'
                      : 'Sandbox (Menunggu Kunci)'
                    : isDemoLocal
                    ? 'Simulasi Demo Lokal'
                    : 'Midtrans Live'}
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-1">
                Entitas: <span className="font-semibold text-white">{activeCompany.name}</span>
                {mode === 'demo' ? ' · Lingkungan Uji Demo' : ''}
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

        {/* Step Indicator Strip */}
        <div className="px-6 py-2.5 bg-slate-100 border-b border-slate-200 grid grid-cols-4 gap-2 text-[11px]">
          {[
            { num: 1, label: '1. Pesanan' },
            { num: 2, label: '2. Pilih Kanal' },
            { num: 3, label: '3. Bayar Snap' },
            { num: 4, label: '4. Settlement' },
          ].map((item) => {
            const active = item.num === stepIndex;
            const done = item.num < stepIndex;
            return (
              <div
                key={item.num}
                className={`px-2 py-1 rounded text-center font-medium truncate ${
                  active
                    ? 'bg-sky-600 text-white'
                    : done
                    ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                    : 'bg-white text-slate-500 border border-slate-200'
                }`}
              >
                {item.label}
              </div>
            );
          })}
        </div>

        <div className="p-6 space-y-5 max-h-[78vh] overflow-y-auto">
          {stage === 'ORDER' && (
            <>
              {!subscription.isProActive && paywallFeature && mode === 'auth' && (
                <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950 leading-relaxed">
                  <strong>Akses Read-Only Aktif:</strong> Fitur{' '}
                  <span className="font-semibold">"{paywallFeature}"</span> memerlukan langganan
                  Paket Pro aktif. Seluruh riwayat data pembukuan Anda tetap aman dan tetap dapat
                  dilihat.
                </div>
              )}

              {/* Current Subscription Status Card */}
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-[11px] font-medium text-slate-500">
                    Status Langganan Saat Ini
                  </div>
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
                    <div className="text-sm font-semibold text-slate-900">
                      VentureLedger ERP Paket Pro
                    </div>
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
                    'Laporan Laba Rugi, Neraca & Arus Kas SAK EMKM / SAK EP + Unduh PDF resmi',
                    'Rekonsiliasi Fiskal V-Tax & Ekspor XML/CSV Kertas Kerja Coretax DJP',
                    'Kalkulator Tutup Buku & Pembagian Dividen V-Equity Multi-Pemilik',
                  ].map((feat) => (
                    <li key={feat} className="flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {isSandboxLiveReady && (
                <div className="p-3.5 rounded-lg bg-sky-50 border border-sky-200 text-xs text-sky-950 leading-relaxed">
                  {midtransIsProduction ? (
                    'Transaksi diproses melalui Midtrans.'
                  ) : (
                    <>
                      <strong>Mode Midtrans Sandbox Aktif:</strong> Checkout terhubung langsung ke Midtrans Sandbox Snap menggunakan Client Key &amp; Server Key Sandbox (SB-Mid-...) tanpa transaksi uang riil.
                    </>
                  )}
                </div>
              )}

              {mode === 'auth' && configFetchError && (
                <div className="p-3.5 rounded-lg bg-red-50 border border-red-300 text-xs text-red-900 leading-relaxed space-y-1">
                  <p>
                    <strong>API Server Billing Tidak Merespons:</strong> {configFetchError}
                  </p>
                  <p className="text-[11px] text-red-800">
                    Jika Anda mengakses deployment Vercel, pastikan kode terbaru telah dideploy ulang dan Environment Variables Midtrans sudah tersimpan di pengaturan proyek Vercel.
                  </p>
                </div>
              )}

              {isSandboxAwaitingKeys && (
                <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-300 text-xs text-amber-950 leading-relaxed space-y-2">
                  <p>
                    <strong>Mode Sandbox Aktif — Status Kunci Server (Secrets):</strong>
                  </p>
                  <ul className="space-y-1 text-[11px] bg-white/80 border border-amber-200 rounded p-2.5">
                    <li className="flex items-center justify-between gap-2">
                      <code className="font-mono font-semibold text-slate-900">MIDTRANS_SERVER_KEY</code>
                      <span className={serverKeyValid ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>
                        {serverKeyValid ? '✓ Valid (SB-Mid-server-...)' : '✕ Belum sesuai (wajib SB-Mid-server-...)'}
                      </span>
                    </li>
                    <li className="flex items-center justify-between gap-2">
                      <code className="font-mono font-semibold text-slate-900">MIDTRANS_CLIENT_KEY</code>
                      <span className={clientKeyValid ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>
                        {clientKeyValid
                          ? '✓ Valid (SB-Mid-client-...)'
                          : clientKeyKind === 'SANDBOX_SERVER' || clientKeyKind === 'PRODUCTION_SERVER'
                          ? '✕ Masih berisi Server Key (ganti SB-Mid-client-...)'
                          : '✕ Belum sesuai (wajib SB-Mid-client-...)'}
                      </span>
                    </li>
                  </ul>
                  {midtransConfigIssue && (
                    <p className="text-[11px] text-red-800 bg-red-50 border border-red-200 rounded px-2.5 py-1.5">
                      <strong>Detail:</strong> {midtransConfigIssue}
                    </p>
                  )}
                </div>
              )}

              {isDemoLocal && (
                <div className="p-3.5 rounded-lg bg-slate-100 border border-slate-300 text-xs text-slate-800 leading-relaxed">
                  <p>
                    <strong>Simulasi Demo Lokal Aktif:</strong> Anda sedang berada di mode demo
                    lokal. Masuk dengan Google untuk menjalankan pembayaran Paket Pro melalui
                    Midtrans Snap.
                  </p>
                </div>
              )}
            </>
          )}

          {stage === 'SNAP_SELECT' && simOrder && (
            <div className="space-y-4">
              {/* Simulated Midtrans Snap Header Card */}
              <div className="p-4 rounded-lg bg-slate-900 text-white space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-300">
                  <span>VentureLedger ERP · PT Venture Asset Management</span>
                  <span className="font-mono text-[11px] text-sky-300">{simOrder.orderId}</span>
                </div>
                <div className="flex items-baseline justify-between gap-2 pt-1">
                  <div className="text-xs text-slate-300">{simOrder.itemName}</div>
                  <div className="text-xl font-bold font-mono tabular-nums text-white">
                    {formatIDR(simOrder.grossAmount)}
                  </div>
                </div>
                <div className="pt-1 border-t border-slate-700/80 text-[11px] text-slate-300 flex flex-wrap justify-between gap-2">
                  <span>Pemesan: {simOrder.customerName}</span>
                  <span className="font-mono">{simOrder.customerEmail}</span>
                </div>
              </div>

              <div>
                <h3 className="text-xs font-semibold text-slate-800 mb-2">
                  Pilih Kanal Pembayaran Midtrans Snap
                </h3>
                <div className="space-y-2">
                  {PAYMENT_CHANNELS.map((ch) => {
                    const checked = selectedChannel === ch.id;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => setSelectedChannel(ch.id)}
                        className={`w-full p-3 rounded-lg border text-left flex items-center justify-between gap-3 transition-colors ${
                          checked
                            ? 'border-sky-600 bg-sky-50'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`p-2 rounded-md shrink-0 ${
                              checked
                                ? 'bg-sky-600 text-white'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {ch.kind === 'QR' ? (
                              <QrCode className="w-4 h-4" />
                            ) : ch.kind === 'VA' ? (
                              <Building2 className="w-4 h-4" />
                            ) : ch.kind === 'EWALLET' ? (
                              <Smartphone className="w-4 h-4" />
                            ) : (
                              <CreditCard className="w-4 h-4" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900">{ch.label}</div>
                            <div className="text-[11px] text-slate-500 truncate">{ch.subtitle}</div>
                          </div>
                        </div>
                        <span
                          className={`text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                            checked ? 'text-sky-700' : 'text-slate-400'
                          }`}
                        >
                          {checked ? 'Dipilih' : 'Pilih'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {stage === 'SNAP_INSTRUCTION' && simOrder && (
            <div className="space-y-4">
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
                <div>
                  <div className="text-[11px] text-slate-500">Total Pembayaran</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-slate-900">
                    {formatIDR(simOrder.grossAmount)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] text-slate-500">Order ID</div>
                  <div className="text-xs font-mono font-semibold text-slate-800">
                    {simOrder.orderId}
                  </div>
                </div>
              </div>

              {selectedChannel === 'QRIS' || selectedChannel === 'GOPAY' ? (
                <div className="p-5 rounded-lg border border-slate-200 bg-white flex flex-col items-center text-center space-y-3">
                  <div className="text-xs font-semibold text-slate-900">
                    Pindai Kode QRIS ({activeChannelMeta.label})
                  </div>
                  {/* Crisp deterministic vector QR matrix preview for Pra-Komersial screenshots */}
                  <div className="p-3 bg-white border-2 border-slate-900 rounded-lg">
                    <svg
                      width="136"
                      height="136"
                      viewBox="0 0 136 136"
                      aria-label="Kode QRIS Simulasi Midtrans Pra-Komersial"
                    >
                      <rect width="136" height="136" fill="#ffffff" />
                      {/* Three QR corner finder patterns */}
                      <rect x="8" y="8" width="36" height="36" fill="#0f172a" />
                      <rect x="14" y="14" width="24" height="24" fill="#ffffff" />
                      <rect x="20" y="20" width="12" height="12" fill="#0f172a" />

                      <rect x="92" y="8" width="36" height="36" fill="#0f172a" />
                      <rect x="98" y="14" width="24" height="24" fill="#ffffff" />
                      <rect x="104" y="20" width="12" height="12" fill="#0f172a" />

                      <rect x="8" y="92" width="36" height="36" fill="#0f172a" />
                      <rect x="14" y="98" width="24" height="24" fill="#ffffff" />
                      <rect x="20" y="104" width="12" height="12" fill="#0f172a" />

                      {/* Deterministic center data modules */}
                      {[
                        [52, 12], [64, 12], [76, 12], [58, 22], [70, 22], [52, 34], [64, 34],
                        [14, 54], [28, 54], [44, 54], [58, 54], [74, 54], [92, 54], [110, 54],
                        [20, 66], [38, 66], [52, 66], [68, 66], [86, 66], [104, 66], [118, 66],
                        [12, 78], [32, 78], [48, 78], [64, 78], [80, 78], [98, 78], [114, 78],
                        [54, 94], [68, 94], [84, 94], [102, 94], [116, 94],
                        [54, 108], [72, 108], [90, 108], [108, 108],
                        [54, 120], [66, 120], [82, 120], [100, 120], [116, 120],
                      ].map(([x, y], idx) => (
                        <rect key={idx} x={x} y={y} width="8" height="8" fill="#0f172a" />
                      ))}
                    </svg>
                  </div>
                  <div className="text-[11px] font-mono text-slate-600">
                    Ref QR: {simOrder.vaNumberByChannel[selectedChannel]}
                  </div>
                  <p className="text-[11px] text-slate-500 max-w-sm">
                    Pada mode Pra-Komersial, klik tombol konfirmasi di bawah untuk mensimulasikan
                    status pembayaran <strong>Settlement</strong> dari Midtrans.
                  </p>
                </div>
              ) : (
                <div className="p-5 rounded-lg border border-slate-200 bg-white space-y-3">
                  <div className="text-xs font-semibold text-slate-900">
                    {selectedChannel === 'CREDIT_CARD'
                      ? 'Nomor Token Kartu Simulasi (Midtrans 3DS)'
                      : 'Nomor Virtual Account Tujuan'}
                  </div>
                  <div className="flex items-center justify-between gap-2 p-3 bg-slate-50 border border-slate-200 rounded-md">
                    <span className="text-base font-mono font-bold tracking-wide text-slate-900">
                      {simOrder.vaNumberByChannel[selectedChannel]}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyCode(simOrder.vaNumberByChannel[selectedChannel])}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-sky-700 bg-sky-50 hover:bg-sky-100 rounded"
                    >
                      <Copy className="w-3 h-3" />
                      Salin
                    </button>
                  </div>
                  <ol className="list-decimal list-inside space-y-1 text-xs text-slate-600">
                    <li>Buka aplikasi Mobile Banking atau kanal pembayaran terkait.</li>
                    <li>
                      Pilih menu Transfer Virtual Account / Pembayaran Online lalu masukkan nomor di
                      atas.
                    </li>
                    <li>
                      Pastikan nominal tagihan tertera tepat{' '}
                      <strong className="font-mono text-slate-900">
                        {formatIDR(simOrder.grossAmount)}
                      </strong>{' '}
                      untuk PT Venture Asset Management.
                    </li>
                  </ol>
                </div>
              )}
            </div>
          )}

          {stage === 'RECEIPT' && (
            <div className="space-y-4">
              <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                <div className="text-xs text-emerald-950 leading-relaxed">
                  <div className="font-semibold text-sm">
                    Transaksi Pembayaran Lunas (Settlement)
                  </div>
                  <p className="mt-0.5">
                    {isSandboxLiveReady
                      ? `Pembayaran Paket Pro sebesar ${formatIDR(PRO_MONTHLY_PRICE_IDR)} telah terverifikasi oleh Midtrans ${midtransIsProduction ? 'Production' : 'Sandbox'}. Akses Paket Pro diperpanjang +30 hari.`
                      : `Simulasi pembayaran Paket Pro sebesar ${formatIDR(PRO_MONTHLY_PRICE_IDR)} telah terkonfirmasi. Akses Paket Pro diperpanjang +30 hari.`}
                  </p>
                </div>
              </div>

              <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 text-xs">
                {[
                  ['Order ID', simOrder?.orderId ?? lastPaidOrderId ?? subscription.lastOrderId ?? '-'],
                  ['Entitas Usaha', activeCompany.name],
                  ['Paket Layanan', 'VentureLedger ERP Paket Pro (30 Hari)'],
                  [
                    'Metode Pembayaran',
                    simOrder ? activeChannelMeta.label : 'Midtrans Snap (QRIS / VA / e-Wallet / Kartu)',
                  ],
                  ['Nominal Dibayar', formatIDR(PRO_MONTHLY_PRICE_IDR)],
                  [
                    'Status Gateway',
                    isSandboxLiveReady
                      ? `SETTLEMENT (Terverifikasi Midtrans ${midtransIsProduction ? 'Live' : 'Sandbox'})`
                      : 'SETTLEMENT (Lunas · Simulasi)',
                  ],
                  ['Waktu Konfirmasi', settledTimestamp || new Date().toLocaleString('id-ID')],
                  ['Masa Aktif Baru s.d.', formatSubscriptionExpiryID(subscription.expiresAtIso)],
                ].map(([label, val]) => (
                  <div key={label} className="px-4 py-2.5 flex items-center justify-between gap-4">
                    <span className="text-slate-500">{label}</span>
                    <span className="font-mono font-semibold text-slate-900 text-right">{val}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {modalError && (!isSandboxAwaitingKeys || modalError !== midtransConfigIssue) && (
            <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 leading-relaxed">
              {modalError}
            </div>
          )}

          {checkingPendingOrder && !pendingNote && stage === 'ORDER' && (
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-center gap-2">
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-sky-600 shrink-0" />
              <span>Memeriksa status pembayaran Midtrans yang tertunda...</span>
            </div>
          )}

          {pendingNote && stage === 'ORDER' && (
            <div className="p-3.5 rounded-lg bg-sky-50 border border-sky-200 text-xs text-sky-900 leading-relaxed space-y-2">
              <p>{pendingNote}</p>
              {pendingOrderId && (
                <button
                  type="button"
                  disabled={verifying || checkingPendingOrder}
                  onClick={() => void handleVerifyPending()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-md"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${verifying || checkingPendingOrder ? 'animate-spin' : ''}`} />
                  {verifying || checkingPendingOrder ? 'Memeriksa...' : 'Verifikasi Status Pembayaran'}
                </button>
              )}
            </div>
          )}

          {/* Stage Actions */}
          <div className="space-y-3 pt-1">
            {stage === 'ORDER' && (
              <>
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
                    disabled={processing}
                    onClick={() => void handlePay()}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-md shadow-xs"
                  >
                    <CreditCard className="w-4 h-4" />
                    {processing
                      ? 'Menyiapkan Checkout...'
                      : isSandboxLiveReady
                      ? midtransIsProduction
                        ? 'Bayar Rp150.000 via Midtrans Snap'
                        : 'Bayar Rp150.000 via Midtrans Sandbox'
                      : isSandboxAwaitingKeys
                      ? 'Coba Buka Midtrans Snap'
                      : isDemoLocal
                      ? 'Simulasikan Pembayaran Demo'
                      : 'Bayar Rp150.000 via Midtrans Snap'}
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
              </>
            )}

            {stage === 'SNAP_SELECT' && (
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <button
                  type="button"
                  onClick={() => setStage('ORDER')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 border border-slate-300 rounded-md"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Kembali ke Pesanan
                </button>
                <button
                  type="button"
                  onClick={() => setStage('SNAP_INSTRUCTION')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md"
                >
                  Tampilkan Instruksi Pembayaran
                </button>
              </div>
            )}

            {stage === 'SNAP_INSTRUCTION' && (
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <button
                  type="button"
                  onClick={() => setStage('SNAP_SELECT')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 border border-slate-300 rounded-md"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Ganti Kanal Bayar
                </button>
                <button
                  type="button"
                  disabled={verifying}
                  onClick={() => void handleSimulateSettlement()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-md"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {verifying
                    ? 'Memverifikasi Settlement...'
                    : 'Simulasikan Pembayaran Lunas (Settlement)'}
                </button>
              </div>
            )}

            {stage === 'RECEIPT' && (
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    closePaywall();
                    openMidtransFlowDoc();
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md"
                >
                  <FileDown className="w-4 h-4" />
                  Buat Dokumen Flow Transaksi (PDF)
                </button>
                <button
                  type="button"
                  onClick={closePaywall}
                  className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 border border-slate-300 rounded-md"
                >
                  Tutup
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
