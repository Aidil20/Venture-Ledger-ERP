import React, { useMemo, useState } from 'react';
import { Download, FileDown } from 'lucide-react';
import { useErp } from '../../context/ErpContext';
import { downloadCoretaxPdf } from '../../lib/pdf-export';
import { computeVEquityDistribution, formatIDR } from '../../shared/erp-engine';
import type { TaxRegime } from '../../shared/erp-types';

export const VTaxView: React.FC = () => {
  const {
    activeCompany,
    fiscalReconciliation,
    taxRegimeOverride,
    setTaxRegimeOverride,
    pph24Credit,
    setPph24Credit,
    pph25Paid,
    setPph25Paid,
    fiscalYear,
    exportCoretaxCsv,
    setActiveNav,
    notify,
  } = useErp();

  if (!fiscalReconciliation) return null;

  const handleDownloadCoretaxPdf = () => {
    if (!activeCompany) return;
    try {
      downloadCoretaxPdf(activeCompany, fiscalReconciliation);
      notify('success', 'Kertas Kerja Coretax (PDF) berhasil diunduh.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal membuat file PDF.');
    }
  };

  return (
    <div className="space-y-6">
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">
              Kertas Kerja Rekonsiliasi Fiskal Otomatis (V-Tax Auto-Fiscal Engine)
            </h2>
            <p className="text-xs text-slate-300 mt-0.5">
              {activeCompany?.name} · Tahun Pajak {fiscalYear} · Coretax DJP Ready
            </p>
          </div>
          <select
            aria-label="Pilih rezim pajak"
            value={taxRegimeOverride ?? activeCompany?.taxRegime ?? 'PPH_BADAN_UMUM'}
            onChange={(e) => setTaxRegimeOverride(e.target.value as TaxRegime)}
            className="px-3 py-1.5 text-xs font-medium bg-slate-800 text-white border border-slate-700 rounded-md"
          >
            <option value="PPH_BADAN_UMUM">PPh Badan Umum (Pasal 31E / 17)</option>
            <option value="UMKM_FINAL_05">PPh Final UMKM 0,5% (PP 55/2022)</option>
          </select>
        </div>

        <div className="px-6 py-4 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 bg-slate-50 no-print">
          <div>
            <label htmlFor="tax-pph24" className="block text-xs font-medium text-slate-700 mb-1">
              Kredit Pajak PPh 24 (Rp)
            </label>
            <input
              id="tax-pph24"
              type="number"
              min={0}
              value={pph24Credit}
              onChange={(e) => setPph24Credit(Math.max(0, Number(e.target.value)))}
              className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label htmlFor="tax-pph25" className="block text-xs font-medium text-slate-700 mb-1">
              Angsuran PPh 25 Dibayar (Rp)
            </label>
            <input
              id="tax-pph25"
              type="number"
              min={0}
              value={pph25Paid}
              onChange={(e) => setPph25Paid(Math.max(0, Number(e.target.value)))}
              className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-md"
            />
          </div>
          <div className="sm:col-span-2 flex flex-col justify-center">
            <div className="text-[11px] font-medium text-slate-500">Dasar Tarif Berlaku</div>
            <div className="text-xs font-semibold text-slate-900 mt-0.5">
              {fiscalReconciliation.appliedRule}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-100 border-b border-slate-200 text-slate-700 text-left">
                <th className="py-3 px-5 font-semibold">Akun Laporan Keuangan</th>
                <th className="py-3 px-4 font-semibold text-right">Komersial</th>
                <th className="py-3 px-4 font-semibold text-right">Koreksi (+/-)</th>
                <th className="py-3 px-4 font-semibold text-right">Fiskal</th>
                <th className="py-3 px-5 font-semibold">Dasar Pasal Otomatis</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {fiscalReconciliation.worksheet.map((row) => {
                const netCorrection = row.positiveCorrection - row.negativeCorrection;
                return (
                  <tr key={row.code} className="hover:bg-slate-50">
                    <td className="py-3 px-5 text-slate-900">
                      <span className="font-mono text-slate-500 mr-2">{row.code}</span>
                      {row.accountName}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-900">
                      {formatIDR(row.commercial)}
                    </td>
                    <td
                      className={`py-3 px-4 font-mono tabular-nums text-right font-medium ${
                        netCorrection > 0
                          ? 'text-red-700'
                          : netCorrection < 0
                          ? 'text-emerald-700'
                          : 'text-slate-500'
                      }`}
                    >
                      {netCorrection === 0 ? '0' : formatIDR(netCorrection, true)}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right font-medium text-slate-900">
                      {formatIDR(row.fiscal)}
                    </td>
                    <td className="py-3 px-5 text-slate-600">{row.legalCitation}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="bg-slate-50 border-t-2 border-slate-300 text-xs">
              <tr>
                <td className="py-3.5 px-5 font-bold text-slate-900">
                  Penghasilan Neto Fiskal &rarr; PPh Terutang
                </td>
                <td className="py-3.5 px-4 font-mono tabular-nums text-right font-bold text-slate-900">
                  {formatIDR(fiscalReconciliation.commercialNetProfit)}
                </td>
                <td className="py-3.5 px-4 font-mono tabular-nums text-right font-bold text-slate-900">
                  {formatIDR(
                    fiscalReconciliation.totalPositiveCorrection -
                      fiscalReconciliation.totalNegativeCorrection,
                    true,
                  )}
                </td>
                <td className="py-3.5 px-4 font-mono tabular-nums text-right font-bold text-slate-900">
                  {formatIDR(fiscalReconciliation.fiscalNetProfit)}
                </td>
                <td className="py-3.5 px-5 font-mono tabular-nums font-bold text-sky-800">
                  PPh Terutang: {formatIDR(fiscalReconciliation.taxPayable)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        <div className="px-6 py-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4 bg-white">
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs">
            <span>
              PPh Pasal 29 Kurang Bayar:{' '}
              <strong className="font-mono tabular-nums text-slate-900">
                {formatIDR(fiscalReconciliation.pph29Underpayment)}
              </strong>
            </span>
            <span>
              Laba Bersih Setelah Pajak (Basis Dividen):{' '}
              <strong className="font-mono tabular-nums text-emerald-700">
                {formatIDR(fiscalReconciliation.netProfitAfterTaxForDividend)}
              </strong>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 no-print">
            <button
              type="button"
              onClick={handleDownloadCoretaxPdf}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap"
            >
              <FileDown className="w-3.5 h-3.5" />
              Unduh PDF Kertas Kerja Coretax
            </button>
            <button
              type="button"
              onClick={exportCoretaxCsv}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Ekspor CSV Lampiran 1 SPT
            </button>
            <button
              type="button"
              onClick={() => setActiveNav('equity')}
              className="px-4 py-2 text-xs font-medium text-sky-700 hover:text-sky-900 whitespace-nowrap"
            >
              Lanjut Bagi Dividen &rarr;
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};

export const VEquityView: React.FC = () => {
  const {
    activeCompany,
    owners,
    fiscalReconciliation,
    fiscalYear,
    closingHistory,
    submitProfitClosing,
    notify,
  } = useErp();

  const [retainedPct, setRetainedPct] = useState<number>(20);
  const [reinvestInId, setReinvestInId] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState(false);

  const distribution = useMemo(() => {
    if (!activeCompany || !fiscalReconciliation) return { data: null, error: null };
    try {
      const data = computeVEquityDistribution({
        entityType: activeCompany.entityType,
        fiscalYear,
        netProfitAfterTax: fiscalReconciliation.netProfitAfterTaxForDividend,
        retainedEarningsPct: retainedPct,
        reinvestDividendInId: reinvestInId,
        owners,
      });
      return { data, error: null };
    } catch (err) {
      return { data: null, error: err instanceof Error ? err.message : 'Gagal menghitung distribusi.' };
    }
  }, [activeCompany, fiscalReconciliation, fiscalYear, retainedPct, reinvestInId, owners]);

  const handleConfirmClosing = async () => {
    if (!distribution.data) return;
    setSubmitting(true);
    try {
      await submitProfitClosing({
        retainedEarningsPct: retainedPct,
        reinvestDividendInId: reinvestInId,
      });
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal memposting tutup buku.');
    } finally {
      setSubmitting(false);
    }
  };

  const isPartnership = activeCompany?.entityType === 'CV' || activeCompany?.entityType === 'FIRMA';

  return (
    <div className="space-y-6">
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">
              Kalkulator Tutup Buku &amp; Auto-Dividen Pemilik (V-Equity &amp; Dividend Splitter)
            </h2>
            <p className="text-xs text-slate-300 mt-0.5">
              Bentuk Entitas: {activeCompany?.entityType.replace('_', ' ')} · Tahun Pajak {fiscalYear}
            </p>
          </div>
        </div>

        <div className="px-6 py-5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center gap-6">
          <div className="text-xs">
            <span className="text-slate-600 block">Laba Bersih Setelah Pajak</span>
            <strong className="text-base font-mono tabular-nums text-slate-900">
              {formatIDR(fiscalReconciliation?.netProfitAfterTaxForDividend ?? 0)}
            </strong>
          </div>

          <div className="flex items-center gap-3">
            <label htmlFor="retained-pct" className="text-xs font-medium text-slate-700 whitespace-nowrap">
              Alokasi Laba Ditahan (%):
            </label>
            <input
              id="retained-pct"
              type="number"
              min={0}
              max={100}
              value={retainedPct}
              onChange={(e) => setRetainedPct(Math.min(100, Math.max(0, Number(e.target.value))))}
              className="w-20 px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-md"
            />
            {distribution.data && (
              <span className="text-xs font-mono tabular-nums text-slate-600 whitespace-nowrap">
                = {formatIDR(distribution.data.retainedEarningsAmount)}
              </span>
            )}
          </div>

          {distribution.data && (
            <div className="text-xs">
              <span className="text-slate-600 block">Laba Dibagikan</span>
              <strong className="text-base font-mono tabular-nums text-sky-800">
                {formatIDR(distribution.data.distributableProfit)}
              </strong>
            </div>
          )}

          {!isPartnership && (
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer ml-auto">
              <input
                type="checkbox"
                checked={reinvestInId}
                onChange={(e) => setReinvestInId(e.target.checked)}
                className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
              />
              Reinvestasi di Indonesia (Bebas PPh Dividen UU HPP)
            </label>
          )}
        </div>

        {distribution.error ? (
          <div className="p-6 text-xs text-red-700 bg-red-50">{distribution.error}</div>
        ) : (
          distribution.data && (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-100 border-b border-slate-200 text-slate-700 text-left">
                      <th className="py-3 px-5 font-semibold">Nama Pemilik / Sekutu</th>
                      <th className="py-3 px-4 font-semibold">Peran &amp; Porsi</th>
                      <th className="py-3 px-4 font-semibold text-right">Dividen / Bagi Hasil Bruto</th>
                      <th className="py-3 px-4 font-semibold">Perlakuan Pajak</th>
                      <th className="py-3 px-5 font-semibold text-right">Neto Diterima Pemilik</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {distribution.data.allocations.map((row) => (
                      <tr key={row.ownerId} className="hover:bg-slate-50">
                        <td className="py-3 px-5 font-medium text-slate-900">
                          {row.ownerName}
                          <span className="block text-[11px] font-normal text-slate-500">
                            {row.ownerTaxType === 'WP_OP' ? 'WP Orang Pribadi' : 'WP Badan DN'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-slate-700">
                          {row.role} ·{' '}
                          <span className="font-mono tabular-nums font-medium">
                            {row.profitSharePercentage.toFixed(2)}%
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-900">
                          {formatIDR(row.grossDividend)}
                        </td>
                        <td className="py-3 px-4 text-slate-600">
                          <span className="font-mono tabular-nums font-medium text-slate-900 block">
                            {formatIDR(row.pphFinal10)}
                          </span>
                          <span className="text-[11px]">{row.taxTreatmentNote}</span>
                        </td>
                        <td className="py-3 px-5 font-mono tabular-nums text-right font-bold text-slate-900">
                          {formatIDR(row.netReceived)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-50 border-t border-slate-300 text-xs font-semibold">
                    <tr>
                      <td colSpan={2} className="py-3 px-5 text-slate-900">
                        Total Distribusi
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-900">
                        {formatIDR(distribution.data.distributableProfit)}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-900">
                        PPh Dipotong: {formatIDR(distribution.data.totalPphWithheld)}
                      </td>
                      <td className="py-3 px-5 font-mono tabular-nums text-right text-emerald-700">
                        {formatIDR(distribution.data.totalNetDistributed)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              <div className="px-6 py-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-slate-500">
                  Jurnal penutup mem-posting (D) Dividen 3401 vs (K) Utang Dividen 2205 &amp; (K) Utang PPh 2202.
                </span>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleConfirmClosing}
                  className="px-5 py-2.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-md whitespace-nowrap"
                >
                  {submitting ? 'Memposting...' : 'Konfirmasi Tutup Buku & Posting Jurnal Dividen'}
                </button>
              </div>
            </>
          )
        )}
      </section>

      {closingHistory.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">Riwayat Tutup Buku &amp; Dividen</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                  <th className="py-2.5 px-4 font-medium">Tahun Pajak</th>
                  <th className="py-2.5 px-4 font-medium">No. Jurnal</th>
                  <th className="py-2.5 px-4 font-medium text-right">Laba Ditahan</th>
                  <th className="py-2.5 px-4 font-medium text-right">Dividen Dibagikan</th>
                  <th className="py-2.5 px-4 font-medium text-right">PPh Final 10%</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {closingHistory.map((h) => (
                  <tr key={h.id}>
                    <td className="py-2.5 px-4 font-mono">{h.fiscalYear}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-900">{h.journalReferenceNo}</td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-700">
                      {formatIDR(h.retainedEarningsAmount)} ({h.retainedEarningsPct}%)
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-right font-medium text-slate-900">
                      {formatIDR(h.distributableProfit)}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-700">
                      {formatIDR(h.totalPphWithheld)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
