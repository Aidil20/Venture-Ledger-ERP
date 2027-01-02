import React, { useMemo, useState } from 'react';
import {
  Building2,
  CalendarCheck2,
  CheckCircle2,
  Landmark,
  Play,
  Plus,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useErp } from '../../context/ErpContext';
import { formatIDR } from '../../shared/erp-engine';
import type {
  FixedAssetCategory,
  FixedAssetPurchaseSource,
} from '../../shared/erp-types';
import {
  DEPRECIATION_METHOD_LABELS,
  FIXED_ASSET_CATEGORY_LABELS,
  FIXED_ASSET_SOURCE_LABELS,
  computeMonthlyDepreciationPlan,
  computeStraightLineMonthlyDepreciation,
  formatMonthPeriodLabelId,
  formatPeriodKeyFromDate,
  getDepreciationPostingDate,
  validateFixedAssetInput,
} from '../../shared/fixed-assets';
import { PeriodLockBanner } from '../PeriodLockBanner';

export const FixedAssetsView: React.FC = () => {
  const {
    accounts,
    journals,
    fixedAssets,
    fixedAssetSnapshots,
    addFixedAsset,
    runMonthlyDepreciation,
    findLockedPeriod,
    can,
    guardProAction,
    notify,
  } = useErp();

  const canView = can('fixed_assets', 'view');
  const canCreate = can('fixed_assets', 'create');

  const [selectedPeriod, setSelectedPeriod] = useState<string>(() =>
    formatPeriodKeyFromDate(new Date().toISOString().slice(0, 10)),
  );
  const [runningDep, setRunningDep] = useState(false);

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [assetName, setAssetName] = useState('');
  const [category, setCategory] = useState<FixedAssetCategory>('PERALATAN');
  const [acquisitionDate, setAcquisitionDate] = useState<string>(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [acquisitionCost, setAcquisitionCost] = useState<number>(12000000);
  const [residualValue, setResidualValue] = useState<number>(0);
  const [usefulLifeValue, setUsefulLifeValue] = useState<number>(4);
  const [usefulLifeUnit, setUsefulLifeUnit] = useState<'YEARS' | 'MONTHS'>('YEARS');
  const [purchaseSource, setPurchaseSource] = useState<FixedAssetPurchaseSource>('BANK');
  const [counterpartyName, setCounterpartyName] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [postOpeningJournal, setPostOpeningJournal] = useState(false);
  const [savingAsset, setSavingAsset] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | FixedAssetCategory>('ALL');

  const usefulLifeMonths = useMemo(() => {
    const val = Math.max(1, Math.round(Number(usefulLifeValue) || 1));
    return usefulLifeUnit === 'YEARS' ? val * 12 : val;
  }, [usefulLifeValue, usefulLifeUnit]);

  const previewMonthlyDep = useMemo(
    () =>
      computeStraightLineMonthlyDepreciation(
        acquisitionCost,
        residualValue,
        usefulLifeMonths,
      ),
    [acquisitionCost, residualValue, usefulLifeMonths],
  );

  const depreciationPlan = useMemo(
    () =>
      computeMonthlyDepreciationPlan({
        assets: fixedAssets,
        journals,
        periodKey: /^\d{4}-\d{2}$/.test(selectedPeriod)
          ? selectedPeriod
          : formatPeriodKeyFromDate(new Date().toISOString().slice(0, 10)),
        accounts,
      }),
    [fixedAssets, journals, selectedPeriod, accounts],
  );

  const acqLockedPeriod = useMemo(
    () => findLockedPeriod(acquisitionDate),
    [findLockedPeriod, acquisitionDate],
  );

  const depPostingDate = useMemo(
    () => getDepreciationPostingDate(depreciationPlan.periodKey),
    [depreciationPlan.periodKey],
  );
  const depLockedPeriod = useMemo(
    () => findLockedPeriod(depPostingDate),
    [findLockedPeriod, depPostingDate],
  );

  const summaryTotals = useMemo(() => {
    let totalCost = 0;
    let totalAccumulated = 0;
    let totalNetBookValue = 0;
    let totalMonthlyRunRate = 0;
    for (const snap of fixedAssetSnapshots) {
      totalCost += snap.asset.acquisitionCost;
      totalAccumulated += snap.asset.accumulatedDepreciation;
      totalNetBookValue += snap.netBookValue;
      if (!snap.isFullyDepreciated) {
        totalMonthlyRunRate += snap.monthlyDepreciation;
      }
    }
    return {
      totalCost,
      totalAccumulated,
      totalNetBookValue,
      totalMonthlyRunRate,
    };
  }, [fixedAssetSnapshots]);

  const filteredSnapshots = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return fixedAssetSnapshots.filter((snap) => {
      if (categoryFilter !== 'ALL' && snap.asset.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        snap.asset.assetName.toLowerCase().includes(q) ||
        FIXED_ASSET_CATEGORY_LABELS[snap.asset.category].toLowerCase().includes(q) ||
        (snap.asset.counterpartyName ?? '').toLowerCase().includes(q) ||
        (snap.asset.acquisitionReferenceNo ?? '').toLowerCase().includes(q) ||
        (snap.asset.notes ?? '').toLowerCase().includes(q)
      );
    });
  }, [fixedAssetSnapshots, categoryFilter, searchQuery]);

  if (!canView) {
    return (
      <section className="bg-white border border-slate-200 rounded-lg p-8 text-center max-w-xl mx-auto">
        <ShieldAlert className="w-10 h-10 text-amber-600 mx-auto mb-3" />
        <h2 className="text-base font-semibold text-slate-900">Akses Terbatas</h2>
        <p className="text-xs text-slate-600 mt-1 leading-relaxed">
          Modul Manajemen Aset Tetap &amp; Penyusutan Otomatis hanya dapat diakses oleh peran
          Owner dan Akuntan.
        </p>
      </section>
    );
  }

  const resetCreateForm = () => {
    setAssetName('');
    setCategory('PERALATAN');
    setAcquisitionDate(new Date().toISOString().slice(0, 10));
    setAcquisitionCost(12000000);
    setResidualValue(0);
    setUsefulLifeValue(4);
    setUsefulLifeUnit('YEARS');
    setPurchaseSource('BANK');
    setCounterpartyName('');
    setDueDate('');
    setNotes('');
    setPostOpeningJournal(false);
  };

  const handleCreateAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreate) return;
    if (!guardProAction('Catat Aset Tetap')) return;

    const payload = {
      assetName: assetName.trim(),
      category,
      acquisitionDate,
      acquisitionCost,
      residualValue,
      usefulLifeMonths,
      depreciationMethod: 'STRAIGHT_LINE' as const,
      purchaseSource,
      counterpartyName: purchaseSource === 'PAYABLE' ? counterpartyName.trim() : undefined,
      dueDate: purchaseSource === 'PAYABLE' ? dueDate.trim() : undefined,
      notes: notes.trim() || undefined,
      postOpeningJournal: purchaseSource === 'OPENING' ? postOpeningJournal : undefined,
    };

    const validationError = validateFixedAssetInput(payload);
    if (validationError) {
      notify('error', validationError);
      return;
    }

    setSavingAsset(true);
    try {
      await addFixedAsset(payload);
      resetCreateForm();
      setShowCreateForm(false);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal menyimpan aset tetap.');
    } finally {
      setSavingAsset(false);
    }
  };

  const handleRunMonthlyDepreciation = async () => {
    if (!canCreate || depreciationPlan.alreadyPosted || depreciationPlan.eligibleItems.length === 0) {
      return;
    }
    if (!guardProAction('Posting Penyusutan Bulanan')) return;

    setRunningDep(true);
    try {
      await runMonthlyDepreciation(depreciationPlan.periodKey);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal memposting penyusutan bulanan.');
    } finally {
      setRunningDep(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top KPI Summary Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Total Harga Perolehan (1501)</div>
          <div className="mt-1.5 text-lg font-bold font-mono tabular-nums text-slate-900">
            {formatIDR(summaryTotals.totalCost)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {fixedAssets.length} unit aset tetap tercatat
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Akumulasi Penyusutan (1502)</div>
          <div className="mt-1.5 text-lg font-bold font-mono tabular-nums text-amber-700">
            {formatIDR(summaryTotals.totalAccumulated)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Kontra aset terhadap nilai buku
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Nilai Buku Bersih (NBV)</div>
          <div className="mt-1.5 text-lg font-bold font-mono tabular-nums text-sky-700">
            {formatIDR(summaryTotals.totalNetBookValue)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Harga perolehan dikurangi akumulasi
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Estimasi Penyusutan / Bulan</div>
          <div className="mt-1.5 text-lg font-bold font-mono tabular-nums text-slate-900">
            {formatIDR(summaryTotals.totalMonthlyRunRate)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Garis lurus ke Beban 6105
          </div>
        </div>
      </section>

      {/* Monthly Depreciation Runner Panel */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2 bg-sky-50 border border-sky-200 rounded-md text-sky-700 shrink-0">
              <CalendarCheck2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-semibold text-slate-900">
                Posting Penyusutan Bulanan Otomatis (Auto-GL)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                Menghitung penyusutan garis lurus dan membuat jurnal otomatis{' '}
                <span className="font-mono text-slate-700">D 6105</span> /{' '}
                <span className="font-mono text-slate-700">K 1502</span> satu kali per bulan.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="flex items-center gap-2">
              <label
                htmlFor="dep-period-input"
                className="text-xs font-medium text-slate-700 whitespace-nowrap"
              >
                Periode:
              </label>
              <input
                id="dep-period-input"
                type="month"
                value={selectedPeriod}
                onChange={(e) => {
                  if (e.target.value) setSelectedPeriod(e.target.value);
                }}
                className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
              />
            </div>

            <button
              type="button"
              onClick={handleRunMonthlyDepreciation}
              disabled={
                !canCreate ||
                depreciationPlan.alreadyPosted ||
                depreciationPlan.eligibleItems.length === 0 ||
                Boolean(depLockedPeriod) ||
                runningDep
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-sky-600 hover:bg-sky-700 text-white rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              {runningDep ? 'Memposting...' : 'Jalankan Penyusutan Bulan Ini'}
            </button>
          </div>
        </div>

        <div className="p-5 space-y-3 bg-slate-50/70">
          <PeriodLockBanner lockedPeriod={depLockedPeriod} />

          {depreciationPlan.alreadyPosted ? (
            <div className="flex items-start gap-2.5 px-4 py-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-950">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">
                  Sudah Dijalankan · Jurnal {depreciationPlan.referenceNo}
                </div>
                <p className="text-emerald-800 mt-0.5">
                  {depreciationPlan.duplicateReason} Periode yang sama tidak akan dijurnal dua
                  kali.
                </p>
              </div>
            </div>
          ) : depreciationPlan.eligibleItems.length === 0 ? (
            <div className="px-4 py-3 rounded-md bg-white border border-slate-200 text-xs text-slate-600">
              Tidak ada aset tetap yang memenuhi syarat penyusutan pada periode{' '}
              <span className="font-semibold text-slate-800">
                {formatMonthPeriodLabelId(depreciationPlan.periodKey)}
              </span>{' '}
              (aset mungkin belum diperoleh atau sudah habis disusutkan).
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-4 py-3 rounded-md bg-white border border-slate-200 text-xs">
              <div className="space-y-0.5">
                <div className="font-semibold text-slate-900">
                  Siap Posting {formatMonthPeriodLabelId(depreciationPlan.periodKey)} (
                  {depreciationPlan.eligibleItems.length} aset aktif)
                </div>
                <div className="text-slate-600">
                  Tanggal Jurnal:{' '}
                  <span className="font-mono text-slate-800">{depreciationPlan.postingDate}</span> ·
                  Ref:{' '}
                  <span className="font-mono text-slate-800">{depreciationPlan.referenceNo}</span> ·
                  Debit 6105 / Kredit 1502
                </div>
              </div>
              <div className="text-left sm:text-right shrink-0">
                <div className="text-[11px] text-slate-500">Total Beban Penyusutan</div>
                <div className="text-sm font-bold font-mono tabular-nums text-sky-700">
                  {formatIDR(depreciationPlan.totalDepreciation)}
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Action Toolbar & Collapsible Add Fixed Asset Form */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-sm sm:text-base font-semibold text-slate-900 flex items-center gap-2">
              <Landmark className="w-4 h-4 text-sky-600" />
              Daftar Aset Tetap Perusahaan
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Harga perolehan, akumulasi penyusutan (1502), dan nilai buku bersih tersinkron ke
              Neraca, Laba Rugi &amp; CALK.
            </p>
          </div>

          {canCreate && (
            <button
              type="button"
              onClick={() => setShowCreateForm((v) => !v)}
              aria-expanded={showCreateForm}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap self-start sm:self-auto ${
                showCreateForm
                  ? 'bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-300'
                  : 'bg-slate-900 hover:bg-slate-800 text-white'
              }`}
            >
              {showCreateForm ? (
                <>
                  <X className="w-3.5 h-3.5" />
                  Tutup Form
                </>
              ) : (
                <>
                  <Plus className="w-3.5 h-3.5" />
                  Tambah Aset Tetap
                </>
              )}
            </button>
          )}
        </div>

        {showCreateForm && canCreate && (
          <form
            onSubmit={handleCreateAsset}
            className="p-5 sm:p-6 border-b border-slate-200 bg-slate-50/70 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Catat Perolehan Aset Tetap Baru
              </h3>
              <span className="text-[11px] font-medium text-slate-500">
                Metode: {DEPRECIATION_METHOD_LABELS.STRAIGHT_LINE}
              </span>
            </div>

            <PeriodLockBanner lockedPeriod={acqLockedPeriod} />

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="sm:col-span-2">
                <label
                  htmlFor="asset-name-input"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Nama Aset Tetap
                </label>
                <input
                  id="asset-name-input"
                  type="text"
                  required
                  maxLength={140}
                  placeholder="Contoh: Laptop Operasional MacBook Pro / Mobil Box"
                  value={assetName}
                  onChange={(e) => setAssetName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                />
              </div>

              <div>
                <label
                  htmlFor="asset-category-select"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Kategori Aset
                </label>
                <select
                  id="asset-category-select"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as FixedAssetCategory)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  {(Object.keys(FIXED_ASSET_CATEGORY_LABELS) as FixedAssetCategory[]).map((cat) => (
                    <option key={cat} value={cat}>
                      {FIXED_ASSET_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="asset-date-input"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Tanggal Perolehan
                </label>
                <input
                  id="asset-date-input"
                  type="date"
                  required
                  value={acquisitionDate}
                  onChange={(e) => setAcquisitionDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                />
              </div>

              <div>
                <label
                  htmlFor="asset-cost-input"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Harga Perolehan (Rp)
                </label>
                <input
                  id="asset-cost-input"
                  type="number"
                  min={1}
                  required
                  value={acquisitionCost}
                  onChange={(e) => setAcquisitionCost(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md bg-white"
                />
              </div>

              <div>
                <label
                  htmlFor="asset-residual-input"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Nilai Residu / Sisa (Rp)
                </label>
                <input
                  id="asset-residual-input"
                  type="number"
                  min={0}
                  value={residualValue}
                  onChange={(e) => setResidualValue(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md bg-white"
                />
              </div>

              <div>
                <label
                  htmlFor="asset-life-input"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Umur Manfaat
                </label>
                <div className="flex gap-2">
                  <input
                    id="asset-life-input"
                    type="number"
                    min={1}
                    max={usefulLifeUnit === 'YEARS' ? 50 : 600}
                    required
                    value={usefulLifeValue}
                    onChange={(e) => setUsefulLifeValue(Number(e.target.value))}
                    className="w-24 px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md bg-white"
                  />
                  <select
                    aria-label="Satuan umur manfaat"
                    value={usefulLifeUnit}
                    onChange={(e) => setUsefulLifeUnit(e.target.value as 'YEARS' | 'MONTHS')}
                    className="flex-1 px-2.5 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    <option value="YEARS">Tahun</option>
                    <option value="MONTHS">Bulan</option>
                  </select>
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  Dihitung sebagai <span className="font-mono font-medium">{usefulLifeMonths}</span>{' '}
                  bulan penyusutan
                </div>
              </div>

              <div>
                <label
                  htmlFor="asset-source-select"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Akun Sumber Pembelian
                </label>
                <select
                  id="asset-source-select"
                  value={purchaseSource}
                  onChange={(e) => setPurchaseSource(e.target.value as FixedAssetPurchaseSource)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  {(Object.keys(FIXED_ASSET_SOURCE_LABELS) as FixedAssetPurchaseSource[]).map(
                    (src) => (
                      <option key={src} value={src}>
                        {FIXED_ASSET_SOURCE_LABELS[src].label}
                      </option>
                    ),
                  )}
                </select>
              </div>

              {purchaseSource === 'PAYABLE' && (
                <>
                  <div>
                    <label
                      htmlFor="asset-vendor-input"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Nama Vendor / Kreditur (Buku Utang 2101)
                    </label>
                    <input
                      id="asset-vendor-input"
                      type="text"
                      maxLength={120}
                      placeholder="Contoh: PT Astra / Dealer Resmi"
                      value={counterpartyName}
                      onChange={(e) => setCounterpartyName(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="asset-due-input"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Jatuh Tempo Utang (Opsional)
                    </label>
                    <input
                      id="asset-due-input"
                      type="date"
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                    />
                  </div>
                </>
              )}

              <div className={purchaseSource === 'PAYABLE' ? 'sm:col-span-2' : 'sm:col-span-2 lg:col-span-4'}>
                <label
                  htmlFor="asset-notes-input"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Catatan / Nomor Seri (Opsional)
                </label>
                <input
                  id="asset-notes-input"
                  type="text"
                  maxLength={240}
                  placeholder="Contoh: No. Seri / Lokasi penempatan aset"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                />
              </div>
            </div>

            {purchaseSource === 'OPENING' && (
              <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={postOpeningJournal}
                  onChange={(e) => setPostOpeningJournal(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                />
                <span>
                  Buat jurnal pengakuan saldo awal (Debit 1501 Aset Tetap / Kredit 3101 Modal) —
                  biarkan tidak dicentang bila nilai aset sudah masuk dalam saldo awal Neraca.
                </span>
              </label>
            )}

            <div className="p-4 bg-white border border-slate-200 rounded-md flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs">
              <div>
                <div className="font-semibold text-slate-800">
                  Pratinjau Auto-GL &amp; Penyusutan Garis Lurus
                </div>
                <div className="text-slate-600 mt-0.5">
                  {purchaseSource !== 'OPENING' || postOpeningJournal ? (
                    <>
                      Jurnal perolehan:{' '}
                      <span className="font-mono font-medium text-slate-900">
                        Debit 1501 (Aset Tetap) · Kredit{' '}
                        {FIXED_ASSET_SOURCE_LABELS[purchaseSource].accountCode} (
                        {FIXED_ASSET_SOURCE_LABELS[purchaseSource].accountName})
                      </span>
                    </>
                  ) : (
                    'Mode Saldo Awal: aset tercatat di register penyusutan tanpa jurnal kas/utang.'
                  )}
                </div>
              </div>
              <div className="text-left sm:text-right shrink-0">
                <div className="text-[11px] text-slate-500">Penyusutan / Bulan</div>
                <div className="text-sm font-bold font-mono tabular-nums text-sky-700">
                  {formatIDR(previewMonthlyDep)}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateForm(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingAsset || Boolean(acqLockedPeriod)}
                className="px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md disabled:opacity-50"
              >
                {savingAsset ? 'Menyimpan...' : 'Simpan Aset Tetap'}
              </button>
            </div>
          </form>
        )}

        {/* Filter & Search Bar */}
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              aria-label="Cari aset tetap"
              placeholder="Cari nama aset, vendor, bukti..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
            />
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="asset-cat-filter" className="text-xs text-slate-600 whitespace-nowrap">
              Kategori:
            </label>
            <select
              id="asset-cat-filter"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | FixedAssetCategory)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="ALL">Semua Kategori</option>
              {(Object.keys(FIXED_ASSET_CATEGORY_LABELS) as FixedAssetCategory[]).map((cat) => (
                <option key={cat} value={cat}>
                  {FIXED_ASSET_CATEGORY_LABELS[cat]}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Asset Register: Desktop Table + Mobile Compact Cards */}
        {filteredSnapshots.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            <Building2 className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            {fixedAssets.length === 0
              ? 'Belum ada aset tetap yang dicatat. Klik "Tambah Aset Tetap" untuk mulai mencatat aset.'
              : 'Tidak ada aset tetap yang cocok dengan pencarian atau filter kategori.'}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                    <th className="py-2.5 px-5 font-medium">Aset &amp; Kategori</th>
                    <th className="py-2.5 px-4 font-medium">Tgl Perolehan &amp; Sumber</th>
                    <th className="py-2.5 px-4 font-medium text-right">Harga Perolehan</th>
                    <th className="py-2.5 px-4 font-medium text-right">Akumulasi Susut</th>
                    <th className="py-2.5 px-4 font-medium text-right">Nilai Buku Bersih</th>
                    <th className="py-2.5 px-4 font-medium text-right">Susut / Bulan</th>
                    <th className="py-2.5 px-5 font-medium text-right">Status Penyusutan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSnapshots.map((snap) => {
                    const { asset } = snap;
                    const srcMeta = FIXED_ASSET_SOURCE_LABELS[asset.purchaseSource];
                    return (
                      <tr key={asset.id} className="hover:bg-slate-50">
                        <td className="py-3 px-5">
                          <div className="font-semibold text-slate-900">{asset.assetName}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {FIXED_ASSET_CATEGORY_LABELS[asset.category]} · Garis Lurus ·{' '}
                            <span className="font-mono">{asset.usefulLifeMonths}</span> bln
                            {asset.residualValue > 0 &&
                              ` · Residu ${formatIDR(asset.residualValue)}`}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-mono text-slate-800">{asset.acquisitionDate}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {srcMeta.accountCode} ·{' '}
                            {asset.acquisitionReferenceNo ||
                              (asset.purchaseSource === 'OPENING' ? 'Saldo Awal' : 'Auto-GL')}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-900 whitespace-nowrap">
                          {formatIDR(asset.acquisitionCost)}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-right text-amber-700 whitespace-nowrap">
                          <div>{formatIDR(asset.accumulatedDepreciation)}</div>
                          <div className="text-[10px] text-slate-500">
                            {snap.progressPct}% ({snap.depreciatedMonthsCount}/{asset.usefulLifeMonths}{' '}
                            bln)
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-right font-semibold text-sky-700 whitespace-nowrap">
                          {formatIDR(snap.netBookValue)}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-800 whitespace-nowrap">
                          {snap.isFullyDepreciated ? 'Rp 0' : formatIDR(snap.monthlyDepreciation)}
                        </td>
                        <td className="py-3 px-5 text-right whitespace-nowrap">
                          {snap.isFullyDepreciated ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                              Habis Disusutkan
                            </span>
                          ) : asset.lastDepreciatedPeriod ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-sky-50 text-sky-700 border border-sky-200">
                              Terakhir: {asset.lastDepreciatedPeriod}
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200">
                              Belum Disusutkan
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Compact Cards */}
            <div className="md:hidden divide-y divide-slate-200">
              {filteredSnapshots.map((snap) => {
                const { asset } = snap;
                const srcMeta = FIXED_ASSET_SOURCE_LABELS[asset.purchaseSource];
                return (
                  <article key={asset.id} className="p-4 space-y-3 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="font-semibold text-slate-900 leading-snug">
                          {asset.assetName}
                        </h3>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {FIXED_ASSET_CATEGORY_LABELS[asset.category]} · {asset.acquisitionDate} ·{' '}
                          {srcMeta.accountCode}
                        </p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold shrink-0 border ${
                          snap.isFullyDepreciated
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : asset.lastDepreciatedPeriod
                            ? 'bg-sky-50 text-sky-700 border-sky-200'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}
                      >
                        {snap.isFullyDepreciated
                          ? 'Selesai'
                          : asset.lastDepreciatedPeriod
                          ? asset.lastDepreciatedPeriod
                          : 'Baru'}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-3 bg-slate-50 border border-slate-200 rounded-md p-3">
                      <div>
                        <div className="text-[10px] text-slate-500">Harga Perolehan</div>
                        <div className="font-mono tabular-nums font-semibold text-slate-900">
                          {formatIDR(asset.acquisitionCost)}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[10px] text-slate-500">Nilai Buku Bersih</div>
                        <div className="font-mono tabular-nums font-bold text-sky-700">
                          {formatIDR(snap.netBookValue)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-500">
                          Akumulasi ({snap.progressPct}%)
                        </div>
                        <div className="font-mono tabular-nums font-medium text-amber-700">
                          {formatIDR(asset.accumulatedDepreciation)}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[10px] text-slate-500">Susut / Bulan</div>
                        <div className="font-mono tabular-nums font-medium text-slate-800">
                          {snap.isFullyDepreciated ? 'Rp 0' : formatIDR(snap.monthlyDepreciation)}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        )}
      </section>
    </div>
  );
};
