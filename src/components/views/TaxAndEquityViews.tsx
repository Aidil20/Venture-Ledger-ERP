import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Code2,
  Copy,
  Download,
  FileCode2,
  FileDown,
  Landmark,
  ReceiptText,
  Search,
  Wallet,
} from 'lucide-react';
import { useErp } from '../../context/ErpContext';
import {
  downloadCoretaxPdf,
  downloadDividendDistributionPdf,
  downloadDividendTaxProofPdf,
} from '../../lib/pdf-export';
import {
  buildCoretaxDividendEbupotXml,
  buildCoretaxSptWorksheetXml,
  buildCoretaxTaxInvoiceBulkXml,
  computeClosingTrackingSummary,
  computeVEquityDistribution,
  deriveCoretaxNitku22,
  formatIDR,
  normalizeClosingRecord,
  normalizeCoretaxTin16,
} from '../../shared/erp-engine';
import type {
  ClosingHistoryRecord,
  ClosingSettlementMethod,
  CoretaxVatCalculationMode,
  TaxRegime,
} from '../../shared/erp-types';

export const VTaxView: React.FC = () => {
  const {
    activeCompany,
    journals,
    fiscalReconciliation,
    taxRegimeOverride,
    setTaxRegimeOverride,
    pph24Credit,
    setPph24Credit,
    pph25Paid,
    setPph25Paid,
    fiscalYear,
    setFiscalYear,
    availableFiscalYears,
    exportCoretaxCsv,
    exportCoretaxSptXml,
    exportCoretaxFakturXml,
    setActiveNav,
    guardProAction,
    notify,
  } = useErp();

  const [vatMode, setVatMode] = useState<CoretaxVatCalculationMode>('DPP_NILAI_LAIN_12');
  const [xmlPreviewTarget, setXmlPreviewTarget] = useState<'SPT' | 'FAKTUR' | null>(null);

  const tinStatus = useMemo(
    () => normalizeCoretaxTin16(activeCompany?.npwp),
    [activeCompany?.npwp],
  );
  const nitkuStatus = useMemo(
    () => deriveCoretaxNitku22(tinStatus.tin16, activeCompany?.nitku),
    [tinStatus.tin16, activeCompany?.nitku],
  );

  const invoiceXmlPreview = useMemo(() => {
    if (!activeCompany) return null;
    return buildCoretaxTaxInvoiceBulkXml({
      company: activeCompany,
      journals,
      fiscalYear,
      vatMode,
    });
  }, [activeCompany, journals, fiscalYear, vatMode]);

  const sptXmlString = useMemo(() => {
    if (!activeCompany || !fiscalReconciliation) return '';
    return buildCoretaxSptWorksheetXml({
      company: activeCompany,
      reconciliation: fiscalReconciliation,
    });
  }, [activeCompany, fiscalReconciliation]);

  if (!fiscalReconciliation) return null;

  const activePreviewXml =
    xmlPreviewTarget === 'SPT'
      ? sptXmlString
      : xmlPreviewTarget === 'FAKTUR'
      ? invoiceXmlPreview?.xml ?? ''
      : '';

  const handleDownloadCoretaxPdf = () => {
    if (!activeCompany) return;
    if (!guardProAction('Unduh PDF Kertas Kerja Coretax DJP')) return;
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
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Tahun buku V-Tax"
              value={fiscalYear}
              onChange={(e) => setFiscalYear(Number(e.target.value))}
              className="px-3 py-1.5 text-xs font-mono font-semibold bg-slate-800 text-white border border-slate-700 rounded-md"
            >
              {availableFiscalYears.map((yr) => (
                <option key={yr} value={yr}>
                  Tahun Buku {yr}
                </option>
              ))}
            </select>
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

      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Ekspor XML Coretax DJP (Jalur 1 — Impor Portal coretaxdjp.pajak.go.id)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Normalisasi otomatis NPWP 15→16 digit &amp; NITKU 22 digit · Unduh berkas XML terstruktur untuk diunggah ke portal Coretax DJP.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveNav('settings')}
            className="text-xs font-semibold text-sky-700 hover:text-sky-900 whitespace-nowrap shrink-0"
          >
            Atur NPWP &amp; NITKU di Pengaturan &rarr;
          </button>
        </div>

        <div className="px-6 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1.5">
            <div>
              <span className="text-slate-500">TIN 16-Digit: </span>
              <span className="font-mono font-semibold text-slate-900">{tinStatus.tin16}</span>
              <span className={`ml-1.5 ${tinStatus.isValid ? 'text-emerald-700' : 'text-amber-700'}`}>
                ({tinStatus.isValid ? (tinStatus.wasLegacy15Converted ? 'Konversi 15→16 digit' : 'Valid') : 'Belum diisi'})
              </span>
            </div>
            <div>
              <span className="text-slate-500">NITKU 22-Digit: </span>
              <span className="font-mono font-semibold text-slate-900">{nitkuStatus.nitku22}</span>
              <span className="ml-1.5 text-slate-500">
                {nitkuStatus.isDefaultHq ? '(Pusat 000000)' : '(Cabang)'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 no-print">
            <label htmlFor="coretax-vat-mode" className="text-xs font-medium text-slate-700 whitespace-nowrap">
              Skema PPN e-Faktur:
            </label>
            <select
              id="coretax-vat-mode"
              value={vatMode}
              onChange={(e) => setVatMode(e.target.value as CoretaxVatCalculationMode)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
            >
              <option value="DPP_NILAI_LAIN_12">DPP Nilai Lain 11/12 × 12% (PMK 131/2024)</option>
              <option value="STANDARD_11">Tarif Umum PPN 11% (Kode 01)</option>
              <option value="EXCLUDE_PPN">Non-PKP / Bebas PPN 0% (Kode 08)</option>
            </select>
          </div>
        </div>

        <div className="divide-y divide-slate-200">
          <div className="px-6 py-4 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-0.5 max-w-2xl">
              <div className="text-xs font-semibold text-slate-900">
                1. XML Lampiran Rekonsiliasi Fiskal SPT Badan ({fiscalYear})
              </div>
              <p className="text-xs text-slate-500">
                Berisi struktur <span className="font-mono text-slate-700">&lt;CoretaxSptSubmission&gt;</span> (identitas TIN/NITKU, koreksi positif &amp; negatif per akun sesuai Pasal UU PPh, serta PPh Terutang {formatIDR(fiscalReconciliation.taxPayable)}).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 no-print">
              <button
                type="button"
                onClick={() => setXmlPreviewTarget((prev) => (prev === 'SPT' ? null : 'SPT'))}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-md whitespace-nowrap shrink-0"
              >
                <Code2 className="w-3.5 h-3.5" />
                {xmlPreviewTarget === 'SPT' ? 'Tutup Pratinjau' : 'Pratinjau XML'}
              </button>
              <button
                type="button"
                onClick={exportCoretaxSptXml}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0"
              >
                <FileCode2 className="w-3.5 h-3.5" />
                Unduh XML SPT Rekonsiliasi
              </button>
            </div>
          </div>

          <div className="px-6 py-4 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-0.5 max-w-2xl">
              <div className="text-xs font-semibold text-slate-900">
                2. XML e-Faktur Pajak Keluaran (&lt;TaxInvoiceBulk&gt; · Tahun {fiscalYear})
              </div>
              <p className="text-xs text-slate-500">
                Mengonversi{' '}
                <strong className="font-mono tabular-nums text-slate-800">
                  {invoiceXmlPreview?.invoiceCount ?? 0} jurnal penjualan (SALE)
                </strong>{' '}
                menjadi bulk XML Coretax · Total DPP{' '}
                <span className="font-mono tabular-nums text-slate-800">
                  {formatIDR(invoiceXmlPreview?.totalDpp ?? 0)}
                </span>{' '}
                · Estimasi PPN{' '}
                <span className="font-mono tabular-nums text-slate-800">
                  {formatIDR(invoiceXmlPreview?.totalVat ?? 0)}
                </span>.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 no-print">
              <button
                type="button"
                onClick={() => setXmlPreviewTarget((prev) => (prev === 'FAKTUR' ? null : 'FAKTUR'))}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-md whitespace-nowrap shrink-0"
              >
                <Code2 className="w-3.5 h-3.5" />
                {xmlPreviewTarget === 'FAKTUR' ? 'Tutup Pratinjau' : 'Pratinjau XML'}
              </button>
              <button
                type="button"
                onClick={() => exportCoretaxFakturXml(vatMode)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md whitespace-nowrap shrink-0"
              >
                <FileCode2 className="w-3.5 h-3.5" />
                Unduh XML e-Faktur
              </button>
            </div>
          </div>
        </div>

        {xmlPreviewTarget && (
          <div className="border-t border-slate-200 bg-slate-950 text-slate-100 p-5 space-y-3 no-print">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-medium text-slate-300">
                Pratinjau Berkas XML:{' '}
                <strong className="text-white">
                  {xmlPreviewTarget === 'SPT'
                    ? 'CoretaxSptSubmission (Lampiran Rekonsiliasi)'
                    : 'TaxInvoiceBulk (e-Faktur Keluaran DJP)'}
                </strong>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (navigator.clipboard && activePreviewXml) {
                    void navigator.clipboard.writeText(activePreviewXml);
                    notify('success', 'Kode XML Coretax disalin ke clipboard.');
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded whitespace-nowrap"
              >
                <Copy className="w-3 h-3" />
                Salin XML
              </button>
            </div>
            <pre className="max-h-72 overflow-auto text-[11px] leading-relaxed font-mono text-sky-200 bg-slate-900 p-3.5 rounded border border-slate-800">
              {activePreviewXml}
            </pre>
            <div className="text-[11px] text-slate-400">
              Alur Impor Portal DJP: 1) Login ke <span className="font-mono text-slate-200">coretaxdjp.pajak.go.id</span> · 2) Buka modul <strong className="text-slate-200">e-Faktur / SPT / e-Bupot</strong> · 3) Pilih <strong className="text-slate-200">Impor Data XML</strong> dan unggah berkas <span className="font-mono text-slate-200">.xml</span> yang diunduh.
            </div>
          </div>
        )}
      </section>
    </div>
  );
};

type TrackingFilter = 'ALL' | 'PENDING' | 'SETTLED';

export const VEquityView: React.FC = () => {
  const {
    activeCompany,
    owners,
    effectiveOwners,
    equityRatioMode,
    capitalSummary,
    loadingOwners,
    fiscalReconciliation,
    fiscalYear,
    setFiscalYear,
    availableFiscalYears,
    closingHistory,
    loadingClosings,
    hasMoreClosings,
    loadingMoreClosings,
    loadMoreClosings,
    submitProfitClosing,
    settleClosingDividend,
    settleClosingTax,
    exportCoretaxDividendXml,
    guardProAction,
    notify,
  } = useErp();

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [retainedPct, setRetainedPct] = useState<number>(20);
  const [reinvestInId, setReinvestInId] = useState<boolean>(true);
  const [disburseImmediately, setDisburseImmediately] = useState<boolean>(false);
  const [immediatePayMethod, setImmediatePayMethod] = useState<ClosingSettlementMethod>('BANK');
  const [immediatePaidDate, setImmediatePaidDate] = useState<string>(todayIso);
  const [submitting, setSubmitting] = useState(false);

  const [latestClosedRecord, setLatestClosedRecord] = useState<ClosingHistoryRecord | null>(null);
  const [trackingFilter, setTrackingFilter] = useState<TrackingFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);

  const [dividendSettleRecordId, setDividendSettleRecordId] = useState<string | null>(null);
  const [divPaidDate, setDivPaidDate] = useState<string>(todayIso);
  const [divPayMethod, setDivPayMethod] = useState<ClosingSettlementMethod>('BANK');

  const [taxSettleRecordId, setTaxSettleRecordId] = useState<string | null>(null);
  const [taxPaidDate, setTaxPaidDate] = useState<string>(todayIso);
  const [taxPayMethod, setTaxPayMethod] = useState<ClosingSettlementMethod>('BANK');
  const [taxNtpn, setTaxNtpn] = useState<string>('');
  const [settling, setSettling] = useState(false);
  const [ebupotPreviewOpen, setEbupotPreviewOpen] = useState(false);

  const distribution = useMemo(() => {
    if (!activeCompany || !fiscalReconciliation) return { data: null, error: null };
    try {
      const data = computeVEquityDistribution({
        entityType: activeCompany.entityType,
        fiscalYear,
        netProfitAfterTax: fiscalReconciliation.netProfitAfterTaxForDividend,
        retainedEarningsPct: retainedPct,
        reinvestDividendInId: reinvestInId,
        owners: effectiveOwners,
      });
      return { data, error: null };
    } catch (err) {
      return { data: null, error: err instanceof Error ? err.message : 'Gagal menghitung distribusi.' };
    }
  }, [activeCompany, fiscalReconciliation, fiscalYear, retainedPct, reinvestInId, effectiveOwners]);

  const normalizedHistory = useMemo(
    () => closingHistory.map((r) => normalizeClosingRecord(r)),
    [closingHistory],
  );

  const trackingSummary = useMemo(
    () => computeClosingTrackingSummary(normalizedHistory),
    [normalizedHistory],
  );

  const filteredHistory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return normalizedHistory.filter((item) => {
      const hasPending =
        item.dividendPayoutStatus === 'TERUTANG' || item.taxPaymentStatus === 'TERUTANG';
      if (trackingFilter === 'PENDING' && !hasPending) return false;
      if (trackingFilter === 'SETTLED' && hasPending) return false;
      if (!q) return true;
      return (
        String(item.fiscalYear).includes(q) ||
        item.journalReferenceNo.toLowerCase().includes(q) ||
        (item.taxNtpn ?? '').toLowerCase().includes(q) ||
        (item.dividendSettlementRefNo ?? '').toLowerCase().includes(q) ||
        (item.taxSettlementRefNo ?? '').toLowerCase().includes(q)
      );
    });
  }, [normalizedHistory, trackingFilter, searchQuery]);

  const activeDividendSettleTarget = useMemo(
    () => normalizedHistory.find((r) => r.id === dividendSettleRecordId) ?? null,
    [normalizedHistory, dividendSettleRecordId],
  );

  const activeTaxSettleTarget = useMemo(
    () => normalizedHistory.find((r) => r.id === taxSettleRecordId) ?? null,
    [normalizedHistory, taxSettleRecordId],
  );

  const handleDownloadDistributionPdf = (record: ClosingHistoryRecord) => {
    if (!activeCompany) return;
    if (!guardProAction('Unduh PDF Bukti Pembagian Dividen')) return;
    try {
      const fileName = downloadDividendDistributionPdf(activeCompany, record);
      notify('success', `Bukti Pembagian Dividen (${fileName}) berhasil diunduh.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal membuat PDF bukti pembagian dividen.');
    }
  };

  const handleDownloadTaxProofPdf = (record: ClosingHistoryRecord) => {
    if (!activeCompany) return;
    if (!guardProAction('Unduh PDF Bukti Pajak Dipotong & Terutang')) return;
    try {
      const fileName = downloadDividendTaxProofPdf(activeCompany, record);
      notify('success', `Bukti Pajak Dividen & Terutang (${fileName}) berhasil diunduh.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal membuat PDF bukti pajak.');
    }
  };

  const handleConfirmClosing = async () => {
    if (!distribution.data) return;
    if (!guardProAction('Tutup Buku & Distribusi Dividen V-Equity')) return;
    setSubmitting(true);
    try {
      const created = await submitProfitClosing({
        retainedEarningsPct: retainedPct,
        reinvestDividendInId: reinvestInId,
        disburseImmediately: disburseImmediately && distribution.data.totalNetDistributed > 0,
        paymentMethod: immediatePayMethod,
        paidDate: immediatePaidDate,
      });
      if (created) {
        const norm = normalizeClosingRecord(created);
        setLatestClosedRecord(norm);
        if (activeCompany && norm.distributableProfit > 0) {
          downloadDividendDistributionPdf(activeCompany, norm);
        }
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal memposting tutup buku.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitDividendSettlement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDividendSettleTarget) return;
    setSettling(true);
    try {
      await settleClosingDividend(activeDividendSettleTarget.id, {
        paidDate: divPaidDate,
        paymentMethod: divPayMethod,
      });
      setDividendSettleRecordId(null);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal mencatat pencairan dividen.');
    } finally {
      setSettling(false);
    }
  };

  const handleSubmitTaxSettlement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTaxSettleTarget) return;
    setSettling(true);
    try {
      await settleClosingTax(activeTaxSettleTarget.id, {
        paidDate: taxPaidDate,
        paymentMethod: taxPayMethod,
        taxNtpn,
      });
      setTaxSettleRecordId(null);
      setTaxNtpn('');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal mencatat setoran pajak.');
    } finally {
      setSettling(false);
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
            <p className="text-[11px] text-sky-300 mt-1">
              Sumber rasio kepemilikan:{' '}
              {equityRatioMode === 'AUTO_FROM_CAPITAL'
                ? 'Otomatis dari modal disetor (Rp)'
                : 'Rasio bagi hasil kustom (%)'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <select
              aria-label="Tahun buku V-Equity"
              value={fiscalYear}
              onChange={(e) => setFiscalYear(Number(e.target.value))}
              className="px-3 py-1.5 text-xs font-mono font-semibold bg-slate-800 text-white border border-slate-700 rounded-md"
            >
              {availableFiscalYears.map((yr) => (
                <option key={yr} value={yr}>
                  Tahun Buku {yr}
                </option>
              ))}
            </select>
            {fiscalReconciliation && (
              <div className="text-right text-xs">
                <span className="text-slate-400 block">PPh Terutang (V-Tax {fiscalYear})</span>
                <span className="font-mono tabular-nums font-semibold text-sky-300">
                  {formatIDR(fiscalReconciliation.taxPayable)} (Kurang Bayar PPh 29:{' '}
                  {formatIDR(fiscalReconciliation.pph29Underpayment)})
                </span>
              </div>
            )}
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

        {loadingOwners && owners.length === 0 ? (
          <div className="p-6 text-xs text-slate-500">
            Memuat komposisi pemilik &amp; porsi bagi hasil...
          </div>
        ) : distribution.error ? (
          <div className="p-6 text-xs text-amber-900 bg-amber-50 border-t border-amber-200 space-y-1">
            <div className="font-semibold">{distribution.error}</div>
            {equityRatioMode === 'AUTO_FROM_CAPITAL' && capitalSummary.totalMapped <= 0 && (
              <p className="text-amber-800">
                Mode hitung otomatis aktif, namun belum ada setoran modal (3101) yang dipetakan ke
                pemilik. Silakan catat setoran modal per pemilik atau ubah ke rasio bagi hasil kustom
                di menu <strong>Profil &amp; Entitas UMKM</strong>.
              </p>
            )}
          </div>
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

              {distribution.data.totalNetDistributed > 0 && (
                <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
                  <label className="flex items-center gap-2 text-xs text-slate-800 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={disburseImmediately}
                      onChange={(e) => setDisburseImmediately(e.target.checked)}
                      className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                    />
                    Langsung catat pencairan dividen neto ke pemilik (jurnal pelunasan 2205)
                  </label>
                  {disburseImmediately && (
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label="Metode pembayaran pencairan langsung"
                        value={immediatePayMethod}
                        onChange={(e) => setImmediatePayMethod(e.target.value as ClosingSettlementMethod)}
                        className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                      >
                        <option value="BANK">Transfer Bank (1102)</option>
                        <option value="CASH">Kas Tunai (1101)</option>
                      </select>
                      <input
                        type="date"
                        aria-label="Tanggal pencairan dividen"
                        value={immediatePaidDate}
                        onChange={(e) => setImmediatePaidDate(e.target.value)}
                        className="px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md"
                      />
                    </div>
                  )}
                </div>
              )}

              <div className="px-6 py-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-slate-500">
                  Jurnal penutup mem-posting (D) Dividen 3401 vs (K) Utang Dividen 2205 &amp; (K) Utang PPh 2202.
                </span>
                <div className="flex flex-wrap items-center gap-2 no-print">
                  <button
                    type="button"
                    onClick={() => setEbupotPreviewOpen((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-md whitespace-nowrap shrink-0"
                  >
                    <Code2 className="w-3.5 h-3.5" />
                    {ebupotPreviewOpen ? 'Tutup XML e-Bupot' : 'Pratinjau XML e-Bupot (28-419-01)'}
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleConfirmClosing}
                    className="px-5 py-2.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-md whitespace-nowrap shrink-0"
                  >
                    {submitting ? 'Memposting...' : 'Konfirmasi Tutup Buku & Posting Jurnal Dividen'}
                  </button>
                </div>
              </div>

              {ebupotPreviewOpen && activeCompany && distribution.data && (
                <div className="border-t border-slate-200 bg-slate-950 text-slate-100 p-5 space-y-3 no-print">
                  {(() => {
                    const draftRecord: ClosingHistoryRecord = {
                      id: 'draft-preview',
                      companyId: activeCompany.id,
                      fiscalYear,
                      closingDate: `${fiscalYear}-12-31`,
                      netProfitAfterTax: distribution.data.netProfitAfterTax,
                      retainedEarningsPct: distribution.data.retainedEarningsPct,
                      retainedEarningsAmount: distribution.data.retainedEarningsAmount,
                      distributableProfit: distribution.data.distributableProfit,
                      reinvestDividendInId: distribution.data.reinvestDividendInId,
                      totalPphWithheld: distribution.data.totalPphWithheld,
                      totalNetDistributed: distribution.data.totalNetDistributed,
                      corporateTaxPayable: fiscalReconciliation?.taxPayable ?? 0,
                      pph29Underpayment: fiscalReconciliation?.pph29Underpayment ?? 0,
                      journalReferenceNo: `DRAFT-CLS-${fiscalYear}`,
                      allocations: distribution.data.allocations,
                    };
                    const previewXml = buildCoretaxDividendEbupotXml({
                      company: activeCompany,
                      record: draftRecord,
                      owners: effectiveOwners,
                    }).xml;
                    return (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-xs font-medium text-slate-300">
                            Pratinjau XML e-Bupot Dividen Coretax (Kode Objek Pajak{' '}
                            <span className="font-mono text-white">28-419-01</span> · KAP/KJS{' '}
                            <span className="font-mono text-white">411128-100</span>)
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                if (navigator.clipboard) {
                                  void navigator.clipboard.writeText(previewXml);
                                  notify('success', 'XML e-Bupot Dividen disalin ke clipboard.');
                                }
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded whitespace-nowrap"
                            >
                              <Copy className="w-3 h-3" />
                              Salin XML
                            </button>
                            <button
                              type="button"
                              onClick={() => exportCoretaxDividendXml(draftRecord)}
                              className="inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded whitespace-nowrap"
                            >
                              <FileCode2 className="w-3 h-3" />
                              Unduh Pratinjau XML
                            </button>
                          </div>
                        </div>
                        <pre className="max-h-72 overflow-auto text-[11px] leading-relaxed font-mono text-sky-200 bg-slate-900 p-3.5 rounded border border-slate-800">
                          {previewXml}
                        </pre>
                      </>
                    );
                  })()}
                </div>
              )}
            </>
          )
        )}

        {latestClosedRecord && (
          <div className="px-6 py-4 border-t border-emerald-200 bg-emerald-50/70 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-emerald-950">
              <div className="font-semibold flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                Tutup Buku {latestClosedRecord.fiscalYear} ({latestClosedRecord.journalReferenceNo}) berhasil dicatat
              </div>
              <p className="text-emerald-800 mt-0.5">
                Unduh dokumen bukti pembagian dividen serta bukti pemotongan PPh / pajak terutang dalam format PDF resmi.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 no-print">
              <button
                type="button"
                onClick={() => handleDownloadDistributionPdf(latestClosedRecord)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0"
              >
                <FileDown className="w-3.5 h-3.5" />
                Bukti Pembagian (PDF)
              </button>
              <button
                type="button"
                onClick={() => handleDownloadTaxProofPdf(latestClosedRecord)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md whitespace-nowrap shrink-0"
              >
                <ReceiptText className="w-3.5 h-3.5" />
                Bukti Pajak Dipotong / Terutang (PDF)
              </button>
              <button
                type="button"
                onClick={() => exportCoretaxDividendXml(latestClosedRecord)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md whitespace-nowrap shrink-0"
              >
                <FileCode2 className="w-3.5 h-3.5" />
                XML e-Bupot Coretax (28-419-01)
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Tracking Riwayat Tutup Buku, Pencairan Dividen &amp; Penyetoran Pajak
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Pantau status pencairan dividen pemilik, kewajiban PPh dipotong &amp; terutang, serta unduh bukti PDF kapan saja.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 no-print">
            <div className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5 text-xs">
              {(
                [
                  { id: 'ALL', label: 'Semua' },
                  { id: 'PENDING', label: 'Perlu Tindak Lanjut' },
                  { id: 'SETTLED', label: 'Selesai' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setTrackingFilter(tab.id)}
                  className={`px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                    trackingFilter === tab.id
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari tahun / ref / NTPN..."
                className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md w-48"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/70">
          <div className="px-5 py-3.5">
            <div className="text-[11px] font-medium text-slate-500">Total Dividen Bruto Dibagikan</div>
            <div className="text-base font-mono tabular-nums font-bold text-slate-900 mt-0.5">
              {formatIDR(trackingSummary.totalGrossDividend)}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {trackingSummary.totalClosings} catatan tutup buku
            </div>
          </div>
          <div className="px-5 py-3.5">
            <div className="text-[11px] font-medium text-slate-500">Dividen Neto Sudah Dibayarkan</div>
            <div className="text-base font-mono tabular-nums font-bold text-emerald-700 mt-0.5">
              {formatIDR(trackingSummary.totalNetPaid)}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Sudah cair ke rekening / kas pemilik
            </div>
          </div>
          <div className="px-5 py-3.5">
            <div className="text-[11px] font-medium text-slate-500">Utang Dividen Tersisa (Akun 2205)</div>
            <div
              className={`text-base font-mono tabular-nums font-bold mt-0.5 ${
                trackingSummary.totalNetPayable > 0 ? 'text-amber-700' : 'text-slate-900'
              }`}
            >
              {formatIDR(trackingSummary.totalNetPayable)}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Menunggu pencairan ke pemilik
            </div>
          </div>
          <div className="px-5 py-3.5">
            <div className="text-[11px] font-medium text-slate-500">Pajak Terutang Belum Disetor</div>
            <div
              className={`text-base font-mono tabular-nums font-bold mt-0.5 ${
                trackingSummary.totalTaxPayable > 0 ? 'text-red-700' : 'text-slate-900'
              }`}
            >
              {formatIDR(trackingSummary.totalTaxPayable)}
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
              Sudah disetor: {formatIDR(trackingSummary.totalTaxSettled)}
            </div>
          </div>
        </div>

        {activeDividendSettleTarget && (
          <form
            onSubmit={handleSubmitDividendSettlement}
            className="px-6 py-4 border-b border-sky-200 bg-sky-50/50 flex flex-wrap items-end justify-between gap-4"
          >
            <div>
              <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                <Wallet className="w-4 h-4 text-sky-700" />
                Catat Pencairan Dividen Neto — {activeDividendSettleTarget.journalReferenceNo} (Tahun{' '}
                {activeDividendSettleTarget.fiscalYear})
              </div>
              <p className="text-xs text-slate-600 mt-0.5">
                Jurnal pelunasan: (D) 2205 Utang Dividen{' '}
                <strong className="font-mono tabular-nums text-slate-900">
                  {formatIDR(activeDividendSettleTarget.totalNetDistributed)}
                </strong>{' '}
                &rarr; (K) Bank / Kas Operasional.
              </p>
            </div>
            <div className="flex flex-wrap items-end gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">Tanggal Cair</label>
                <input
                  type="date"
                  required
                  value={divPaidDate}
                  onChange={(e) => setDivPaidDate(e.target.value)}
                  className="px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">Kanal Pembayaran</label>
                <select
                  value={divPayMethod}
                  onChange={(e) => setDivPayMethod(e.target.value as ClosingSettlementMethod)}
                  className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                >
                  <option value="BANK">Transfer Bank (1102)</option>
                  <option value="CASH">Kas Tunai (1101)</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={settling}
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-md whitespace-nowrap"
              >
                {settling ? 'Menyimpan...' : 'Simpan Pencairan'}
              </button>
              <button
                type="button"
                onClick={() => setDividendSettleRecordId(null)}
                className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                Batal
              </button>
            </div>
          </form>
        )}

        {activeTaxSettleTarget && (
          <form
            onSubmit={handleSubmitTaxSettlement}
            className="px-6 py-4 border-b border-amber-200 bg-amber-50/50 flex flex-wrap items-end justify-between gap-4"
          >
            <div>
              <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                <Landmark className="w-4 h-4 text-amber-700" />
                Catat Setoran Pajak Dipotong &amp; Terutang — {activeTaxSettleTarget.journalReferenceNo} (Tahun{' '}
                {activeTaxSettleTarget.fiscalYear})
              </div>
              <p className="text-xs text-slate-600 mt-0.5">
                Total disetor:{' '}
                <strong className="font-mono tabular-nums text-slate-900">
                  {formatIDR(activeTaxSettleTarget.totalTaxObligation)}
                </strong>{' '}
                (PPh Dividen 2202: {formatIDR(activeTaxSettleTarget.totalPphWithheld)} + PPh 29:{' '}
                {formatIDR(activeTaxSettleTarget.pph29Underpayment)})
              </p>
            </div>
            <div className="flex flex-wrap items-end gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">Tanggal Setor</label>
                <input
                  type="date"
                  required
                  value={taxPaidDate}
                  onChange={(e) => setTaxPaidDate(e.target.value)}
                  className="px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">Akun Pembayaran</label>
                <select
                  value={taxPayMethod}
                  onChange={(e) => setTaxPayMethod(e.target.value as ClosingSettlementMethod)}
                  className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                >
                  <option value="BANK">Transfer Bank (1102)</option>
                  <option value="CASH">Kas Tunai (1101)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  NTPN / Kode Billing (Opsional)
                </label>
                <input
                  type="text"
                  value={taxNtpn}
                  onChange={(e) => setTaxNtpn(e.target.value)}
                  placeholder="Contoh: 4A92B1C8D0..."
                  className="px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md w-44"
                />
              </div>
              <button
                type="submit"
                disabled={settling}
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-md whitespace-nowrap"
              >
                {settling ? 'Menyimpan...' : 'Simpan Setor Pajak'}
              </button>
              <button
                type="button"
                onClick={() => setTaxSettleRecordId(null)}
                className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                Batal
              </button>
            </div>
          </form>
        )}

        {loadingClosings && normalizedHistory.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-slate-500">
            Memuat riwayat tutup buku &amp; status pencairan dividen...
          </div>
        ) : filteredHistory.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-slate-500">
            {normalizedHistory.length === 0
              ? 'Belum ada riwayat tutup buku. Klik "Konfirmasi Tutup Buku & Posting Jurnal Dividen" di atas untuk menghasilkan bukti pembagian dividen, bukti pajak, dan mulai melacak status pencairan.'
              : 'Tidak ada catatan riwayat tutup buku yang sesuai dengan filter atau pencarian Anda.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                  <th className="py-3 px-4 font-semibold">Tahun &amp; Jurnal</th>
                  <th className="py-3 px-4 font-semibold text-right">Laba Ditahan</th>
                  <th className="py-3 px-4 font-semibold text-right">Dividen Bruto &amp; Neto</th>
                  <th className="py-3 px-4 font-semibold text-right">Pajak Dipotong &amp; Terutang</th>
                  <th className="py-3 px-4 font-semibold">Tracking Pencairan Dividen</th>
                  <th className="py-3 px-4 font-semibold">Tracking Setor Pajak</th>
                  <th className="py-3 px-4 font-semibold text-right">Bukti PDF &amp; Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredHistory.map((h) => {
                  const isExpanded = expandedRowId === h.id;
                  return (
                    <React.Fragment key={h.id}>
                      <tr className="hover:bg-slate-50/80 align-top">
                        <td className="py-3.5 px-4">
                          <div className="font-mono font-bold text-slate-900">Tahun {h.fiscalYear}</div>
                          <div className="font-mono text-[11px] text-slate-600 mt-0.5">
                            {h.journalReferenceNo}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            Tutup: {h.closingDate}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 font-mono tabular-nums text-right text-slate-700">
                          <div>{formatIDR(h.retainedEarningsAmount)}</div>
                          <div className="text-[11px] text-slate-500">({h.retainedEarningsPct}%)</div>
                        </td>

                        <td className="py-3.5 px-4 font-mono tabular-nums text-right">
                          <div className="text-slate-600">Bruto: {formatIDR(h.distributableProfit)}</div>
                          <div className="font-bold text-slate-900 mt-0.5">
                            Neto: {formatIDR(h.totalNetDistributed)}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 font-mono tabular-nums text-right">
                          <div className="text-slate-700">
                            PPh Dividen: {formatIDR(h.totalPphWithheld)}
                          </div>
                          <div className="text-slate-600 mt-0.5">
                            PPh 29 / Badan: {formatIDR(h.pph29Underpayment)}
                          </div>
                          <div className="font-bold text-slate-900 mt-0.5">
                            Total Wajib: {formatIDR(h.totalTaxObligation)}
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          {h.dividendPayoutStatus === 'DIBAYAR' ? (
                            <div className="space-y-0.5">
                              <div className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                Sudah Dibayarkan
                              </div>
                              <div className="text-[11px] font-mono text-slate-600">
                                {h.dividendPaidDate || '-'} · {h.dividendPaymentMethod || '-'}
                              </div>
                              {h.dividendSettlementRefNo && (
                                <div className="text-[11px] font-mono text-slate-400">
                                  Ref: {h.dividendSettlementRefNo}
                                </div>
                              )}
                            </div>
                          ) : h.dividendPayoutStatus === 'NIHIL' ? (
                            <span className="text-slate-500 font-medium">Nihil (Tidak Dibagi)</span>
                          ) : (
                            <div className="space-y-1.5">
                              <div className="inline-flex items-center gap-1 font-semibold text-amber-700">
                                <Clock className="w-3.5 h-3.5 shrink-0" />
                                Terutang (Akun 2205)
                              </div>
                              <div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setTaxSettleRecordId(null);
                                    setDividendSettleRecordId(h.id);
                                    setDivPaidDate(todayIso);
                                    setDivPayMethod('BANK');
                                  }}
                                  className="text-[11px] font-semibold text-sky-700 hover:text-sky-900 underline underline-offset-2 whitespace-nowrap"
                                >
                                  Catat Pencairan &rarr;
                                </button>
                              </div>
                            </div>
                          )}
                        </td>

                        <td className="py-3.5 px-4">
                          {h.taxPaymentStatus === 'DISETOR' ? (
                            <div className="space-y-0.5">
                              <div className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                Sudah Disetor
                              </div>
                              <div className="text-[11px] font-mono text-slate-600">
                                {h.taxPaidDate || '-'} · {h.taxPaymentMethod || '-'}
                              </div>
                              {h.taxNtpn && (
                                <div className="text-[11px] font-mono text-slate-700">
                                  NTPN: {h.taxNtpn}
                                </div>
                              )}
                              {h.taxSettlementRefNo && (
                                <div className="text-[11px] font-mono text-slate-400">
                                  Ref: {h.taxSettlementRefNo}
                                </div>
                              )}
                            </div>
                          ) : h.taxPaymentStatus === 'NIHIL' ? (
                            <span className="text-slate-500 font-medium">Nihil (Rp 0)</span>
                          ) : (
                            <div className="space-y-1.5">
                              <div className="inline-flex items-center gap-1 font-semibold text-red-700">
                                <Clock className="w-3.5 h-3.5 shrink-0" />
                                Terutang (Belum Disetor)
                              </div>
                              <div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDividendSettleRecordId(null);
                                    setTaxSettleRecordId(h.id);
                                    setTaxPaidDate(todayIso);
                                    setTaxPayMethod('BANK');
                                    setTaxNtpn('');
                                  }}
                                  className="text-[11px] font-semibold text-sky-700 hover:text-sky-900 underline underline-offset-2 whitespace-nowrap"
                                >
                                  Catat Setor Pajak &rarr;
                                </button>
                              </div>
                            </div>
                          )}
                        </td>

                        <td className="py-3.5 px-4 text-right">
                          <div className="inline-flex flex-col items-end gap-1.5 no-print">
                            <button
                              type="button"
                              onClick={() => handleDownloadDistributionPdf(h)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded border border-slate-200 whitespace-nowrap"
                            >
                              <FileDown className="w-3 h-3" />
                              Bukti Pembagian (PDF)
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDownloadTaxProofPdf(h)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-sky-800 bg-sky-50 hover:bg-sky-100 rounded border border-sky-200 whitespace-nowrap"
                            >
                              <ReceiptText className="w-3 h-3" />
                              Bukti Pajak (PDF)
                            </button>
                            <button
                              type="button"
                              onClick={() => exportCoretaxDividendXml(h)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded border border-emerald-200 whitespace-nowrap"
                            >
                              <FileCode2 className="w-3 h-3" />
                              XML Coretax (28-419-01)
                            </button>
                            <button
                              type="button"
                              onClick={() => setExpandedRowId(isExpanded ? null : h.id)}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
                            >
                              {isExpanded ? (
                                <>
                                  <ChevronUp className="w-3 h-3" />
                                  Tutup Rincian
                                </>
                              ) : (
                                <>
                                  <ChevronDown className="w-3 h-3" />
                                  Rincian Pemilik ({h.allocations.length})
                                </>
                              )}
                            </button>
                          </div>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-slate-50/70">
                          <td colSpan={7} className="px-6 py-4">
                            <div className="text-[11px] font-semibold text-slate-700 mb-2">
                              Rincian Alokasi per Pemilik — {h.journalReferenceNo} (Tahun {h.fiscalYear})
                            </div>
                            <div className="overflow-x-auto border border-slate-200 rounded bg-white">
                              <table className="w-full text-[11px]">
                                <thead>
                                  <tr className="bg-slate-100 border-b border-slate-200 text-slate-600 text-left">
                                    <th className="py-2 px-3 font-semibold">Pemilik &amp; NPWP/NIK</th>
                                    <th className="py-2 px-3 font-semibold">Peran &amp; Porsi</th>
                                    <th className="py-2 px-3 font-semibold text-right">Bruto</th>
                                    <th className="py-2 px-3 font-semibold text-right">PPh Dipotong</th>
                                    <th className="py-2 px-3 font-semibold text-right">Neto Diterima</th>
                                    <th className="py-2 px-3 font-semibold">Keterangan Perpajakan</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {h.allocations.map((alloc) => {
                                    const matchedOwner = owners.find((o) => o.id === alloc.ownerId);
                                    const ownerTin = normalizeCoretaxTin16(matchedOwner?.npwpOrNik);
                                    return (
                                      <tr key={alloc.ownerId}>
                                        <td className="py-2 px-3 font-medium text-slate-900">
                                          <div>{alloc.ownerName}</div>
                                          <div className="text-[10px] font-mono text-slate-500">
                                            {ownerTin.isValid ? `TIN: ${ownerTin.tin16}` : 'NPWP/NIK belum diisi'}
                                          </div>
                                        </td>
                                        <td className="py-2 px-3 text-slate-600">
                                          {alloc.role} ·{' '}
                                          <span className="font-mono tabular-nums">
                                            {alloc.profitSharePercentage.toFixed(2)}%
                                          </span>
                                        </td>
                                        <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-800">
                                          {formatIDR(alloc.grossDividend)}
                                        </td>
                                        <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-700">
                                          {formatIDR(alloc.pphFinal10)}
                                        </td>
                                        <td className="py-2 px-3 font-mono tabular-nums text-right font-semibold text-slate-900">
                                          {formatIDR(alloc.netReceived)}
                                        </td>
                                        <td className="py-2 px-3 text-slate-600">{alloc.taxTreatmentNote}</td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {hasMoreClosings && (
          <div className="px-6 py-3 border-t border-slate-200 bg-slate-50 flex justify-center no-print">
            <button
              type="button"
              disabled={loadingMoreClosings}
              onClick={() => void loadMoreClosings()}
              className="px-4 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-md disabled:opacity-50"
            >
              {loadingMoreClosings
                ? 'Memuat riwayat tutup buku...'
                : 'Muat Lebih Banyak Riwayat Tutup Buku'}
            </button>
          </div>
        )}
      </section>
    </div>
  );
};

