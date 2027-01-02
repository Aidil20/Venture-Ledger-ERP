import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardCheck } from 'lucide-react';
import { useErp } from '../context/ErpContext';
import {
  STOCK_OPNAME_REASON_LABELS,
  computeStockOpnamePlan,
  formatIDR,
  getLastBatchUnitCost,
} from '../shared/erp-engine';
import type { StockOpnameReason } from '../shared/erp-types';
import { PeriodLockBanner } from './PeriodLockBanner';

const SHORTAGE_REASONS: StockOpnameReason[] = ['DAMAGED', 'LOST_VARIANCE', 'EXPIRED'];
const ALL_REASONS: StockOpnameReason[] = [
  'DAMAGED',
  'LOST_VARIANCE',
  'EXPIRED',
  'SURPLUS_CORRECTION',
];

export const StockOpnamePanel: React.FC = () => {
  const {
    items,
    batches,
    stockSummaries,
    journals,
    submitStockOpname,
    findLockedPeriod,
    guardProAction,
    notify,
  } = useErp();

  const today = new Date().toISOString().slice(0, 10);
  const [selectedItemId, setSelectedItemId] = useState<string>(items[0]?.id ?? '');
  const [opnameDate, setOpnameDate] = useState<string>(today);
  const [physicalQtyInput, setPhysicalQtyInput] = useState<string>('');
  const [opnameReason, setOpnameReason] = useState<StockOpnameReason>('DAMAGED');
  const [estimatedUnitCostInput, setEstimatedUnitCostInput] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);

  const activeItemId = selectedItemId || items[0]?.id || '';
  const activeItem = items.find((i) => i.id === activeItemId) ?? null;
  const activeSummary = stockSummaries.find((s) => s.item.id === activeItem?.id);
  const systemQty = activeSummary?.currentStock ?? 0;
  const lastUnitCost = useMemo(
    () => (activeItem ? getLastBatchUnitCost(batches, activeItem.id) : 0),
    [activeItem, batches],
  );

  // Sync default physical qty & estimated cost when switching SKU
  useEffect(() => {
    if (!activeItem) return;
    setPhysicalQtyInput(String(systemQty));
    setEstimatedUnitCostInput(lastUnitCost > 0 ? String(Math.round(lastUnitCost)) : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeItem?.id]);

  const parsedPhysicalQty =
    physicalQtyInput.trim() === '' ? NaN : Number(physicalQtyInput);
  const parsedEstimatedCost =
    estimatedUnitCostInput.trim() === '' ? undefined : Number(estimatedUnitCostInput);

  // Auto-suggest reason direction when variance flips
  useEffect(() => {
    if (!Number.isFinite(parsedPhysicalQty)) return;
    const diff = parsedPhysicalQty - systemQty;
    if (diff > 0 && opnameReason !== 'SURPLUS_CORRECTION') {
      setOpnameReason('SURPLUS_CORRECTION');
    } else if (diff < 0 && opnameReason === 'SURPLUS_CORRECTION') {
      setOpnameReason('DAMAGED');
    }
  }, [parsedPhysicalQty, systemQty, opnameReason]);

  const plan = useMemo(() => {
    if (!activeItem) return null;
    return computeStockOpnamePlan({
      item: activeItem,
      batches,
      physicalQty: parsedPhysicalQty,
      opnameReason,
      estimatedUnitCost: parsedEstimatedCost,
    });
  }, [activeItem, batches, parsedPhysicalQty, opnameReason, parsedEstimatedCost]);

  const opnameJournals = useMemo(
    () =>
      journals
        .filter((j) => j.referenceType === 'OPNAME')
        .slice(0, 15),
    [journals],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeItem || !plan) {
      notify('error', 'Pilih SKU barang terlebih dahulu.');
      return;
    }
    if (plan.error) {
      notify('error', plan.error);
      return;
    }
    if (plan.noChange) {
      notify('info', 'Stok fisik sama dengan stok sistem — tidak ada penyesuaian diperlukan.');
      return;
    }
    if (!guardProAction('Simpan Penyesuaian Stok Opname')) return;
    setSubmitting(true);
    try {
      await submitStockOpname({
        itemId: activeItem.id,
        opnameDate,
        physicalQty: parsedPhysicalQty,
        opnameReason,
        estimatedUnitCost: plan.direction === 'IN' ? plan.unitCost : undefined,
        notes: notes.trim() || undefined,
      });
      setNotes('');
      setPhysicalQtyInput(String(plan.balanceAfter));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal menyimpan stok opname.');
    } finally {
      setSubmitting(false);
    }
  };

  const availableReasons =
    plan && plan.varianceQty > 0
      ? (['SURPLUS_CORRECTION'] as StockOpnameReason[])
      : plan && plan.varianceQty < 0
      ? SHORTAGE_REASONS
      : ALL_REASONS;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-sky-700 shrink-0" />
              Stok Opname &amp; Penyesuaian Persediaan
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Bandingkan stok sistem dengan hitung fisik aktual. Selisih otomatis memperbarui layer FIFO, kartu stok, dan jurnal Buku Besar.
            </p>
          </div>

          {items.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Belum ada master SKU terdaftar. Tambahkan SKU di tab Daftar Stok atau menu Pembelian terlebih dahulu.
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <PeriodLockBanner lockedPeriod={findLockedPeriod(opnameDate)} />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label htmlFor="opn-item" className="block text-xs font-medium text-slate-700 mb-1">
                    Pilih Barang (SKU)
                  </label>
                  <select
                    id="opn-item"
                    value={activeItemId}
                    onChange={(e) => setSelectedItemId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  >
                    {items.map((it) => {
                      const sum = stockSummaries.find((s) => s.item.id === it.id);
                      return (
                        <option key={it.id} value={it.id}>
                          {it.sku} — {it.name} (Stok Sistem: {sum?.currentStock ?? 0} {it.unit})
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md">
                  <div className="text-[11px] font-medium text-slate-500">Stok Sistem Saat Ini</div>
                  <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900">
                    {systemQty.toLocaleString('id-ID')}{' '}
                    <span className="text-xs font-normal text-slate-600">{activeItem?.unit}</span>
                  </div>
                  <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500">
                    Nilai FIFO: {formatIDR(activeSummary?.fifoValue ?? 0)}
                  </div>
                </div>

                <div className="p-3.5 bg-sky-50/60 border border-sky-200 rounded-md">
                  <label htmlFor="opn-physical" className="block text-[11px] font-medium text-sky-900 mb-1">
                    Stok Fisik Aktual ({activeItem?.unit})
                  </label>
                  <input
                    id="opn-physical"
                    type="number"
                    min={0}
                    step="any"
                    required
                    value={physicalQtyInput}
                    onChange={(e) => setPhysicalQtyInput(e.target.value)}
                    className="w-full px-3 py-1.5 text-base font-mono tabular-nums font-semibold border border-sky-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                <div>
                  <label htmlFor="opn-reason" className="block text-xs font-medium text-slate-700 mb-1">
                    Alasan Penyesuaian
                  </label>
                  <select
                    id="opn-reason"
                    value={opnameReason}
                    onChange={(e) => setOpnameReason(e.target.value as StockOpnameReason)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  >
                    {availableReasons.map((r) => (
                      <option key={r} value={r}>
                        {STOCK_OPNAME_REASON_LABELS[r]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="opn-date" className="block text-xs font-medium text-slate-700 mb-1">
                    Tanggal Opname
                  </label>
                  <input
                    id="opn-date"
                    type="date"
                    required
                    value={opnameDate}
                    onChange={(e) => setOpnameDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                {plan && plan.varianceQty > 0 && (
                  <div className="sm:col-span-2">
                    <label htmlFor="opn-cost" className="block text-xs font-medium text-slate-700 mb-1">
                      Harga Pokok Satuan Estimasi (Rp / {activeItem?.unit})
                    </label>
                    <input
                      id="opn-cost"
                      type="number"
                      min={1}
                      step="any"
                      required
                      placeholder={lastUnitCost > 0 ? String(Math.round(lastUnitCost)) : 'Contoh: 50000'}
                      value={estimatedUnitCostInput}
                      onChange={(e) => setEstimatedUnitCostInput(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                    <p className="mt-1 text-[11px] text-slate-500">
                      {lastUnitCost > 0
                        ? `Default menggunakan HPP layer terakhir (${formatIDR(lastUnitCost)}).`
                        : 'Belum ada layer pembelian sebelumnya — masukkan estimasi harga pokok satuan.'}
                    </p>
                  </div>
                )}

                <div className="sm:col-span-2">
                  <label htmlFor="opn-notes" className="block text-xs font-medium text-slate-700 mb-1">
                    Catatan Opname (Opsional)
                  </label>
                  <input
                    id="opn-notes"
                    type="text"
                    maxLength={240}
                    placeholder="Mis. Hasil hitung fisik rak gudang utama akhir bulan"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-600">
                  {plan && !plan.error && !plan.noChange ? (
                    <span>
                      Selisih:{' '}
                      <strong
                        className={`font-mono tabular-nums ${
                          plan.varianceQty < 0 ? 'text-red-700' : 'text-emerald-700'
                        }`}
                      >
                        {plan.varianceQty > 0 ? '+' : ''}
                        {plan.varianceQty} {activeItem?.unit}
                      </strong>{' '}
                      ({formatIDR(plan.totalValue)})
                    </span>
                  ) : (
                    <span>Masukkan stok fisik berbeda dari sistem untuk memposting jurnal.</span>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={
                    submitting ||
                    Boolean(findLockedPeriod(opnameDate)) ||
                    !plan ||
                    Boolean(plan.error) ||
                    plan.noChange
                  }
                  className="px-5 py-2.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-md whitespace-nowrap"
                >
                  {submitting ? 'Menyimpan...' : 'Simpan Opname & Posting Jurnal'}
                </button>
              </div>
            </form>
          )}
        </section>

        {/* Live Preview Panel */}
        <aside className="lg:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden h-fit">
          <div className="px-5 py-4 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">Pratinjau Selisih &amp; Auto-GL</h3>
          </div>
          <div className="p-5 space-y-4 text-xs">
            {!plan ? (
              <p className="text-slate-500">Pilih SKU untuk melihat pratinjau penyesuaian.</p>
            ) : plan.error ? (
              <div className="p-3 bg-red-50 border border-red-200 rounded-md text-red-800 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{plan.error}</span>
              </div>
            ) : plan.noChange ? (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-emerald-800 flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>Stok fisik cocok dengan stok sistem ({plan.systemQty} {plan.item.unit}). Tidak ada jurnal yang diperlukan.</span>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3 p-3 bg-slate-50 border border-slate-200 rounded-md font-mono tabular-nums">
                  <div>
                    <div className="text-[11px] font-sans text-slate-500">Selisih Unit</div>
                    <div className={`text-base font-bold ${plan.varianceQty < 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                      {plan.varianceQty > 0 ? '+' : ''}
                      {plan.varianceQty} {plan.item.unit}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-sans text-slate-500">Nilai Penyesuaian</div>
                    <div className="text-base font-bold text-slate-900">
                      {formatIDR(plan.totalValue)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-sans text-slate-500">Saldo Akhir</div>
                    <div className="text-sm font-semibold text-slate-900">
                      {plan.balanceAfter} {plan.item.unit}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-sans text-slate-500">HPP Satuan</div>
                    <div className="text-sm font-semibold text-slate-900">
                      {formatIDR(plan.unitCost)}
                    </div>
                  </div>
                </div>

                {plan.direction === 'OUT' && plan.allocations.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="font-semibold text-slate-700">Layer FIFO Terpotong (Tertua Dulu)</div>
                    <div className="border border-slate-200 rounded-md divide-y divide-slate-100">
                      {plan.allocations.map((a) => (
                        <div key={a.batchId} className="px-3 py-2 flex items-center justify-between gap-2 font-mono tabular-nums">
                          <span className="text-slate-700 truncate">
                            {a.batchCode} ({a.receivedDate})
                          </span>
                          <span className="text-slate-900 whitespace-nowrap">
                            -{a.qtyUsed} &times; {formatIDR(a.unitCost)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {plan.direction === 'IN' && (
                  <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-md text-emerald-900">
                    Layer FIFO baru akan ditambahkan sebanyak{' '}
                    <strong className="font-mono tabular-nums">
                      +{plan.varianceQty} {plan.item.unit}
                    </strong>{' '}
                    dengan HPP satuan{' '}
                    <strong className="font-mono tabular-nums">{formatIDR(plan.unitCost)}</strong>.
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="font-semibold text-slate-700">Jurnal Otomatis (Double-Entry)</div>
                  <div className="border border-slate-200 rounded-md divide-y divide-slate-100 font-mono tabular-nums">
                    {plan.journalLines.map((jl, idx) => (
                      <div key={idx} className="px-3 py-2 flex items-center justify-between gap-2">
                        <span className="text-slate-800 truncate">
                          <span className={jl.debit > 0 ? 'text-sky-700 font-semibold' : 'text-emerald-700 font-semibold'}>
                            {jl.debit > 0 ? 'D' : 'K'}
                          </span>{' '}
                          {jl.accountCode} — {jl.accountName}
                        </span>
                        <span className="font-semibold text-slate-900 whitespace-nowrap">
                          {formatIDR(jl.debit > 0 ? jl.debit : jl.credit)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </aside>
      </div>

      {/* Recent Opname History */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h3 className="text-sm font-semibold text-slate-900">
            Riwayat Penyesuaian Stok Opname ({opnameJournals.length})
          </h3>
        </div>
        {opnameJournals.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Belum ada riwayat penyesuaian stok opname tercatat.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                  <th className="py-2.5 px-4 font-medium whitespace-nowrap">Tanggal</th>
                  <th className="py-2.5 px-4 font-medium whitespace-nowrap">No. Ref</th>
                  <th className="py-2.5 px-4 font-medium">Keterangan</th>
                  <th className="py-2.5 px-4 font-medium text-right whitespace-nowrap">Nilai (Rp)</th>
                  <th className="py-2.5 px-4 font-medium whitespace-nowrap">Dicatat Oleh</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {opnameJournals.map((j) => {
                  const total = j.lines.reduce((s, l) => s + l.debit, 0);
                  const isSurplus = j.lines.some((l) => l.accountCode === '4203' && l.credit > 0);
                  return (
                    <tr key={j.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">{j.entryDate}</td>
                      <td className="py-2.5 px-4 font-mono font-medium text-slate-900 whitespace-nowrap">{j.referenceNo}</td>
                      <td className="py-2.5 px-4 text-slate-700">{j.description}</td>
                      <td className={`py-2.5 px-4 font-mono tabular-nums text-right font-semibold whitespace-nowrap ${isSurplus ? 'text-emerald-700' : 'text-red-700'}`}>
                        {isSurplus ? '+' : '-'}{formatIDR(total)}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                        {j.createdByName || j.createdByEmail || '-'}
                        {j.createdByRole && (
                          <span className="ml-1.5 text-[10px] uppercase text-slate-500">
                            ({j.createdByRole})
                          </span>
                        )}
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
