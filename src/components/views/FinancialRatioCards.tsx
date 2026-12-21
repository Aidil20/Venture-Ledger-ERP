import React from 'react';
import { AlertTriangle, CheckCircle2, Droplets, Info, TrendingUp } from 'lucide-react';
import { formatIDR, formatPercentID, formatRatioX } from '../../shared/erp-engine';
import type { FinancialRatiosSummary, RatioHealthStatus } from '../../shared/erp-types';

interface FinancialRatioCardsProps {
  ratios: FinancialRatiosSummary;
  periodLabel: string;
}

function getStatusDisplay(status: RatioHealthStatus): {
  textClass: string;
  Icon: React.FC<{ className?: string }>;
} {
  switch (status) {
    case 'HEALTHY':
      return { textClass: 'text-emerald-700', Icon: CheckCircle2 };
    case 'WATCH':
      return { textClass: 'text-amber-700', Icon: AlertTriangle };
    case 'RISK':
      return { textClass: 'text-red-700', Icon: AlertTriangle };
    default:
      return { textClass: 'text-slate-500', Icon: Info };
  }
}

export const FinancialRatioCards: React.FC<FinancialRatioCardsProps> = ({
  ratios,
  periodLabel,
}) => {
  const isEp = ratios.standard === 'SAK_EP';
  const standardText = isEp ? 'SAK EP (Rinci)' : 'SAK EMKM (Ringkas)';
  const liqStatus = getStatusDisplay(ratios.liquidityStatus);
  const profStatus = getStatusDisplay(ratios.profitabilityStatus);
  const LiqIcon = liqStatus.Icon;
  const ProfIcon = profStatus.Icon;

  const hasDebt = ratios.currentLiabilities > 0;
  const debtFreeDisplay =
    !hasDebt && ratios.currentAssets > 0 ? 'Bebas Utang' : null;

  return (
    <section
      aria-label="Ringkasan Rasio Likuiditas dan Profitabilitas"
      className="grid grid-cols-1 lg:grid-cols-2 gap-6"
    >
      {/* Card 1: Rasio Likuiditas */}
      <article className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-slate-200">
            <div>
              <div className="text-[11px] font-medium text-slate-500">
                Basis {standardText} · Per {ratios.asOfDate}
              </div>
              <h3 className="text-sm font-semibold text-slate-900 mt-0.5 flex items-center gap-1.5">
                <Droplets className="w-4 h-4 text-sky-600 shrink-0" />
                <span>Ringkasan Rasio Likuiditas</span>
              </h3>
            </div>
            <div
              className={`inline-flex items-center gap-1 text-xs font-medium ${liqStatus.textClass}`}
            >
              <LiqIcon className="w-3.5 h-3.5 shrink-0" />
              <span>{ratios.liquidityLabel}</span>
            </div>
          </div>

          <div className="divide-y divide-slate-100 mt-1">
            <div className="py-2.5 flex items-baseline justify-between gap-4">
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-800">
                  Rasio Lancar (Current Ratio)
                </div>
                <div className="text-[11px] text-slate-500">
                  {isEp
                    ? 'Aset Lancar (1101–1502) / Liabilitas Jp. Pendek (21xx–22xx)'
                    : 'Pos 1100 Aset Lancar / Pos 2100–2200 Liabilitas Jp. Pendek'}
                </div>
              </div>
              <div className="font-mono tabular-nums text-sm font-bold text-slate-900 whitespace-nowrap shrink-0">
                {debtFreeDisplay ?? formatRatioX(ratios.currentRatio)}
              </div>
            </div>

            {isEp && (
              <div className="py-2.5 flex items-baseline justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-800">
                    Rasio Cepat (Quick Ratio)
                  </div>
                  <div className="text-[11px] text-slate-500">
                    (Aset Lancar − Persediaan FIFO 1301) / Liabilitas Jp. Pendek
                  </div>
                </div>
                <div className="font-mono tabular-nums text-sm font-bold text-slate-900 whitespace-nowrap shrink-0">
                  {debtFreeDisplay ?? formatRatioX(ratios.quickRatio)}
                </div>
              </div>
            )}

            <div className="py-2.5 flex items-baseline justify-between gap-4">
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-800">
                  Rasio Kas (Cash Ratio)
                </div>
                <div className="text-[11px] text-slate-500">
                  Kas &amp; Bank (1101 + 1102) / Liabilitas Jp. Pendek
                </div>
              </div>
              <div className="font-mono tabular-nums text-sm font-bold text-slate-900 whitespace-nowrap shrink-0">
                {debtFreeDisplay ?? formatRatioX(ratios.cashRatio)}
              </div>
            </div>

            <div className="py-2.5 flex items-baseline justify-between gap-4">
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-800">
                  Modal Kerja Bersih (Net Working Capital)
                </div>
                <div className="text-[11px] text-slate-500">
                  Aset Lancar − Liabilitas Jangka Pendek
                </div>
              </div>
              <div
                className={`font-mono tabular-nums text-sm font-bold whitespace-nowrap shrink-0 ${
                  ratios.netWorkingCapital >= 0 ? 'text-slate-900' : 'text-red-700'
                }`}
              >
                {formatIDR(ratios.netWorkingCapital)}
              </div>
            </div>
          </div>

          {!isEp && (
            <p className="mt-2 text-[11px] text-slate-500 leading-relaxed">
              Catatan SAK EMKM: Pos Neraca meringkas persediaan ke dalam Aset Lancar (1100). Beralih
              ke standar SAK EP untuk uji Rasio Cepat di luar persediaan FIFO.
            </p>
          )}
        </div>

        <div className="pt-2.5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 font-mono tabular-nums">
          <span>Aset Lancar: {formatIDR(ratios.currentAssets)}</span>
          <span>Liabilitas Jp. Pendek: {formatIDR(ratios.currentLiabilities)}</span>
        </div>
      </article>

      {/* Card 2: Rasio Profitabilitas */}
      <article className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-slate-200">
            <div>
              <div className="text-[11px] font-medium text-slate-500">
                Basis {standardText} · {periodLabel}
              </div>
              <h3 className="text-sm font-semibold text-slate-900 mt-0.5 flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4 text-sky-600 shrink-0" />
                <span>Ringkasan Rasio Profitabilitas</span>
              </h3>
            </div>
            <div
              className={`inline-flex items-center gap-1 text-xs font-medium ${profStatus.textClass}`}
            >
              <ProfIcon className="w-3.5 h-3.5 shrink-0" />
              <span>{ratios.profitabilityLabel}</span>
            </div>
          </div>

          <div className="divide-y divide-slate-100 mt-1">
            <div className="py-2.5 flex items-baseline justify-between gap-4">
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-800">
                  Margin Laba Kotor (Gross Profit Margin)
                </div>
                <div className="text-[11px] text-slate-500">
                  {isEp
                    ? 'Laba Kotor / Total Pendapatan Komersial'
                    : '(Pendapatan 4000 − HPP 5000) / Pendapatan 4000'}
                </div>
              </div>
              <div className="font-mono tabular-nums text-sm font-bold text-slate-900 whitespace-nowrap shrink-0">
                {formatPercentID(ratios.grossProfitMargin)}
              </div>
            </div>

            {isEp && (
              <div className="py-2.5 flex items-baseline justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-800">
                    Margin Laba Sebelum Pajak (Pre-Tax Margin)
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Laba Sebelum Pajak / Total Pendapatan
                  </div>
                </div>
                <div className="font-mono tabular-nums text-sm font-bold text-slate-900 whitespace-nowrap shrink-0">
                  {formatPercentID(ratios.operatingMargin)}
                </div>
              </div>
            )}

            <div className="py-2.5 flex items-baseline justify-between gap-4">
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-800">
                  Margin Laba Bersih (Net Profit Margin)
                </div>
                <div className="text-[11px] text-slate-500">
                  Laba Bersih Periode / Total Pendapatan
                </div>
              </div>
              <div
                className={`font-mono tabular-nums text-sm font-bold whitespace-nowrap shrink-0 ${
                  (ratios.netProfitMargin ?? 0) < 0 ? 'text-red-700' : 'text-slate-900'
                }`}
              >
                {formatPercentID(ratios.netProfitMargin)}
              </div>
            </div>

            <div className="py-2.5 flex items-baseline justify-between gap-4">
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-800">
                  Imbal Hasil Aset &amp; Ekuitas (ROA / ROE)
                </div>
                <div className="text-[11px] text-slate-500">
                  Laba Bersih terhadap Total Aset &amp; Total Ekuitas
                </div>
              </div>
              <div className="font-mono tabular-nums text-sm font-bold text-slate-900 whitespace-nowrap shrink-0">
                {formatPercentID(ratios.returnOnAssets)} / {formatPercentID(ratios.returnOnEquity)}
              </div>
            </div>
          </div>

          {!isEp && (
            <p className="mt-2 text-[11px] text-slate-500 leading-relaxed">
              Catatan SAK EMKM: Menggunakan pos ringkas Laba Rugi (4000–6200) &amp; Neraca (1100–3300)
              untuk mengukur efisiensi operasional UMKM.
            </p>
          )}
        </div>

        <div className="pt-2.5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 font-mono tabular-nums">
          <span>Pendapatan: {formatIDR(ratios.totalRevenue)}</span>
          <span>Laba Bersih: {formatIDR(ratios.netProfitAfterTax)}</span>
        </div>
      </article>
    </section>
  );
};
