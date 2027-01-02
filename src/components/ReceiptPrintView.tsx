import React, { useEffect, useMemo, useState } from 'react';
import { Printer, X } from 'lucide-react';
import {
  RECEIPT_WIDTH_STORAGE_KEY,
  type ReceiptPaperWidth,
  computeReceiptPaymentSummary,
  formatDisplayPhoneID,
} from '../shared/billing-docs';
import { formatIDR, round2 } from '../shared/erp-engine';
import type {
  CompanyProfile,
  InventoryItem,
  JournalEntry,
  PaymentMethod,
  StockMovementRecord,
} from '../shared/erp-types';

interface ReceiptPrintViewProps {
  open: boolean;
  journal: JournalEntry | null;
  company: CompanyProfile | null;
  items: InventoryItem[];
  stockMovements: StockMovementRecord[];
  onClose: () => void;
  onEnsureStockMovements?: () => Promise<StockMovementRecord[]>;
}

export const ReceiptPrintView: React.FC<ReceiptPrintViewProps> = ({
  open,
  journal,
  company,
  items,
  stockMovements,
  onClose,
  onEnsureStockMovements,
}) => {
  const [paperWidth, setPaperWidth] = useState<ReceiptPaperWidth>(() => {
    try {
      const saved = localStorage.getItem(RECEIPT_WIDTH_STORAGE_KEY);
      return saved === '80mm' ? '80mm' : '58mm';
    } catch {
      return '58mm';
    }
  });

  useEffect(() => {
    if (!open || !journal) return;
    document.body.setAttribute(
      'data-print-doc',
      paperWidth === '80mm' ? 'thermal-80' : 'thermal-58',
    );
    if (stockMovements.length === 0 && onEnsureStockMovements) {
      void onEnsureStockMovements();
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.removeAttribute('data-print-doc');
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, journal, paperWidth, stockMovements.length, onEnsureStockMovements, onClose]);

  const handleSelectWidth = (next: ReceiptPaperWidth) => {
    setPaperWidth(next);
    try {
      localStorage.setItem(RECEIPT_WIDTH_STORAGE_KEY, next);
    } catch {
      // ignore storage failure
    }
  };

  const resolved = useMemo(() => {
    if (!journal) return null;
    const totalRevenue = round2(
      journal.lines.filter((l) => l.accountCode === '4101').reduce((s, l) => s + l.credit, 0),
    );
    const paymentMethod: PaymentMethod = journal.lines.some(
      (l) => l.accountCode === '1201' && l.debit > 0,
    )
      ? 'CREDIT'
      : journal.lines.some((l) => l.accountCode === '1101' && l.debit > 0)
      ? 'CASH'
      : 'BANK';

    const matchedMovs = stockMovements.filter(
      (m) =>
        m.direction === 'OUT' &&
        m.reason === 'SALE' &&
        (m.journalEntryId === journal.id || m.referenceNo === journal.referenceNo),
    );

    const candidateMovLines = matchedMovs.map((m) => {
      const it = items.find((i) => i.id === m.itemId || i.sku === m.sku);
      const fallbackPrice =
        matchedMovs.length === 1 && m.qty > 0
          ? round2(totalRevenue / m.qty)
          : it?.defaultSellingPrice ?? m.unitCost;
      return {
        sku: m.sku,
        itemName: m.itemName,
        qty: m.qty,
        unit: m.unit,
        unitPrice: fallbackPrice,
      };
    });
    const candidateSum = round2(
      candidateMovLines.reduce((s, l) => s + l.qty * l.unitPrice, 0),
    );
    const movLinesMatchTotal =
      candidateMovLines.length > 0 && Math.abs(candidateSum - totalRevenue) <= 1;

    const lineItems =
      journal.lineItems && journal.lineItems.length > 0
        ? journal.lineItems
        : movLinesMatchTotal
        ? candidateMovLines
        : [
            {
              sku: '-',
              itemName: journal.description || 'Penjualan Barang',
              qty: 1,
              unit: 'Pcs',
              unitPrice: totalRevenue,
            },
          ];

    const summary = computeReceiptPaymentSummary({
      totalAmount: totalRevenue,
      paymentMethod,
      cashReceived: journal.cashReceived,
    });

    return {
      totalRevenue,
      paymentMethod,
      lineItems,
      summary,
    };
  }, [journal, stockMovements, items]);

  if (!open || !journal || !company || !resolved) return null;

  const widthClass = paperWidth === '58mm' ? 'w-[240px]' : 'w-[320px]';
  const methodLabel =
    resolved.paymentMethod === 'CASH'
      ? 'Tunai'
      : resolved.paymentMethod === 'BANK'
      ? 'Transfer Bank'
      : 'Tempo / Piutang';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Pratinjau Struk Thermal ${paperWidth} ${journal.referenceNo}`}
      className="fixed inset-0 z-50 flex flex-col items-center bg-slate-950/75 overflow-y-auto p-4"
    >
      {/* Toolbar */}
      <div className="w-full max-w-md mb-4 bg-slate-900 text-white border border-slate-800 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-slate-200">Kertas:</span>
          <div
            role="group"
            aria-label="Pilih ukuran kertas thermal"
            className="inline-flex bg-slate-800 border border-slate-700 rounded-md p-0.5 text-xs"
          >
            {(['58mm', '80mm'] as ReceiptPaperWidth[]).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => handleSelectWidth(w)}
                className={`px-2.5 py-1 rounded font-mono font-semibold transition-colors ${
                  paperWidth === w ? 'bg-sky-500 text-slate-950' : 'text-slate-300 hover:text-white'
                }`}
              >
                {w}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-sky-500 hover:bg-sky-400 text-slate-950 rounded-md"
          >
            <Printer className="w-3.5 h-3.5" />
            Cetak Struk
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pratinjau struk"
            className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-md"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Thermal Receipt Paper */}
      <article
        id="receipt-print-thermal"
        className={`${widthClass} max-w-full bg-white text-slate-950 font-mono text-[11px] leading-snug p-4 rounded-lg shadow-2xl border border-slate-200`}
      >
        {/* Header */}
        <div className="text-center space-y-0.5 pb-2 border-b border-dashed border-slate-400">
          <div className="text-xs font-bold uppercase tracking-tight">{company.name}</div>
          {company.address && <div className="text-[10px] text-slate-700">{company.address}</div>}
          {company.phone && (
            <div className="text-[10px] text-slate-700">
              Telp/WA: {formatDisplayPhoneID(company.phone)}
            </div>
          )}
        </div>

        {/* Meta */}
        <div className="py-2 space-y-0.5 border-b border-dashed border-slate-400 text-[10px]">
          <div className="flex justify-between gap-2">
            <span>No:</span>
            <span className="font-semibold">{journal.referenceNo}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span>Tgl:</span>
            <span>{journal.entryDate}</span>
          </div>
          {journal.createdByName && (
            <div className="flex justify-between gap-2">
              <span>Kasir:</span>
              <span className="truncate">{journal.createdByName}</span>
            </div>
          )}
          <div className="flex justify-between gap-2">
            <span>Pelanggan:</span>
            <span className="truncate">{journal.counterpartyName || 'Umum'}</span>
          </div>
        </div>

        {/* Line Items */}
        <div className="py-2 space-y-1.5 border-b border-dashed border-slate-400">
          {resolved.lineItems.map((line, idx) => (
            <div key={`${line.sku}-${idx}`}>
              <div className="font-semibold text-slate-950 truncate">{line.itemName}</div>
              <div className="flex justify-between gap-2 text-[10px] tabular-nums">
                <span>
                  {line.qty} {line.unit} x {formatIDR(line.unitPrice)}
                </span>
                <span className="font-semibold">{formatIDR(line.qty * line.unitPrice)}</span>
              </div>
            </div>
          ))}
        </div>

        {/* Payment Summary */}
        <div className="py-2 space-y-1 border-b border-dashed border-slate-400 tabular-nums">
          <div className="flex justify-between text-xs font-bold">
            <span>TOTAL</span>
            <span>{formatIDR(resolved.totalRevenue)}</span>
          </div>
          <div className="flex justify-between text-[10px]">
            <span>Metode</span>
            <span>{methodLabel}</span>
          </div>
          {resolved.paymentMethod === 'CASH' &&
            typeof journal.cashReceived === 'number' &&
            journal.cashReceived > 0 && (
              <>
                <div className="flex justify-between text-[10px]">
                  <span>Tunai</span>
                  <span>{formatIDR(resolved.summary.paidAmount)}</span>
                </div>
                <div className="flex justify-between text-[10px] font-semibold">
                  <span>Kembali</span>
                  <span>{formatIDR(resolved.summary.changeAmount)}</span>
                </div>
              </>
            )}
          <div className="flex justify-between text-[10px] font-bold">
            <span>Status</span>
            <span>{resolved.summary.statusLabel}</span>
          </div>
        </div>

        {/* Footer */}
        <div className="pt-2.5 text-center text-[10px] text-slate-700 space-y-1">
          <p>{company.invoiceFooter || 'Terima kasih atas kepercayaan Anda.'}</p>
        </div>
      </article>
    </div>
  );
};
