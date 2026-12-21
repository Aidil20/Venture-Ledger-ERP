import React, { useMemo, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight } from 'lucide-react';
import {
  computeMonthlyCashFlowTrend,
  formatCompactIDR,
  formatIDR,
  formatShortIDR,
} from '../shared/erp-engine';
import type { CashAccountFilter, JournalEntry, MonthlyCashFlowPoint } from '../shared/erp-types';

interface CashFlowTrendChartProps {
  journals: JournalEntry[];
  fiscalYear: number;
  onRecordFirstTx?: () => void;
}

const FILTER_OPTIONS: Array<{ id: CashAccountFilter; label: string }> = [
  { id: 'ALL', label: 'Semua (Kas & Bank)' },
  { id: '1101', label: 'Kas Tunai (1101)' },
  { id: '1102', label: 'Bank (1102)' },
];

interface TooltipPayloadItem {
  payload?: MonthlyCashFlowPoint;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  fiscalYear: number;
}

const CashFlowTooltip: React.FC<CustomTooltipProps> = ({ active, payload, fiscalYear }) => {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="bg-white border border-slate-200 rounded-md shadow-lg px-3.5 py-3 text-xs min-w-[230px]">
      <div className="flex items-center justify-between gap-4 pb-2 mb-2 border-b border-slate-100">
        <span className="font-semibold text-slate-900">
          {point.monthFullName} {fiscalYear}
        </span>
        <span className="text-[11px] font-mono tabular-nums text-slate-500">
          {point.txCount} transaksi
        </span>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span className="w-2.5 h-2.5 rounded-xs bg-sky-600 inline-block" aria-hidden="true" />
            Kas Masuk
          </span>
          <span className="font-mono tabular-nums font-semibold text-sky-700">
            {formatIDR(point.inflow)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span className="w-2.5 h-2.5 rounded-xs bg-slate-600 inline-block" aria-hidden="true" />
            Kas Keluar
          </span>
          <span className="font-mono tabular-nums font-semibold text-slate-800">
            {formatIDR(point.outflow)}
          </span>
        </div>

        <div className="pt-1.5 mt-1.5 border-t border-slate-100 flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
            <span className="w-2.5 h-0.5 bg-emerald-600 inline-block" aria-hidden="true" />
            Arus Kas Bersih
          </span>
          <span
            className={`font-mono tabular-nums font-semibold ${
              point.netCashFlow >= 0 ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            {formatIDR(point.netCashFlow, true)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4 text-[11px] text-slate-500">
          <span>Saldo Akhir Bulan</span>
          <span className="font-mono tabular-nums font-medium text-slate-800">
            {formatIDR(point.endingBalance)}
          </span>
        </div>
      </div>
    </div>
  );
};

export const CashFlowTrendChart: React.FC<CashFlowTrendChartProps> = ({
  journals,
  fiscalYear,
  onRecordFirstTx,
}) => {
  const [accountFilter, setAccountFilter] = useState<CashAccountFilter>('ALL');

  const trend = useMemo(
    () => computeMonthlyCashFlowTrend(journals, fiscalYear, accountFilter),
    [journals, fiscalYear, accountFilter],
  );

  const hasMonthlyActivity = trend.totalInflow > 0 || trend.totalOutflow > 0;

  return (
    <section
      aria-label={`Tren Arus Kas Bulanan ${fiscalYear}`}
      className="bg-white border border-slate-200 rounded-lg overflow-hidden"
    >
      {/* Header + Account Scope Segmented Control */}
      <div className="px-6 py-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Tren Arus Kas Bulanan ({fiscalYear})
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Arus kas masuk, keluar, dan bersih 12 bulan dari jurnal buku besar (di luar setoran modal awal).
          </p>
        </div>

        <div
          role="group"
          aria-label="Filter akun kas dan bank"
          className="inline-flex flex-wrap p-1 bg-slate-100 border border-slate-200 rounded-md self-start"
        >
          {FILTER_OPTIONS.map((opt) => {
            const active = accountFilter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => setAccountFilter(opt.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 4-Metric Cash Flow Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border-y border-slate-200 bg-slate-50/70">
        <div className="px-4 sm:px-5 py-3.5 border-b lg:border-b-0 border-r border-slate-200">
          <div className="text-[11px] font-medium text-slate-500">Total Kas Masuk</div>
          <div className="mt-1 text-[13px] sm:text-base font-semibold font-mono tabular-nums text-sky-700 whitespace-nowrap">
            {formatIDR(trend.totalInflow)}
          </div>
        </div>
        <div className="px-4 sm:px-5 py-3.5 border-b lg:border-b-0 lg:border-r border-slate-200">
          <div className="text-[11px] font-medium text-slate-500">Total Kas Keluar</div>
          <div className="mt-1 text-[13px] sm:text-base font-semibold font-mono tabular-nums text-slate-900 whitespace-nowrap">
            {formatIDR(trend.totalOutflow)}
          </div>
        </div>
        <div className="px-4 sm:px-5 py-3.5 border-r border-slate-200">
          <div className="text-[11px] font-medium text-slate-500">Arus Kas Bersih</div>
          <div
            className={`mt-1 text-[13px] sm:text-base font-semibold font-mono tabular-nums whitespace-nowrap ${
              trend.netCashFlow >= 0 ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            {formatIDR(trend.netCashFlow, true)}
          </div>
        </div>
        <div className="px-4 sm:px-5 py-3.5">
          <div className="text-[11px] font-medium text-slate-500">
            Saldo Kas Akhir (Awal {formatShortIDR(trend.openingBalance)})
          </div>
          <div className="mt-1 text-[13px] sm:text-base font-semibold font-mono tabular-nums text-slate-900 whitespace-nowrap">
            {formatIDR(trend.endingBalance)}
          </div>
        </div>
      </div>

      {/* Chart Canvas or Empty State */}
      <div className="p-5 sm:p-6">
        {!hasMonthlyActivity ? (
          <div className="py-10 px-4 text-center border border-dashed border-slate-200 rounded-md bg-slate-50/40">
            <p className="text-sm font-medium text-slate-800">
              Belum ada pergerakan arus kas operasional pada tahun buku {fiscalYear}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Saldo awal akun terpilih tercatat{' '}
              <span className="font-mono tabular-nums font-semibold text-slate-700">
                {formatIDR(trend.openingBalance)}
              </span>
              . Catat penjualan, pembelian, atau biaya untuk melihat tren bulanan.
            </p>
            {onRecordFirstTx && (
              <button
                type="button"
                onClick={onRecordFirstTx}
                className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md transition-colors"
              >
                Catat Transaksi Pertama
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-xs bg-sky-600 inline-block" aria-hidden="true" />
                  Kas Masuk
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-xs bg-slate-600 inline-block" aria-hidden="true" />
                  Kas Keluar
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-4 h-0.5 bg-emerald-600 inline-block relative" aria-hidden="true">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 absolute -top-[2px] left-1" />
                  </span>
                  Arus Kas Bersih (Masuk - Keluar)
                </span>
              </div>
              <span className="text-[11px] text-slate-500">
                Arahkan kursor atau ketuk grafik untuk detail bulanan
              </span>
            </div>

            <div className="w-full h-[300px] min-w-0">
              <ResponsiveContainer width="100%" height={300} minWidth={0}>
                <ComposedChart
                  data={trend.points}
                  margin={{ top: 10, right: 12, left: 4, bottom: 0 }}
                  barGap={4}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                  <XAxis
                    dataKey="monthLabel"
                    axisLine={{ stroke: '#E2E8F0' }}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                  />
                  <YAxis
                    tickFormatter={formatCompactIDR}
                    axisLine={false}
                    tickLine={false}
                    width={62}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                  />
                  <ReferenceLine y={0} stroke="#CBD5E1" strokeDasharray="2 2" />
                  <Tooltip
                    cursor={{ fill: 'rgba(241, 245, 249, 0.7)' }}
                    content={<CashFlowTooltip fiscalYear={fiscalYear} />}
                  />
                  <Bar
                    dataKey="inflow"
                    name="Kas Masuk"
                    fill="#0284C7"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={22}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="outflow"
                    name="Kas Keluar"
                    fill="#475569"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={22}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="netCashFlow"
                    name="Arus Kas Bersih"
                    stroke="#059669"
                    strokeWidth={2.5}
                    dot={{ r: 3, fill: '#059669', strokeWidth: 0 }}
                    activeDot={{ r: 5, fill: '#059669', stroke: '#FFFFFF', strokeWidth: 2 }}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
