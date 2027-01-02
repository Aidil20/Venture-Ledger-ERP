import React, { useEffect, useMemo, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import {
  buildPurchaseReturnJournalLines,
  formatIDR,
  round2,
} from '../shared/erp-engine';
import type {
  InventoryBatch,
  InventoryItem,
  JournalEntry,
  LockedPeriodRecord,
  PaymentMethod,
} from '../shared/erp-types';
import type { CreatePurchaseReturnPayload } from '../context/ErpContext';
import { PeriodLockBanner } from './PeriodLockBanner';

interface PurchaseReturnModalProps {
  open: boolean;
  batch: InventoryBatch | null;
  item: InventoryItem | null;
  sourcePurchaseJournal: JournalEntry | null;
  onClose: () => void;
  onSubmit: (payload: CreatePurchaseReturnPayload) => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
  onFindLockedPeriod?: (dateStr: string) => LockedPeriodRecord | null;
}

export const PurchaseReturnModal: React.FC<PurchaseReturnModalProps> = ({
  open,
  batch,
  item,
  sourcePurchaseJournal,
  onClose,
  onSubmit,
  onNotify,
  onFindLockedPeriod,
}) => {
  const today = new Date().toISOString().slice(0, 10);
  const [returnDate, setReturnDate] = useState(today);
  const [qtyInput, setQtyInput] = useState('1');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CREDIT');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open || !batch) return;
    setReturnDate(today);
    setQtyInput('1');
    const wasCredit = sourcePurchaseJournal?.lines.some((l) => l.accountCode === '2101' && l.credit > 0);
    const wasCash = sourcePurchaseJournal?.lines.some((l) => l.accountCode === '1101' && l.credit > 0);
    setPaymentMethod(wasCredit ? 'CREDIT' : wasCash ? 'CASH' : 'BANK');
    setNotes('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, batch?.id]);

  const preview = useMemo(() => {
    if (!batch) return { error: null, qty: 0, totalCost: 0, journalLines: [] };
    const qty = qtyInput.trim() === '' ? NaN : Number(qtyInput);
    if (!Number.isFinite(qty) || qty <= 0) {
      return { error: 'Qty retur wajib lebih besar dari 0.', qty: 0, totalCost: 0, journalLines: [] };
    }
    if (qty > batch.qtyRemaining + 0.0001) {
      return {
        error: `Qty retur (${qty}) melebihi sisa stok layer (${batch.qtyRemaining}).`,
        qty,
        totalCost: 0,
        journalLines: [],
      };
    }
    const totalCost = round2(qty * batch.unitCost);
    return {
      error: null,
      qty: round2(qty),
      totalCost,
      journalLines: buildPurchaseReturnJournalLines(totalCost, paymentMethod),
    };
  }, [batch, qtyInput, paymentMethod]);

  if (!open || !batch) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (preview.error || preview.qty <= 0) {
      onNotify('error', preview.error || 'Masukkan qty retur yang valid.');
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit({
        batch,
        returnDate,
        qty: preview.qty,
        paymentMethod,
        notes: notes.trim() || undefined,
      });
      onClose();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal mencatat retur pembelian.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="purchase-return-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-lg overflow-hidden my-auto">
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 id="purchase-return-title" className="text-sm font-semibold flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-amber-400 shrink-0" />
              Catat Retur Pembelian (Supplier)
            </h2>
            <p className="text-[11px] text-slate-300 mt-0.5 truncate">
              Batch: <span className="font-mono">{batch.batchCode}</span> · PO: <span className="font-mono">{batch.referenceNo}</span>
            </p>
          </div>
          <button
            type="button"
            aria-label="Tutup modal retur pembelian"
            onClick={onClose}
            className="p-1.5 text-slate-300 hover:text-white rounded-md"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <PeriodLockBanner lockedPeriod={onFindLockedPeriod ? onFindLockedPeriod(returnDate) : null} />
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md text-xs space-y-1">
            <div className="font-medium text-slate-900">
              {item ? `${item.sku} — ${item.name}` : batch.itemId}
            </div>
            <div className="font-mono tabular-nums text-slate-600">
              Sisa layer: <strong className="text-slate-900">{batch.qtyRemaining}</strong> {item?.unit ?? 'unit'}
              {' · '}Harga pokok: <strong className="text-slate-900">{formatIDR(batch.unitCost)}</strong>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="pr-qty" className="block text-xs font-medium text-slate-700 mb-1">
                Qty Retur (Maks. {batch.qtyRemaining})
              </label>
              <input
                id="pr-qty"
                type="number"
                min={0.01}
                max={batch.qtyRemaining}
                step="any"
                required
                value={qtyInput}
                onChange={(e) => setQtyInput(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>
            <div>
              <label htmlFor="pr-date" className="block text-xs font-medium text-slate-700 mb-1">
                Tanggal Retur
              </label>
              <input
                id="pr-date"
                type="date"
                required
                value={returnDate}
                onChange={(e) => setReturnDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>
          </div>

          <div>
            <label htmlFor="pr-pay" className="block text-xs font-medium text-slate-700 mb-1">
              Mekanisme Refund / Pengurangan Utang
            </label>
            <select
              id="pr-pay"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
            >
              <option value="CREDIT">Potong Utang Usaha (2101)</option>
              <option value="BANK">Refund Transfer Bank (1102)</option>
              <option value="CASH">Refund Kas Tunai (1101)</option>
            </select>
          </div>

          <div>
            <label htmlFor="pr-notes" className="block text-xs font-medium text-slate-700 mb-1">
              Alasan / Catatan Retur (Opsional)
            </label>
            <input
              id="pr-notes"
              type="text"
              maxLength={240}
              placeholder="Mis. Barang cacat pabrik dikembalikan ke supplier"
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
              <div className="font-mono tabular-nums">
                Nilai Retur Pembelian: <strong className="text-slate-900">{formatIDR(preview.totalCost)}</strong>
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
                preview.qty <= 0
              }
              className="px-4 py-2 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 disabled:opacity-50 rounded-md"
            >
              {submitting ? 'Memproses...' : 'Simpan Retur & Kurangi Layer'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
