import React, { useMemo, useState } from 'react';
import { FileDown, Plus, Trash2 } from 'lucide-react';
import { useErp } from '../../context/ErpContext';
import { downloadSalesInvoicePdf } from '../../lib/pdf-export';
import {
  buildSaleJournalLines,
  computeFifoConsumption,
  formatIDR,
  round2,
} from '../../shared/erp-engine';
import type { JournalEntry, PaymentMethod } from '../../shared/erp-types';

export const SalesView: React.FC = () => {
  const { activeCompany, items, batches, stockMovements, journals, submitSale, guardProAction, notify } =
    useErp();
  const [invoiceNo, setInvoiceNo] = useState(
    () => `INV-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Date.now().toString().slice(-3)}`,
  );
  const [entryDate, setEntryDate] = useState(new Date().toISOString().slice(0, 10));
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('BANK');
  const [description, setDescription] = useState('');
  const [lines, setLines] = useState<Array<{ sku: string; qty: number; unitPrice: number }>>(() => [
    {
      sku: items[0]?.sku ?? '',
      qty: 10,
      unitPrice: items[0]?.defaultSellingPrice ?? 140000,
    },
  ]);
  const [submitting, setSubmitting] = useState(false);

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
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

      await submitSale({ invoiceNo: currentInvoiceNo, entryDate, paymentMethod, description, items: lines });

      if (activeCompany) {
        try {
          const fileName = downloadSalesInvoicePdf(activeCompany, {
            invoiceNo: currentInvoiceNo,
            entryDate,
            paymentMethod,
            customerNote: description,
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
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Penjualan gagal disimpan.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRedownloadInvoice = (j: JournalEntry) => {
    if (!activeCompany) return;
    if (!guardProAction('Unduh Invoice Penjualan (PDF)')) return;
    const rev = j.lines.filter((l) => l.accountCode === '4101').reduce((s, l) => s + l.credit, 0);
    const detectedPayment: PaymentMethod = j.lines.some((l) => l.accountCode === '1201' && l.debit > 0)
      ? 'CREDIT'
      : j.lines.some((l) => l.accountCode === '1101' && l.debit > 0)
      ? 'CASH'
      : 'BANK';
    const matchedMovs = stockMovements.filter(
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

  const salesJournals = journals.filter((j) => j.referenceType === 'SALE');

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

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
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
                <option value="CREDIT">Kredit / Piutang (1201)</option>
              </select>
            </div>
            <div>
              <label htmlFor="sale-desc" className="block text-xs font-medium text-slate-700 mb-1">
                Catatan / Pelanggan
              </label>
              <input
                id="sale-desc"
                type="text"
                placeholder="Nama pelanggan..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
          </div>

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
                <div key={idx} className="grid grid-cols-12 gap-2.5 items-center">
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
            disabled={submitting || Boolean(preview.error)}
            className="px-5 py-2.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-md"
          >
            {submitting ? 'Memproses...' : 'Terbitkan Faktur & Posting 4 Baris Jurnal'}
          </button>
        </form>
      </section>

      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h3 className="text-sm font-semibold text-slate-900">Riwayat Faktur Penjualan</h3>
        </div>
        {salesJournals.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Belum ada faktur penjualan tercatat.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                  <th className="py-2.5 px-4 font-medium">Tanggal</th>
                  <th className="py-2.5 px-4 font-medium">No. Faktur</th>
                  <th className="py-2.5 px-4 font-medium">Keterangan</th>
                  <th className="py-2.5 px-4 font-medium text-right">Penjualan</th>
                  <th className="py-2.5 px-4 font-medium text-right">HPP FIFO</th>
                  <th className="py-2.5 px-4 font-medium text-right">Invoice</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {salesJournals.map((j) => {
                  const rev = j.lines.filter((l) => l.accountCode === '4101').reduce((s, l) => s + l.credit, 0);
                  const hpp = j.lines.filter((l) => l.accountCode === '5101').reduce((s, l) => s + l.debit, 0);
                  return (
                    <tr key={j.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">{j.entryDate}</td>
                      <td className="py-2.5 px-4 font-mono text-slate-900 whitespace-nowrap">{j.referenceNo}</td>
                      <td className="py-2.5 px-4 text-slate-700">{j.description}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-900 whitespace-nowrap">
                        {formatIDR(rev)}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-600 whitespace-nowrap">
                        {formatIDR(hpp)}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleRedownloadInvoice(j)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md"
                        >
                          <FileDown className="w-3 h-3" />
                          PDF
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};

export const PurchasesView: React.FC = () => {
  const { items, batches, submitPurchase, addInventoryItem, guardProAction, notify } = useErp();

  const [itemId, setItemId] = useState(items[0]?.id ?? '');
  const [entryDate, setEntryDate] = useState(new Date().toISOString().slice(0, 10));
  const [referenceNo, setReferenceNo] = useState(
    () => `PO-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Date.now().toString().slice(-3)}`,
  );
  const [qty, setQty] = useState(100);
  const [unitCost, setUnitCost] = useState(85000);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CREDIT');
  const [submitting, setSubmitting] = useState(false);

  // Add SKU form
  const [newSku, setNewSku] = useState('');
  const [newName, setNewName] = useState('');
  const [newUnit, setNewUnit] = useState('Kg');
  const [newPrice, setNewPrice] = useState(100000);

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
      });
      setReferenceNo(
        `PO-${entryDate.replace(/-/g, '')}-${Math.floor(100 + Math.random() * 899)}`,
      );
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
        reorderPoint: 10,
      });
      setNewSku('');
      setNewName('');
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
            </div>
            <div className="flex items-center justify-between pt-2">
              <div className="text-xs font-mono tabular-nums text-slate-700">
                Nilai Layer: <strong className="text-slate-900">{formatIDR(qty * unitCost)}</strong>
              </div>
              <button
                type="submit"
                disabled={submitting || !selectedItemId}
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
            <div className="grid grid-cols-2 gap-3">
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
            </div>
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
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
