import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  PlusCircle,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useErp } from '../../context/ErpContext';
import { formatIDR } from '../../shared/erp-engine';
import {
  BANK_RECON_STORAGE_PREFIX,
  BANK_STATEMENT_CSV_TEMPLATE,
  type BankCsvColumnMapping,
  type BankMatchStatus,
  type BankReconciliationRowResult,
  type CsvAmountMode,
  extractBankMutations,
  parseBankCsvTable,
  reconcileBankMutations,
} from '../../shared/bank-reconciliation';
import { PeriodLockBanner } from '../PeriodLockBanner';

interface StoredBankReconSession {
  fileName: string;
  csvText: string;
  mapping?: BankCsvColumnMapping;
  reconciledKeys: string[];
}

type QuickRecordMode = 'EXPENSE' | 'OTHER_INCOME' | 'RECEIVABLE' | 'PAYABLE';

export const BankReconciliationView: React.FC = () => {
  const {
    mode,
    activeCompany,
    accounts,
    journals,
    payablesReport,
    receivablesReport,
    fiscalYear,
    hasMoreJournals,
    loadingMoreJournals,
    ensureAllJournalsLoaded,
    submitExpense,
    submitSubLedgerSettlement,
    findLockedPeriod,
    can,
    guardProAction,
    notify,
  } = useErp();

  const canView = can('bank_reconciliation', 'view');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const storageKey = activeCompany?.id
    ? `${BANK_RECON_STORAGE_PREFIX}${activeCompany.id}`
    : null;

  const [fileName, setFileName] = useState<string>('');
  const [csvText, setCsvText] = useState<string>('');
  const [customMapping, setCustomMapping] = useState<BankCsvColumnMapping | null>(null);
  const [reconciledKeys, setReconciledKeys] = useState<string[]>([]);
  const [parseError, setParseError] = useState<string | null>(null);
  const [showMapper, setShowMapper] = useState<boolean>(false);
  const [dragActive, setDragActive] = useState<boolean>(false);

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | BankMatchStatus | 'RECONCILED'>('ALL');

  // Quick Record Modal state
  const [recordTarget, setRecordTarget] = useState<BankReconciliationRowResult | null>(null);
  const [recordMode, setRecordMode] = useState<QuickRecordMode>('EXPENSE');
  const [txDate, setTxDate] = useState<string>('');
  const [txRefNo, setTxRefNo] = useState<string>('');
  const [txAmount, setTxAmount] = useState<number>(0);
  const [txDesc, setTxDesc] = useState<string>('');
  const [txAccountCode, setTxAccountCode] = useState<string>('6104');
  const [txSubLedgerId, setTxSubLedgerId] = useState<string>('');
  const [submittingRecord, setSubmittingRecord] = useState<boolean>(false);

  // Restore client-side session per company from localStorage
  useEffect(() => {
    if (!storageKey || typeof window === 'undefined') {
      setFileName('');
      setCsvText('');
      setCustomMapping(null);
      setReconciledKeys([]);
      setParseError(null);
      return;
    }
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as StoredBankReconSession;
        setFileName(parsed.fileName ?? '');
        setCsvText(parsed.csvText ?? '');
        setCustomMapping(parsed.mapping ?? null);
        setReconciledKeys(Array.isArray(parsed.reconciledKeys) ? parsed.reconciledKeys : []);
        setParseError(null);
        return;
      }
    } catch {
      // ignore corrupt storage
    }
    setFileName('');
    setCsvText('');
    setCustomMapping(null);
    setReconciledKeys([]);
    setParseError(null);
  }, [storageKey]);

  const persistSession = (next: StoredBankReconSession) => {
    if (!storageKey || typeof window === 'undefined') return;
    try {
      if (!next.csvText) {
        window.localStorage.removeItem(storageKey);
      } else {
        window.localStorage.setItem(storageKey, JSON.stringify(next));
      }
    } catch {
      // ignore quota exceeded
    }
  };

  const parsedTable = useMemo(() => {
    if (!csvText.trim()) return null;
    try {
      return parseBankCsvTable(csvText);
    } catch {
      return null;
    }
  }, [csvText]);

  const activeMapping = useMemo(() => {
    if (!parsedTable) return null;
    return customMapping ?? parsedTable.detectedMapping;
  }, [parsedTable, customMapping]);

  const parsedMutations = useMemo(() => {
    if (!parsedTable || !activeMapping) return [];
    return extractBankMutations(parsedTable, activeMapping, fiscalYear);
  }, [parsedTable, activeMapping, fiscalYear]);

  const openPayables = useMemo(
    () => payablesReport.items.filter((i) => i.status !== 'PAID'),
    [payablesReport.items],
  );
  const openReceivables = useMemo(
    () => receivablesReport.items.filter((i) => i.status !== 'PAID'),
    [receivablesReport.items],
  );

  const reconciliation = useMemo(
    () =>
      reconcileBankMutations({
        mutations: parsedMutations,
        journals,
        openPayables,
        openReceivables,
        reconciledKeys,
        dateToleranceDays: 3,
      }),
    [parsedMutations, journals, openPayables, openReceivables, reconciledKeys],
  );

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return reconciliation.rows.filter((r) => {
      if (statusFilter === 'RECONCILED' && !r.reconciled) return false;
      if (
        statusFilter !== 'ALL' &&
        statusFilter !== 'RECONCILED' &&
        r.status !== statusFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        r.mutation.description.toLowerCase().includes(q) ||
        r.mutation.date.includes(q) ||
        String(r.mutation.amount).includes(q) ||
        (r.matchedJournal?.referenceNo ?? '').toLowerCase().includes(q) ||
        (r.subLedgerCandidate?.referenceNo ?? '').toLowerCase().includes(q) ||
        (r.subLedgerCandidate?.counterpartyName ?? '').toLowerCase().includes(q)
      );
    });
  }, [reconciliation.rows, statusFilter, searchQuery]);

  const expenseAccounts = useMemo(
    () => accounts.filter((a) => a.category === 'EXPENSE'),
    [accounts],
  );
  const otherIncomeAccounts = useMemo(
    () =>
      accounts.filter(
        (a) => a.category === 'REVENUE' && (a.code === '4201' || a.code === '4202' || a.code === '4101'),
      ),
    [accounts],
  );

  if (!canView) {
    return (
      <section className="bg-white border border-slate-200 rounded-lg p-8 text-center max-w-xl mx-auto">
        <ShieldAlert className="w-10 h-10 text-amber-600 mx-auto mb-3" />
        <h2 className="text-base font-semibold text-slate-900">Akses Terbatas</h2>
        <p className="text-xs text-slate-600 mt-1 leading-relaxed">
          Modul Rekonsiliasi Mutasi Bank (CSV) hanya dapat diakses oleh peran Owner dan Akuntan.
        </p>
      </section>
    );
  }

  const handleLoadCsvContent = (name: string, text: string) => {
    try {
      const table = parseBankCsvTable(text);
      const mutations = extractBankMutations(table, table.detectedMapping, fiscalYear);
      setFileName(name);
      setCsvText(text);
      setCustomMapping(table.detectedMapping);
      setReconciledKeys([]);
      setParseError(null);
      setShowMapper(mutations.length === 0);
      persistSession({
        fileName: name,
        csvText: text,
        mapping: table.detectedMapping,
        reconciledKeys: [],
      });
      if (mutations.length === 0) {
        notify(
          'info',
          'File CSV terbaca, tetapi belum ada baris mutasi yang cocok. Silakan sesuaikan pemetaan kolom.',
        );
      } else {
        notify('success', `${mutations.length} baris mutasi bank berhasil diparsing dari "${name}".`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal membaca file CSV.';
      setParseError(msg);
      notify('error', msg);
    }
  };

  const handleFileChange = async (file: File | undefined | null) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv') && file.type && !file.type.includes('csv') && !file.type.includes('text')) {
      notify('error', 'Harap pilih file rekening koran berformat .csv.');
      return;
    }
    const text = await file.text();
    handleLoadCsvContent(file.name, text);
  };

  const handleDownloadTemplate = () => {
    const blob = new Blob([BANK_STATEMENT_CSV_TEMPLATE], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'template-rekonsiliasi-bank-ventureledger.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    notify('success', 'Contoh template CSV rekening koran berhasil diunduh.');
  };

  const handleClearCsv = () => {
    setFileName('');
    setCsvText('');
    setCustomMapping(null);
    setReconciledKeys([]);
    setParseError(null);
    setShowMapper(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
    persistSession({ fileName: '', csvText: '', reconciledKeys: [] });
  };

  const updateMapping = (patch: Partial<BankCsvColumnMapping>) => {
    if (!activeMapping) return;
    const next = { ...activeMapping, ...patch };
    setCustomMapping(next);
    persistSession({
      fileName,
      csvText,
      mapping: next,
      reconciledKeys,
    });
  };

  const toggleRowReconciled = (rowKey: string, forceValue?: boolean) => {
    const nextKeys = (() => {
      const exists = reconciledKeys.includes(rowKey);
      const target = forceValue ?? !exists;
      if (target && !exists) return [...reconciledKeys, rowKey];
      if (!target && exists) return reconciledKeys.filter((k) => k !== rowKey);
      return reconciledKeys;
    })();
    setReconciledKeys(nextKeys);
    persistSession({
      fileName,
      csvText,
      mapping: activeMapping ?? undefined,
      reconciledKeys: nextKeys,
    });
  };

  const handleMarkAllMatched = () => {
    const matchedKeys = reconciliation.rows
      .filter((r) => r.status === 'MATCHED')
      .map((r) => r.mutation.rowKey);
    const merged = Array.from(new Set([...reconciledKeys, ...matchedKeys]));
    setReconciledKeys(merged);
    persistSession({
      fileName,
      csvText,
      mapping: activeMapping ?? undefined,
      reconciledKeys: merged,
    });
    notify('success', `${matchedKeys.length} mutasi berstatus Cocok ditandai sebagai Terekonsiliasi.`);
  };

  const openQuickRecordModal = (row: BankReconciliationRowResult) => {
    const { mutation, subLedgerCandidate } = row;
    let initialMode: QuickRecordMode = mutation.direction === 'IN' ? 'OTHER_INCOME' : 'EXPENSE';
    let initialSubId = '';

    if (subLedgerCandidate) {
      initialMode = subLedgerCandidate.type === 'RECEIVABLE' ? 'RECEIVABLE' : 'PAYABLE';
      initialSubId = subLedgerCandidate.journalId;
    } else if (mutation.direction === 'IN' && openReceivables.length > 0 && /inv|piutang|pelanggan/i.test(mutation.description)) {
      initialMode = 'RECEIVABLE';
      initialSubId = openReceivables[0].journalId;
    }

    const stamp = Date.now().toString().slice(-3);
    const defaultExpCode =
      expenseAccounts.find((a) => a.code === '6104')?.code ??
      expenseAccounts[0]?.code ??
      '6103';
    const defaultIncCode =
      otherIncomeAccounts.find((a) => a.code === '4201')?.code ??
      otherIncomeAccounts[0]?.code ??
      '4201';

    setRecordTarget(row);
    setRecordMode(initialMode);
    setTxDate(mutation.date);
    setTxRefNo(`BNK-${mutation.date.replace(/-/g, '')}-${stamp}`);
    setTxAmount(mutation.amount);
    setTxDesc(mutation.description);
    setTxAccountCode(initialMode === 'OTHER_INCOME' ? defaultIncCode : defaultExpCode);
    setTxSubLedgerId(initialSubId || (initialMode === 'RECEIVABLE' ? openReceivables[0]?.journalId ?? '' : openPayables[0]?.journalId ?? ''));
  };

  const handleModeSwitch = (nextMode: QuickRecordMode) => {
    setRecordMode(nextMode);
    if (nextMode === 'EXPENSE') {
      setTxAccountCode(
        expenseAccounts.find((a) => a.code === '6104')?.code ?? expenseAccounts[0]?.code ?? '6103',
      );
    } else if (nextMode === 'OTHER_INCOME') {
      setTxAccountCode(
        otherIncomeAccounts.find((a) => a.code === '4201')?.code ?? otherIncomeAccounts[0]?.code ?? '4201',
      );
    } else if (nextMode === 'RECEIVABLE' && !openReceivables.some((r) => r.journalId === txSubLedgerId)) {
      setTxSubLedgerId(openReceivables[0]?.journalId ?? '');
    } else if (nextMode === 'PAYABLE' && !openPayables.some((p) => p.journalId === txSubLedgerId)) {
      setTxSubLedgerId(openPayables[0]?.journalId ?? '');
    }
  };

  const handleSubmitQuickRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recordTarget) return;
    if (!guardProAction('Catat Transaksi dari Rekonsiliasi Bank')) return;

    setSubmittingRecord(true);
    try {
      if (recordMode === 'EXPENSE' || recordMode === 'OTHER_INCOME') {
        await submitExpense({
          entryDate: txDate,
          referenceNo: txRefNo.trim() || `BNK-${txDate.replace(/-/g, '')}`,
          accountCode: txAccountCode,
          amount: txAmount,
          paymentMethod: 'BANK',
          description: txDesc.trim() || 'Mutasi Rekening Koran Bank (1102)',
        });
      } else {
        const pool = recordMode === 'RECEIVABLE' ? openReceivables : openPayables;
        const target = pool.find((p) => p.journalId === txSubLedgerId);
        if (!target) {
          throw new Error(
            recordMode === 'RECEIVABLE'
              ? 'Pilih faktur Piutang Usaha (1201) yang akan dilunasi.'
              : 'Pilih tagihan Utang Usaha (2101) yang akan dibayar.',
          );
        }
        await submitSubLedgerSettlement({
          type: recordMode,
          targetJournalId: target.journalId,
          targetReferenceNo: target.referenceNo,
          counterpartyName: target.counterpartyName,
          entryDate: txDate,
          referenceNo: txRefNo.trim() || `BNK-${txDate.replace(/-/g, '')}`,
          amount: txAmount,
          paymentMethod: 'BANK',
          description: txDesc.trim() || `Rekonsiliasi bank ${target.referenceNo}`,
        });
      }

      toggleRowReconciled(recordTarget.mutation.rowKey, true);
      setRecordTarget(null);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal menyimpan transaksi.');
    } finally {
      setSubmittingRecord(false);
    }
  };

  const { summary } = reconciliation;
  const unreconciledMatchedCount = reconciliation.rows.filter(
    (r) => r.status === 'MATCHED' && !r.reconciled,
  ).length;

  return (
    <div className="space-y-6">
      {/* Upload & Client-Side CSV Zone */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="p-2 bg-sky-50 border border-sky-200 rounded-md text-sky-700 shrink-0">
              <ArrowLeftRight className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-semibold text-slate-900">
                Rekonsiliasi Mutasi Bank (Upload CSV)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                Unggah CSV rekening koran BCA, Mandiri, BRI, BNI, atau BSI. Parsing berjalan aman
                di browser untuk dicocokkan ke Kas/Bank (<span className="font-mono">1102</span>) &amp;
                Buku Utang/Piutang (±3 hari).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Unduh Contoh Template CSV
            </button>
            {csvText && (
              <button
                type="button"
                onClick={handleClearCsv}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-md transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Bersihkan
              </button>
            )}
          </div>
        </div>

        <div className="p-5 space-y-4">
          {mode === 'auth' && hasMoreJournals && (
            <div className="px-4 py-2.5 bg-sky-50 border border-sky-200 rounded-md flex flex-wrap items-center justify-between gap-2 text-xs text-sky-900">
              <span>
                Sebagian arsip jurnal lama belum dimuat. Muat seluruh jurnal agar pencocokan bank
                1102 memeriksa riwayat lengkap.
              </span>
              <button
                type="button"
                disabled={loadingMoreJournals}
                onClick={() => void ensureAllJournalsLoaded()}
                className="px-3 py-1 font-semibold bg-white border border-sky-300 text-sky-800 hover:bg-sky-100 rounded-md disabled:opacity-50 whitespace-nowrap"
              >
                {loadingMoreJournals ? 'Memuat...' : 'Muat Semua Jurnal'}
              </button>
            </div>
          )}

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              void handleFileChange(e.dataTransfer.files?.[0]);
            }}
            className={`border-2 border-dashed rounded-lg p-6 text-center transition-colors ${
              dragActive
                ? 'border-sky-500 bg-sky-50/70'
                : 'border-slate-300 bg-slate-50/60 hover:border-slate-400'
            }`}
          >
            <input
              ref={fileInputRef}
              id="bank-csv-file-input"
              type="file"
              accept=".csv,text/csv"
              aria-label="Upload file CSV rekening koran bank"
              onChange={(e) => void handleFileChange(e.target.files?.[0])}
              className="sr-only"
            />
            <FileSpreadsheet className="w-8 h-8 text-sky-600 mx-auto mb-2" />
            <div className="text-sm font-semibold text-slate-900">
              {fileName ? `File aktif: ${fileName}` : 'Tarik & lepas file CSV rekening koran ke sini'}
            </div>
            <p className="text-xs text-slate-500 mt-1">
              {fileName
                ? `${parsedMutations.length} mutasi terbaca · Anda dapat mengganti file atau menyesuaikan pemetaan kolom di bawah.`
                : 'Mendukung pemisah koma (,) maupun titik koma (;), format tanggal Indonesia, dan kolom Debit/Kredit atau CR/DB.'}
            </p>
            <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2.5">
              <label
                htmlFor="bank-csv-file-input"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md cursor-pointer transition-colors"
              >
                <Upload className="w-3.5 h-3.5" />
                {fileName ? 'Ganti File CSV' : 'Pilih File CSV Rekening Koran'}
              </label>

              {parsedTable && (
                <button
                  type="button"
                  onClick={() => setShowMapper((v) => !v)}
                  aria-expanded={showMapper}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  {showMapper ? 'Tutup Pemetaan Kolom' : 'Pemetaan Kolom CSV'}
                </button>
              )}
            </div>
          </div>

          {parseError && (
            <div className="px-4 py-3 text-xs text-red-800 bg-red-50 border border-red-200 rounded-md">
              {parseError}
            </div>
          )}

          {/* Quick Column Mapper */}
          {showMapper && parsedTable && activeMapping && (
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-900">
                  Pemetaan Kolom CSV (BCA / Mandiri / BRI / BNI / BSI)
                </h3>
                <span className="text-[11px] text-slate-500">
                  Baris header terdeteksi: Baris #{activeMapping.headerRowIndex + 1} · Pemisah:{' '}
                  <span className="font-mono font-semibold">
                    {activeMapping.delimiter === '\t' ? 'TAB' : activeMapping.delimiter}
                  </span>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
                <div>
                  <label htmlFor="map-date" className="block font-medium text-slate-700 mb-1">
                    Kolom Tanggal
                  </label>
                  <select
                    id="map-date"
                    value={activeMapping.dateCol}
                    onChange={(e) => updateMapping({ dateCol: Number(e.target.value) })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md bg-white"
                  >
                    {parsedTable.headers.map((h, i) => (
                      <option key={i} value={i}>
                        {i + 1}. {h}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="map-desc" className="block font-medium text-slate-700 mb-1">
                    Kolom Keterangan
                  </label>
                  <select
                    id="map-desc"
                    value={activeMapping.descriptionCol}
                    onChange={(e) => updateMapping({ descriptionCol: Number(e.target.value) })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md bg-white"
                  >
                    {parsedTable.headers.map((h, i) => (
                      <option key={i} value={i}>
                        {i + 1}. {h}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="map-mode" className="block font-medium text-slate-700 mb-1">
                    Format Kolom Nominal
                  </label>
                  <select
                    id="map-mode"
                    value={activeMapping.amountMode}
                    onChange={(e) => updateMapping({ amountMode: e.target.value as CsvAmountMode })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md bg-white"
                  >
                    <option value="SEPARATE_DEBIT_CREDIT">Debit &amp; Kredit Terpisah</option>
                    <option value="AMOUNT_WITH_TYPE">Jumlah + Kolom Tipe (CR/DB)</option>
                    <option value="SIGNED_AMOUNT">1 Kolom Nominal (+/-)</option>
                  </select>
                </div>

                {activeMapping.amountMode === 'SEPARATE_DEBIT_CREDIT' ? (
                  <>
                    <div>
                      <label htmlFor="map-debit" className="block font-medium text-slate-700 mb-1">
                        Kolom Debit (Keluar)
                      </label>
                      <select
                        id="map-debit"
                        value={activeMapping.debitCol}
                        onChange={(e) => updateMapping({ debitCol: Number(e.target.value) })}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md bg-white"
                      >
                        {parsedTable.headers.map((h, i) => (
                          <option key={i} value={i}>
                            {i + 1}. {h}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="map-credit" className="block font-medium text-slate-700 mb-1">
                        Kolom Kredit (Masuk)
                      </label>
                      <select
                        id="map-credit"
                        value={activeMapping.creditCol}
                        onChange={(e) => updateMapping({ creditCol: Number(e.target.value) })}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md bg-white"
                      >
                        {parsedTable.headers.map((h, i) => (
                          <option key={i} value={i}>
                            {i + 1}. {h}
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <label htmlFor="map-amt" className="block font-medium text-slate-700 mb-1">
                        Kolom Nominal / Jumlah
                      </label>
                      <select
                        id="map-amt"
                        value={activeMapping.amountCol}
                        onChange={(e) => updateMapping({ amountCol: Number(e.target.value) })}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md bg-white"
                      >
                        {parsedTable.headers.map((h, i) => (
                          <option key={i} value={i}>
                            {i + 1}. {h}
                          </option>
                        ))}
                      </select>
                    </div>
                    {activeMapping.amountMode === 'AMOUNT_WITH_TYPE' && (
                      <div>
                        <label htmlFor="map-type" className="block font-medium text-slate-700 mb-1">
                          Kolom Tipe (CR / DB)
                        </label>
                        <select
                          id="map-type"
                          value={activeMapping.typeCol}
                          onChange={(e) => updateMapping({ typeCol: Number(e.target.value) })}
                          className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md bg-white"
                        >
                          <option value={-1}>Deteksi otomatis</option>
                          {parsedTable.headers.map((h, i) => (
                            <option key={i} value={i}>
                              {i + 1}. {h}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Summary & Results when CSV rows exist */}
      {parsedMutations.length > 0 && (
        <>
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs font-medium text-slate-500">Total Mutasi Bank</div>
              <div className="mt-1.5 text-lg font-bold font-mono tabular-nums text-slate-900">
                {summary.totalMutations} baris
              </div>
              <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                Masuk {formatIDR(summary.totalInflow)} · Keluar {formatIDR(summary.totalOutflow)}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs font-medium text-slate-500">Total Cocok &amp; Rekonsiliasi</div>
              <div className="mt-1.5 text-lg font-bold font-mono tabular-nums text-emerald-700">
                {summary.matchedCount} cocok
              </div>
              <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                {summary.reconciledCount} ditandai rekonsiliasi · {formatIDR(summary.matchedAmount)}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs font-medium text-slate-500">Total Belum Tercatat</div>
              <div className="mt-1.5 text-lg font-bold font-mono tabular-nums text-sky-700">
                {formatIDR(summary.unrecordedAmount)}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                {summary.unrecordedCount} belum tercatat · {summary.checkCount} perlu cek
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs font-medium text-slate-500">Selisih Bank vs Buku (1102)</div>
              <div
                className={`mt-1.5 text-lg font-bold font-mono tabular-nums ${
                  summary.differenceAmount === 0 ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {formatIDR(summary.differenceAmount, true)}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                CSV Bersih {formatIDR(summary.netBankStatement, true)} vs Buku{' '}
                {formatIDR(summary.bookBankNetInPeriod, true)}
              </div>
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-full sm:w-64">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    aria-label="Cari mutasi bank"
                    placeholder="Cari keterangan, no. bukti, nominal..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                  />
                </div>

                <select
                  aria-label="Filter status rekonsiliasi"
                  value={statusFilter}
                  onChange={(e) =>
                    setStatusFilter(e.target.value as 'ALL' | BankMatchStatus | 'RECONCILED')
                  }
                  className="px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                >
                  <option value="ALL">Semua Status ({reconciliation.rows.length})</option>
                  <option value="MATCHED">Cocok ({summary.matchedCount})</option>
                  <option value="CHECK">Perlu Cek ({summary.checkCount})</option>
                  <option value="UNRECORDED">Belum Tercatat ({summary.unrecordedCount})</option>
                  <option value="RECONCILED">Terekonsiliasi ({summary.reconciledCount})</option>
                </select>
              </div>

              {unreconciledMatchedCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllMatched}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md transition-colors whitespace-nowrap self-start lg:self-auto"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Tandai Semua Cocok ({unreconciledMatchedCount})
                </button>
              )}
            </div>

            {filteredRows.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Tidak ada mutasi bank yang cocok dengan pencarian atau filter Anda.
              </div>
            ) : (
              <>
                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                        <th className="py-2.5 px-5 font-medium w-28">Tanggal</th>
                        <th className="py-2.5 px-4 font-medium">Keterangan Mutasi &amp; Kecocokan</th>
                        <th className="py-2.5 px-4 font-medium text-right w-40">Nominal (Rp)</th>
                        <th className="py-2.5 px-4 font-medium w-36">Status</th>
                        <th className="py-2.5 px-5 font-medium text-right w-64">Aksi Cepat</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredRows.map((row) => {
                        const { mutation, status, reconciled } = row;
                        return (
                          <tr key={mutation.rowKey} className="hover:bg-slate-50 align-top">
                            <td className="py-3 px-5 font-mono text-slate-700 whitespace-nowrap">
                              {mutation.date}
                            </td>
                            <td className="py-3 px-4">
                              <div className="font-semibold text-slate-900">
                                {mutation.description}
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                                {row.reason}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                              <div
                                className={`inline-flex items-center gap-1 font-semibold ${
                                  mutation.direction === 'IN' ? 'text-emerald-700' : 'text-red-700'
                                }`}
                              >
                                {mutation.direction === 'IN' ? (
                                  <ArrowDownLeft className="w-3.5 h-3.5 shrink-0" />
                                ) : (
                                  <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                                )}
                                {mutation.direction === 'IN' ? '+' : '-'}
                                {formatIDR(mutation.amount)}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                {mutation.direction === 'IN' ? 'Kredit / Masuk' : 'Debit / Keluar'}
                              </div>
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap">
                              {reconciled ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-100 text-emerald-900 border border-emerald-300">
                                  <CheckCircle2 className="w-3 h-3" />
                                  Terekonsiliasi
                                </span>
                              ) : status === 'MATCHED' ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                                  <CheckCircle2 className="w-3 h-3" />
                                  Cocok
                                </span>
                              ) : status === 'CHECK' ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                                  <AlertTriangle className="w-3 h-3" />
                                  Perlu Cek
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-sky-50 text-sky-800 border border-sky-200">
                                  Belum Tercatat
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-5 text-right whitespace-nowrap">
                              <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                {status === 'MATCHED' && !reconciled && (
                                  <button
                                    type="button"
                                    onClick={() => toggleRowReconciled(mutation.rowKey, true)}
                                    className="px-2.5 py-1.5 text-[11px] font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md transition-colors"
                                  >
                                    Tandai Rekonsiliasi
                                  </button>
                                )}
                                {status === 'CHECK' && !reconciled && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => openQuickRecordModal(row)}
                                      className="px-2.5 py-1.5 text-[11px] font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md transition-colors"
                                    >
                                      {row.subLedgerCandidate
                                        ? 'Catat Pelunasan'
                                        : 'Catat Biaya / Pendapatan'}
                                    </button>
                                    {row.candidateJournals.length > 0 && (
                                      <button
                                        type="button"
                                        onClick={() => toggleRowReconciled(mutation.rowKey, true)}
                                        className="px-2.5 py-1.5 text-[11px] font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-md"
                                      >
                                        Tandai Rekonsiliasi
                                      </button>
                                    )}
                                  </>
                                )}
                                {status === 'UNRECORDED' && !reconciled && (
                                  <button
                                    type="button"
                                    onClick={() => openQuickRecordModal(row)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md transition-colors"
                                  >
                                    <PlusCircle className="w-3.5 h-3.5" />
                                    Catat sebagai Biaya / Pendapatan / Pelunasan Piutang
                                  </button>
                                )}
                                {reconciled && (
                                  <button
                                    type="button"
                                    onClick={() => toggleRowReconciled(mutation.rowKey, false)}
                                    className="px-2.5 py-1.5 text-[11px] font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-md"
                                  >
                                    Batalkan Tanda
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Compact Cards */}
                <div className="md:hidden divide-y divide-slate-200">
                  {filteredRows.map((row) => {
                    const { mutation, status, reconciled } = row;
                    return (
                      <article key={mutation.rowKey} className="p-4 space-y-2.5 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-mono text-[11px] text-slate-500">
                              {mutation.date} · {mutation.direction === 'IN' ? 'Kredit (Masuk)' : 'Debit (Keluar)'}
                            </div>
                            <h3 className="font-semibold text-slate-900 mt-0.5 leading-snug">
                              {mutation.description}
                            </h3>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold shrink-0 border ${
                              reconciled || status === 'MATCHED'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : status === 'CHECK'
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-sky-50 text-sky-800 border-sky-200'
                            }`}
                          >
                            {reconciled
                              ? 'Terekonsiliasi'
                              : status === 'MATCHED'
                              ? 'Cocok'
                              : status === 'CHECK'
                              ? 'Perlu Cek'
                              : 'Belum Tercatat'}
                          </span>
                        </div>

                        <div
                          className={`font-mono tabular-nums text-sm font-bold ${
                            mutation.direction === 'IN' ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {mutation.direction === 'IN' ? '+' : '-'}
                          {formatIDR(mutation.amount)}
                        </div>

                        <p className="text-[11px] text-slate-600 leading-relaxed">{row.reason}</p>

                        <div className="pt-1 flex flex-wrap gap-2">
                          {status === 'MATCHED' && !reconciled && (
                            <button
                              type="button"
                              onClick={() => toggleRowReconciled(mutation.rowKey, true)}
                              className="w-full py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md"
                            >
                              Tandai Rekonsiliasi
                            </button>
                          )}
                          {(status === 'UNRECORDED' || status === 'CHECK') && !reconciled && (
                            <button
                              type="button"
                              onClick={() => openQuickRecordModal(row)}
                              className="w-full py-2 px-3 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md text-center"
                            >
                              Catat sebagai Biaya / Pendapatan / Pelunasan Piutang
                            </button>
                          )}
                          {reconciled && (
                            <button
                              type="button"
                              onClick={() => toggleRowReconciled(mutation.rowKey, false)}
                              className="w-full py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
                            >
                              Batalkan Tanda
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </>
            )}
          </section>
        </>
      )}

      {/* Quick Transaction Modal for Unrecorded / Open Invoice Bank Mutations */}
      {recordTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="recon-record-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 overflow-y-auto"
        >
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-lg shadow-xl overflow-hidden my-6">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h3 id="recon-record-modal-title" className="text-sm font-semibold text-slate-900">
                  Catat Transaksi Bank (1102)
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Data tanggal, nominal, dan keterangan mutasi CSV terisi otomatis.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRecordTarget(null)}
                aria-label="Tutup form catat transaksi bank"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitQuickRecord} className="p-5 space-y-4">
              <PeriodLockBanner lockedPeriod={findLockedPeriod(txDate)} />

              {/* Transaction Type Segmented Switch */}
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-lg text-xs">
                <button
                  type="button"
                  onClick={() => handleModeSwitch('EXPENSE')}
                  className={`py-2 px-2.5 font-medium rounded-md transition-colors ${
                    recordMode === 'EXPENSE'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Biaya Operasional
                </button>
                <button
                  type="button"
                  onClick={() => handleModeSwitch('OTHER_INCOME')}
                  className={`py-2 px-2.5 font-medium rounded-md transition-colors ${
                    recordMode === 'OTHER_INCOME'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Pendapatan Lain
                </button>
                <button
                  type="button"
                  onClick={() => handleModeSwitch('RECEIVABLE')}
                  className={`py-2 px-2.5 font-medium rounded-md transition-colors ${
                    recordMode === 'RECEIVABLE'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Pelunasan Piutang (1201)
                </button>
                <button
                  type="button"
                  onClick={() => handleModeSwitch('PAYABLE')}
                  className={`py-2 px-2.5 font-medium rounded-md transition-colors ${
                    recordMode === 'PAYABLE'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Pembayaran Utang (2101)
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                <div>
                  <label htmlFor="recon-tx-date" className="block font-medium text-slate-700 mb-1">
                    Tanggal Transaksi
                  </label>
                  <input
                    id="recon-tx-date"
                    type="date"
                    required
                    value={txDate}
                    onChange={(e) => setTxDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  />
                </div>

                <div>
                  <label htmlFor="recon-tx-ref" className="block font-medium text-slate-700 mb-1">
                    No. Bukti Jurnal
                  </label>
                  <input
                    id="recon-tx-ref"
                    type="text"
                    required
                    value={txRefNo}
                    onChange={(e) => setTxRefNo(e.target.value)}
                    className="w-full px-3 py-2 font-mono border border-slate-300 rounded-md"
                  />
                </div>

                <div>
                  <label htmlFor="recon-tx-amount" className="block font-medium text-slate-700 mb-1">
                    Nominal (Rp)
                  </label>
                  <input
                    id="recon-tx-amount"
                    type="number"
                    min={1}
                    required
                    value={txAmount}
                    onChange={(e) => setTxAmount(Number(e.target.value))}
                    className="w-full px-3 py-2 font-mono tabular-nums border border-slate-300 rounded-md"
                  />
                </div>

                <div>
                  <div className="block font-medium text-slate-700 mb-1">Akun Bank</div>
                  <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-md text-slate-700 font-medium">
                    1102 — Transfer Bank
                  </div>
                </div>
              </div>

              {(recordMode === 'EXPENSE' || recordMode === 'OTHER_INCOME') && (
                <div className="text-xs">
                  <label htmlFor="recon-tx-acc" className="block font-medium text-slate-700 mb-1">
                    {recordMode === 'EXPENSE'
                      ? 'Akun Beban Operasional'
                      : 'Akun Pendapatan Non-Operasional'}
                  </label>
                  <select
                    id="recon-tx-acc"
                    value={txAccountCode}
                    onChange={(e) => setTxAccountCode(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md bg-white"
                  >
                    {(recordMode === 'EXPENSE' ? expenseAccounts : otherIncomeAccounts).map((acc) => (
                      <option key={acc.code} value={acc.code}>
                        {acc.code} — {acc.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {(recordMode === 'RECEIVABLE' || recordMode === 'PAYABLE') && (
                <div className="text-xs">
                  <label htmlFor="recon-tx-sub" className="block font-medium text-slate-700 mb-1">
                    {recordMode === 'RECEIVABLE'
                      ? 'Pilih Faktur Piutang Usaha Terbuka (1201)'
                      : 'Pilih Tagihan Utang Usaha Terbuka (2101)'}
                  </label>
                  {(recordMode === 'RECEIVABLE' ? openReceivables : openPayables).length === 0 ? (
                    <div className="px-3 py-2.5 bg-amber-50 border border-amber-200 rounded-md text-amber-900">
                      Tidak ada tagihan{' '}
                      {recordMode === 'RECEIVABLE' ? 'Piutang (1201)' : 'Utang (2101)'} yang
                      masih terbuka. Silakan pilih Biaya atau Pendapatan Lain.
                    </div>
                  ) : (
                    <select
                      id="recon-tx-sub"
                      value={txSubLedgerId}
                      onChange={(e) => setTxSubLedgerId(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-md bg-white"
                    >
                      {(recordMode === 'RECEIVABLE' ? openReceivables : openPayables).map(
                        (item) => (
                          <option key={item.journalId} value={item.journalId}>
                            {item.referenceNo} — {item.counterpartyName} (Sisa:{' '}
                            {formatIDR(item.remainingAmount)})
                          </option>
                        ),
                      )}
                    </select>
                  )}
                </div>
              )}

              <div className="text-xs">
                <label htmlFor="recon-tx-desc" className="block font-medium text-slate-700 mb-1">
                  Keterangan Transaksi
                </label>
                <input
                  id="recon-tx-desc"
                  type="text"
                  required
                  value={txDesc}
                  onChange={(e) => setTxDesc(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setRecordTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={
                    submittingRecord ||
                    Boolean(findLockedPeriod(txDate)) ||
                    ((recordMode === 'RECEIVABLE' && openReceivables.length === 0) ||
                      (recordMode === 'PAYABLE' && openPayables.length === 0))
                  }
                  className="px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-md"
                >
                  {submittingRecord ? 'Menyimpan...' : 'Simpan & Tandai Rekonsiliasi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
