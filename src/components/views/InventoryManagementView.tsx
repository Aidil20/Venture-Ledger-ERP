import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Download,
  FileDown,
  Package,
  Pencil,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { useErp } from '../../context/ErpContext';
import { hasPermission } from '../../shared/rbac';
import type { FirestoreCursor } from '../../lib/firestore-service';
import { downloadStockMutationPdf } from '../../lib/pdf-export';
import {
  STOCK_REASON_LABELS,
  buildStockInJournalLines,
  buildStockOutJournalLines,
  canDeleteInventoryItem,
  computeDailyStockMutationReport,
  computeFifoConsumption,
  formatIDR,
  mergePaginatedById,
  paginateItems,
} from '../../shared/erp-engine';
import type {
  PaymentMethod,
  StockMovementDirection,
  StockMovementReason,
  StockMovementRecord,
} from '../../shared/erp-types';
import { PaginationBar } from '../PaginationBar';
import { PeriodLockBanner } from '../PeriodLockBanner';
import { StockOpnamePanel } from '../StockOpnamePanel';

type InventoryTab = 'movement' | 'opname' | 'stock' | 'mutations';

const IN_REASONS: StockMovementReason[] = [
  'PURCHASE',
  'RETURN_IN',
  'PRODUCTION_IN',
  'ADJUSTMENT_IN',
];

const OUT_REASONS: StockMovementReason[] = [
  'INTERNAL_USAGE',
  'DAMAGED',
  'RETURN_OUT',
  'ADJUSTMENT_OUT',
];

export const InventoryManagementView: React.FC = () => {
  const {
    mode,
    userRole,
    activeCompany,
    items,
    batches,
    stockMovements,
    stockSummaries,
    lowStockCount,
    inventoryValueFifo,
    fiscalYear,
    setFiscalYear,
    availableFiscalYears,
    addInventoryItem,
    updateInventoryItem,
    deleteInventoryItem,
    submitStockMovement,
    exportStockMutationsCsv,
    hasMoreItems,
    loadingMoreItems,
    loadMoreItems,
    loadingStockMovements,
    hasMoreStockMovements,
    loadingMoreStockMovements,
    loadMoreStockMovements,
    ensureAllStockMovementsLoaded,
    queryStockMovementsPage,
    setActiveNav,
    findLockedPeriod,
    guardProAction,
    notify,
  } = useErp();

  const canStockIn = hasPermission(userRole, 'inventory', 'stock_in');
  const canCreateSku = hasPermission(userRole, 'inventory', 'create');
  const canEditMinStock = hasPermission(userRole, 'inventory', 'edit_min_stock');
  const canDeleteSku = hasPermission(userRole, 'inventory', 'delete');
  const canOpname = hasPermission(userRole, 'inventory', 'opname');

  const [tab, setTab] = useState<InventoryTab>('movement');

  // Movement form state
  const today = new Date().toISOString().slice(0, 10);
  const [direction, setDirection] = useState<StockMovementDirection>(canStockIn ? 'IN' : 'OUT');
  const [reason, setReason] = useState<StockMovementReason>(canStockIn ? 'PURCHASE' : 'INTERNAL_USAGE');
  const [selectedItemId, setSelectedItemId] = useState<string>(items[0]?.id ?? '');
  const [movementDate, setMovementDate] = useState<string>(today);
  const [referenceNo, setReferenceNo] = useState<string>(
    `BM-${today.replace(/-/g, '')}-${String(Date.now()).slice(-3)}`,
  );
  const [qty, setQty] = useState<number>(10);
  const [unitCost, setUnitCost] = useState<number>(
    Math.round((items[0]?.defaultSellingPrice ?? 100000) * 0.65),
  );
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('BANK');
  const [counterpartyName, setCounterpartyName] = useState<string>('');
  const [dueDate, setDueDate] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [postJournal, setPostJournal] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);

  // Stock list & reorder point inline editing state
  const [stockFilter, setStockFilter] = useState<'ALL' | 'ALERT'>('ALL');
  const [editingMin, setEditingMin] = useState<Record<string, string>>({});
  const [editingAlertItemId, setEditingAlertItemId] = useState<string | null>(null);
  const [confirmDeleteItemId, setConfirmDeleteItemId] = useState<string | null>(null);
  const [savingItemId, setSavingItemId] = useState<string | null>(null);
  const [deletingItemId, setDeletingItemId] = useState<string | null>(null);
  const [showNewSku, setShowNewSku] = useState<boolean>(false);
  const [newSku, setNewSku] = useState('');
  const [newName, setNewName] = useState('');
  const [newUnit, setNewUnit] = useState('Pcs');
  const [newSellPrice, setNewSellPrice] = useState(50000);
  const [newReorder, setNewReorder] = useState(0);

  // Daily mutation report filter & pagination state
  const defaultStartDate = `${fiscalYear}-01-01`;
  const defaultEndDate = `${fiscalYear}-12-31`;
  const [startDate, setStartDate] = useState<string>(defaultStartDate);
  const [endDate, setEndDate] = useState<string>(defaultEndDate);
  const prevFiscalYearRef = useRef<number>(fiscalYear);
  const [filterItemId, setFilterItemId] = useState<string>('ALL');
  const [filterDirection, setFilterDirection] = useState<'ALL' | StockMovementDirection>('ALL');
  const [rekapPage, setRekapPage] = useState<number>(1);
  const [rekapPageSize, setRekapPageSize] = useState<number>(15);
  const [detailPage, setDetailPage] = useState<number>(1);
  const [detailPageSize, setDetailPageSize] = useState<number>(15);

  useEffect(() => {
    if (!canStockIn && direction === 'IN') {
      setDirection('OUT');
      setReason('INTERNAL_USAGE');
    }
    if (!canOpname && tab === 'opname') {
      setTab('movement');
    }
  }, [canStockIn, canOpname, direction, tab]);

  useEffect(() => {
    if (prevFiscalYearRef.current !== fiscalYear) {
      prevFiscalYearRef.current = fiscalYear;
      setStartDate(`${fiscalYear}-01-01`);
      setEndDate(`${fiscalYear}-12-31`);
      setRekapPage(1);
      setDetailPage(1);
    }
  }, [fiscalYear]);

  // Server-filtered stock movement cursor cache when filters are active in auth mode while archive is partial
  const [filteredServerMovements, setFilteredServerMovements] = useState<StockMovementRecord[]>([]);
  const [filteredServerHasMore, setFilteredServerHasMore] = useState<boolean>(false);
  const [loadingFilteredMovements, setLoadingFilteredMovements] = useState<boolean>(false);
  const filteredMovementCursorRef = useRef<FirestoreCursor>(null);
  const activeMovementFilterKeyRef = useRef<string>('');

  const hasCustomMutationFilter =
    filterItemId !== 'ALL' ||
    filterDirection !== 'ALL' ||
    startDate !== defaultStartDate ||
    endDate !== defaultEndDate;

  const useServerMovementPagination =
    tab === 'mutations' &&
    mode === 'auth' &&
    hasMoreStockMovements &&
    hasCustomMutationFilter;

  const latestMovementId = stockMovements[0]?.id ?? '';
  const serverMovementFilterKey = useServerMovementPagination
    ? `${activeCompany?.id ?? ''}:${startDate}:${endDate}:${filterItemId}:${filterDirection}:${detailPageSize}:${latestMovementId}`
    : '';

  useEffect(() => {
    if (!useServerMovementPagination || !serverMovementFilterKey) {
      activeMovementFilterKeyRef.current = '';
      filteredMovementCursorRef.current = null;
      setFilteredServerMovements([]);
      setFilteredServerHasMore(false);
      return;
    }

    let cancelled = false;
    activeMovementFilterKeyRef.current = serverMovementFilterKey;
    filteredMovementCursorRef.current = null;
    setFilteredServerMovements([]);
    setLoadingFilteredMovements(true);

    void queryStockMovementsPage({
      itemId: filterItemId,
      direction: filterDirection,
      startDate,
      endDate,
      cursor: null,
      pageSize: detailPageSize,
    })
      .then((res) => {
        if (cancelled || activeMovementFilterKeyRef.current !== serverMovementFilterKey) return;
        setFilteredServerMovements(res.items);
        filteredMovementCursorRef.current = res.nextCursor;
        setFilteredServerHasMore(res.hasMore);
      })
      .finally(() => {
        if (!cancelled && activeMovementFilterKeyRef.current === serverMovementFilterKey) {
          setLoadingFilteredMovements(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    useServerMovementPagination,
    serverMovementFilterKey,
    filterItemId,
    filterDirection,
    startDate,
    endDate,
    detailPageSize,
    queryStockMovementsPage,
  ]);

  const loadNextFilteredMovementsPage = useCallback(async () => {
    if (
      !useServerMovementPagination ||
      !filteredMovementCursorRef.current ||
      loadingFilteredMovements
    ) {
      return;
    }
    const keySnapshot = serverMovementFilterKey;
    setLoadingFilteredMovements(true);
    try {
      const res = await queryStockMovementsPage({
        itemId: filterItemId,
        direction: filterDirection,
        startDate,
        endDate,
        cursor: filteredMovementCursorRef.current,
        pageSize: detailPageSize,
      });
      if (activeMovementFilterKeyRef.current !== keySnapshot) return;
      setFilteredServerMovements((prev) => mergePaginatedById(prev, res.items));
      filteredMovementCursorRef.current = res.nextCursor;
      setFilteredServerHasMore(res.hasMore);
      setDetailPage((p) => p + 1);
    } finally {
      if (activeMovementFilterKeyRef.current === keySnapshot) {
        setLoadingFilteredMovements(false);
      }
    }
  }, [
    useServerMovementPagination,
    loadingFilteredMovements,
    serverMovementFilterKey,
    queryStockMovementsPage,
    filterItemId,
    filterDirection,
    startDate,
    endDate,
    detailPageSize,
  ]);

  const loadNextUnfilteredMovementsPage = useCallback(async () => {
    if (!hasMoreStockMovements || loadingMoreStockMovements) return;
    await loadMoreStockMovements();
    setDetailPage((p) => p + 1);
  }, [hasMoreStockMovements, loadingMoreStockMovements, loadMoreStockMovements]);

  const activeItemId = selectedItemId || items[0]?.id || '';
  const activeItem = items.find((i) => i.id === activeItemId) ?? items[0];
  const activeSummary = stockSummaries.find((s) => s.item.id === activeItem?.id);

  const alertSummaries = useMemo(
    () => stockSummaries.filter((s) => s.status !== 'SAFE'),
    [stockSummaries],
  );

  const totalUnits = useMemo(
    () => stockSummaries.reduce((s, r) => s + r.currentStock, 0),
    [stockSummaries],
  );

  const filteredStockRows = useMemo(
    () => (stockFilter === 'ALERT' ? alertSummaries : stockSummaries),
    [stockFilter, alertSummaries, stockSummaries],
  );

  const effectiveMovementsForReport = useServerMovementPagination
    ? filteredServerMovements
    : stockMovements;

  const mutationReport = useMemo(
    () =>
      computeDailyStockMutationReport(items, batches, effectiveMovementsForReport, {
        startDate,
        endDate,
        itemId: filterItemId,
        direction: filterDirection,
      }),
    [items, batches, effectiveMovementsForReport, startDate, endDate, filterItemId, filterDirection],
  );

  const paginatedRekap = useMemo(
    () => paginateItems(mutationReport.rows, rekapPage, rekapPageSize),
    [mutationReport.rows, rekapPage, rekapPageSize],
  );

  const paginatedDetails = useMemo(
    () => paginateItems(mutationReport.movements, detailPage, detailPageSize),
    [mutationReport.movements, detailPage, detailPageSize],
  );

  const canLoadMoreMovementsFromServer =
    mode === 'auth' &&
    (useServerMovementPagination ? filteredServerHasMore : hasMoreStockMovements);

  const isLoadingMoreMovementsFromServer = useServerMovementPagination
    ? loadingFilteredMovements
    : loadingMoreStockMovements;

  const movementPreview = useMemo(() => {
    try {
      if (!activeItem) return { error: 'Pilih barang (SKU) terlebih dahulu.' };
      if (qty <= 0 || !Number.isFinite(qty)) return { error: 'Kuantitas wajib lebih besar dari 0.' };
      const currentQty = activeSummary?.currentStock ?? 0;

      if (direction === 'IN') {
        if (unitCost <= 0) return { error: 'Harga pokok satuan wajib lebih besar dari 0.' };
        const total = qty * unitCost;
        const lines = postJournal ? buildStockInJournalLines(total, reason, paymentMethod) : [];
        return {
          error: null,
          totalValue: total,
          balanceAfter: currentQty + qty,
          lines,
          allocations: [],
        };
      }

      const itemBatches = batches.filter((b) => b.itemId === activeItem.id);
      const fifo = computeFifoConsumption(itemBatches, qty);
      const lines = postJournal ? buildStockOutJournalLines(fifo.totalCogs, reason, paymentMethod) : [];
      return {
        error: null,
        totalValue: fifo.totalCogs,
        balanceAfter: Math.max(0, currentQty - qty),
        lines,
        allocations: fifo.allocations,
      };
    } catch (err) {
      return {
        error: err instanceof Error ? err.message : 'Pratinjau tidak tersedia.',
        totalValue: 0,
        balanceAfter: activeSummary?.currentStock ?? 0,
        lines: [],
        allocations: [],
      };
    }
  }, [activeItem, activeSummary, batches, direction, reason, qty, unitCost, paymentMethod, postJournal]);

  const switchDirection = (next: StockMovementDirection) => {
    setDirection(next);
    setReason(next === 'IN' ? 'PURCHASE' : 'INTERNAL_USAGE');
    const prefix = next === 'IN' ? 'BM' : 'BK';
    setReferenceNo(`${prefix}-${movementDate.replace(/-/g, '')}-${String(Date.now()).slice(-3)}`);
  };

  const quickOpenMovement = (itemId: string, dir: StockMovementDirection, suggestedQty?: number) => {
    const found = items.find((i) => i.id === itemId);
    const sum = stockSummaries.find((s) => s.item.id === itemId);
    setSelectedItemId(itemId);
    switchDirection(dir);
    if (dir === 'IN') {
      setQty(suggestedQty && suggestedQty > 0 ? suggestedQty : 20);
      setUnitCost(
        sum && sum.avgUnitCost > 0
          ? Math.round(sum.avgUnitCost)
          : Math.round((found?.defaultSellingPrice ?? 100000) * 0.65),
      );
    } else {
      setQty(1);
    }
    setTab('movement');
  };

  const handleSubmitMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeItem || movementPreview.error) {
      notify('error', movementPreview.error || 'Lengkapi formulir mutasi stok.');
      return;
    }
    if (!guardProAction('Catat Mutasi Stok Barang')) return;
    setSubmitting(true);
    try {
      await submitStockMovement({
        itemId: activeItem.id,
        movementDate,
        direction,
        reason,
        referenceNo: referenceNo.trim(),
        qty,
        unitCost: direction === 'IN' ? unitCost : undefined,
        paymentMethod,
        notes: notes.trim(),
        postJournal,
        counterpartyName:
          direction === 'IN' && reason === 'PURCHASE'
            ? counterpartyName.trim() || undefined
            : undefined,
        dueDate:
          direction === 'IN' && reason === 'PURCHASE' && paymentMethod === 'CREDIT'
            ? dueDate.trim() || undefined
            : undefined,
      });
      setNotes('');
      setCounterpartyName('');
      setDueDate('');
      const prefix = direction === 'IN' ? 'BM' : 'BK';
      setReferenceNo(`${prefix}-${movementDate.replace(/-/g, '')}-${String(Date.now()).slice(-3)}`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal mencatat mutasi stok.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveMinStock = async (itemId: string, fallback: number) => {
    const raw = editingMin[itemId];
    const parsed = raw !== undefined ? Number(raw) : fallback;
    if (!Number.isFinite(parsed) || parsed < 0) {
      notify('error', 'Batas stok minimum harus berupa angka >= 0.');
      return;
    }
    if (!guardProAction('Ubah Pengaturan Stok Minimum')) return;
    setSavingItemId(itemId);
    try {
      await updateInventoryItem(itemId, { reorderPoint: parsed });
      setEditingMin((prev) => {
        const next = { ...prev };
        delete next[itemId];
        return next;
      });
      if (editingAlertItemId === itemId) {
        setEditingAlertItemId(null);
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal menyimpan batas minimum.');
    } finally {
      setSavingItemId(null);
    }
  };

  const handleDeleteSku = async (itemId: string) => {
    if (!guardProAction('Hapus Master SKU Barang')) return;
    setDeletingItemId(itemId);
    try {
      await deleteInventoryItem(itemId);
      setConfirmDeleteItemId(null);
      if (editingAlertItemId === itemId) {
        setEditingAlertItemId(null);
      }
      if (selectedItemId === itemId) {
        setSelectedItemId('');
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal menghapus SKU.');
    } finally {
      setDeletingItemId(null);
    }
  };

  const handleAddSku = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guardProAction('Tambah Master SKU Barang')) return;
    try {
      await addInventoryItem({
        sku: newSku,
        name: newName,
        unit: newUnit,
        defaultSellingPrice: newSellPrice,
        reorderPoint: Math.max(0, Number(newReorder) || 0),
      });
      setNewSku('');
      setNewName('');
      setNewSellPrice(50000);
      setNewReorder(0);
      setShowNewSku(false);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal menambah SKU.');
    }
  };

  const needsPaymentSelect =
    postJournal &&
    ((direction === 'IN' && reason === 'PURCHASE') ||
      (direction === 'OUT' && reason === 'RETURN_OUT'));

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 bg-white border border-slate-200 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-5">
          <div className="text-[11px] font-medium tracking-wide text-slate-500">Total SKU Terdaftar</div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {items.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {batches.filter((b) => b.qtyRemaining > 0).length} layer FIFO aktif
          </div>
        </div>

        <div className="p-5">
          <div className="text-[11px] font-medium tracking-wide text-slate-500">Total Unit Stok Fisik</div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {totalUnits.toLocaleString('id-ID')}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Akumulasi seluruh satuan barang
          </div>
        </div>

        <div className="p-5">
          <div className="text-[11px] font-medium tracking-wide text-slate-500">Nilai Persediaan (FIFO)</div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {formatIDR(inventoryValueFifo)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Tersinkron ke akun 1301 Buku Besar
          </div>
        </div>

        <div className="p-5">
          <div className="text-[11px] font-medium tracking-wide text-slate-500">Peringatan Stok Minimum</div>
          <div
            className={`mt-1.5 text-2xl font-semibold font-mono tabular-nums ${
              items.length === 0
                ? 'text-slate-600'
                : lowStockCount > 0
                ? 'text-amber-700'
                : 'text-emerald-700'
            }`}
          >
            {lowStockCount} SKU
          </div>
          <div className="mt-1 text-xs">
            {items.length === 0 ? (
              <button
                type="button"
                onClick={() => {
                  setTab('stock');
                  setShowNewSku(true);
                }}
                className="text-sky-700 hover:text-sky-900 font-medium underline underline-offset-2"
              >
                + Tambah SKU pertama
              </button>
            ) : lowStockCount > 0 ? (
              <button
                type="button"
                onClick={() => {
                  setStockFilter('ALERT');
                  setTab('stock');
                }}
                className="text-amber-700 hover:text-amber-900 font-medium underline underline-offset-2"
              >
                Perlu segera restok
              </button>
            ) : (
              <span className="text-emerald-700 inline-flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                Semua stok di atas batas minimum
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Prominent Low-Stock Alert Strip — ONLY shown when real products trigger minStock > 0 */}
      {items.length > 0 && lowStockCount > 0 && alertSummaries.length > 0 && (
        <section
          aria-label="Peringatan stok minimum"
          className="bg-amber-50 border border-amber-200 rounded-lg overflow-hidden no-print"
        >
          <div className="px-5 py-3.5 border-b border-amber-200/80 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-amber-950">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
              <span>Peringatan Stok Minimum ({alertSummaries.length} barang perlu tindakan)</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setStockFilter('ALERT');
                setTab('stock');
              }}
              className="text-xs font-medium text-amber-900 hover:text-amber-700 whitespace-nowrap"
            >
              Atur batas minimum
            </button>
          </div>
          <div className="divide-y divide-amber-200/70">
            {alertSummaries.map((row) => {
              const isEditingAlert = editingAlertItemId === row.item.id;
              const isConfirmingDelete = confirmDeleteItemId === row.item.id;
              const alertDraftMin = editingMin[row.item.id] ?? String(row.item.reorderPoint);
              const deleteCheck = canDeleteInventoryItem(row.item.id, batches, stockMovements);

              return (
                <div
                  key={row.item.id}
                  className="px-5 py-3.5 flex flex-col gap-3"
                >
                  <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 truncate">
                        <span className="font-mono text-xs text-slate-600 mr-2">{row.item.sku}</span>
                        {row.item.name}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-700">
                        <span className={row.status === 'OUT_OF_STOCK' ? 'text-red-700 font-semibold' : 'text-amber-800 font-semibold'}>
                          {row.status === 'OUT_OF_STOCK' ? 'Habis' : 'Stok Menipis'}
                        </span>
                        {' · '}
                        Sisa <span className="font-mono tabular-nums font-semibold">{row.currentStock}</span> {row.item.unit}
                        {' · '}
                        Batas min. <span className="font-mono tabular-nums">{row.item.reorderPoint}</span> {row.item.unit}
                        {' · '}
                        Kurang <span className="font-mono tabular-nums font-semibold text-red-700">{row.shortageQty}</span> {row.item.unit}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {canStockIn && (
                        <button
                          type="button"
                          onClick={() => quickOpenMovement(row.item.id, 'IN', Math.max(row.shortageQty + 10, 20))}
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-md transition-colors whitespace-nowrap"
                        >
                          + Restok Barang Masuk
                        </button>
                      )}

                      {canEditMinStock && (
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteItemId(null);
                            if (isEditingAlert) {
                              setEditingAlertItemId(null);
                            } else {
                              setEditingMin((prev) => ({
                                ...prev,
                                [row.item.id]: String(row.item.reorderPoint),
                              }));
                              setEditingAlertItemId(row.item.id);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-amber-950 bg-white hover:bg-amber-100 border border-amber-300 rounded-md transition-colors whitespace-nowrap"
                        >
                          <Pencil className="w-3 h-3" />
                          Ubah Batas Min.
                        </button>
                      )}

                      {canDeleteSku && (isConfirmingDelete ? (
                        <div className="inline-flex items-center gap-1.5 bg-white border border-red-300 rounded-md px-2 py-1">
                          <span className="text-[11px] font-medium text-red-800">Hapus SKU?</span>
                          <button
                            type="button"
                            disabled={deletingItemId === row.item.id}
                            onClick={() => void handleDeleteSku(row.item.id)}
                            className="px-2 py-0.5 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded disabled:opacity-50"
                          >
                            {deletingItemId === row.item.id ? 'Menghapus...' : 'Ya, Hapus'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteItemId(null)}
                            className="px-1.5 py-0.5 text-[11px] font-medium text-slate-600 hover:text-slate-900"
                          >
                            Batal
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingAlertItemId(null);
                            if (!deleteCheck.canDelete) {
                              notify('info', deleteCheck.reason ?? 'SKU sudah memiliki mutasi stok.');
                              return;
                            }
                            setConfirmDeleteItemId(row.item.id);
                          }}
                          title={deleteCheck.canDelete ? 'Hapus SKU ini' : deleteCheck.reason}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-white hover:bg-red-50 border border-red-200 rounded-md transition-colors whitespace-nowrap"
                        >
                          <Trash2 className="w-3 h-3" />
                          Hapus SKU
                        </button>
                      ))}
                    </div>
                  </div>

                  {isEditingAlert && (
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-amber-200/80 text-xs">
                      <label htmlFor={`alert-min-${row.item.id}`} className="font-medium text-amber-950">
                        Batas Stok Min. ({row.item.unit}):
                      </label>
                      <input
                        id={`alert-min-${row.item.id}`}
                        type="number"
                        min={0}
                        step="any"
                        value={alertDraftMin}
                        onChange={(e) =>
                          setEditingMin((prev) => ({ ...prev, [row.item.id]: e.target.value }))
                        }
                        className="w-24 px-2.5 py-1 text-xs font-mono tabular-nums border border-amber-300 rounded bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                      />
                      <span className="text-[11px] text-amber-800">(Isi 0 untuk nonaktifkan peringatan)</span>
                      <button
                        type="button"
                        disabled={savingItemId === row.item.id}
                        onClick={() => void handleSaveMinStock(row.item.id, row.item.reorderPoint)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded disabled:opacity-50"
                      >
                        <Save className="w-3 h-3" />
                        Simpan
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingAlertItemId(null)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 hover:text-slate-900"
                      >
                        <X className="w-3 h-3" />
                        Batal
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Workspace Tabs */}
      <div className="border-b border-slate-200 flex items-center gap-6 overflow-x-auto no-print">
        {(
          [
            { id: 'movement', label: 'Barang Masuk & Keluar' },
            ...(canOpname ? [{ id: 'opname' as InventoryTab, label: 'Stok Opname' }] : []),
            { id: 'stock', label: `Daftar Stok & Minimum (${items.length})` },
            { id: 'mutations', label: 'Laporan Mutasi Stok Harian' },
          ] as Array<{ id: InventoryTab; label: string }>
        ).map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`pb-3 text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                active
                  ? 'border-sky-600 text-sky-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB: Stok Opname (Owner & Akuntan Only) */}
      {tab === 'opname' && canOpname && <StockOpnamePanel />}

      {/* TAB 1: Barang Masuk & Keluar */}
      {tab === 'movement' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Pencatatan Barang Masuk &amp; Keluar
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Perbarui kartu stok FIFO secara akurat dan catat ke jurnal otomatis.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveNav('sales')}
                className="text-xs font-medium text-sky-700 hover:text-sky-900 whitespace-nowrap"
              >
                Untuk faktur penjualan &rarr; POS
              </button>
            </div>

            <form onSubmit={handleSubmitMovement} className="p-6 space-y-5">
              <PeriodLockBanner lockedPeriod={findLockedPeriod(movementDate)} />
              {/* Direction Toggle */}
              {canStockIn ? (
                <div className="grid grid-cols-2 gap-2.5 p-1 bg-slate-100 rounded-md">
                  <button
                    type="button"
                    onClick={() => switchDirection('IN')}
                    className={`flex items-center justify-center gap-2 py-2 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                      direction === 'IN'
                        ? 'bg-emerald-700 text-white shadow-sm'
                        : 'text-slate-700 hover:text-slate-900'
                    }`}
                  >
                    <ArrowDownLeft className="w-4 h-4 shrink-0" />
                    Barang Masuk (+)
                  </button>
                  <button
                    type="button"
                    onClick={() => switchDirection('OUT')}
                    className={`flex items-center justify-center gap-2 py-2 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                      direction === 'OUT'
                        ? 'bg-slate-900 text-white shadow-sm'
                        : 'text-slate-700 hover:text-slate-900'
                    }`}
                  >
                    <ArrowUpRight className="w-4 h-4 shrink-0" />
                    Barang Keluar (-)
                  </button>
                </div>
              ) : (
                <div className="px-3.5 py-2.5 text-xs bg-slate-100 border border-slate-200 rounded-md text-slate-700">
                  Peran Kasir hanya dapat mencatat <strong>Barang Keluar (-)</strong> dan melihat daftar stok.
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label htmlFor="mov-item" className="block text-xs font-medium text-slate-700 mb-1">
                    Pilih Barang (SKU)
                  </label>
                  {items.length === 0 ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs bg-slate-50 border border-slate-200 rounded-md text-slate-600">
                      <span>Belum ada master SKU terdaftar di entitas ini.</span>
                      <button
                        type="button"
                        onClick={() => {
                          setTab('stock');
                          setShowNewSku(true);
                        }}
                        className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:text-sky-900"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Tambah SKU Pertama
                      </button>
                    </div>
                  ) : (
                    <select
                      id="mov-item"
                      value={activeItemId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setSelectedItemId(nextId);
                        const sum = stockSummaries.find((s) => s.item.id === nextId);
                        if (sum) {
                          setUnitCost(
                            sum.avgUnitCost > 0
                              ? Math.round(sum.avgUnitCost)
                              : Math.round(sum.item.defaultSellingPrice * 0.65),
                          );
                        }
                      }}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                    >
                      {items.map((item) => {
                        const sum = stockSummaries.find((s) => s.item.id === item.id);
                        return (
                          <option key={item.id} value={item.id}>
                            {item.sku} — {item.name} (Sisa: {sum?.currentStock ?? 0} {item.unit})
                          </option>
                        );
                      })}
                    </select>
                  )}
                </div>

                <div>
                  <label htmlFor="mov-reason" className="block text-xs font-medium text-slate-700 mb-1">
                    Jenis Transaksi
                  </label>
                  <select
                    id="mov-reason"
                    value={reason}
                    onChange={(e) => setReason(e.target.value as StockMovementReason)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  >
                    {(direction === 'IN' ? IN_REASONS : OUT_REASONS).map((r) => (
                      <option key={r} value={r}>
                        {STOCK_REASON_LABELS[r]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="mov-date" className="block text-xs font-medium text-slate-700 mb-1">
                    Tanggal Transaksi
                  </label>
                  <input
                    id="mov-date"
                    type="date"
                    value={movementDate}
                    onChange={(e) => setMovementDate(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                <div>
                  <label htmlFor="mov-ref" className="block text-xs font-medium text-slate-700 mb-1">
                    No. Referensi / Bukti
                  </label>
                  <input
                    id="mov-ref"
                    type="text"
                    value={referenceNo}
                    onChange={(e) => setReferenceNo(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                <div>
                  <label htmlFor="mov-qty" className="block text-xs font-medium text-slate-700 mb-1">
                    Kuantitas ({activeItem?.unit ?? 'Unit'})
                  </label>
                  <input
                    id="mov-qty"
                    type="number"
                    min={0.01}
                    step="any"
                    value={qty}
                    onChange={(e) => setQty(Number(e.target.value))}
                    required
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                {direction === 'IN' ? (
                  <div>
                    <label htmlFor="mov-cost" className="block text-xs font-medium text-slate-700 mb-1">
                      Harga Pokok / Unit (Rp)
                    </label>
                    <input
                      id="mov-cost"
                      type="number"
                      min={1}
                      value={unitCost}
                      onChange={(e) => setUnitCost(Number(e.target.value))}
                      required
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                ) : (
                  <div>
                    <div className="block text-xs font-medium text-slate-700 mb-1">
                      Nilai Keluar FIFO (Otomatis)
                    </div>
                    <div className="px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-md text-slate-900">
                      {movementPreview.error ? '-' : formatIDR(movementPreview.totalValue ?? 0)}
                    </div>
                  </div>
                )}

                {needsPaymentSelect && (
                  <div className={direction === 'IN' ? '' : 'sm:col-span-2'}>
                    <label htmlFor="mov-pay" className="block text-xs font-medium text-slate-700 mb-1">
                      Metode Pembayaran / Penyelesaian
                    </label>
                    <select
                      id="mov-pay"
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                    >
                      <option value="BANK">Transfer Bank (1102)</option>
                      <option value="CASH">Kas Tunai (1101)</option>
                      <option value="CREDIT">Utang Usaha / Tempo (2101)</option>
                    </select>
                  </div>
                )}

                {direction === 'IN' && reason === 'PURCHASE' && postJournal && (
                  <>
                    <div>
                      <label htmlFor="mov-supplier" className="block text-xs font-medium text-slate-700 mb-1">
                        Nama Supplier (Opsional)
                      </label>
                      <input
                        id="mov-supplier"
                        type="text"
                        placeholder="Contoh: PT Roastery Nusantara"
                        value={counterpartyName}
                        onChange={(e) => setCounterpartyName(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500"
                      />
                    </div>
                    <div>
                      <label htmlFor="mov-due" className="block text-xs font-medium text-slate-700 mb-1">
                        Tanggal Jatuh Tempo {paymentMethod === 'CREDIT' ? '(Utang 2101)' : '(Opsional)'}
                      </label>
                      <input
                        id="mov-due"
                        type="date"
                        value={dueDate}
                        onChange={(e) => setDueDate(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500"
                      />
                    </div>
                  </>
                )}

                <div className="sm:col-span-2">
                  <label htmlFor="mov-notes" className="block text-xs font-medium text-slate-700 mb-1">
                    Catatan (Opsional)
                  </label>
                  <input
                    id="mov-notes"
                    type="text"
                    placeholder={
                      direction === 'IN'
                        ? 'Contoh: Penerimaan dari supplier PT Sinar...'
                        : 'Contoh: Kemasan sobek saat bongkar muat gudang...'
                    }
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={postJournal}
                  onChange={(e) => setPostJournal(e.target.checked)}
                  className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                />
                <span>Posting jurnal penyeimbang otomatis ke Buku Besar (Akun 1301)</span>
              </label>

              {/* Live FIFO & Auto-Journal Preview */}
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-slate-700">Estimasi Dampak Stok &amp; Nilai</span>
                  {!movementPreview.error && activeItem && (
                    <span className="font-mono tabular-nums text-slate-900">
                      {activeSummary?.currentStock ?? 0} &rarr;{' '}
                      <strong>{movementPreview.balanceAfter}</strong> {activeItem.unit} ·{' '}
                      {formatIDR(movementPreview.totalValue ?? 0)}
                    </span>
                  )}
                </div>
                {movementPreview.error ? (
                  <div className="text-red-700">{movementPreview.error}</div>
                ) : (
                  <>
                    {movementPreview.allocations && movementPreview.allocations.length > 0 && (
                      <div className="text-slate-600 font-mono tabular-nums">
                        Layer FIFO terpakai:{' '}
                        {movementPreview.allocations
                          .map((a) => `${a.batchCode} (${a.qtyUsed} @ ${formatIDR(a.unitCost)})`)
                          .join(', ')}
                      </div>
                    )}
                    {postJournal && movementPreview.lines && movementPreview.lines.length > 0 && (
                      <div className="pt-1 border-t border-slate-200 flex flex-wrap gap-x-4 gap-y-1 font-mono tabular-nums text-slate-800">
                        {movementPreview.lines.map((l, i) => (
                          <span key={i}>
                            {l.debit > 0
                              ? `(D) ${l.accountCode} ${l.accountName} ${formatIDR(l.debit)}`
                              : `(K) ${l.accountCode} ${l.accountName} ${formatIDR(l.credit)}`}
                          </span>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>

              <button
                type="submit"
                disabled={submitting || Boolean(findLockedPeriod(movementDate)) || Boolean(movementPreview.error)}
                className={`w-full sm:w-auto px-5 py-2.5 text-xs font-semibold text-white rounded-md transition-colors disabled:opacity-50 whitespace-nowrap ${
                  direction === 'IN'
                    ? 'bg-emerald-700 hover:bg-emerald-800'
                    : 'bg-slate-900 hover:bg-slate-800'
                }`}
              >
                {submitting
                  ? 'Menyimpan Mutasi...'
                  : direction === 'IN'
                  ? 'Simpan Barang Masuk'
                  : 'Simpan Barang Keluar'}
              </button>
            </form>
          </section>

          {/* Recent Movements Sidebar Card */}
          <section className="lg:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">Mutasi Stok Terbaru</h3>
              <button
                type="button"
                onClick={() => setTab('mutations')}
                className="text-xs font-medium text-sky-700 hover:text-sky-900 whitespace-nowrap"
              >
                Laporan Lengkap
              </button>
            </div>
            {loadingStockMovements && stockMovements.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Memuat riwayat mutasi stok...
              </div>
            ) : stockMovements.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Belum ada mutasi stok tercatat.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {stockMovements.slice(0, 7).map((m) => (
                  <div key={m.id} className="px-5 py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 truncate">
                        <span className="font-mono text-slate-500 mr-1.5">{m.sku}</span>
                        {m.itemName}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {m.movementDate} · {STOCK_REASON_LABELS[m.reason]} ·{' '}
                        <span className="font-mono">{m.referenceNo}</span>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div
                        className={`text-xs font-mono tabular-nums font-semibold ${
                          m.direction === 'IN' ? 'text-emerald-700' : 'text-slate-900'
                        }`}
                      >
                        {m.direction === 'IN' ? '+' : '-'}
                        {m.qty} {m.unit}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500">
                        Saldo: {m.balanceAfter}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: Daftar Stok & Pengaturan Minimum */}
      {tab === 'stock' && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Daftar Stok Barang &amp; Batas Minimum
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Atur batas stok minimum per SKU agar sistem memberi peringatan restok secara otomatis.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="inline-flex border border-slate-200 rounded-md overflow-hidden text-xs">
                <button
                  type="button"
                  onClick={() => setStockFilter('ALL')}
                  className={`px-3 py-1.5 font-medium whitespace-nowrap ${
                    stockFilter === 'ALL' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Semua ({items.length})
                </button>
                <button
                  type="button"
                  onClick={() => setStockFilter('ALERT')}
                  className={`px-3 py-1.5 font-medium whitespace-nowrap border-l border-slate-200 ${
                    stockFilter === 'ALERT' ? 'bg-amber-700 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Perlu Restok ({alertSummaries.length})
                </button>
              </div>
              {canCreateSku && (
                <button
                  type="button"
                  onClick={() => setShowNewSku((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Tambah SKU
                </button>
              )}
            </div>
          </div>

          {showNewSku && (
            <form
              onSubmit={handleAddSku}
              className="px-6 py-4 bg-slate-50 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-6 gap-3 items-end"
            >
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">SKU</label>
                <input
                  type="text"
                  required
                  placeholder="SKU-004"
                  value={newSku}
                  onChange={(e) => setNewSku(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Nama Barang</label>
                <input
                  type="text"
                  required
                  placeholder="Nama produk..."
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Satuan</label>
                <input
                  type="text"
                  required
                  value={newUnit}
                  onChange={(e) => setNewUnit(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Harga Jual (Rp)</label>
                <input
                  type="number"
                  min={0}
                  value={newSellPrice}
                  onChange={(e) => setNewSellPrice(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                />
              </div>
              <div className="flex gap-2 items-end">
                <div className="flex-1">
                  <label htmlFor="new-sku-min" className="block text-[11px] font-medium text-slate-600 mb-1">
                    Batas Min. (0 = nonaktif)
                  </label>
                  <input
                    id="new-sku-min"
                    type="number"
                    min={0}
                    placeholder="0"
                    value={newReorder}
                    onChange={(e) => setNewReorder(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                  />
                </div>
                <button
                  type="submit"
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap"
                >
                  Simpan
                </button>
              </div>
            </form>
          )}

          {filteredStockRows.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500 space-y-2">
              <Package className="w-6 h-6 mx-auto text-slate-400" />
              <div>
                {items.length === 0
                  ? 'Belum ada SKU/produk terdaftar pada akun ini. Klik "Tambah SKU" untuk menambahkan produk Anda.'
                  : 'Tidak ada barang pada filter ini.'}
              </div>
            </div>
          ) : (
            <>
              {/* Mobile Responsive Cards */}
              <div className="md:hidden divide-y divide-slate-200">
                {filteredStockRows.map((row) => {
                  const draftVal = editingMin[row.item.id] ?? String(row.item.reorderPoint);
                  const isDirty =
                    editingMin[row.item.id] !== undefined && Number(draftVal) !== row.item.reorderPoint;
                  const isConfirmingDelete = confirmDeleteItemId === row.item.id;
                  const deleteCheck = canDeleteInventoryItem(row.item.id, batches, stockMovements);

                  return (
                    <div key={row.item.id} className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-mono text-[11px] text-slate-500">{row.item.sku}</div>
                          <div className="text-sm font-semibold text-slate-900 truncate">
                            {row.item.name}
                          </div>
                        </div>
                        <span
                          className={`text-xs font-semibold shrink-0 ${
                            row.status === 'OUT_OF_STOCK'
                              ? 'text-red-700'
                              : row.status === 'LOW_STOCK'
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                          }`}
                        >
                          {row.status === 'OUT_OF_STOCK'
                            ? 'Habis'
                            : row.status === 'LOW_STOCK'
                            ? `Menipis (-${row.shortageQty})`
                            : 'Aman'}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 rounded-md p-2.5">
                        <div>
                          <div className="text-[11px] text-slate-500">Stok Tersedia</div>
                          <div className="font-mono tabular-nums font-semibold text-slate-900">
                            {row.currentStock} {row.item.unit}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500">Nilai FIFO</div>
                          <div className="font-mono tabular-nums font-semibold text-slate-900">
                            {formatIDR(row.fifoValue)}
                          </div>
                        </div>
                      </div>

                      {canEditMinStock && (
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <label htmlFor={`mob-min-${row.item.id}`} className="text-slate-600 font-medium">
                            Ubah Batas Min.:
                          </label>
                          <input
                            id={`mob-min-${row.item.id}`}
                            type="number"
                            min={0}
                            step="any"
                            value={draftVal}
                            onChange={(e) =>
                              setEditingMin((prev) => ({ ...prev, [row.item.id]: e.target.value }))
                            }
                            className="w-20 px-2 py-1 text-xs font-mono tabular-nums border border-slate-300 rounded bg-white"
                          />
                          {isDirty && (
                            <button
                              type="button"
                              disabled={savingItemId === row.item.id}
                              onClick={() => void handleSaveMinStock(row.item.id, row.item.reorderPoint)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded"
                            >
                              <Save className="w-3 h-3" />
                              Simpan
                            </button>
                          )}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <div className="inline-flex items-center gap-2">
                          {canStockIn && (
                            <button
                              type="button"
                              onClick={() =>
                                quickOpenMovement(
                                  row.item.id,
                                  'IN',
                                  row.shortageQty > 0 ? row.shortageQty + 10 : 20,
                                )
                              }
                              className="px-2.5 py-1 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded"
                            >
                              + Masuk
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => quickOpenMovement(row.item.id, 'OUT', 1)}
                            className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded"
                          >
                            - Keluar
                          </button>
                        </div>

                        {canDeleteSku && (isConfirmingDelete ? (
                          <div className="inline-flex items-center gap-1.5 bg-red-50 border border-red-200 rounded px-2 py-1">
                            <span className="text-[11px] text-red-800">Hapus?</span>
                            <button
                              type="button"
                              disabled={deletingItemId === row.item.id}
                              onClick={() => void handleDeleteSku(row.item.id)}
                              className="px-2 py-0.5 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded"
                            >
                              Ya, Hapus
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteItemId(null)}
                              className="px-1.5 py-0.5 text-[11px] text-slate-600"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              if (!deleteCheck.canDelete) {
                                notify('info', deleteCheck.reason ?? 'SKU sudah memiliki mutasi stok.');
                                return;
                              }
                              setConfirmDeleteItemId(row.item.id);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 border border-red-200 rounded"
                          >
                            <Trash2 className="w-3 h-3" />
                            Hapus SKU
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 text-left">
                      <th className="py-3 px-4 font-medium whitespace-nowrap">SKU</th>
                      <th className="py-3 px-4 font-medium">Nama Barang</th>
                      <th className="py-3 px-4 font-medium text-right whitespace-nowrap">Stok Tersedia</th>
                      <th className="py-3 px-4 font-medium whitespace-nowrap">Ubah Batas Min.</th>
                      <th className="py-3 px-4 font-medium text-right whitespace-nowrap">Nilai FIFO</th>
                      <th className="py-3 px-4 font-medium whitespace-nowrap">Status</th>
                      <th className="py-3 px-4 font-medium text-right whitespace-nowrap">Aksi &amp; Kelola</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredStockRows.map((row) => {
                      const draftVal = editingMin[row.item.id] ?? String(row.item.reorderPoint);
                      const isDirty = editingMin[row.item.id] !== undefined && Number(draftVal) !== row.item.reorderPoint;
                      const isConfirmingDelete = confirmDeleteItemId === row.item.id;
                      const deleteCheck = canDeleteInventoryItem(row.item.id, batches, stockMovements);

                      return (
                        <tr key={row.item.id} className="hover:bg-slate-50">
                          <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">
                            {row.item.sku}
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-900">{row.item.name}</div>
                            <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                              Harga rata-rata: {formatIDR(row.avgUnitCost)} / {row.item.unit}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                            {row.currentStock} {row.item.unit}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            {canEditMinStock ? (
                              <div className="inline-flex items-center gap-1.5">
                                <input
                                  type="number"
                                  min={0}
                                  step="any"
                                  aria-label={`Batas minimum ${row.item.sku}`}
                                  value={draftVal}
                                  onChange={(e) =>
                                    setEditingMin((prev) => ({
                                      ...prev,
                                      [row.item.id]: e.target.value,
                                    }))
                                  }
                                  className="w-20 px-2 py-1 text-xs font-mono tabular-nums border border-slate-300 rounded bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                                />
                                {isDirty && (
                                  <button
                                    type="button"
                                    disabled={savingItemId === row.item.id}
                                    onClick={() => void handleSaveMinStock(row.item.id, row.item.reorderPoint)}
                                    aria-label={`Simpan batas minimum ${row.item.sku}`}
                                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-white bg-sky-600 hover:bg-sky-700 rounded"
                                  >
                                    <Save className="w-3 h-3" />
                                    Simpan
                                  </button>
                                )}
                              </div>
                            ) : (
                              <span className="font-mono tabular-nums text-slate-600">
                                {row.item.reorderPoint} {row.item.unit}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                            {formatIDR(row.fifoValue)}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            {row.status === 'OUT_OF_STOCK' ? (
                              <span className="font-semibold text-red-700">Habis</span>
                            ) : row.status === 'LOW_STOCK' ? (
                              <span className="font-semibold text-amber-700">
                                Stok Menipis (-{row.shortageQty})
                              </span>
                            ) : (
                              <span className="font-medium text-emerald-700">Aman</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              {canStockIn && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      quickOpenMovement(
                                        row.item.id,
                                        'IN',
                                        row.shortageQty > 0 ? row.shortageQty + 10 : 20,
                                      )
                                    }
                                    className="text-xs font-medium text-emerald-700 hover:text-emerald-900"
                                  >
                                    + Masuk
                                  </button>
                                  <span className="text-slate-300">|</span>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() => quickOpenMovement(row.item.id, 'OUT', 1)}
                                className="text-xs font-medium text-slate-700 hover:text-slate-950"
                              >
                                - Keluar
                              </button>
                              {canDeleteSku && (
                                <>
                                  <span className="text-slate-300">|</span>
                                  {isConfirmingDelete ? (
                                    <span className="inline-flex items-center gap-1 bg-red-50 border border-red-200 rounded px-1.5 py-0.5">
                                      <button
                                        type="button"
                                        disabled={deletingItemId === row.item.id}
                                        onClick={() => void handleDeleteSku(row.item.id)}
                                        className="text-[11px] font-semibold text-red-700 hover:text-red-900"
                                      >
                                        {deletingItemId === row.item.id ? 'Menghapus...' : 'Ya, Hapus'}
                                      </button>
                                      <span className="text-slate-300">/</span>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteItemId(null)}
                                        className="text-[11px] font-medium text-slate-600 hover:text-slate-900"
                                      >
                                        Batal
                                      </button>
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (!deleteCheck.canDelete) {
                                          notify('info', deleteCheck.reason ?? 'SKU sudah memiliki mutasi stok.');
                                          return;
                                        }
                                        setConfirmDeleteItemId(row.item.id);
                                      }}
                                      title={deleteCheck.canDelete ? `Hapus ${row.item.sku}` : deleteCheck.reason}
                                      className="inline-flex items-center gap-1 text-xs font-medium text-red-700 hover:text-red-900"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                      Hapus SKU
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
          {hasMoreItems && (
            <div className="px-6 py-3 border-t border-slate-200 bg-slate-50 flex justify-center">
              <button
                type="button"
                disabled={loadingMoreItems}
                onClick={() => void loadMoreItems()}
                className="px-4 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-md disabled:opacity-50"
              >
                {loadingMoreItems ? 'Memuat SKU berikutnya...' : 'Muat Lebih Banyak SKU'}
              </button>
            </div>
          )}
        </section>
      )}

      {/* TAB 3: Laporan Mutasi Stok Harian */}
      {tab === 'mutations' && (
        <div className="space-y-6">
          {/* Header print title */}
          <div className="hidden print:block mb-4">
            <h2 className="text-lg font-bold text-slate-900">
              Laporan Mutasi Stok Harian — {activeCompany?.name}
            </h2>
            <p className="text-xs text-slate-600">
              Periode: {startDate} s.d. {endDate} · VentureLedger ERP by VentureAM Group
            </p>
          </div>

          {/* Filter & Action Toolbar */}
          <section className="bg-white border border-slate-200 rounded-lg p-5 no-print">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[0.75fr_1fr_1fr_1.3fr_0.9fr_auto] gap-3 items-end">
              <div>
                <label htmlFor="mut-year" className="block text-xs font-medium text-slate-700 mb-1">
                  Tahun Buku
                </label>
                <select
                  id="mut-year"
                  aria-label="Tahun buku mutasi stok"
                  value={fiscalYear}
                  onChange={(e) => {
                    const nextYear = Number(e.target.value);
                    setFiscalYear(nextYear);
                    setStartDate(`${nextYear}-01-01`);
                    setEndDate(`${nextYear}-12-31`);
                    setRekapPage(1);
                    setDetailPage(1);
                  }}
                  className="w-full px-3 py-2 text-xs font-mono font-semibold border border-slate-300 rounded-md bg-white"
                >
                  {availableFiscalYears.map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="mut-start" className="block text-xs font-medium text-slate-700 mb-1">
                  Dari Tanggal
                </label>
                <input
                  id="mut-start"
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    setRekapPage(1);
                    setDetailPage(1);
                  }}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label htmlFor="mut-end" className="block text-xs font-medium text-slate-700 mb-1">
                  Sampai Tanggal
                </label>
                <input
                  id="mut-end"
                  type="date"
                  value={endDate}
                  onChange={(e) => {
                    setEndDate(e.target.value);
                    setRekapPage(1);
                    setDetailPage(1);
                  }}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label htmlFor="mut-item" className="block text-xs font-medium text-slate-700 mb-1">
                  Barang (SKU)
                </label>
                <select
                  id="mut-item"
                  value={filterItemId}
                  onChange={(e) => {
                    setFilterItemId(e.target.value);
                    setRekapPage(1);
                    setDetailPage(1);
                  }}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
                >
                  <option value="ALL">Semua Barang ({items.length} SKU)</option>
                  {items.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.sku} — {i.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="mut-dir" className="block text-xs font-medium text-slate-700 mb-1">
                  Arah Mutasi
                </label>
                <select
                  id="mut-dir"
                  value={filterDirection}
                  onChange={(e) => {
                    setFilterDirection(e.target.value as 'ALL' | StockMovementDirection);
                    setRekapPage(1);
                    setDetailPage(1);
                  }}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
                >
                  <option value="ALL">Semua</option>
                  <option value="IN">Barang Masuk (+)</option>
                  <option value="OUT">Barang Keluar (-)</option>
                </select>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    exportStockMutationsCsv({
                      startDate,
                      endDate,
                      itemId: filterItemId,
                      direction: filterDirection,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Ekspor CSV
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!activeCompany) return;
                    if (!guardProAction('Unduh Laporan Mutasi Stok (PDF)')) return;
                    try {
                      downloadStockMutationPdf(activeCompany, mutationReport, startDate, endDate);
                      notify('success', 'Laporan Mutasi Stok Harian (PDF) berhasil diunduh.');
                    } catch (err) {
                      notify('error', err instanceof Error ? err.message : 'Gagal membuat file PDF.');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  Unduh PDF
                </button>
              </div>
            </div>
          </section>

          {/* Firestore Read Optimization Banner */}
          {mode === 'auth' && hasMoreStockMovements && (
            <div className="px-4 py-2.5 bg-sky-50 border border-sky-200 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs text-sky-900 no-print">
              <span>
                Menampilkan {effectiveMovementsForReport.length} mutasi terpaginasi untuk menghemat pembacaan Firestore.
              </span>
              <button
                type="button"
                disabled={loadingMoreStockMovements}
                onClick={() => void ensureAllStockMovementsLoaded()}
                className="px-3 py-1 font-semibold bg-white border border-sky-300 text-sky-800 hover:bg-sky-100 rounded-md disabled:opacity-50 whitespace-nowrap"
              >
                {loadingMoreStockMovements ? 'Memuat seluruh arsip...' : 'Muat Seluruh Arsip Mutasi'}
              </button>
            </div>
          )}

          {/* Totals Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 bg-white border border-slate-200 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
            <div className="p-4">
              <div className="text-[11px] font-medium text-slate-500">Total Barang Masuk</div>
              <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-emerald-700">
                +{mutationReport.totalQtyIn.toLocaleString('id-ID')} unit
              </div>
              <div className="text-xs font-mono tabular-nums text-slate-600">
                {formatIDR(mutationReport.totalValueIn)}
              </div>
            </div>
            <div className="p-4">
              <div className="text-[11px] font-medium text-slate-500">Total Barang Keluar</div>
              <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
                -{mutationReport.totalQtyOut.toLocaleString('id-ID')} unit
              </div>
              <div className="text-xs font-mono tabular-nums text-slate-600">
                {formatIDR(mutationReport.totalValueOut)}
              </div>
            </div>
            <div className="p-4">
              <div className="text-[11px] font-medium text-slate-500">Frekuensi Mutasi</div>
              <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
                {mutationReport.totalTransactions} transaksi
              </div>
              <div className="text-xs text-slate-500">
                {mutationReport.rows.length} baris rekap harian
              </div>
            </div>
          </div>

          {/* Table 1: Rekap Mutasi Harian */}
          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">Rekap Mutasi Stok Harian</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Menampilkan saldo awal, barang masuk, barang keluar, dan saldo akhir per tanggal per SKU.
              </p>
            </div>
            {paginatedRekap.pageItems.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Tidak ada pergerakan stok pada rentang tanggal &amp; filter yang dipilih.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 text-left">
                      <th className="py-2.5 px-4 font-medium whitespace-nowrap">Tanggal</th>
                      <th className="py-2.5 px-4 font-medium">SKU &amp; Nama Barang</th>
                      <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Stok Awal</th>
                      <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Masuk (+)</th>
                      <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Keluar (-)</th>
                      <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Stok Akhir</th>
                      <th className="py-2.5 px-4 font-medium text-right whitespace-nowrap">Nilai Masuk</th>
                      <th className="py-2.5 px-4 font-medium text-right whitespace-nowrap">Nilai Keluar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paginatedRekap.pageItems.map((r) => (
                      <tr key={`${r.date}-${r.itemId}`} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {r.date}
                        </td>
                        <td className="py-2.5 px-4">
                          <span className="font-mono text-slate-500 mr-1.5">{r.sku}</span>
                          <span className="font-medium text-slate-900">{r.itemName}</span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {r.openingStock} {r.unit}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-emerald-700 whitespace-nowrap">
                          {r.qtyIn > 0 ? `+${r.qtyIn}` : '0'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                          {r.qtyOut > 0 ? `-${r.qtyOut}` : '0'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                          {r.closingStock} {r.unit}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700 whitespace-nowrap">
                          {r.valueIn > 0 ? formatIDR(r.valueIn) : '-'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {r.valueOut > 0 ? formatIDR(r.valueOut) : '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <PaginationBar
              currentPage={paginatedRekap.safePage}
              totalPages={paginatedRekap.totalPages}
              totalItems={paginatedRekap.totalItems}
              startIndex={paginatedRekap.startIndex}
              endIndex={paginatedRekap.endIndex}
              pageSize={rekapPageSize}
              pageSizeOptions={[10, 15, 25, 50]}
              itemLabel="baris rekap"
              onPageChange={(nextPage) => setRekapPage(nextPage)}
              onPageSizeChange={(nextSize) => {
                setRekapPageSize(nextSize);
                setRekapPage(1);
              }}
            />
          </section>

          {/* Table 2: Rincian Transaksi Mutasi */}
          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">Rincian Transaksi Mutasi Stok</h3>
            </div>
            {(loadingStockMovements && stockMovements.length === 0) ||
            (loadingFilteredMovements && paginatedDetails.pageItems.length === 0) ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Memuat rincian transaksi mutasi stok...
              </div>
            ) : paginatedDetails.pageItems.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Belum ada rincian transaksi mutasi pada periode ini.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 text-left">
                      <th className="py-2.5 px-3.5 font-medium whitespace-nowrap">Tanggal</th>
                      <th className="py-2.5 px-3.5 font-medium whitespace-nowrap">No. Bukti</th>
                      <th className="py-2.5 px-3.5 font-medium">Barang</th>
                      <th className="py-2.5 px-3.5 font-medium whitespace-nowrap">Jenis</th>
                      <th className="py-2.5 px-3.5 font-medium text-right whitespace-nowrap">Qty</th>
                      <th className="py-2.5 px-3.5 font-medium text-right whitespace-nowrap">Total Nilai</th>
                      <th className="py-2.5 px-3.5 font-medium text-right whitespace-nowrap">Saldo Akhir</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paginatedDetails.pageItems.map((m) => (
                      <tr key={m.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3.5 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {m.movementDate}
                        </td>
                        <td className="py-2.5 px-3.5 font-mono text-slate-900 whitespace-nowrap">
                          {m.referenceNo}
                        </td>
                        <td className="py-2.5 px-3.5">
                          <div className="font-medium text-slate-900">
                            <span className="font-mono text-slate-500 mr-1">{m.sku}</span>
                            {m.itemName}
                          </div>
                          {m.notes && <div className="text-[11px] text-slate-500 truncate max-w-[260px]">{m.notes}</div>}
                        </td>
                        <td className="py-2.5 px-3.5 whitespace-nowrap text-slate-700">
                          {STOCK_REASON_LABELS[m.reason]}
                        </td>
                        <td
                          className={`py-2.5 px-3.5 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                            m.direction === 'IN' ? 'text-emerald-700' : 'text-slate-900'
                          }`}
                        >
                          {m.direction === 'IN' ? '+' : '-'}
                          {m.qty} {m.unit}
                        </td>
                        <td className="py-2.5 px-3.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {formatIDR(m.totalValue)}
                        </td>
                        <td className="py-2.5 px-3.5 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                          {m.balanceAfter} {m.unit}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <PaginationBar
              currentPage={paginatedDetails.safePage}
              totalPages={paginatedDetails.totalPages}
              totalItems={paginatedDetails.totalItems}
              startIndex={paginatedDetails.startIndex}
              endIndex={paginatedDetails.endIndex}
              pageSize={detailPageSize}
              pageSizeOptions={[10, 15, 25, 50]}
              itemLabel="mutasi"
              hasMoreServer={canLoadMoreMovementsFromServer}
              loadingMore={isLoadingMoreMovementsFromServer}
              onPageChange={(nextPage) => setDetailPage(nextPage)}
              onPageSizeChange={(nextSize) => {
                setDetailPageSize(nextSize);
                setDetailPage(1);
              }}
              onLoadNextFromServer={
                useServerMovementPagination
                  ? () => void loadNextFilteredMovementsPage()
                  : () => void loadNextUnfilteredMovementsPage()
              }
            />
          </section>
        </div>
      )}
    </div>
  );
};
