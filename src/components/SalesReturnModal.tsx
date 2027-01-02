import React, { useEffect, useMemo, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import {
  buildSaleReturnableLines,
  buildSalesReturnJournalLines,
  formatIDR,
  round2,
} from '../shared/erp-engine';
import type {
  InventoryBatch,
  InventoryItem,
  JournalEntry,
  LockedPeriodRecord,
  PaymentMethod,
  StockMovementRecord,
} from '../shared/erp-types';
import type { CreateSalesReturnPayload } from '../context/ErpContext';
import { PeriodLockBanner } from './PeriodLockBanner';

interface SalesReturnModalProps {
  open: boolean;
  saleJournal: JournalEntry | null;
  items: InventoryItem[];
  batches: InventoryBatch[];
  stockMovements: StockMovementRecord[];
  onClose: () => void;
  onEnsureStockMovements: () => Promise<StockMovementRecord[]>;
  onSubmit: (payload: CreateSalesReturnPayload) => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
  onFindLockedPeriod?: (dateStr: string) => LockedPeriodRecord | null;
}

export const SalesReturnModal: React.FC<SalesReturnModalProps> = ({
  open,
  saleJournal,
  items,
  batches,
  stockMovements,
  onClose,
  onEnsureStockMovements,
  onSubmit,
  onNotify,
  onFindLockedPeriod,
}) => {
  const today = new Date().toISOString().slice(0, 10);
  const [returnDate, setReturnDate] = useState(today);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('BANK');
  const [notes, setNotes] = useState('');
  const [qtyMap, setQtyMap] = useState<Record<string, string>>({});
  const [loadedMovements, setLoadedMovements] = useState<StockMovementRecord[]>(stockMovements);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setLoadedMovements(stockMovements);
  }, [stockMovements]);

  useEffect(() => {
    if (!open || !saleJournal) return;
    setReturnDate(today);
    const detectedCredit = saleJournal.lines.some((l) => l.accountCode === '1201' && l.debit > 0);
    const detectedCash = saleJournal.lines.some((l) => l.accountCode === '1101' && l.debit > 0);
    setPaymentMethod(detectedCredit ? 'CREDIT' : detectedCash ? 'CASH' : 'BANK');
    setNotes('');
    setQtyMap({});
    void onEnsureStockMovements().then((movs) => {
      if (movs && movs.length > 0) setLoadedMovements(movs);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, saleJournal?.id]);

  const returnableLines = useMemo(() => {
    if (!saleJournal) return [];
    return buildSaleReturnableLines(saleJournal, items, loadedMovements, batches);
  }, [saleJournal, items, loadedMovements, batches]);

  const preview = useMemo(() => {
    let totalRev = 0;
    let totalCogs = 0;
    let validationError: string | null = null;
    const selected: Array<{
      itemId: string;
      sku: string;
      itemName: string;
      unit: string;
      qty: number;
      unitPrice: number;
      unitCogs: number;
    }> = [];

    for (const line of returnableLines) {
      const raw = qtyMap[line.sku];
      if (!raw || raw.trim() === '') continue;
      const qty = Number(raw);
      if (!Number.isFinite(qty) || qty < 0) {
        validationError = `Qty retur ${line.sku} tidak valid.`;
        break;
      }
      if (qty === 0) continue;
      if (qty > line.remainingQty + 0.0001) {
        validationError = `Qty retur ${line.sku} (${qty}) melebihi sisa qty terjual yang bisa diretur (${line.remainingQty}).`;
        break;
      }
      totalRev = round2(totalRev + qty * line.unitPrice);
      totalCogs = round2(totalCogs + qty * line.unitCogs);
      selected.push({
        itemId: line.itemId,
        sku: line.sku,
        itemName: line.itemName,
        unit: line.unit,
        qty: round2(qty),
        unitPrice: line.unitPrice,
        unitCogs: line.unitCogs,
      });
    }

    if (validationError || selected.length === 0) {
      return {
        error: validationError,
        selected,
        totalRev: 0,
        totalCogs: 0,
        journalLines: [],
      };
    }

    return {
      error: null,
      selected,
      totalRev,
      totalCogs,
      journalLines: buildSalesReturnJournalLines(totalRev, totalCogs, paymentMethod),
    };
  }, [returnableLines, qtyMap, paymentMethod]);

  if (!open || !saleJournal) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (preview.error) {
      onNotify('error', preview.error);
      return;
    }
    if (preview.selected.length === 0) {
      onNotify('error', 'Isi minimal 1 kuantitas barang yang diretur.');
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit({
        sourceJournal: saleJournal,
        returnDate,
        paymentMethod,
        notes: notes.trim() || undefined,
        lines: preview.selected,
      });
      onClose();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal mencatat retur penjualan.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sales-return-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-2xl overflow-hidden my-auto">
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 id="sales-return-title" className="text-sm font-semibold flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-sky-400 shrink-0" />
              Catat Retur Penjualan
            </h2>
            <p className="text-[11px] text-slate-300 mt-0.5 truncate">
              Faktur: <span className="font-mono">{saleJournal.referenceNo}</span> · {saleJournal.entryDate}
            </p>
          </div>
          <button
            type="button"
            aria-label="Tutup modal retur penjualan"
            onClick={onClose}
            className="p-1.5 text-slate-300 hover:text-white rounded-md"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
          <PeriodLockBanner lockedPeriod={onFindLockedPeriod ? onFindLockedPeriod(returnDate) : null} />
          {returnableLines.length === 0 ? (
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-900">
              Rincian SKU barang pada faktur ini tidak ditemukan sehingga retur berbasis SKU tidak tersedia.
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="text-xs font-semibold text-slate-700">
                Pilih Kuantitas Barang yang Diretur
              </div>
              <div className="border border-slate-200 rounded-md divide-y divide-slate-100">
                {returnableLines.map((line) => (
                  <div
                    key={line.sku}
                    className="p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 truncate">
                        <span className="font-mono text-slate-600 mr-1.5">{line.sku}</span>
                        {line.itemName}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                        Terjual: {line.soldQty} {line.unit}
                        {line.returnedQty > 0 ? ` · Sudah retur: ${line.returnedQty}` : ''}
                        {' · '}
                        Maks. retur: <strong className="text-slate-800">{line.remainingQty}</strong>
                        {' · '}Harga: {formatIDR(line.unitPrice)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <label htmlFor={`sr-qty-${line.sku}`} className="text-[11px] text-slate-600">
                        Qty Retur
                      </label>
                      <input
                        id={`sr-qty-${line.sku}`}
                        type="number"
                        min={0}
                        max={line.remainingQty}
                        step="any"
                        disabled={line.remainingQty <= 0}
                        placeholder="0"
                        value={qtyMap[line.sku] ?? ''}
                        onChange={(e) =>
                          setQtyMap((prev) => ({ ...prev, [line.sku]: e.target.value }))
                        }
                        className="w-24 px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-300 rounded-md bg-white disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="sr-pay" className="block text-xs font-medium text-slate-700 mb-1">
                Pengembalian Dana / Offset
              </label>
              <select
                id="sr-pay"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                <option value="BANK">Refund Transfer Bank (1102)</option>
                <option value="CASH">Refund Kas Tunai (1101)</option>
                <option value="CREDIT">Potong Piutang Pelanggan (1201)</option>
              </select>
            </div>
            <div>
              <label htmlFor="sr-date" className="block text-xs font-medium text-slate-700 mb-1">
                Tanggal Retur
              </label>
              <input
                id="sr-date"
                type="date"
                required
                value={returnDate}
                onChange={(e) => setReturnDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>
          </div>

          <div>
            <label htmlFor="sr-notes" className="block text-xs font-medium text-slate-700 mb-1">
              Alasan / Catatan Retur (Opsional)
            </label>
            <input
              id="sr-notes"
              type="text"
              maxLength={240}
              placeholder="Mis. Barang kemasan rusak saat diterima pelanggan"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          {preview.error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
              {preview.error}
            </div>
          )}

          {preview.journalLines.length > 0 && (
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-2 text-xs">
              <div className="flex flex-wrap gap-x-5 gap-y-1 font-mono tabular-nums">
                <span>
                  Nilai Retur: <strong className="text-slate-900">{formatIDR(preview.totalRev)}</strong>
                </span>
                <span>
                  Pemulihan HPP / Stok: <strong className="text-emerald-700">{formatIDR(preview.totalCogs)}</strong>
                </span>
              </div>
              <div className="divide-y divide-slate-200/70 font-mono tabular-nums">
                {preview.journalLines.map((jl, idx) => (
                  <div key={idx} className="py-1 flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-700 truncate">
                      <strong className={jl.debit > 0 ? 'text-sky-700' : 'text-emerald-700'}>
                        {jl.debit > 0 ? '(D)' : '(K)'}
                      </strong>{' '}
                      {jl.accountCode} {jl.accountName}
                    </span>
                    <span className="font-semibold text-slate-900 whitespace-nowrap">
                      {formatIDR(jl.debit > 0 ? jl.debit : jl.credit)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={
                submitting ||
                Boolean(onFindLockedPeriod?.(returnDate)) ||
                Boolean(preview.error) ||
                preview.selected.length === 0
              }
              className="px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-md"
            >
              {submitting ? 'Memproses...' : 'Simpan Retur & Jurnal Balik'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
