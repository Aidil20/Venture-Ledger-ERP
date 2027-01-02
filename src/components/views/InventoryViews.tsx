import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, FileDown, FileText, Plus, Printer, Receipt, RotateCcw, Search, Trash2, X } from 'lucide-react';
import { useErp } from '../../context/ErpContext';
import { hasPermission } from '../../shared/rbac';
import { computeReceiptPaymentSummary } from '../../shared/billing-docs';
import type { FirestoreCursor } from '../../lib/firestore-service';
import { downloadSalesInvoicePdf } from '../../lib/pdf-export';
import {
  buildSaleJournalLines,
  computeFifoConsumption,
  filterAndSummarizeSalesInvoices,
  formatIDR,
  mergePaginatedById,
  paginateItems,
  round2,
} from '../../shared/erp-engine';
import type { InventoryBatch, JournalEntry, PaymentMethod } from '../../shared/erp-types';
import { InvoicePrintView } from '../InvoicePrintView';
import { PaginationBar } from '../PaginationBar';
import { PeriodLockBanner } from '../PeriodLockBanner';
import { PurchaseReturnModal } from '../PurchaseReturnModal';
import { ReceiptPrintView } from '../ReceiptPrintView';
import { SalesReturnModal } from '../SalesReturnModal';

export const SalesView: React.FC = () => {
  const {
    mode,
    userRole,
    activeCompany,
    items,
    batches,
    stockMovements,
    ensureStockMovementsLoaded,
    journals,
    receivablesReport,
    hasMoreJournals,
    queryJournalsPage,
    submitSale,
    submitSalesReturn,
    findLockedPeriod,
    guardProAction,
    notify,
  } = useErp();

  const canCreateSale = hasPermission(userRole, 'sales', 'create');
  const canReturnSale = hasPermission(userRole, 'sales', 'return');

  const [invoiceNo, setInvoiceNo] = useState(
    () => `INV-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Date.now().toString().slice(-3)}`,
  );
  const [entryDate, setEntryDate] = useState(new Date().toISOString().slice(0, 10));
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('BANK');
  const [description, setDescription] = useState('');
  const [counterpartyName, setCounterpartyName] = useState('');
  const [counterpartyPhone, setCounterpartyPhone] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [cashReceivedInput, setCashReceivedInput] = useState('');
  const [lines, setLines] = useState<Array<{ sku: string; qty: number; unitPrice: number }>>(() => [
    {
      sku: items[0]?.sku ?? '',
      qty: 10,
      unitPrice: items[0]?.defaultSellingPrice ?? 140000,
    },
  ]);
  const [submitting, setSubmitting] = useState(false);
  const [lastSubmittedInvoice, setLastSubmittedInvoice] = useState<JournalEntry | null>(null);
  const [invoiceModalJournal, setInvoiceModalJournal] = useState<JournalEntry | null>(null);
  const [receiptModalJournal, setReceiptModalJournal] = useState<JournalEntry | null>(null);
  const [returnModalJournal, setReturnModalJournal] = useState<JournalEntry | null>(null);

  // Sales Invoice Audit search, filter & pagination state
  const [auditSearch, setAuditSearch] = useState('');
  const [auditPayment, setAuditPayment] = useState<'ALL' | PaymentMethod>('ALL');
  const [auditStartDate, setAuditStartDate] = useState('');
  const [auditEndDate, setAuditEndDate] = useState('');
  const [auditPage, setAuditPage] = useState(1);
  const [auditPageSize, setAuditPageSize] = useState(10);

  // Dedicated Firestore cursor-paginated SALE ledger when archive is partially loaded
  const [serverSalesJournals, setServerSalesJournals] = useState<JournalEntry[]>([]);
  const [serverSalesHasMore, setServerSalesHasMore] = useState(false);
  const [loadingServerSales, setLoadingServerSales] = useState(false);
  const salesCursorRef = useRef<FirestoreCursor>(null);
  const salesFilterKeyRef = useRef<string>('');

  const useServerSalesPagination = mode === 'auth' && hasMoreJournals;
  const latestJournalId = journals[0]?.id ?? '';
  const serverSalesKey = useServerSalesPagination
    ? `${activeCompany?.id ?? ''}:${auditStartDate}:${auditEndDate}:${auditPageSize}:${latestJournalId}`
    : '';

  useEffect(() => {
    if (!useServerSalesPagination || !serverSalesKey) {
      salesFilterKeyRef.current = '';
      salesCursorRef.current = null;
      setServerSalesJournals([]);
      setServerSalesHasMore(false);
      return;
    }

    let cancelled = false;
    salesFilterKeyRef.current = serverSalesKey;
    salesCursorRef.current = null;
    setServerSalesJournals([]);
    setLoadingServerSales(true);

    void queryJournalsPage({
      referenceType: 'SALE',
      startDate: auditStartDate || undefined,
      endDate: auditEndDate || undefined,
      cursor: null,
      pageSize: Math.max(20, auditPageSize),
    })
      .then((res) => {
        if (cancelled || salesFilterKeyRef.current !== serverSalesKey) return;
        setServerSalesJournals(res.items);
        salesCursorRef.current = res.nextCursor;
        setServerSalesHasMore(res.hasMore);
      })
      .finally(() => {
        if (!cancelled && salesFilterKeyRef.current === serverSalesKey) {
          setLoadingServerSales(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    useServerSalesPagination,
    serverSalesKey,
    auditStartDate,
    auditEndDate,
    auditPageSize,
    queryJournalsPage,
  ]);

  const loadNextSalesServerPage = useCallback(
    async (advancePage = true) => {
      if (!useServerSalesPagination || !salesCursorRef.current || loadingServerSales) {
        return;
      }
      const keySnapshot = serverSalesKey;
      setLoadingServerSales(true);
      try {
        const res = await queryJournalsPage({
          referenceType: 'SALE',
          startDate: auditStartDate || undefined,
          endDate: auditEndDate || undefined,
          cursor: salesCursorRef.current,
          pageSize: Math.max(20, auditPageSize),
        });
        if (salesFilterKeyRef.current !== keySnapshot) return;
        setServerSalesJournals((prev) => mergePaginatedById(prev, res.items));
        salesCursorRef.current = res.nextCursor;
        setServerSalesHasMore(res.hasMore);
        if (advancePage) {
          setAuditPage((p) => p + 1);
        }
      } finally {
        if (salesFilterKeyRef.current === keySnapshot) {
          setLoadingServerSales(false);
        }
      }
    },
    [
      useServerSalesPagination,
      loadingServerSales,
      serverSalesKey,
      queryJournalsPage,
      auditStartDate,
      auditEndDate,
      auditPageSize,
    ],
  );

  const preview = useMemo(() => {
    try {
      let totalRevenue = 0;
      let totalCogs = 0;
      const workingBatches = batches.map((b) => ({ ...b }));
      const detail: Array<{ sku: string; cogs: number; layers: number }> = [];

      for (const l of lines) {
        if (!l.sku || l.qty <= 0 || l.unitPrice <= 0) {
          return { error: 'Lengkapi SKU, kuantitas, dan harga jual pada seluruh baris.' };
        }
        const item = items.find((i) => i.sku === l.sku);
        if (!item) return { error: `SKU ${l.sku} tidak ditemukan.` };
        const fifo = computeFifoConsumption(
          workingBatches.filter((b) => b.itemId === item.id),
          l.qty,
        );
        for (const u of fifo.updatedBatches) {
          const target = workingBatches.find((b) => b.id === u.id);
          if (target) target.qtyRemaining = u.qtyRemaining;
        }
        totalRevenue += round2(l.qty * l.unitPrice);
        totalCogs += fifo.totalCogs;
        detail.push({ sku: l.sku, cogs: fifo.totalCogs, layers: fifo.allocations.length });
      }
      const journalLines = buildSaleJournalLines(totalRevenue, totalCogs, paymentMethod);
      return {
        totalRevenue,
        totalCogs,
        grossProfit: round2(totalRevenue - totalCogs),
        detail,
        journalLines,
        error: null,
      };
    } catch (err) {
      return { error: err instanceof Error ? err.message : 'Gagal menghitung FIFO.' };
    }
  }, [lines, items, batches, paymentMethod]);

  const cashSummaryPreview = useMemo(() => {
    if (preview.error || paymentMethod !== 'CASH') return null;
    const cashVal = cashReceivedInput.trim() ? Math.max(0, Number(cashReceivedInput) || 0) : undefined;
    return computeReceiptPaymentSummary({
      totalAmount: preview.totalRevenue ?? 0,
      paymentMethod: 'CASH',
      cashReceived: cashVal,
    });
  }, [preview, paymentMethod, cashReceivedInput]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreateSale) return;
    if (preview.error) {
      notify('error', preview.error);
      return;
    }
    if (!guardProAction('Terbitkan Faktur Penjualan POS')) return;
    setSubmitting(true);
    try {
      const currentInvoiceNo = invoiceNo.trim();
      const currentLines = lines.map((l) => {
        const it = items.find((i) => i.sku === l.sku);
        return {
          sku: l.sku,
          itemName: it?.name ?? l.sku,
          qty: l.qty,
          unit: it?.unit ?? 'Pcs',
          unitPrice: l.unitPrice,
        };
      });
      const totalAmount = preview.totalRevenue ?? currentLines.reduce((s, l) => s + l.qty * l.unitPrice, 0);
      const parsedCashReceived =
        paymentMethod === 'CASH' && cashReceivedInput.trim()
          ? Math.max(0, Number(cashReceivedInput) || 0)
          : undefined;

      const resolvedCustomer = counterpartyName.trim() || description.trim() || undefined;
      const createdJournal = await submitSale({
        invoiceNo: currentInvoiceNo,
        entryDate,
        paymentMethod,
        description,
        counterpartyName: resolvedCustomer,
        counterpartyPhone:
          paymentMethod === 'CREDIT' && counterpartyPhone.trim()
            ? counterpartyPhone.trim()
            : undefined,
        dueDate: paymentMethod === 'CREDIT' ? dueDate.trim() || undefined : undefined,
        cashReceived: parsedCashReceived,
        items: lines,
      });

      if (createdJournal) {
        setLastSubmittedInvoice(createdJournal);
      }

      if (activeCompany) {
        try {
          const fileName = downloadSalesInvoicePdf(activeCompany, {
            invoiceNo: currentInvoiceNo,
            entryDate,
            paymentMethod,
            customerNote: resolvedCustomer || description,
            lines: currentLines,
            totalAmount,
          });
          notify('success', `Bukti penjualan PDF (${fileName}) otomatis diunduh.`);
        } catch (pdfErr) {
          notify('error', pdfErr instanceof Error ? pdfErr.message : 'Gagal membuat file invoice PDF.');
        }
      }

      setInvoiceNo(
        `INV-${entryDate.replace(/-/g, '')}-${Math.floor(100 + Math.random() * 899)}`,
      );
      setDescription('');
      setCounterpartyName('');
      setCounterpartyPhone('');
      setDueDate('');
      setCashReceivedInput('');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Penjualan gagal disimpan.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRedownloadInvoice = async (j: JournalEntry) => {
    if (!activeCompany) return;
    if (!guardProAction('Unduh Invoice Penjualan (PDF)')) return;
    const rev = j.lines.filter((l) => l.accountCode === '4101').reduce((s, l) => s + l.credit, 0);
    const detectedPayment: PaymentMethod = j.lines.some((l) => l.accountCode === '1201' && l.debit > 0)
      ? 'CREDIT'
      : j.lines.some((l) => l.accountCode === '1101' && l.debit > 0)
      ? 'CASH'
      : 'BANK';
    const movs =
      stockMovements.length > 0 ? stockMovements : await ensureStockMovementsLoaded();
    const matchedMovs = movs.filter(
      (m) => m.direction === 'OUT' && m.reason === 'SALE' && (m.journalEntryId === j.id || m.referenceNo === j.referenceNo),
    );
    const invoiceLines =
      matchedMovs.length > 0
        ? matchedMovs.map((m) => {
            const it = items.find((i) => i.id === m.itemId || i.sku === m.sku);
            const fallbackPrice =
              matchedMovs.length === 1 && m.qty > 0
                ? round2(rev / m.qty)
                : it?.defaultSellingPrice ?? m.unitCost;
            return {
              sku: m.sku,
              itemName: m.itemName,
              qty: m.qty,
              unit: m.unit,
              unitPrice: fallbackPrice,
            };
          })
        : [
            {
              sku: '-',
              itemName: j.description || 'Penjualan Barang Dagang',
              qty: 1,
              unit: 'Paket',
              unitPrice: rev,
            },
          ];

    try {
      const fileName = downloadSalesInvoicePdf(activeCompany, {
        invoiceNo: j.referenceNo,
        entryDate: j.entryDate,
        paymentMethod: detectedPayment,
        customerNote: j.description,
        lines: invoiceLines,
        totalAmount: rev,
      });
      notify('success', `Invoice PDF (${fileName}) berhasil diunduh.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal membuat file invoice PDF.');
    }
  };

  const sourceSalesJournals = useMemo(() => {
    if (!useServerSalesPagination) return journals;
    const localSales = journals.filter((j) => j.referenceType === 'SALE');
    return mergePaginatedById(localSales, serverSalesJournals);
  }, [useServerSalesPagination, journals, serverSalesJournals]);

  const auditSummary = useMemo(
    () =>
      filterAndSummarizeSalesInvoices(sourceSalesJournals, {
        searchQuery: auditSearch,
        paymentMethod: auditPayment,
        startDate: auditStartDate,
        endDate: auditEndDate,
      }),
    [sourceSalesJournals, auditSearch, auditPayment, auditStartDate, auditEndDate],
  );

  const paginatedInvoices = useMemo(
    () => paginateItems(auditSummary.invoices, auditPage, auditPageSize),
    [auditSummary.invoices, auditPage, auditPageSize],
  );

  const hasActiveAuditFilter =
    Boolean(auditSearch.trim()) ||
    auditPayment !== 'ALL' ||
    Boolean(auditStartDate) ||
    Boolean(auditEndDate);

  const resetAuditFilters = () => {
    setAuditSearch('');
    setAuditPayment('ALL');
    setAuditStartDate('');
    setAuditEndDate('');
    setAuditPage(1);
  };

  return (
    <div className="space-y-6">
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">
            Faktur Penjualan Stok (POS &amp; Auto-HPP FIFO)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Sistem otomatis memotong stok dari layer pembelian tertua dan memposting 4 baris jurnal seimbang.
          </p>
        </div>

        {lastSubmittedInvoice && (
          <div className="mx-6 mt-5 p-4 bg-emerald-50 border border-emerald-200 rounded-lg flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-emerald-950">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">
                  Faktur <span className="font-mono">{lastSubmittedInvoice.referenceNo}</span> berhasil dicatat!
                </div>
                <div className="text-emerald-800 mt-0.5">
                  Cetak struk kasir (58mm/80mm) atau faktur A4 resmi langsung dari sini.
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setReceiptModalJournal(lastSubmittedInvoice)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap"
              >
                <Receipt className="w-3.5 h-3.5" />
                Cetak Struk Thermal
              </button>
              <button
                type="button"
                onClick={() => setInvoiceModalJournal(lastSubmittedInvoice)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                Cetak Invoice A4
              </button>
              <button
                type="button"
                aria-label="Tutup banner cetak"
                onClick={() => setLastSubmittedInvoice(null)}
                className="p-1.5 text-emerald-800 hover:text-emerald-950"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {!canCreateSale ? (
          <div className="p-6 text-xs text-amber-900 bg-amber-50/70">
            Peran <strong>Akuntan</strong> memiliki akses baca &amp; cetak dokumen POS. Pembuatan
            faktur penjualan baru hanya tersedia untuk Owner atau Kasir.
          </div>
        ) : (
        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          <PeriodLockBanner lockedPeriod={findLockedPeriod(entryDate)} />
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div>
              <label htmlFor="sale-inv" className="block text-xs font-medium text-slate-700 mb-1">
                No. Faktur
              </label>
              <input
                id="sale-inv"
                type="text"
                required
                value={invoiceNo}
                onChange={(e) => setInvoiceNo(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="sale-date" className="block text-xs font-medium text-slate-700 mb-1">
                Tanggal Transaksi
              </label>
              <input
                id="sale-date"
                type="date"
                required
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="sale-pay" className="block text-xs font-medium text-slate-700 mb-1">
                Metode Pembayaran
              </label>
              <select
                id="sale-pay"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
              >
                <option value="BANK">Transfer Bank (1102)</option>
                <option value="CASH">Kas Tunai (1101)</option>
                <option value="CREDIT">Tempo / Piutang Pelanggan (1201)</option>
              </select>
            </div>
            <div>
              <label htmlFor="sale-desc" className="block text-xs font-medium text-slate-700 mb-1">
                Catatan / Keterangan
              </label>
              <input
                id="sale-desc"
                type="text"
                placeholder="Catatan penjualan..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
          </div>

          {paymentMethod === 'CASH' && (
            <div className="p-4 bg-emerald-50/60 border border-emerald-200 rounded-md grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
              <div>
                <label htmlFor="sale-cash-received" className="block text-xs font-medium text-slate-800 mb-1">
                  Uang Tunai Diterima (Rp, Opsional untuk Struk)
                </label>
                <input
                  id="sale-cash-received"
                  type="number"
                  min={0}
                  placeholder={String(preview.totalRevenue ?? 0)}
                  value={cashReceivedInput}
                  onChange={(e) => setCashReceivedInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md bg-white"
                />
              </div>
              <div className="text-xs font-mono tabular-nums space-y-0.5">
                <div className="text-slate-600">Kembalian Otomatis:</div>
                <div className="text-base font-bold text-emerald-800">
                  {cashSummaryPreview ? formatIDR(cashSummaryPreview.changeAmount) : 'Rp 0'}
                </div>
              </div>
            </div>
          )}

          {paymentMethod === 'CREDIT' && (
            <div className="p-4 bg-sky-50/70 border border-sky-200 rounded-md grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="sale-customer" className="block text-xs font-medium text-slate-800 mb-1">
                  Nama Pelanggan (Buku Piutang 1201)
                </label>
                <input
                  id="sale-customer"
                  type="text"
                  placeholder="Contoh: PT Mitra Horeca Nusantara"
                  value={counterpartyName}
                  onChange={(e) => setCounterpartyName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                />
              </div>
              <div>
                <label htmlFor="sale-wa" className="block text-xs font-medium text-slate-800 mb-1">
                  No. WA Pelanggan (Opsional)
                </label>
                <input
                  id="sale-wa"
                  type="tel"
                  placeholder="Mis. 081234567890"
                  value={counterpartyPhone}
                  onChange={(e) => setCounterpartyPhone(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md bg-white"
                />
              </div>
              <div>
                <label htmlFor="sale-due" className="block text-xs font-medium text-slate-800 mb-1">
                  Tanggal Jatuh Tempo Piutang (Opsional)
                </label>
                <input
                  id="sale-due"
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                />
              </div>
            </div>
          )}

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">Rincian Barang Terjual</span>
              <button
                type="button"
                onClick={() =>
                  setLines((prev) => [
                    ...prev,
                    {
                      sku: items[0]?.sku ?? '',
                      qty: 1,
                      unitPrice: items[0]?.defaultSellingPrice ?? 0,
                    },
                  ])
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-sky-700 bg-sky-50 hover:bg-sky-100 rounded-md"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Baris
              </button>
            </div>

            {lines.map((line, idx) => {
              const found = items.find((i) => i.sku === line.sku);
              const stock = found
                ? batches.filter((b) => b.itemId === found.id).reduce((s, b) => s + b.qtyRemaining, 0)
                : 0;
              return (
                <div key={idx} className="grid grid-cols-12 gap-2.5 items-start">
                  <select
                    aria-label={`SKU baris ${idx + 1}`}
                    value={line.sku}
                    onChange={(e) => {
                      const sku = e.target.value;
                      const it = items.find((i) => i.sku === sku);
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx
                            ? { ...l, sku, unitPrice: it?.defaultSellingPrice ?? l.unitPrice }
                            : l,
                        ),
                      );
                    }}
                    className="col-span-5 px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white"
                  >
                    <option value="">Pilih SKU</option>
                    {items.map((it) => (
                      <option key={it.id} value={it.sku}>
                        {it.sku} — {it.name}
                      </option>
                    ))}
                  </select>
                  <div className="col-span-2">
                    <input
                      type="number"
                      min={1}
                      step="any"
                      aria-label={`Kuantitas baris ${idx + 1}`}
                      value={line.qty}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((l, i) => (i === idx ? { ...l, qty: Number(e.target.value) } : l)),
                        )
                      }
                      className="w-full px-2.5 py-2 text-xs font-mono tabular-nums border border-slate-300 rounded-md"
                    />
                    <span className="block text-[10px] text-slate-500 mt-0.5">Sisa: {stock}</span>
                  </div>
                  <input
                    type="number"
                    min={1}
                    aria-label={`Harga satuan baris ${idx + 1}`}
                    value={line.unitPrice}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx ? { ...l, unitPrice: Number(e.target.value) } : l,
                        ),
                      )
                    }
                    className="col-span-3 px-2.5 py-2 text-xs font-mono tabular-nums border border-slate-300 rounded-md"
                  />
                  <div className="col-span-1 text-right text-xs font-mono tabular-nums text-slate-700 hidden sm:block">
                    {formatIDR(line.qty * line.unitPrice).replace('Rp ', '')}
                  </div>
                  <button
                    type="button"
                    disabled={lines.length <= 1}
                    aria-label={`Hapus baris ${idx + 1}`}
                    onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                    className="col-span-1 flex justify-center p-1.5 text-slate-400 hover:text-red-600 disabled:opacity-30"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>

          <div className="p-4 bg-slate-50 border border-slate-200 rounded-md text-xs space-y-2">
            {preview.error ? (
              <div className="text-red-700">{preview.error}</div>
            ) : (
              <>
                <div className="flex flex-wrap gap-x-6 gap-y-1 font-mono tabular-nums">
                  <span>
                    Total Penjualan: <strong className="text-slate-900">{formatIDR(preview.totalRevenue ?? 0)}</strong>
                  </span>
                  <span>
                    HPP FIFO Otomatis: <strong className="text-slate-900">{formatIDR(preview.totalCogs ?? 0)}</strong>
                  </span>
                  <span>
                    Laba Kotor: <strong className="text-emerald-700">{formatIDR(preview.grossProfit ?? 0)}</strong>
                  </span>
                </div>
                <div className="text-slate-600 font-mono tabular-nums">
                  {preview.journalLines?.map((jl, i) => (
                    <span key={i} className="mr-3">
                      {jl.debit > 0
                        ? `(D) ${jl.accountCode} ${formatIDR(jl.debit)}`
                        : `(K) ${jl.accountCode} ${formatIDR(jl.credit)}`}
                    </span>
                  ))}
                </div>
              </>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting || Boolean(findLockedPeriod(entryDate)) || Boolean(preview.error)}
            className="px-5 py-2.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-md"
          >
            {submitting ? 'Memproses...' : 'Terbitkan Faktur & Posting 4 Baris Jurnal'}
          </button>
        </form>
        )}
      </section>

      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Riwayat &amp; Audit Faktur Penjualan ({auditSummary.totalCount}
              {useServerSalesPagination && serverSalesHasMore ? '+' : ''})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Cari faktur terbit berdasarkan nomor faktur, keterangan pelanggan, metode bayar, atau rentang tanggal untuk keperluan audit.
            </p>
          </div>

          {hasActiveAuditFilter && (
            <button
              type="button"
              onClick={resetAuditFilters}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md self-start lg:self-auto whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Filter
            </button>
          )}
        </div>

        {/* Audit Search & Filter Bar */}
        <div className="px-6 py-3.5 bg-slate-50/70 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1.8fr_1.1fr_0.9fr_0.9fr] gap-3 items-end">
          <div>
            <label htmlFor="audit-sale-search" className="block text-[11px] font-medium text-slate-600 mb-1">
              Cari No. Faktur / Pelanggan / Nominal
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="audit-sale-search"
                type="search"
                aria-label="Cari riwayat faktur penjualan"
                placeholder="Cari no. faktur, pelanggan, atau nominal..."
                value={auditSearch}
                onChange={(e) => {
                  setAuditSearch(e.target.value);
                  setAuditPage(1);
                }}
                className="w-full pl-8 pr-8 py-1.5 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
              {auditSearch && (
                <button
                  type="button"
                  aria-label="Hapus pencarian faktur"
                  onClick={() => {
                    setAuditSearch('');
                    setAuditPage(1);
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div>
            <label htmlFor="audit-sale-pay" className="block text-[11px] font-medium text-slate-600 mb-1">
              Metode Pembayaran
            </label>
            <select
              id="audit-sale-pay"
              value={auditPayment}
              onChange={(e) => {
                setAuditPayment(e.target.value as 'ALL' | PaymentMethod);
                setAuditPage(1);
              }}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
            >
              <option value="ALL">Semua Metode</option>
              <option value="BANK">Transfer Bank (1102)</option>
              <option value="CASH">Kas Tunai (1101)</option>
              <option value="CREDIT">Tempo / Piutang Pelanggan (1201)</option>
            </select>
          </div>

          <div>
            <label htmlFor="audit-sale-start" className="block text-[11px] font-medium text-slate-600 mb-1">
              Dari Tanggal
            </label>
            <input
              id="audit-sale-start"
              type="date"
              value={auditStartDate}
              onChange={(e) => {
                setAuditStartDate(e.target.value);
                setAuditPage(1);
              }}
              className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <div>
            <label htmlFor="audit-sale-end" className="block text-[11px] font-medium text-slate-600 mb-1">
              Sampai Tanggal
            </label>
            <input
              id="audit-sale-end"
              type="date"
              value={auditEndDate}
              onChange={(e) => {
                setAuditEndDate(e.target.value);
                setAuditPage(1);
              }}
              className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>
        </div>

        {/* Audit Summary Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-slate-200 border-b border-slate-200">
          <div className="px-5 py-3 bg-white">
            <div className="text-[11px] font-medium text-slate-500">Faktur Terfilter</div>
            <div className="mt-0.5 text-sm font-semibold font-mono tabular-nums text-slate-900">
              {auditSummary.totalCount} faktur
            </div>
          </div>
          <div className="px-5 py-3 bg-white">
            <div className="text-[11px] font-medium text-slate-500">Total Penjualan</div>
            <div className="mt-0.5 text-sm font-semibold font-mono tabular-nums text-slate-900">
              {formatIDR(auditSummary.totalRevenue)}
            </div>
          </div>
          <div className="px-5 py-3 bg-white">
            <div className="text-[11px] font-medium text-slate-500">Total HPP FIFO</div>
            <div className="mt-0.5 text-sm font-semibold font-mono tabular-nums text-slate-700">
              {formatIDR(auditSummary.totalCogs)}
            </div>
          </div>
          <div className="px-5 py-3 bg-white">
            <div className="text-[11px] font-medium text-slate-500">Total Laba Kotor</div>
            <div className="mt-0.5 text-sm font-semibold font-mono tabular-nums text-emerald-700">
              {formatIDR(auditSummary.totalGrossProfit)}
            </div>
          </div>
        </div>

        {/* Firestore Archive Helper when searching partial server cache */}
        {useServerSalesPagination && serverSalesHasMore && auditSearch.trim() && (
          <div className="px-6 py-2.5 bg-sky-50 border-b border-sky-200 flex flex-wrap items-center justify-between gap-2 text-xs text-sky-900">
            <span>
              Pencarian memeriksa faktur penjualan yang termuat untuk menghemat kuota Firestore.
            </span>
            <button
              type="button"
              disabled={loadingServerSales}
              onClick={() => void loadNextSalesServerPage(false)}
              className="px-3 py-1 font-semibold bg-white border border-sky-300 text-sky-800 hover:bg-sky-100 rounded-md disabled:opacity-50 whitespace-nowrap"
            >
              {loadingServerSales ? 'Memuat faktur...' : 'Muat Faktur Lebih Lama'}
            </button>
          </div>
        )}

        {loadingServerSales && paginatedInvoices.pageItems.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Memuat riwayat faktur penjualan dari Firestore...
          </div>
        ) : paginatedInvoices.pageItems.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            {hasActiveAuditFilter
              ? 'Tidak ada faktur penjualan yang cocok dengan kriteria pencarian audit.'
              : 'Belum ada faktur penjualan tercatat.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                  <th className="py-2.5 px-4 font-medium whitespace-nowrap">Tanggal</th>
                  <th className="py-2.5 px-4 font-medium whitespace-nowrap">No. Faktur</th>
                  <th className="py-2.5 px-4 font-medium whitespace-nowrap">Metode</th>
                  <th className="py-2.5 px-4 font-medium">Keterangan / Pelanggan</th>
                  <th className="py-2.5 px-4 font-medium text-right whitespace-nowrap">Penjualan</th>
                  <th className="py-2.5 px-4 font-medium text-right whitespace-nowrap">HPP FIFO</th>
                  <th className="py-2.5 px-4 font-medium text-right whitespace-nowrap">Laba Kotor</th>
                  <th className="py-2.5 px-4 font-medium text-right whitespace-nowrap">Invoice</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedInvoices.pageItems.map(({ journal: j, paymentMethod: pay, revenue: rev, cogs: hpp, grossProfit }) => (
                  <tr key={j.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">{j.entryDate}</td>
                    <td className="py-2.5 px-4 font-mono font-medium text-slate-900 whitespace-nowrap">{j.referenceNo}</td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span
                        className={`font-medium ${
                          pay === 'CREDIT'
                            ? 'text-amber-700'
                            : pay === 'CASH'
                            ? 'text-emerald-700'
                            : 'text-sky-700'
                        }`}
                      >
                        {pay === 'CREDIT' ? 'Piutang' : pay === 'CASH' ? 'Kas Tunai' : 'Transfer Bank'}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-slate-700">
                      {j.counterpartyName && (
                        <div className="font-medium text-slate-900">
                          {j.counterpartyName}
                          {j.dueDate && (
                            <span className="ml-2 text-[11px] font-mono text-amber-700">
                              (JT: {j.dueDate})
                            </span>
                          )}
                        </div>
                      )}
                      <div>{j.description}</div>
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-right font-medium text-slate-900 whitespace-nowrap">
                      {formatIDR(rev)}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-600 whitespace-nowrap">
                      {formatIDR(hpp)}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-right font-medium text-emerald-700 whitespace-nowrap">
                      {formatIDR(grossProfit)}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5 justify-end">
                        <button
                          type="button"
                          onClick={() => setReceiptModalJournal(j)}
                          aria-label={`Struk ${j.referenceNo}`}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md"
                        >
                          <Receipt className="w-3 h-3" />
                          Struk
                        </button>
                        <button
                          type="button"
                          onClick={() => setInvoiceModalJournal(j)}
                          aria-label={`Cetak A4 ${j.referenceNo}`}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-sky-800 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-md"
                        >
                          <FileText className="w-3 h-3" />
                          A4
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRedownloadInvoice(j)}
                          aria-label={`Unduh PDF ${j.referenceNo}`}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md"
                        >
                          <FileDown className="w-3 h-3" />
                          PDF
                        </button>
                        {canReturnSale && (
                          <button
                            type="button"
                            onClick={() => {
                              if (!guardProAction('Catat Retur Penjualan')) return;
                              setReturnModalJournal(j);
                            }}
                            aria-label={`Catat Retur ${j.referenceNo}`}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-md"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Catat Retur
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <PaginationBar
          currentPage={paginatedInvoices.safePage}
          totalPages={paginatedInvoices.totalPages}
          totalItems={paginatedInvoices.totalItems}
          startIndex={paginatedInvoices.startIndex}
          endIndex={paginatedInvoices.endIndex}
          pageSize={auditPageSize}
          pageSizeOptions={[10, 20, 50]}
          itemLabel="faktur"
          hasMoreServer={useServerSalesPagination && serverSalesHasMore && !auditSearch.trim()}
          loadingMore={loadingServerSales}
          onPageChange={(nextPage) => setAuditPage(nextPage)}
          onPageSizeChange={(nextSize) => {
            setAuditPageSize(nextSize);
            setAuditPage(1);
          }}
          onLoadNextFromServer={() => void loadNextSalesServerPage(true)}
        />
      </section>

      <InvoicePrintView
        open={Boolean(invoiceModalJournal)}
        journal={invoiceModalJournal}
        company={activeCompany}
        items={items}
        stockMovements={stockMovements}
        receivableItem={
          invoiceModalJournal
            ? receivablesReport.items.find((r) => r.journalId === invoiceModalJournal.id) ?? null
            : null
        }
        onClose={() => setInvoiceModalJournal(null)}
        onEnsureStockMovements={ensureStockMovementsLoaded}
        onNotify={notify}
      />

      <ReceiptPrintView
        open={Boolean(receiptModalJournal)}
        journal={receiptModalJournal}
        company={activeCompany}
        items={items}
        stockMovements={stockMovements}
        onClose={() => setReceiptModalJournal(null)}
        onEnsureStockMovements={ensureStockMovementsLoaded}
      />

      <SalesReturnModal
        open={Boolean(returnModalJournal)}
        saleJournal={returnModalJournal}
        items={items}
        batches={batches}
        stockMovements={stockMovements}
        onClose={() => setReturnModalJournal(null)}
        onEnsureStockMovements={ensureStockMovementsLoaded}
        onSubmit={submitSalesReturn}
        onNotify={notify}
        onFindLockedPeriod={findLockedPeriod}
      />
    </div>
  );
};

export const PurchasesView: React.FC = () => {
  const {
    userRole,
    items,
    batches,
    journals,
    submitPurchase,
    submitPurchaseReturn,
    addInventoryItem,
    findLockedPeriod,
    guardProAction,
    notify,
  } = useErp();

  const canReturnPurchase = hasPermission(userRole, 'purchases', 'return');
  const [returnBatch, setReturnBatch] = useState<InventoryBatch | null>(null);

  const [itemId, setItemId] = useState(items[0]?.id ?? '');
  const [entryDate, setEntryDate] = useState(new Date().toISOString().slice(0, 10));
  const [referenceNo, setReferenceNo] = useState(
    () => `PO-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Date.now().toString().slice(-3)}`,
  );
  const [qty, setQty] = useState(100);
  const [unitCost, setUnitCost] = useState(85000);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CREDIT');
  const [counterpartyName, setCounterpartyName] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Add SKU form
  const [newSku, setNewSku] = useState('');
  const [newName, setNewName] = useState('');
  const [newUnit, setNewUnit] = useState('Kg');
  const [newPrice, setNewPrice] = useState(100000);
  const [newMinStock, setNewMinStock] = useState(0);

  const selectedItemId = itemId || items[0]?.id || '';

  const handlePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItemId) {
      notify('error', 'Tambahkan minimal 1 SKU barang terlebih dahulu.');
      return;
    }
    if (!guardProAction('Catat Pembelian Stok FIFO')) return;
    setSubmitting(true);
    try {
      await submitPurchase({
        itemId: selectedItemId,
        entryDate,
        referenceNo,
        qty,
        unitCost,
        paymentMethod,
        counterpartyName: counterpartyName.trim() || undefined,
        dueDate: paymentMethod === 'CREDIT' ? dueDate.trim() || undefined : undefined,
      });
      setReferenceNo(
        `PO-${entryDate.replace(/-/g, '')}-${Math.floor(100 + Math.random() * 899)}`,
      );
      setCounterpartyName('');
      setDueDate('');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal menyimpan pembelian.');
    } finally {
      setSubmitting(false);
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
        defaultSellingPrice: newPrice,
        reorderPoint: newMinStock,
      });
      setNewSku('');
      setNewName('');
      setNewMinStock(0);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal menambah SKU.');
    }
  };

  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="text-base font-semibold text-slate-900">
              Catat Pembelian Stok (Tambah Layer FIFO)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Otomatis memposting (D) Persediaan 1301 vs (K) Kas / Bank / Utang Usaha 2101.
            </p>
          </div>
          <form onSubmit={handlePurchase} className="p-6 space-y-4">
            <PeriodLockBanner lockedPeriod={findLockedPeriod(entryDate)} />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label htmlFor="po-item" className="block text-xs font-medium text-slate-700 mb-1">
                  Barang (SKU)
                </label>
                <select
                  id="po-item"
                  value={selectedItemId}
                  onChange={(e) => setItemId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  {items.length === 0 && <option value="">Belum ada SKU</option>}
                  {items.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.sku} — {i.name} ({i.unit})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="po-ref" className="block text-xs font-medium text-slate-700 mb-1">
                  No. PO / Pembelian
                </label>
                <input
                  id="po-ref"
                  type="text"
                  required
                  value={referenceNo}
                  onChange={(e) => setReferenceNo(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label htmlFor="po-date" className="block text-xs font-medium text-slate-700 mb-1">
                  Tanggal Terima
                </label>
                <input
                  id="po-date"
                  type="date"
                  required
                  value={entryDate}
                  onChange={(e) => setEntryDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label htmlFor="po-qty" className="block text-xs font-medium text-slate-700 mb-1">
                  Kuantitas Masuk
                </label>
                <input
                  id="po-qty"
                  type="number"
                  min={1}
                  step="any"
                  required
                  value={qty}
                  onChange={(e) => setQty(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label htmlFor="po-cost" className="block text-xs font-medium text-slate-700 mb-1">
                  Harga Beli Satuan (Rp)
                </label>
                <input
                  id="po-cost"
                  type="number"
                  min={1}
                  required
                  value={unitCost}
                  onChange={(e) => setUnitCost(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="po-pay" className="block text-xs font-medium text-slate-700 mb-1">
                  Sumber Pembayaran
                </label>
                <select
                  id="po-pay"
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  <option value="CREDIT">Utang Usaha / Tempo (2101)</option>
                  <option value="BANK">Transfer Bank (1102)</option>
                  <option value="CASH">Kas Tunai (1101)</option>
                </select>
              </div>
              <div>
                <label htmlFor="po-supplier" className="block text-xs font-medium text-slate-700 mb-1">
                  Nama Supplier (Opsional)
                </label>
                <input
                  id="po-supplier"
                  type="text"
                  placeholder="Contoh: PT Roastery Gayo Sejahtera"
                  value={counterpartyName}
                  onChange={(e) => setCounterpartyName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label htmlFor="po-due" className="block text-xs font-medium text-slate-700 mb-1">
                  Tanggal Jatuh Tempo {paymentMethod === 'CREDIT' ? '(Utang 2101)' : '(Opsional)'}
                </label>
                <input
                  id="po-due"
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
            </div>
            <div className="flex items-center justify-between pt-2">
              <div className="text-xs font-mono tabular-nums text-slate-700">
                Nilai Layer: <strong className="text-slate-900">{formatIDR(qty * unitCost)}</strong>
              </div>
              <button
                type="submit"
                disabled={submitting || Boolean(findLockedPeriod(entryDate)) || !selectedItemId}
                className="px-5 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-md"
              >
                {submitting ? 'Menyimpan...' : 'Simpan Layer FIFO & Jurnal'}
              </button>
            </div>
          </form>
        </section>

        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">Tambah Master SKU Baru</h3>
          </div>
          <form onSubmit={handleAddSku} className="p-6 space-y-3.5">
            <div>
              <label htmlFor="sku-code" className="block text-xs font-medium text-slate-700 mb-1">
                Kode SKU
              </label>
              <input
                id="sku-code"
                type="text"
                required
                placeholder="SKU-004"
                value={newSku}
                onChange={(e) => setNewSku(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="sku-name" className="block text-xs font-medium text-slate-700 mb-1">
                Nama Barang
              </label>
              <input
                id="sku-name"
                type="text"
                required
                placeholder="Biji Kopi Toraja 1Kg"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label htmlFor="sku-unit" className="block text-xs font-medium text-slate-700 mb-1">
                  Satuan
                </label>
                <input
                  id="sku-unit"
                  type="text"
                  required
                  value={newUnit}
                  onChange={(e) => setNewUnit(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label htmlFor="sku-price" className="block text-xs font-medium text-slate-700 mb-1">
                  Harga Jual (Rp)
                </label>
                <input
                  id="sku-price"
                  type="number"
                  min={0}
                  required
                  value={newPrice}
                  onChange={(e) => setNewPrice(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label htmlFor="sku-min" className="block text-xs font-medium text-slate-700 mb-1">
                  Batas Min.
                </label>
                <input
                  id="sku-min"
                  type="number"
                  min={0}
                  placeholder="0"
                  title="Opsional. Isi 0 jika tidak ingin peringatan stok minimum."
                  value={newMinStock}
                  onChange={(e) => setNewMinStock(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
                />
              </div>
            </div>
            <p className="text-[11px] text-slate-500">
              Batas minimum default <strong>0</strong> (opsional, tidak memicu notifikasi sebelum diisi).
            </p>
            <button
              type="submit"
              className="w-full px-4 py-2 text-xs font-semibold text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-md"
            >
              + Tambah SKU ke Katalog
            </button>
          </form>
        </section>
      </div>

      {/* Kartu Stok FIFO Layer Table */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h3 className="text-sm font-semibold text-slate-900">
            Kartu Stok Layer Biaya (FIFO Queue)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Diurutkan dari tanggal masuk paling awal (yang lebih dulu keluar saat penjualan).
          </p>
        </div>
        {batches.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Belum ada layer pembelian stok tercatat.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                  <th className="py-2.5 px-4 font-medium">Tgl Masuk</th>
                  <th className="py-2.5 px-4 font-medium">Kode Batch</th>
                  <th className="py-2.5 px-4 font-medium">SKU &amp; Nama Barang</th>
                  <th className="py-2.5 px-4 font-medium text-right">Masuk</th>
                  <th className="py-2.5 px-4 font-medium text-right">Sisa</th>
                  <th className="py-2.5 px-4 font-medium text-right">Harga Pokok</th>
                  <th className="py-2.5 px-4 font-medium text-right">Nilai Sisa</th>
                  {canReturnPurchase && (
                    <th className="py-2.5 px-4 font-medium text-right whitespace-nowrap">Aksi</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {batches.map((b) => {
                  const it = itemById.get(b.itemId);
                  return (
                    <tr key={b.id} className={b.qtyRemaining <= 0 ? 'opacity-50' : 'hover:bg-slate-50'}>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600">{b.receivedDate}</td>
                      <td className="py-2.5 px-4 font-mono text-slate-900">{b.batchCode}</td>
                      <td className="py-2.5 px-4 text-slate-800">
                        {it ? `${it.sku} — ${it.name}` : b.itemId}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-600">
                        {b.qtyReceived}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right font-semibold text-slate-900">
                        {b.qtyRemaining}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-700">
                        {formatIDR(b.unitCost)}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right font-medium text-slate-900">
                        {formatIDR(b.qtyRemaining * b.unitCost)}
                      </td>
                      {canReturnPurchase && (
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          {b.qtyRemaining > 0 ? (
                            <button
                              type="button"
                              onClick={() => {
                                if (!guardProAction('Catat Retur Pembelian')) return;
                                setReturnBatch(b);
                              }}
                              aria-label={`Catat Retur ${b.batchCode}`}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-md"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Catat Retur
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400">Habis</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <PurchaseReturnModal
        open={Boolean(returnBatch)}
        batch={returnBatch}
        item={returnBatch ? itemById.get(returnBatch.itemId) ?? null : null}
        sourcePurchaseJournal={
          returnBatch
            ? journals.find(
                (j) =>
                  j.referenceType === 'PURCHASE' &&
                  j.referenceNo.toUpperCase() === returnBatch.referenceNo.toUpperCase(),
              ) ?? null
            : null
        }
        onClose={() => setReturnBatch(null)}
        onSubmit={submitPurchaseReturn}
        onNotify={notify}
        onFindLockedPeriod={findLockedPeriod}
      />
    </div>
  );
};
