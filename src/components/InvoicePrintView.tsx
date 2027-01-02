import React, { useEffect, useMemo } from 'react';
import { FileDown, Printer, X } from 'lucide-react';
import { downloadSalesInvoicePdf } from '../lib/pdf-export';
import { computeReceiptPaymentSummary, formatDisplayPhoneID } from '../shared/billing-docs';
import { formatIDR, round2 } from '../shared/erp-engine';
import type {
  CompanyProfile,
  InventoryItem,
  JournalEntry,
  PaymentMethod,
  StockMovementRecord,
  SubLedgerItem,
} from '../shared/erp-types';

interface InvoicePrintViewProps {
  open: boolean;
  journal: JournalEntry | null;
  company: CompanyProfile | null;
  items: InventoryItem[];
  stockMovements: StockMovementRecord[];
  receivableItem?: SubLedgerItem | null;
  onClose: () => void;
  onEnsureStockMovements?: () => Promise<StockMovementRecord[]>;
  onNotify?: (type: 'success' | 'error' | 'info', text: string) => void;
}

const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  CASH: 'Kas Tunai (1101)',
  BANK: 'Transfer Bank (1102)',
  CREDIT: 'Tempo / Piutang (1201)',
};

export const InvoicePrintView: React.FC<InvoicePrintViewProps> = ({
  open,
  journal,
  company,
  items,
  stockMovements,
  receivableItem,
  onClose,
  onEnsureStockMovements,
  onNotify,
}) => {
  useEffect(() => {
    if (!open || !journal) return;
    document.body.setAttribute('data-print-doc', 'a4');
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
  }, [open, journal, stockMovements.length, onEnsureStockMovements, onClose]);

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
              itemName: journal.description || 'Penjualan Barang Dagang',
              qty: 1,
              unit: 'Paket',
              unitPrice: totalRevenue,
            },
          ];

    const todayStr = new Date().toISOString().slice(0, 10);
    let statusBadge: { label: string; className: string };

    if (paymentMethod === 'CREDIT') {
      if (receivableItem?.status === 'PAID') {
        statusBadge = {
          label: 'LUNAS',
          className: 'bg-emerald-50 text-emerald-800 border-emerald-300',
        };
      } else if (receivableItem?.status === 'PARTIAL') {
        statusBadge = {
          label: 'SEBAGIAN',
          className: 'bg-amber-50 text-amber-800 border-amber-300',
        };
      } else if (
        receivableItem?.isOverdue ||
        (journal.dueDate && journal.dueDate < todayStr)
      ) {
        statusBadge = {
          label: 'JATUH TEMPO',
          className: 'bg-red-50 text-red-800 border-red-300',
        };
      } else {
        statusBadge = {
          label: 'BELUM LUNAS',
          className: 'bg-red-50 text-red-800 border-red-300',
        };
      }
    } else {
      const cashSummary = computeReceiptPaymentSummary({
        totalAmount: totalRevenue,
        paymentMethod,
        cashReceived: journal.cashReceived,
      });
      statusBadge =
        cashSummary.statusLabel === 'LUNAS'
          ? { label: 'LUNAS', className: 'bg-emerald-50 text-emerald-800 border-emerald-300' }
          : { label: 'BELUM LUNAS', className: 'bg-red-50 text-red-800 border-red-300' };
    }

    return {
      totalRevenue,
      paymentMethod,
      lineItems,
      statusBadge,
      cashSummary: computeReceiptPaymentSummary({
        totalAmount: totalRevenue,
        paymentMethod,
        cashReceived: journal.cashReceived,
      }),
    };
  }, [journal, stockMovements, items, receivableItem]);

  if (!open || !journal || !company || !resolved) return null;

  const handleDownloadPdf = () => {
    try {
      const fileName = downloadSalesInvoicePdf(company, {
        invoiceNo: journal.referenceNo,
        entryDate: journal.entryDate,
        paymentMethod: resolved.paymentMethod,
        customerNote: journal.counterpartyName || journal.description,
        lines: resolved.lineItems,
        totalAmount: resolved.totalRevenue,
      });
      onNotify?.('success', `Invoice PDF (${fileName}) berhasil diunduh.`);
    } catch (err) {
      onNotify?.('error', err instanceof Error ? err.message : 'Gagal membuat file PDF.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Pratinjau Faktur A4 ${journal.referenceNo}`}
      className="fixed inset-0 z-50 flex flex-col bg-slate-950/75 overflow-y-auto p-3 sm:p-6"
    >
      {/* Toolbar */}
      <div className="max-w-[210mm] w-full mx-auto mb-3 bg-slate-900 text-white border border-slate-800 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 no-print">
        <div>
          <div className="text-sm font-semibold">Faktur Penjualan Resmi (A4 Portrait)</div>
          <div className="text-[11px] text-slate-400 font-mono">{journal.referenceNo}</div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-sky-500 hover:bg-sky-400 text-slate-950 rounded-md whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            Cetak A4 / Print
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 rounded-md whitespace-nowrap"
          >
            <FileDown className="w-3.5 h-3.5" />
            Unduh PDF
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pratinjau faktur"
            className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-md"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Printable A4 Sheet */}
      <article
        id="invoice-print-a4"
        className="max-w-[210mm] w-full mx-auto bg-white text-slate-900 border border-slate-200 rounded-xl shadow-2xl p-6 sm:p-10 space-y-6"
      >
        {/* Header */}
        <header className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 pb-5 border-b-2 border-slate-900">
          <div className="space-y-1 max-w-md">
            <h2 className="text-xl font-bold tracking-tight text-slate-900">{company.name}</h2>
            <div className="text-xs font-medium text-slate-600">
              {company.entityType.replace('_', ' ')} · {company.accountingStandard.replace('_', ' ')}
            </div>
            {company.address && (
              <p className="text-xs text-slate-600 leading-relaxed">{company.address}</p>
            )}
            <div className="text-xs text-slate-600 flex flex-wrap gap-x-3 gap-y-0.5 pt-0.5">
              {company.npwp && <span className="font-mono">NPWP: {company.npwp}</span>}
              {company.phone && (
                <span className="font-mono">Telp/WA: {formatDisplayPhoneID(company.phone)}</span>
              )}
              {company.email && <span>{company.email}</span>}
            </div>
          </div>

          <div className="sm:text-right space-y-1.5 shrink-0">
            <div className="text-lg font-bold tracking-wide text-slate-900">FAKTUR PENJUALAN</div>
            <div className="font-mono text-sm font-semibold text-sky-800">{journal.referenceNo}</div>
            <div>
              <span
                className={`inline-block px-2.5 py-0.5 text-[11px] font-bold border rounded ${resolved.statusBadge.className}`}
              >
                {resolved.statusBadge.label}
              </span>
            </div>
          </div>
        </header>

        {/* Customer & Document Info */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-1">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Kepada Pelanggan
            </div>
            <div className="text-sm font-semibold text-slate-900">
              {journal.counterpartyName || 'Pelanggan Umum'}
            </div>
            {journal.counterpartyPhone && (
              <div className="font-mono text-slate-600">
                WA: {formatDisplayPhoneID(journal.counterpartyPhone)}
              </div>
            )}
            {journal.description && (
              <div className="text-slate-600">{journal.description}</div>
            )}
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-1.5">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Tanggal Faktur:</span>
              <span className="font-mono font-medium text-slate-900">{journal.entryDate}</span>
            </div>
            {journal.dueDate && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Jatuh Tempo:</span>
                <span className="font-mono font-semibold text-amber-800">{journal.dueDate}</span>
              </div>
            )}
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Pembayaran:</span>
              <span className="font-medium text-slate-900">
                {PAYMENT_LABELS[resolved.paymentMethod]}
              </span>
            </div>
            {journal.createdByName && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Kasir / Penerbit:</span>
                <span className="font-medium text-slate-800">{journal.createdByName}</span>
              </div>
            )}
          </div>
        </div>

        {/* Itemized Table */}
        <div className="overflow-x-auto border border-slate-200 rounded-md">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-900 text-white text-left">
                <th className="py-2.5 px-3 font-medium w-10 text-center">No</th>
                <th className="py-2.5 px-3 font-medium">SKU</th>
                <th className="py-2.5 px-3 font-medium">Nama Barang / Jasa</th>
                <th className="py-2.5 px-3 font-medium text-right">Qty</th>
                <th className="py-2.5 px-3 font-medium text-right">Harga Satuan</th>
                <th className="py-2.5 px-3 font-medium text-right">Subtotal</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {resolved.lineItems.map((line, idx) => (
                <tr key={`${line.sku}-${idx}`}>
                  <td className="py-2.5 px-3 text-center font-mono text-slate-500">{idx + 1}</td>
                  <td className="py-2.5 px-3 font-mono text-slate-600 whitespace-nowrap">
                    {line.sku}
                  </td>
                  <td className="py-2.5 px-3 font-medium text-slate-900">{line.itemName}</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {line.qty} {line.unit}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatIDR(line.unitPrice)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                    {formatIDR(line.qty * line.unitPrice)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Totals & Payment Info */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 items-start">
          <div className="space-y-3 text-xs">
            {(company.bankName || company.bankAccountNo) && (
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-1">
                <div className="font-semibold text-slate-800">Instruksi Pembayaran Transfer:</div>
                {company.bankName && <div className="text-slate-700">{company.bankName}</div>}
                {company.bankAccountNo && (
                  <div className="font-mono font-bold text-slate-900 text-sm">
                    {company.bankAccountNo}
                  </div>
                )}
                {company.bankAccountHolder && (
                  <div className="text-slate-600">a.n. {company.bankAccountHolder}</div>
                )}
              </div>
            )}

            {company.invoiceFooter && (
              <p className="text-[11px] text-slate-600 leading-relaxed italic">
                Catatan: {company.invoiceFooter}
              </p>
            )}
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-md p-4 space-y-2 text-xs">
            <div className="flex justify-between font-semibold text-sm text-slate-900">
              <span>Total Tagihan</span>
              <span className="font-mono tabular-nums">{formatIDR(resolved.totalRevenue)}</span>
            </div>

            {resolved.paymentMethod === 'CREDIT' && receivableItem && (
              <>
                <div className="flex justify-between text-emerald-700">
                  <span>Sudah Dibayar</span>
                  <span className="font-mono tabular-nums">
                    {formatIDR(Math.max(0, round2(resolved.totalRevenue - receivableItem.remainingAmount)))}
                  </span>
                </div>
                <div className="pt-1.5 border-t border-slate-200 flex justify-between font-bold text-slate-900">
                  <span>Sisa Tagihan</span>
                  <span className="font-mono tabular-nums">
                    {formatIDR(receivableItem.remainingAmount)}
                  </span>
                </div>
              </>
            )}

            {resolved.paymentMethod === 'CASH' &&
              typeof journal.cashReceived === 'number' &&
              journal.cashReceived > 0 && (
                <>
                  <div className="flex justify-between text-slate-700">
                    <span>Tunai Diterima</span>
                    <span className="font-mono tabular-nums">
                      {formatIDR(resolved.cashSummary.paidAmount)}
                    </span>
                  </div>
                  <div className="pt-1.5 border-t border-slate-200 flex justify-between font-semibold text-slate-900">
                    <span>Kembalian</span>
                    <span className="font-mono tabular-nums">
                      {formatIDR(resolved.cashSummary.changeAmount)}
                    </span>
                  </div>
                </>
              )}
          </div>
        </div>

        {/* Signature Block */}
        <footer className="pt-6 border-t border-slate-200 grid grid-cols-2 gap-8 text-xs text-slate-600">
          <div>
            <div>Penerima / Pelanggan,</div>
            <div className="h-14" />
            <div className="border-t border-slate-300 pt-1 w-44 text-slate-700 font-medium">
              {journal.counterpartyName || '( ............................ )'}
            </div>
          </div>
          <div className="text-right flex flex-col items-end">
            <div>Hormat Kami,</div>
            <div className="h-14" />
            <div className="border-t border-slate-300 pt-1 w-48 text-slate-800 font-semibold">
              {company.name}
            </div>
          </div>
        </footer>
      </article>
    </div>
  );
};
