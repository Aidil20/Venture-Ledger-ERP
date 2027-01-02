import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarRange, CheckCircle2, FileDown, Printer, Search, SlidersHorizontal } from 'lucide-react';
import { useErp } from '../../context/ErpContext';
import type { FirestoreCursor } from '../../lib/firestore-service';
import {
  downloadBalanceSheetPdf,
  downloadCashFlowStatementPdf,
  downloadIncomeStatementPdf,
} from '../../lib/pdf-export';
import {
  FISCAL_RULES_MAP,
  MONTH_FULL_NAMES_ID,
  buildAccountActivityMap,
  computeFinancialRatios,
  formatIDR,
  generateBalanceSheet,
  generateCashFlowStatement,
  generateIncomeStatement,
  mergePaginatedById,
  paginateItems,
  resolveReportPeriod,
} from '../../shared/erp-engine';
import {
  buildCalkDocumentData,
  extractCalkCustomFields,
  type CalkCustomFields,
} from '../../shared/calk-builder';
import type { CashFlowStatementLine, JournalEntry, ReportPeriodType } from '../../shared/erp-types';
import { CalkEditModal } from '../CalkEditModal';
import { CalkReportSection } from '../CalkReportSection';
import { PaginationBar } from '../PaginationBar';
import { PeriodLockPanel } from '../PeriodLockPanel';
import { AiFinancialAssistantCard } from '../AiFinancialAssistantCard';
import { FinancialRatioCards } from './FinancialRatioCards';

export const JournalLedgerView: React.FC = () => {
  const {
    mode,
    activeCompany,
    journals,
    accounts,
    hasMoreJournals,
    loadingMoreJournals,
    loadMoreJournals,
    ensureAllJournalsLoaded,
    queryJournalsPage,
  } = useErp();
  const [tab, setTab] = useState<'journals' | 'coa'>('journals');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Server-filtered paginated cache when user filters by referenceType while archive is partially loaded
  const [filteredServerItems, setFilteredServerItems] = useState<JournalEntry[]>([]);
  const [filteredServerHasMore, setFilteredServerHasMore] = useState(false);
  const [loadingFilteredPage, setLoadingFilteredPage] = useState(false);
  const filteredCursorRef = useRef<FirestoreCursor>(null);
  const activeFilterKeyRef = useRef<string>('');

  const useServerTypePagination =
    mode === 'auth' && typeFilter !== 'ALL' && hasMoreJournals;

  const latestJournalId = journals[0]?.id ?? '';
  const serverFilterKey = useServerTypePagination
    ? `${activeCompany?.id ?? ''}:${typeFilter}:${pageSize}:${latestJournalId}`
    : '';

  useEffect(() => {
    if (!useServerTypePagination || !serverFilterKey) {
      activeFilterKeyRef.current = '';
      filteredCursorRef.current = null;
      setFilteredServerItems([]);
      setFilteredServerHasMore(false);
      return;
    }

    let cancelled = false;
    activeFilterKeyRef.current = serverFilterKey;
    filteredCursorRef.current = null;
    setFilteredServerItems([]);
    setLoadingFilteredPage(true);

    void queryJournalsPage({
      referenceType: typeFilter as JournalEntry['referenceType'],
      cursor: null,
      pageSize,
    })
      .then((res) => {
        if (cancelled || activeFilterKeyRef.current !== serverFilterKey) return;
        setFilteredServerItems(res.items);
        filteredCursorRef.current = res.nextCursor;
        setFilteredServerHasMore(res.hasMore);
      })
      .finally(() => {
        if (!cancelled && activeFilterKeyRef.current === serverFilterKey) {
          setLoadingFilteredPage(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [useServerTypePagination, serverFilterKey, typeFilter, pageSize, queryJournalsPage]);

  const loadNextFilteredPage = useCallback(async () => {
    if (
      !useServerTypePagination ||
      !filteredCursorRef.current ||
      loadingFilteredPage
    ) {
      return;
    }
    const keySnapshot = serverFilterKey;
    setLoadingFilteredPage(true);
    try {
      const res = await queryJournalsPage({
        referenceType: typeFilter as JournalEntry['referenceType'],
        cursor: filteredCursorRef.current,
        pageSize,
      });
      if (activeFilterKeyRef.current !== keySnapshot) return;
      setFilteredServerItems((prev) => mergePaginatedById(prev, res.items));
      filteredCursorRef.current = res.nextCursor;
      setFilteredServerHasMore(res.hasMore);
      setCurrentPage((p) => p + 1);
    } finally {
      if (activeFilterKeyRef.current === keySnapshot) {
        setLoadingFilteredPage(false);
      }
    }
  }, [useServerTypePagination, loadingFilteredPage, serverFilterKey, queryJournalsPage, typeFilter, pageSize]);

  const loadNextUnfilteredPage = useCallback(async () => {
    if (!hasMoreJournals || loadingMoreJournals) return;
    await loadMoreJournals();
    setCurrentPage((p) => p + 1);
  }, [hasMoreJournals, loadingMoreJournals, loadMoreJournals]);

  const balances = useMemo(() => buildAccountActivityMap(accounts, journals), [accounts, journals]);

  const sourceJournals = useServerTypePagination ? filteredServerItems : journals;

  const filteredJournals = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sourceJournals.filter((j) => {
      if (!useServerTypePagination && typeFilter !== 'ALL' && j.referenceType !== typeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        j.referenceNo.toLowerCase().includes(q) ||
        j.description.toLowerCase().includes(q) ||
        (j.counterpartyName ?? '').toLowerCase().includes(q) ||
        j.lines.some((l) => l.accountCode.includes(q) || l.accountName.toLowerCase().includes(q))
      );
    });
  }, [sourceJournals, useServerTypePagination, typeFilter, search]);

  const paginated = useMemo(
    () => paginateItems(filteredJournals, currentPage, pageSize),
    [filteredJournals, currentPage, pageSize],
  );

  const canLoadMoreFromServer =
    mode === 'auth' &&
    !search.trim() &&
    (useServerTypePagination ? filteredServerHasMore : hasMoreJournals);

  const isLoadingNextFromServer = useServerTypePagination
    ? loadingFilteredPage
    : loadingMoreJournals;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="inline-flex p-1 bg-slate-200/70 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setTab('journals')}
            className={`px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'journals' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Jurnal Umum ({journals.length}{mode === 'auth' && hasMoreJournals ? '+' : ''})
          </button>
          <button
            type="button"
            onClick={() => setTab('coa')}
            className={`px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'coa' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Daftar Akun / COA ({accounts.length})
          </button>
        </div>

        {tab === 'journals' && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                aria-label="Cari jurnal"
                placeholder="Cari bukti atau akun..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setCurrentPage(1);
                }}
                className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white w-48"
              />
            </div>
            <select
              aria-label="Filter tipe jurnal"
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="ALL">Semua Tipe</option>
              <option value="SALE">Penjualan</option>
              <option value="PURCHASE">Pembelian</option>
              <option value="EXPENSE">Biaya</option>
              <option value="OTHER_INCOME">Pendapatan Lain</option>
              <option value="AP_PAYMENT">Pembayaran Utang (2101)</option>
              <option value="AR_PAYMENT">Pelunasan Piutang (1201)</option>
              <option value="OPNAME">Stok Opname</option>
              <option value="SALES_RETURN">Retur Penjualan</option>
              <option value="PURCHASE_RETURN">Retur Pembelian</option>
              <option value="FIXED_ASSET">Perolehan Aset Tetap</option>
              <option value="DEPRECIATION">Penyusutan Aset Tetap</option>
              <option value="OPENING">Saldo Awal</option>
              <option value="CLOSING">Tutup Buku</option>
            </select>
          </div>
        )}
      </div>

      {tab === 'journals' ? (
        <div className="space-y-4">
          {mode === 'auth' && search.trim() && hasMoreJournals && (
            <div className="px-4 py-2.5 bg-sky-50 border border-sky-200 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs text-sky-900">
              <span>
                Pencarian memeriksa {sourceJournals.length} transaksi yang termuat untuk menghemat pembacaan Firestore.
              </span>
              <button
                type="button"
                disabled={loadingMoreJournals}
                onClick={() => void ensureAllJournalsLoaded()}
                className="px-3 py-1 font-semibold bg-white border border-sky-300 text-sky-800 hover:bg-sky-100 rounded-md disabled:opacity-50 whitespace-nowrap"
              >
                {loadingMoreJournals ? 'Memuat arsip...' : 'Muat Semua Arsip Jurnal'}
              </button>
            </div>
          )}

          {loadingFilteredPage && paginated.pageItems.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-10 text-center text-xs text-slate-500">
              Memuat transaksi buku besar dari Firestore...
            </div>
          ) : paginated.pageItems.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-10 text-center text-xs text-slate-500">
              Tidak ada jurnal yang cocok dengan pencarian atau filter Anda.
            </div>
          ) : (
            paginated.pageItems.map((j) => {
              const sumD = j.lines.reduce((s, l) => s + l.debit, 0);
              const sumK = j.lines.reduce((s, l) => s + l.credit, 0);
              return (
                <article key={j.id} className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                  <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-x-2 text-xs">
                      <span className="font-mono font-semibold text-slate-900">{j.referenceNo}</span>
                      <span aria-hidden="true" className="text-slate-400">·</span>
                      <span className="font-mono tabular-nums text-slate-600">{j.entryDate}</span>
                      <span aria-hidden="true" className="text-slate-400">·</span>
                      <span className="text-slate-700">{j.description}</span>
                    </div>
                    <span className="text-xs text-emerald-700 font-medium inline-flex items-center gap-1 whitespace-nowrap">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {Math.abs(sumD - sumK) < 1 ? 'Seimbang' : 'Cek Selisih'}
                    </span>
                  </div>
                  {/* Desktop table view */}
                  <div className="hidden sm:block overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-slate-100 text-slate-500 text-left">
                          <th className="py-2 px-5 font-medium w-24">Kode</th>
                          <th className="py-2 px-4 font-medium">Nama Akun</th>
                          <th className="py-2 px-4 font-medium text-right w-40">Debit (Rp)</th>
                          <th className="py-2 px-5 font-medium text-right w-40">Kredit (Rp)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {j.lines.map((l) => (
                          <tr key={l.id}>
                            <td className="py-2 px-5 font-mono text-slate-600">{l.accountCode}</td>
                            <td className={`py-2 px-4 text-slate-800 ${l.credit > 0 ? 'pl-10' : ''}`}>
                              {l.accountName}
                            </td>
                            <td className="py-2 px-4 font-mono tabular-nums text-right text-slate-900">
                              {l.debit > 0 ? formatIDR(l.debit) : '—'}
                            </td>
                            <td className="py-2 px-5 font-mono tabular-nums text-right text-slate-900">
                              {l.credit > 0 ? formatIDR(l.credit) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile 2-column card layout so Kredit (Rp) never clips */}
                  <div className="sm:hidden divide-y divide-slate-100">
                    {j.lines.map((l) => (
                      <div key={l.id} className="px-4 py-2.5 space-y-1.5 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <div className="font-medium text-slate-900 leading-snug">
                            <span className="font-mono text-slate-500 mr-1.5">{l.accountCode}</span>
                            {l.accountName}
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-3 pt-0.5">
                          <div>
                            <div className="text-[10px] text-slate-500">Debit (Rp)</div>
                            <div className="font-mono tabular-nums text-slate-900 font-medium">
                              {l.debit > 0 ? formatIDR(l.debit) : '—'}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-[10px] text-slate-500">Kredit (Rp)</div>
                            <div className="font-mono tabular-nums text-slate-900 font-medium">
                              {l.credit > 0 ? formatIDR(l.credit) : '—'}
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </article>
              );
            })
          )}

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <PaginationBar
              currentPage={paginated.safePage}
              totalPages={paginated.totalPages}
              totalItems={paginated.totalItems}
              startIndex={paginated.startIndex}
              endIndex={paginated.endIndex}
              pageSize={pageSize}
              pageSizeOptions={[10, 20, 50]}
              itemLabel="transaksi"
              hasMoreServer={canLoadMoreFromServer}
              loadingMore={isLoadingNextFromServer}
              onPageChange={(nextPage) => setCurrentPage(nextPage)}
              onPageSizeChange={(nextSize) => {
                setPageSize(nextSize);
                setCurrentPage(1);
              }}
              onLoadNextFromServer={
                useServerTypePagination
                  ? () => void loadNextFilteredPage()
                  : () => void loadNextUnfilteredPage()
              }
            />
          </div>
        </div>
      ) : (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                  <th className="py-2.5 px-4 font-medium">Kode</th>
                  <th className="py-2.5 px-4 font-medium">Nama Akun</th>
                  <th className="py-2.5 px-4 font-medium">Kategori</th>
                  <th className="py-2.5 px-4 font-medium">Aturan Fiskal</th>
                  <th className="py-2.5 px-4 font-medium text-right">Saldo Saat Ini</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {accounts.map((acc) => {
                  const rule = FISCAL_RULES_MAP[acc.fiscalRuleCode];
                  const bal = balances.get(acc.code) ?? 0;
                  return (
                    <tr key={acc.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono font-medium text-slate-900">{acc.code}</td>
                      <td className="py-2.5 px-4 text-slate-800">{acc.name}</td>
                      <td className="py-2.5 px-4 text-slate-600">{acc.category}</td>
                      <td className="py-2.5 px-4 text-slate-600">{rule?.legalCitation ?? acc.fiscalRuleCode}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right font-medium text-slate-900">
                        {formatIDR(bal)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};

export const FinancialReportsView: React.FC = () => {
  const {
    activeCompany,
    accounts,
    journals,
    items,
    batches,
    fixedAssets,
    effectiveOwners,
    payablesReport,
    receivablesReport,
    isCompanyOwner,
    updateCompany,
    standardOverride,
    setStandardOverride,
    fiscalYear,
    setFiscalYear,
    availableFiscalYears,
    guardProAction,
    notify,
  } = useErp();

  const [reportTab, setReportTab] = useState<'income' | 'balance' | 'cashflow'>('income');
  const [periodType, setPeriodType] = useState<ReportPeriodType>('ANNUAL');
  const [selectedMonth, setSelectedMonth] = useState<number>(() => new Date().getMonth() + 1);
  const [selectedQuarter, setSelectedQuarter] = useState<1 | 2 | 3 | 4>(
    () => Math.min(4, Math.max(1, Math.ceil((new Date().getMonth() + 1) / 3))) as 1 | 2 | 3 | 4,
  );
  const [includeCalk, setIncludeCalk] = useState<boolean>(true);
  const [calkModalOpen, setCalkModalOpen] = useState<boolean>(false);
  const [sessionCalkOverride, setSessionCalkOverride] = useState<Partial<CalkCustomFields> | null>(null);

  const effectiveStandard = standardOverride ?? activeCompany?.accountingStandard ?? 'SAK_EP';

  const resolvedPeriod = useMemo(
    () => resolveReportPeriod(fiscalYear, periodType, selectedMonth, selectedQuarter),
    [fiscalYear, periodType, selectedMonth, selectedQuarter],
  );

  const incomeStatement = useMemo(() => {
    if (!activeCompany) return null;
    return generateIncomeStatement(
      accounts,
      journals,
      effectiveStandard,
      resolvedPeriod.startDate,
      resolvedPeriod.endDate,
    );
  }, [activeCompany, accounts, journals, effectiveStandard, resolvedPeriod]);

  const balanceSheet = useMemo(() => {
    if (!activeCompany) return null;
    return generateBalanceSheet(
      accounts,
      journals,
      effectiveStandard,
      `${fiscalYear}-01-01`,
      resolvedPeriod.endDate,
    );
  }, [activeCompany, accounts, journals, effectiveStandard, fiscalYear, resolvedPeriod]);

  const cashFlowStatement = useMemo(() => {
    if (!activeCompany) return null;
    return generateCashFlowStatement(
      accounts,
      journals,
      effectiveStandard,
      resolvedPeriod.startDate,
      resolvedPeriod.endDate,
    );
  }, [activeCompany, accounts, journals, effectiveStandard, resolvedPeriod]);

  const financialRatios = useMemo(() => {
    if (!activeCompany || !incomeStatement || !balanceSheet) return null;
    return computeFinancialRatios({
      accounts,
      journals,
      standard: effectiveStandard,
      incomeStatement,
      balanceSheet,
    });
  }, [activeCompany, accounts, journals, effectiveStandard, incomeStatement, balanceSheet]);

  const calkData = useMemo(() => {
    if (!activeCompany || !incomeStatement || !balanceSheet || !cashFlowStatement) return null;
    return buildCalkDocumentData({
      company: activeCompany,
      standard: effectiveStandard,
      period: {
        label: resolvedPeriod.label,
        startDate: resolvedPeriod.startDate,
        endDate: resolvedPeriod.endDate,
        fiscalYear,
      },
      accounts,
      incomeStatement,
      balanceSheet,
      cashFlowStatement,
      items,
      batches,
      fixedAssets,
      owners: effectiveOwners,
      journals,
      payablesReport,
      receivablesReport,
      customOverrides: sessionCalkOverride ?? undefined,
    });
  }, [
    activeCompany,
    effectiveStandard,
    resolvedPeriod,
    fiscalYear,
    incomeStatement,
    balanceSheet,
    cashFlowStatement,
    items,
    batches,
    fixedAssets,
    effectiveOwners,
    journals,
    payablesReport,
    receivablesReport,
    sessionCalkOverride,
  ]);

  const initialCalkFields = useMemo<CalkCustomFields>(() => {
    const base = extractCalkCustomFields(activeCompany);
    return {
      businessSector: sessionCalkOverride?.businessSector ?? base.businessSector,
      calkAdditionalNotes: sessionCalkOverride?.calkAdditionalNotes ?? base.calkAdditionalNotes,
      calkSignCity: sessionCalkOverride?.calkSignCity ?? base.calkSignCity,
      calkSignName: sessionCalkOverride?.calkSignName ?? base.calkSignName,
      calkSignRole: sessionCalkOverride?.calkSignRole ?? base.calkSignRole,
    };
  }, [activeCompany, sessionCalkOverride]);

  const handleSaveCalkNotes = async (values: CalkCustomFields) => {
    if (isCompanyOwner) {
      await updateCompany(values);
      setSessionCalkOverride(null);
      return;
    }
    setSessionCalkOverride(values);
    notify('success', 'Catatan CALK diterapkan untuk sesi cetak dan ekspor PDF ini.');
  };

  const handlePrintReport = () => {
    if (!activeCompany) return;
    if (!guardProAction('Cetak Laporan Keuangan')) return;
    window.print();
  };

  const handleDownloadPdf = () => {
    if (!activeCompany) return;
    if (!guardProAction('Unduh Laporan Keuangan (PDF)')) return;
    const calkArg = includeCalk && calkData ? calkData : undefined;
    try {
      if (reportTab === 'income' && incomeStatement) {
        downloadIncomeStatementPdf(activeCompany, incomeStatement, fiscalYear, resolvedPeriod, calkArg);
        notify(
          'success',
          `Laporan Laba Rugi (${resolvedPeriod.label})${calkArg ? ' + Lampiran CALK' : ''} berhasil diunduh.`,
        );
      } else if (reportTab === 'balance' && balanceSheet) {
        downloadBalanceSheetPdf(activeCompany, balanceSheet, resolvedPeriod, calkArg);
        notify(
          'success',
          `Laporan Neraca (${resolvedPeriod.label})${calkArg ? ' + Lampiran CALK' : ''} berhasil diunduh.`,
        );
      } else if (reportTab === 'cashflow' && cashFlowStatement) {
        downloadCashFlowStatementPdf(activeCompany, cashFlowStatement, resolvedPeriod, calkArg);
        notify(
          'success',
          `Laporan Arus Kas & Setara Kas (${resolvedPeriod.label})${calkArg ? ' + Lampiran CALK' : ''} berhasil diunduh.`,
        );
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal membuat file PDF.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex flex-wrap p-1 bg-slate-200/70 rounded-lg gap-0.5">
            <button
              type="button"
              onClick={() => setReportTab('income')}
              className={`px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                reportTab === 'income' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Laporan Laba Rugi
            </button>
            <button
              type="button"
              onClick={() => setReportTab('balance')}
              className={`px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                reportTab === 'balance' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Laporan Posisi Keuangan (Neraca)
            </button>
            <button
              type="button"
              onClick={() => setReportTab('cashflow')}
              className={`px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                reportTab === 'cashflow' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Laporan Arus Kas &amp; Setara Kas
            </button>
          </div>

          <div className="inline-flex p-1 bg-slate-200/70 rounded-lg">
            <button
              type="button"
              onClick={() => setStandardOverride('SAK_EMKM')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                effectiveStandard === 'SAK_EMKM'
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              SAK EMKM (Ringkas)
            </button>
            <button
              type="button"
              onClick={() => setStandardOverride('SAK_EP')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                effectiveStandard === 'SAK_EP'
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              SAK EP (Rinci)
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handlePrintReport}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 rounded-md whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            Cetak
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap"
          >
            <FileDown className="w-3.5 h-3.5" />
            Unduh PDF ({resolvedPeriod.periodSlug})
          </button>
        </div>
      </div>

      {/* CALK Export/Print Option Bar */}
      <div className="bg-white border border-slate-200 rounded-lg px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3 no-print">
        <label className="inline-flex items-start sm:items-center gap-2.5 text-xs font-medium text-slate-800 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={includeCalk}
            onChange={(e) => setIncludeCalk(e.target.checked)}
            className="mt-0.5 sm:mt-0 w-4 h-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
          />
          <span>
            Sertakan Lampiran <strong className="font-semibold text-slate-900">CALK</strong> (Catatan Atas Laporan Keuangan)
          </span>
        </label>

        {includeCalk && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-slate-500 hidden sm:inline">
              Otomatis · Standar {effectiveStandard.replace('_', ' ')} · Halaman terpisah saat cetak/PDF
            </span>
            <button
              type="button"
              onClick={() => setCalkModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-md whitespace-nowrap transition-colors"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Sesuaikan Catatan
            </button>
          </div>
        )}
      </div>

      {/* Period Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-lg px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
            <CalendarRange className="w-4 h-4 text-sky-600" />
            Periode Laporan
          </span>

          <select
            aria-label="Pilih tahun buku laporan keuangan"
            value={fiscalYear}
            onChange={(e) => setFiscalYear(Number(e.target.value))}
            className="px-3 py-1.5 text-xs font-mono font-semibold border border-slate-300 rounded-md bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500"
          >
            {availableFiscalYears.map((yr) => (
              <option key={yr} value={yr}>
                Tahun Buku {yr}
              </option>
            ))}
          </select>

          <div
            role="group"
            aria-label="Pilih jenis periode laporan keuangan"
            className="inline-flex p-1 bg-slate-100 border border-slate-200 rounded-md"
          >
            {(
              [
                { id: 'MONTHLY', label: 'Bulanan' },
                { id: 'QUARTERLY', label: 'Kuartalan' },
                { id: 'ANNUAL', label: 'Tahunan' },
              ] as const
            ).map((opt) => {
              const active = periodType === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setPeriodType(opt.id)}
                  className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    active ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {periodType === 'MONTHLY' && (
            <select
              aria-label="Pilih bulan laporan"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(Number(e.target.value))}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
            >
              {MONTH_FULL_NAMES_ID.map((name, idx) => (
                <option key={name} value={idx + 1}>
                  {name} {fiscalYear}
                </option>
              ))}
            </select>
          )}

          {periodType === 'QUARTERLY' && (
            <select
              aria-label="Pilih kuartal laporan"
              value={selectedQuarter}
              onChange={(e) => setSelectedQuarter(Number(e.target.value) as 1 | 2 | 3 | 4)}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
            >
              <option value={1}>Kuartal 1 (Jan - Mar {fiscalYear})</option>
              <option value={2}>Kuartal 2 (Apr - Jun {fiscalYear})</option>
              <option value={3}>Kuartal 3 (Jul - Sep {fiscalYear})</option>
              <option value={4}>Kuartal 4 (Okt - Des {fiscalYear})</option>
            </select>
          )}
        </div>

        <div className="text-xs text-slate-600 font-mono tabular-nums">
          Rentang: <span className="font-semibold text-slate-900">{resolvedPeriod.startDate}</span> s.d.{' '}
          <span className="font-semibold text-slate-900">{resolvedPeriod.endDate}</span>
        </div>
      </div>

      <PeriodLockPanel />

      <AiFinancialAssistantCard accountingStandardOverride={effectiveStandard} compact />

      {financialRatios && (
        <FinancialRatioCards ratios={financialRatios} periodLabel={resolvedPeriod.label} />
      )}

      {reportTab === 'income' && incomeStatement && (
        <section className="financial-report-print-card bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-6 py-5 border-b border-slate-200">
            <div className="text-xs text-slate-500">
              {activeCompany?.name} · NPWP: {activeCompany?.npwp?.trim() || 'Belum diisi'} · Standar{' '}
              {incomeStatement.standard.replace('_', ' ')}
            </div>
            <h2 className="text-lg font-semibold text-slate-900 mt-0.5">
              Laporan Laba Rugi — {resolvedPeriod.label}
            </h2>
            <div className="text-xs text-slate-500 mt-1">
              Alamat: {activeCompany?.address?.trim() || 'Belum diisi'} · Periode {resolvedPeriod.startDate} s.d.{' '}
              {resolvedPeriod.endDate}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600 text-left">
                  <th className="py-2.5 px-6 font-medium w-28">Kode</th>
                  <th className="py-2.5 px-4 font-medium">Pos Laporan Keuangan</th>
                  <th className="py-2.5 px-4 font-medium">Kategori</th>
                  <th className="py-2.5 px-6 font-medium text-right">Nominal (Rp)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {incomeStatement.lines.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 px-6 text-center text-xs text-slate-500">
                      Belum ada transaksi pendapatan atau beban pada periode {resolvedPeriod.label}.
                    </td>
                  </tr>
                ) : (
                  incomeStatement.lines.map((line) => (
                    <tr key={`${line.reportCode}-${line.lineItem}`}>
                      <td className="py-3 px-6 font-mono text-xs text-slate-600">{line.reportCode}</td>
                      <td className="py-3 px-4 text-slate-800">{line.lineItem}</td>
                      <td className="py-3 px-4 text-xs text-slate-500">{line.category}</td>
                      <td className="py-3 px-6 font-mono tabular-nums text-right text-slate-900">
                        {line.category === 'REVENUE'
                          ? formatIDR(line.amount)
                          : formatIDR(-Math.abs(line.amount))}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot className="bg-slate-50 border-t border-slate-200 text-sm">
                <tr>
                  <td colSpan={3} className="py-3 px-6 font-medium text-slate-700">
                    Laba Kotor (Pendapatan - HPP)
                  </td>
                  <td className="py-3 px-6 font-mono tabular-nums text-right font-semibold text-slate-900">
                    {formatIDR(incomeStatement.grossProfit)}
                  </td>
                </tr>
                <tr className="border-t border-slate-200">
                  <td colSpan={3} className="py-3.5 px-6 font-semibold text-slate-900">
                    Laba Bersih Komersial Sebelum Pajak
                  </td>
                  <td className="py-3.5 px-6 font-mono tabular-nums text-right font-bold text-slate-900">
                    {formatIDR(incomeStatement.netProfitBeforeTax)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      )}

      {reportTab === 'balance' && balanceSheet && (
        <section className="financial-report-print-card bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-6 py-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs text-slate-500">
                {activeCompany?.name} · NPWP: {activeCompany?.npwp?.trim() || 'Belum diisi'} · Per{' '}
                {balanceSheet.asOfDate} · Standar {balanceSheet.standard.replace('_', ' ')}
              </div>
              <h2 className="text-lg font-semibold text-slate-900 mt-0.5">
                Laporan Posisi Keuangan (Neraca) — {resolvedPeriod.label}
              </h2>
              <div className="text-xs text-slate-500 mt-1">
                Alamat: {activeCompany?.address?.trim() || 'Belum diisi'}
              </div>
            </div>
            <span
              className={`text-xs font-semibold inline-flex items-center gap-1.5 ${
                balanceSheet.isBalanced ? 'text-emerald-700' : 'text-red-700'
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
              {balanceSheet.isBalanced
                ? 'Seimbang (Aset = Liabilitas + Ekuitas)'
                : `Selisih ${formatIDR(balanceSheet.difference)}`}
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
            <div className="p-6 space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Aset</h3>
              <div className="divide-y divide-slate-100">
                {balanceSheet.assets.map((row) => (
                  <div key={row.reportCode} className="py-2.5 flex items-center justify-between text-sm gap-4">
                    <span className="text-slate-800">
                      <span className="font-mono text-xs text-slate-500 mr-2">{row.reportCode}</span>
                      {row.lineItem}
                    </span>
                    <span className="font-mono tabular-nums text-slate-900 whitespace-nowrap">
                      {formatIDR(row.amount)}
                    </span>
                  </div>
                ))}
              </div>
              <div className="pt-3 border-t border-slate-300 flex items-center justify-between text-sm font-bold text-slate-900">
                <span>Total Aset</span>
                <span className="font-mono tabular-nums">{formatIDR(balanceSheet.totalAssets)}</span>
              </div>
            </div>

            <div className="p-6 space-y-5">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                  Liabilitas
                </h3>
                <div className="divide-y divide-slate-100">
                  {balanceSheet.liabilities.length === 0 ? (
                    <div className="py-2 text-xs text-slate-400">Tidak ada saldo liabilitas.</div>
                  ) : (
                    balanceSheet.liabilities.map((row) => (
                      <div key={row.reportCode} className="py-2.5 flex items-center justify-between text-sm gap-4">
                        <span className="text-slate-800">
                          <span className="font-mono text-xs text-slate-500 mr-2">{row.reportCode}</span>
                          {row.lineItem}
                        </span>
                        <span className="font-mono tabular-nums text-slate-900 whitespace-nowrap">
                          {formatIDR(row.amount)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
                <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-xs font-semibold text-slate-700">
                  <span>Total Liabilitas</span>
                  <span className="font-mono tabular-nums">{formatIDR(balanceSheet.totalLiabilities)}</span>
                </div>
              </div>

              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                  Ekuitas
                </h3>
                <div className="divide-y divide-slate-100">
                  {balanceSheet.equity.map((row) => (
                    <div key={row.reportCode} className="py-2.5 flex items-center justify-between text-sm gap-4">
                      <span className="text-slate-800">
                        <span className="font-mono text-xs text-slate-500 mr-2">{row.reportCode}</span>
                        {row.lineItem}
                      </span>
                      <span className="font-mono tabular-nums text-slate-900 whitespace-nowrap">
                        {formatIDR(row.amount)}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-xs font-semibold text-slate-700">
                  <span>Total Ekuitas</span>
                  <span className="font-mono tabular-nums">{formatIDR(balanceSheet.totalEquity)}</span>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-300 flex items-center justify-between text-sm font-bold text-slate-900">
                <span>Total Liabilitas &amp; Ekuitas</span>
                <span className="font-mono tabular-nums">
                  {formatIDR(balanceSheet.totalLiabilitiesAndEquity)}
                </span>
              </div>
            </div>
          </div>
        </section>
      )}

      {reportTab === 'cashflow' && cashFlowStatement && (
        <section className="financial-report-print-card bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-6 py-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs text-slate-500">
                {activeCompany?.name} · NPWP: {activeCompany?.npwp?.trim() || 'Belum diisi'} · Standar{' '}
                {cashFlowStatement.standard.replace('_', ' ')} · Metode Langsung
              </div>
              <h2 className="text-lg font-semibold text-slate-900 mt-0.5">
                Laporan Arus Kas &amp; Setara Kas — {resolvedPeriod.label}
              </h2>
              <div className="text-xs text-slate-500 mt-1">
                Alamat: {activeCompany?.address?.trim() || 'Belum diisi'} · Periode {resolvedPeriod.startDate} s.d.{' '}
                {resolvedPeriod.endDate}
              </div>
            </div>
            <span
              className={`text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap ${
                cashFlowStatement.isReconciled ? 'text-emerald-700' : 'text-red-700'
              }`}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {cashFlowStatement.isReconciled
                ? 'Cocok dengan Saldo Kas & Bank Neraca (1101 + 1102)'
                : `Selisih Neraca ${formatIDR(cashFlowStatement.difference)}`}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/70">
            <div className="px-6 py-4">
              <div className="text-xs text-slate-500">Arus Kas Operasi</div>
              <div
                className={`mt-1 text-base font-bold font-mono tabular-nums ${
                  cashFlowStatement.netOperatingCash >= 0 ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {formatIDR(cashFlowStatement.netOperatingCash, true)}
              </div>
            </div>
            <div className="px-6 py-4">
              <div className="text-xs text-slate-500">Arus Kas Investasi</div>
              <div
                className={`mt-1 text-base font-bold font-mono tabular-nums ${
                  cashFlowStatement.netInvestingCash >= 0 ? 'text-slate-900' : 'text-red-700'
                }`}
              >
                {formatIDR(cashFlowStatement.netInvestingCash, true)}
              </div>
            </div>
            <div className="px-6 py-4">
              <div className="text-xs text-slate-500">Arus Kas Pendanaan</div>
              <div
                className={`mt-1 text-base font-bold font-mono tabular-nums ${
                  cashFlowStatement.netFinancingCash >= 0 ? 'text-slate-900' : 'text-red-700'
                }`}
              >
                {formatIDR(cashFlowStatement.netFinancingCash, true)}
              </div>
            </div>
            <div className="px-6 py-4">
              <div className="text-xs text-slate-500">Kenaikan / Penurunan Bersih Kas</div>
              <div
                className={`mt-1 text-base font-bold font-mono tabular-nums ${
                  cashFlowStatement.netCashChange >= 0 ? 'text-sky-700' : 'text-red-700'
                }`}
              >
                {formatIDR(cashFlowStatement.netCashChange, true)}
              </div>
            </div>
          </div>

          <div className="divide-y divide-slate-200">
            <CashFlowActivitySection
              title="I. Arus Kas dari Aktivitas Operasi"
              lines={cashFlowStatement.operatingLines}
              netLabel="Arus Kas Bersih dari Aktivitas Operasi"
              netAmount={cashFlowStatement.netOperatingCash}
              emptyText={`Tidak ada mutasi kas aktivitas operasi pada periode ${resolvedPeriod.label}.`}
            />

            <CashFlowActivitySection
              title="II. Arus Kas dari Aktivitas Investasi"
              lines={cashFlowStatement.investingLines}
              netLabel="Arus Kas Bersih dari Aktivitas Investasi"
              netAmount={cashFlowStatement.netInvestingCash}
              emptyText={`Tidak ada mutasi kas aktivitas investasi pada periode ${resolvedPeriod.label}.`}
            />

            <CashFlowActivitySection
              title="III. Arus Kas dari Aktivitas Pendanaan"
              lines={cashFlowStatement.financingLines}
              netLabel="Arus Kas Bersih dari Aktivitas Pendanaan"
              netAmount={cashFlowStatement.netFinancingCash}
              emptyText={`Tidak ada mutasi kas aktivitas pendanaan pada periode ${resolvedPeriod.label}.`}
            />

            <div className="p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  IV. Rekonsiliasi &amp; Rincian Kas dan Setara Kas
                </h3>
                <span className="text-xs text-slate-500">
                  Transfer internal antar Kas (1101) &amp; Bank (1102) otomatis dinetralkan pada arus bersih
                </span>
              </div>

              <div className="divide-y divide-slate-100 border border-slate-200 rounded-md overflow-hidden">
                <div className="px-4 py-3 flex items-center justify-between text-sm bg-white gap-4">
                  <span className="text-slate-700">Kenaikan (Penurunan) Bersih Kas dan Setara Kas</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                    {formatIDR(cashFlowStatement.netCashChange, true)}
                  </span>
                </div>
                <div className="px-4 py-3 flex items-center justify-between text-sm bg-white gap-4">
                  <span className="text-slate-700">Saldo Kas dan Setara Kas Awal Periode</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                    {formatIDR(cashFlowStatement.openingCashAndEquivalents)}
                  </span>
                </div>
                <div className="px-4 py-3.5 flex items-center justify-between text-sm bg-slate-50 font-bold text-slate-900 gap-4">
                  <span>Saldo Kas dan Setara Kas Akhir Periode</span>
                  <span className="font-mono tabular-nums whitespace-nowrap">
                    {formatIDR(cashFlowStatement.endingCashAndEquivalents)}
                  </span>
                </div>
                <div className="px-4 py-3 flex items-center justify-between text-xs bg-white text-slate-600 gap-4">
                  <span>Saldo Kas &amp; Bank di Laporan Posisi Keuangan (1101 + 1102 per {cashFlowStatement.endDate})</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-800 whitespace-nowrap">
                    {formatIDR(cashFlowStatement.balanceSheetCashAndEquivalents)}
                  </span>
                </div>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-md">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                      <th className="py-2.5 px-4 font-medium w-24">Kode</th>
                      <th className="py-2.5 px-4 font-medium">Komponen Kas &amp; Setara Kas</th>
                      <th className="py-2.5 px-4 font-medium text-right">Saldo Awal</th>
                      <th className="py-2.5 px-4 font-medium text-right">Mutasi Periode</th>
                      <th className="py-2.5 px-4 font-medium text-right">Saldo Akhir</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {cashFlowStatement.cashEquivalentsBreakdown.map((item) => (
                      <tr key={item.code}>
                        <td className="py-2.5 px-4 font-mono text-slate-600">{item.code}</td>
                        <td className="py-2.5 px-4 text-slate-800 font-medium">{item.name}</td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-700">
                          {formatIDR(item.openingBalance)}
                        </td>
                        <td
                          className={`py-2.5 px-4 font-mono tabular-nums text-right font-medium ${
                            item.netChange >= 0 ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {formatIDR(item.netChange, true)}
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-right font-semibold text-slate-900">
                          {formatIDR(item.endingBalance)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-50 border-t border-slate-200 font-semibold text-slate-900">
                    <tr>
                      <td colSpan={2} className="py-2.5 px-4">
                        Total Kas &amp; Setara Kas
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right">
                        {formatIDR(cashFlowStatement.openingCashAndEquivalents)}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right">
                        {formatIDR(cashFlowStatement.netCashChange, true)}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right">
                        {formatIDR(cashFlowStatement.endingCashAndEquivalents)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </div>
        </section>
      )}

      {includeCalk && calkData && <CalkReportSection data={calkData} />}

      {calkData && (
        <CalkEditModal
          open={calkModalOpen}
          initialValues={initialCalkFields}
          defaultSignName={effectiveOwners[0]?.ownerName || activeCompany?.name || ''}
          defaultSignRole={effectiveOwners[0]?.role || 'Direktur / Pemilik Usaha'}
          canPersistToProfile={isCompanyOwner}
          onClose={() => setCalkModalOpen(false)}
          onSave={handleSaveCalkNotes}
        />
      )}
    </div>
  );
};

interface CashFlowActivitySectionProps {
  title: string;
  lines: CashFlowStatementLine[];
  netLabel: string;
  netAmount: number;
  emptyText: string;
}

const CashFlowActivitySection: React.FC<CashFlowActivitySectionProps> = ({
  title,
  lines,
  netLabel,
  netAmount,
  emptyText,
}) => (
  <div className="p-6 space-y-3">
    <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
    <div className="overflow-x-auto border border-slate-200 rounded-md">
      <table className="w-full text-sm">
        <thead>
          <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600 text-left">
            <th className="py-2 px-4 font-medium w-28">Kode</th>
            <th className="py-2 px-4 font-medium">Pos Arus Kas</th>
            <th className="py-2 px-4 font-medium w-32">Arah Arus</th>
            <th className="py-2 px-4 font-medium text-right w-48">Nominal (Rp)</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {lines.length === 0 ? (
            <tr>
              <td colSpan={4} className="py-4 px-4 text-xs text-slate-500 text-center">
                {emptyText}
              </td>
            </tr>
          ) : (
            lines.map((line) => (
              <tr key={`${line.reportCode}-${line.direction}-${line.lineItem}`}>
                <td className="py-2.5 px-4 font-mono text-xs text-slate-600">{line.reportCode}</td>
                <td className="py-2.5 px-4 text-slate-800">{line.lineItem}</td>
                <td
                  className={`py-2.5 px-4 text-xs font-medium whitespace-nowrap ${
                    line.direction === 'INFLOW' ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {line.direction === 'INFLOW' ? 'Kas Masuk' : 'Kas Keluar'}
                </td>
                <td
                  className={`py-2.5 px-4 font-mono tabular-nums text-right whitespace-nowrap ${
                    line.direction === 'INFLOW' ? 'text-slate-900' : 'text-red-700'
                  }`}
                >
                  {line.direction === 'INFLOW'
                    ? formatIDR(line.amount)
                    : formatIDR(-Math.abs(line.amount))}
                </td>
              </tr>
            ))
          )}
        </tbody>
        <tfoot className="bg-slate-50 border-t border-slate-200 text-sm font-semibold text-slate-900">
          <tr>
            <td colSpan={3} className="py-2.5 px-4">
              {netLabel}
            </td>
            <td
              className={`py-2.5 px-4 font-mono tabular-nums text-right whitespace-nowrap ${
                netAmount >= 0 ? 'text-slate-900' : 'text-red-700'
              }`}
            >
              {formatIDR(netAmount, true)}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  </div>
);
