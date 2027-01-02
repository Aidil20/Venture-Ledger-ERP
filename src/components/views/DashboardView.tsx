import React, { useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { useErp } from '../../context/ErpContext';
import {
  UMKM_TURNOVER_THRESHOLD,
  buildPurchaseJournalLines,
  buildSaleJournalLines,
  computeFifoConsumption,
  formatIDR,
  getSettlementAccount,
} from '../../shared/erp-engine';
import { CashFlowTrendChart } from '../CashFlowTrendChart';
import { QuickStartGuideCard } from '../QuickStartGuideCard';
import { AiFinancialAssistantCard } from '../AiFinancialAssistantCard';
import type { PaymentMethod } from '../../shared/erp-types';

type QuickTxType = 'SALE' | 'PURCHASE' | 'EXPENSE';

export const DashboardView: React.FC = () => {
  const {
    activeCompany,
    items,
    batches,
    accounts,
    journals,
    incomeStatement,
    balanceSheet,
    fiscalReconciliation,
    fiscalYear,
    inventoryValueFifo,
    lowStockCount,
    submitSale,
    submitPurchase,
    submitExpense,
    setActiveNav,
    notify,
  } = useErp();

  const [txType, setTxType] = useState<QuickTxType>('SALE');
  const [selectedSku, setSelectedSku] = useState<string>(items[0]?.sku ?? '');
  const [expenseCode, setExpenseCode] = useState<string>('6103');
  const [qty, setQty] = useState<number>(10);
  const [unitPrice, setUnitPrice] = useState<number>(items[0]?.defaultSellingPrice ?? 140000);
  const [expenseDesc, setExpenseDesc] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('BANK');
  const [submitting, setSubmitting] = useState(false);

  const activeSku = selectedSku || items[0]?.sku || '';
  const selectedItem = items.find((i) => i.sku === activeSku) ?? items[0];

  const itemAvailableStock = useMemo(() => {
    if (!selectedItem) return 0;
    return batches
      .filter((b) => b.itemId === selectedItem.id)
      .reduce((s, b) => s + b.qtyRemaining, 0);
  }, [batches, selectedItem]);

  const preview = useMemo(() => {
    try {
      if (txType === 'SALE') {
        if (!selectedItem || qty <= 0 || unitPrice <= 0) return { error: 'Pilih SKU, kuantitas, dan harga jual.' };
        const itemBatches = batches.filter((b) => b.itemId === selectedItem.id);
        const fifo = computeFifoConsumption(itemBatches, qty);
        const revenue = qty * unitPrice;
        return {
          lines: buildSaleJournalLines(revenue, fifo.totalCogs, paymentMethod),
          cogs: fifo.totalCogs,
          error: null,
        };
      }
      if (txType === 'PURCHASE') {
        if (!selectedItem || qty <= 0 || unitPrice <= 0) return { error: 'Pilih SKU, kuantitas, dan harga beli.' };
        const cost = qty * unitPrice;
        return {
          lines: buildPurchaseJournalLines(cost, paymentMethod),
          cogs: null,
          error: null,
        };
      }
      const target = accounts.find((a) => a.code === expenseCode);
      if (!target || unitPrice <= 0) return { error: 'Pilih akun biaya dan nominal.' };
      const settlement = getSettlementAccount(paymentMethod, 'EXPENSE');
      return {
        lines: [
          { accountCode: target.code, accountName: target.name, debit: unitPrice, credit: 0 },
          { accountCode: settlement.code, accountName: settlement.name, debit: 0, credit: unitPrice },
        ],
        cogs: null,
        error: null,
      };
    } catch (err) {
      return {
        lines: [],
        cogs: null,
        error: err instanceof Error ? err.message : 'Pratinjau tidak tersedia.',
      };
    }
  }, [txType, selectedItem, qty, unitPrice, paymentMethod, batches, accounts, expenseCode]);

  const handleQuickSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (preview.error) {
      notify('error', preview.error);
      return;
    }
    setSubmitting(true);
    const today = new Date().toISOString().slice(0, 10);
    const stamp = Date.now().toString().slice(-4);
    try {
      if (txType === 'SALE' && selectedItem) {
        await submitSale({
          invoiceNo: `INV-${today.replace(/-/g, '')}-${stamp}`,
          entryDate: today,
          paymentMethod,
          items: [{ sku: selectedItem.sku, qty, unitPrice }],
        });
      } else if (txType === 'PURCHASE' && selectedItem) {
        await submitPurchase({
          itemId: selectedItem.id,
          entryDate: today,
          referenceNo: `PO-${today.replace(/-/g, '')}-${stamp}`,
          qty,
          unitCost: unitPrice,
          paymentMethod,
        });
      } else {
        await submitExpense({
          entryDate: today,
          referenceNo: `EXP-${today.replace(/-/g, '')}-${stamp}`,
          accountCode: expenseCode,
          amount: unitPrice,
          paymentMethod,
          description: expenseDesc.trim() || `Biaya operasional (${expenseCode})`,
        });
        setExpenseDesc('');
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Transaksi gagal diposting.');
    } finally {
      setSubmitting(false);
    }
  };

  const expenseAccounts = accounts.filter((a) => a.category === 'EXPENSE');
  const grossTurnover = fiscalReconciliation?.grossTurnover ?? 0;
  const commercialProfit = fiscalReconciliation?.commercialNetProfit ?? 0;
  const estimatedTax = fiscalReconciliation?.taxPayable ?? 0;
  const totalCogs = incomeStatement?.totalCogs ?? 0;
  const totalOpex = incomeStatement?.totalOperatingExpense ?? 0;
  const maxBar = Math.max(grossTurnover, totalCogs, totalOpex, Math.abs(commercialProfit), 1);

  return (
    <div className="space-y-6">
      <QuickStartGuideCard
        onFocusQuickTransaction={() => {
          const el = document.getElementById('quick-type');
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            el.focus();
          }
        }}
      />

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 bg-white border border-slate-200 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-5">
          <div className="text-[11px] font-medium tracking-wide text-slate-500">
            Omzet Tahun Berjalan
          </div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {formatIDR(grossTurnover)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {grossTurnover <= UMKM_TURNOVER_THRESHOLD
              ? 'Ambang UMKM: < Rp 4,8 M'
              : 'Di atas Rp 4,8 M (Tarif Proporsional)'}
          </div>
        </div>

        <div className="p-5">
          <div className="text-[11px] font-medium tracking-wide text-slate-500">
            Nilai Persediaan (FIFO)
          </div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {formatIDR(inventoryValueFifo)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {items.length === 0 ? (
              <span>Belum ada SKU terdaftar</span>
            ) : (
              <>
                {items.length} SKU aktif ·{' '}
                {lowStockCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => setActiveNav('inventory')}
                    className="font-medium text-amber-700 hover:text-amber-900 underline underline-offset-2"
                  >
                    {lowStockCount} stok menipis
                  </button>
                ) : (
                  <span>{batches.filter((b) => b.qtyRemaining > 0).length} layer stok</span>
                )}
              </>
            )}
          </div>
        </div>

        <div className="p-5">
          <div className="text-[11px] font-medium tracking-wide text-slate-500">
            Laba Bersih Komersial
          </div>
          <div
            className={`mt-1.5 text-2xl font-semibold font-mono tabular-nums ${
              commercialProfit >= 0 ? 'text-slate-900' : 'text-red-700'
            }`}
          >
            {formatIDR(commercialProfit)}
          </div>
          <div className="mt-1 text-xs text-emerald-700 flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>
              {balanceSheet?.isBalanced ? 'Auto-GL Seimbang (100%)' : 'Cek selisih Neraca'}
            </span>
          </div>
        </div>

        <div className="p-5">
          <div className="text-[11px] font-medium tracking-wide text-slate-500">
            Estimasi PPh Badan
          </div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {formatIDR(estimatedTax)}
          </div>
          <div className="mt-1 text-xs text-sky-700">
            {activeCompany?.taxRegime === 'UMKM_FINAL_05'
              ? 'PP 55/2022 (Final 0,5%)'
              : grossTurnover <= UMKM_TURNOVER_THRESHOLD
              ? 'Tarif Pasal 31E (11%)'
              : 'Pasal 17 & 31E (11% / 22%)'}
          </div>
        </div>
      </div>

      {/* Interactive Monthly Cash Flow Trend (Recharts) */}
      <CashFlowTrendChart
        journals={journals}
        fiscalYear={fiscalYear}
        onOpenJournals={() => setActiveNav('journals')}
        onRecordFirstTx={() => {
          const el = document.getElementById('quick-type');
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            el.focus();
          }
        }}
      />

      {/* Asisten Analisis AI (khusus Owner & Akuntan) */}
      <AiFinancialAssistantCard />

      {/* Form Input Cepat Transaksi */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Form Input Cepat Transaksi Stok &rarr; Auto-Journal Buku Besar
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Input faktur stok sederhana; HPP FIFO dan jurnal double-entry diposting otomatis di belakang layar.
            </p>
          </div>
        </div>

        <form onSubmit={handleQuickSubmit} className="p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1.15fr_1.9fr_0.7fr_0.9fr_1.15fr] gap-3.5 items-end">
            <div>
              <label htmlFor="quick-type" className="block text-xs font-medium text-slate-700 mb-1">
                Tipe Transaksi
              </label>
              <select
                id="quick-type"
                value={txType}
                onChange={(e) => {
                  const next = e.target.value as QuickTxType;
                  setTxType(next);
                  if (next === 'SALE' && selectedItem) setUnitPrice(selectedItem.defaultSellingPrice);
                  if (next === 'PURCHASE' && selectedItem) setUnitPrice(Math.round(selectedItem.defaultSellingPrice * 0.65));
                  if (next === 'EXPENSE') setUnitPrice(500000);
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                <option value="SALE">Penjualan Stok (FIFO)</option>
                <option value="PURCHASE">Pembelian Stok (FIFO)</option>
                <option value="EXPENSE">Catat Biaya Operasional</option>
              </select>
            </div>

            {txType !== 'EXPENSE' ? (
              <>
                <div>
                  <label htmlFor="quick-sku" className="block text-xs font-medium text-slate-700 mb-1">
                    Pilih Barang (SKU)
                  </label>
                  <select
                    id="quick-sku"
                    value={activeSku}
                    onChange={(e) => {
                      const sku = e.target.value;
                      setSelectedSku(sku);
                      const found = items.find((i) => i.sku === sku);
                      if (found) {
                        setUnitPrice(
                          txType === 'SALE'
                            ? found.defaultSellingPrice
                            : Math.round(found.defaultSellingPrice * 0.65),
                        );
                      }
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  >
                    {items.length === 0 && <option value="">Belum ada SKU</option>}
                    {items.map((item) => (
                      <option key={item.id} value={item.sku}>
                        {item.sku} — {item.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="quick-qty" className="block text-xs font-medium text-slate-700 mb-1 whitespace-nowrap">
                    Qty {txType === 'SALE' && selectedItem ? `(Sisa: ${itemAvailableStock})` : ''}
                  </label>
                  <input
                    id="quick-qty"
                    type="number"
                    min={1}
                    step="any"
                    value={qty}
                    onChange={(e) => setQty(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>
              </>
            ) : (
              <>
                <div>
                  <label htmlFor="quick-exp-acc" className="block text-xs font-medium text-slate-700 mb-1">
                    Akun Beban (Tag Fiskal)
                  </label>
                  <select
                    id="quick-exp-acc"
                    value={expenseCode}
                    onChange={(e) => setExpenseCode(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  >
                    {expenseAccounts.map((acc) => (
                      <option key={acc.code} value={acc.code}>
                        {acc.code} — {acc.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="quick-exp-desc" className="block text-xs font-medium text-slate-700 mb-1">
                    Keterangan
                  </label>
                  <input
                    id="quick-exp-desc"
                    type="text"
                    placeholder="Bayar listrik..."
                    value={expenseDesc}
                    onChange={(e) => setExpenseDesc(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>
              </>
            )}

            <div>
              <label htmlFor="quick-price" className="block text-xs font-medium text-slate-700 mb-1 whitespace-nowrap">
                {txType === 'EXPENSE' ? 'Nominal (Rp)' : 'Harga Satuan (Rp)'}
              </label>
              <input
                id="quick-price"
                type="number"
                min={1}
                value={unitPrice}
                onChange={(e) => setUnitPrice(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>

            <div>
              <label htmlFor="quick-payment" className="block text-xs font-medium text-slate-700 mb-1">
                Pembayaran
              </label>
              <select
                id="quick-payment"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                <option value="BANK">Transfer Bank (1102)</option>
                <option value="CASH">Kas Tunai (1101)</option>
                <option value="CREDIT">
                  {txType === 'SALE' ? 'Piutang (1201)' : 'Utang Usaha (2101)'}
                </option>
              </select>
            </div>
          </div>

          {/* Live Auto-Journal Preview */}
          <div className="px-4 py-3 bg-slate-50 border border-slate-200 rounded-md text-xs">
            <div className="font-medium text-slate-600 mb-1">Pratinjau Auto-Journal:</div>
            {preview.error ? (
              <div className="flex flex-wrap items-center justify-between gap-2 text-red-700">
                <span>{preview.error}</span>
                {txType !== 'EXPENSE' && items.length === 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveNav('inventory')}
                    className="text-xs font-semibold text-sky-700 hover:text-sky-900 underline underline-offset-2"
                  >
                    + Tambah SKU di Manajemen Inventori
                  </button>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono tabular-nums text-slate-800">
                {preview.lines?.map((l, idx) => (
                  <span key={idx}>
                    {l.debit > 0
                      ? `(D) ${l.accountName} ${formatIDR(l.debit)}`
                      : `(K) ${l.accountName} ${formatIDR(l.credit)}`}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="submit"
              disabled={submitting || Boolean(preview.error)}
              className="px-5 py-2.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap"
            >
              {submitting ? 'Memposting Jurnal...' : '+ Simpan & Posting Jurnal Otomatis'}
            </button>
            <button
              type="button"
              onClick={() => setActiveNav('tax')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-700 hover:text-sky-900"
            >
              Buka V-Tax Auto-Fiscal &amp; Dividen
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </form>
      </section>

      {/* Bottom 2-Column Analytical Breakdown & Recent Journals */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5">
          <h3 className="text-sm font-semibold text-slate-900">Ringkasan Laba Rugi Berjalan</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Komposisi omzet, HPP FIFO, beban, dan laba komersial.
          </p>

          <div className="mt-5 space-y-4">
            {[
              { label: 'Omzet Usaha (4101)', value: grossTurnover, color: 'bg-sky-600' },
              { label: 'HPP Metode FIFO (5101)', value: totalCogs, color: 'bg-slate-600' },
              { label: 'Beban Operasional (61xx)', value: totalOpex, color: 'bg-amber-600' },
              {
                label: 'Laba Bersih Komersial',
                value: commercialProfit,
                color: commercialProfit >= 0 ? 'bg-emerald-600' : 'bg-red-600',
              },
            ].map((bar) => (
              <div key={bar.label}>
                <div className="flex items-baseline justify-between gap-2 text-xs mb-1.5">
                  <span className="text-slate-600 truncate">{bar.label}</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap shrink-0">
                    {formatIDR(bar.value)}
                  </span>
                </div>
                <div className="h-2.5 w-full bg-slate-100 rounded-sm overflow-hidden">
                  <div
                    className={`h-full ${bar.color} transition-all duration-300`}
                    style={{ width: `${Math.min(100, Math.max(2, (Math.abs(bar.value) / maxBar) * 100))}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="lg:col-span-8 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Aktivitas Jurnal Terakhir</h3>
            <button
              type="button"
              onClick={() => setActiveNav('journals')}
              className="text-xs font-medium text-sky-700 hover:text-sky-900 whitespace-nowrap"
            >
              Lihat Buku Besar
            </button>
          </div>
          {journals.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Belum ada jurnal tercatat. Gunakan formulir di atas untuk memposting transaksi pertama.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 text-left">
                    <th className="py-2.5 px-3.5 font-medium whitespace-nowrap">Tanggal</th>
                    <th className="py-2.5 px-3.5 font-medium whitespace-nowrap">No. Bukti</th>
                    <th className="py-2.5 px-3.5 font-medium">Keterangan</th>
                    <th className="py-2.5 px-4 font-medium text-right whitespace-nowrap">Total Debit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {journals.slice(0, 5).map((j) => {
                    const totalDebit = j.lines.reduce((s, l) => s + l.debit, 0);
                    return (
                      <tr key={j.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3.5 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {j.entryDate}
                        </td>
                        <td className="py-2.5 px-3.5 font-mono text-slate-900 whitespace-nowrap">
                          {j.referenceNo}
                        </td>
                        <td className="py-2.5 px-3.5 text-slate-700 max-w-[240px] truncate">
                          {j.description}
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums font-medium text-slate-900 text-right whitespace-nowrap">
                          {formatIDR(totalDebit)}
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
    </div>
  );
};
