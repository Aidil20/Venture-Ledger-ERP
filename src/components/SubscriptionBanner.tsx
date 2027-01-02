import React from 'react';
import { AlertTriangle, Lock, Sparkles } from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { formatSubscriptionExpiryID } from '../shared/subscription';

export const SubscriptionBanner: React.FC = () => {
  const { mode, activeCompany, subscription, openPaywall, isCompanyOwner } = useErp();

  if (mode !== 'auth' || !activeCompany || subscription.loading || !isCompanyOwner) {
    return null;
  }

  if (!subscription.isProActive) {
    return (
      <div
        role="alert"
        className="mb-5 px-4 py-3.5 bg-red-50 border border-red-200 rounded-lg flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 no-print"
      >
        <div className="flex items-start gap-2.5">
          <Lock className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
          <div className="text-xs text-red-900 leading-relaxed">
            <span className="font-semibold">
              Masa aktif langganan {activeCompany.name} telah berakhir (Mode Read-Only).
            </span>{' '}
            Anda tetap dapat melihat seluruh jurnal &amp; riwayat laporan. Aktifkan Paket Pro untuk
            kembali mencatat transaksi, mengunduh PDF, dan mengekspor Coretax.
          </div>
        </div>
        <button
          type="button"
          onClick={() => openPaywall('Aktivasi Paket Pro')}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-md whitespace-nowrap shrink-0"
        >
          <Sparkles className="w-3.5 h-3.5" />
          Aktifkan Paket Pro (Rp150.000)
        </button>
      </div>
    );
  }

  if (subscription.isExpiringSoon) {
    return (
      <div
        role="status"
        className="mb-5 px-4 py-3 bg-amber-50 border border-amber-200 rounded-lg flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 no-print"
      >
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div className="text-xs text-amber-950 leading-relaxed">
            <span className="font-semibold">
              {subscription.isTrial ? 'Uji Coba Gratis 14 Hari' : 'Paket Pro'} berakhir dalam{' '}
              {subscription.daysLeft} hari
            </span>{' '}
            ({formatSubscriptionExpiryID(subscription.expiresAtIso)}). Perpanjang sekarang untuk
            menambah +30 hari tanpa memotong sisa masa aktif.
          </div>
        </div>
        <button
          type="button"
          onClick={() => openPaywall('Perpanjang Paket Pro')}
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-md whitespace-nowrap shrink-0"
        >
          Perpanjang Paket Pro
        </button>
      </div>
    );
  }

  return null;
};
