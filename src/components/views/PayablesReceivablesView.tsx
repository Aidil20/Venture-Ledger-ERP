import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  History,
  MessageCircle,
  Search,
  Wallet,
  X,
} from 'lucide-react';
import { useErp } from '../../context/ErpContext';
import { hasPermission } from '../../shared/rbac';
import { formatIDR, round2 } from '../../shared/erp-engine';
import type { InvoiceSettlementStatus, JournalEntry, SubLedgerItem, SubLedgerType } from '../../shared/erp-types';
import { InvoicePrintView } from '../InvoicePrintView';
import { WhatsAppReminderModal } from '../WhatsAppReminderModal';

type StatusFilter = 'ALL' | InvoiceSettlementStatus | 'DUE_ALERT';

const STATUS_BADGES: Record<InvoiceSettlementStatus, { label: string; className: string }> = {
  UNPAID: {
    label: 'Belum Lunas',
    className: 'bg-red-50 text-red-800 border-red-200',
  },
  PARTIAL: {
    label: 'Sebagian',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  PAID: {
    label: 'Lunas',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
};

function renderDueTag(item: SubLedgerItem): { label: string; className: string } | null {
  if (item.status === 'PAID') {
    return item.dueDate
      ? { label: `Jatuh tempo ${item.dueDate}`, className: 'text-slate-500' }
      : null;
  }
  if (!item.dueDate) {
    return { label: 'Jatuh tempo belum diatur', className: 'text-slate-500' };
  }
  if (item.isOverdue && item.daysUntilDue !== null) {
    return {
      label: `Lewat ${Math.abs(item.daysUntilDue)} hari (${item.dueDate})`,
      className: 'text-red-700 font-semibold',
    };
  }
  if (item.isDueWithin7Days && item.daysUntilDue !== null) {
    return {
      label:
        item.daysUntilDue === 0
          ? `Jatuh tempo hari ini (${item.dueDate})`
          : `H-${item.daysUntilDue} (${item.dueDate})`,
      className: 'text-amber-700 font-semibold',
    };
  }
  return { label: `Jatuh tempo ${item.dueDate}`, className: 'text-slate-600' };
}

export const PayablesReceivablesView: React.FC = () => {
  const {
    mode,
    userRole,
    activeCompany,
    items,
    stockMovements,
    ensureStockMovementsLoaded,
    journals,
    payablesReport,
    receivablesReport,
    submitSubLedgerSettlement,
    hasMoreJournals,
    loadingMoreJournals,
    ensureAllJournalsLoaded,
    setActiveNav,
    guardProAction,
    notify,
  } = useErp();

  const canViewPayables = hasPermission(userRole, 'payables_receivables', 'view_payable');
  const [activeTab, setActiveTab] = useState<SubLedgerType>(canViewPayables ? 'PAYABLE' : 'RECEIVABLE');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [invoiceTarget, setInvoiceTarget] = useState<{
    journal: JournalEntry;
    receivable: SubLedgerItem;
  } | null>(null);
  const [waTarget, setWaTarget] = useState<SubLedgerItem | null>(null);

  useEffect(() => {
    if (!canViewPayables && activeTab !== 'RECEIVABLE') {
      setActiveTab('RECEIVABLE');
    }
  }, [canViewPayables, activeTab]);

  // Settlement modal state
  const [settleTarget, setSettleTarget] = useState<SubLedgerItem | null>(null);
  const [entryDate, setEntryDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [referenceNo, setReferenceNo] = useState('');
  const [amountInput, setAmountInput] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<'BANK' | 'CASH'>('BANK');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const effectiveTab: SubLedgerType = canViewPayables ? activeTab : 'RECEIVABLE';
  const activeReport = effectiveTab === 'PAYABLE' ? payablesReport : receivablesReport;

  const combinedDueAlertCount = canViewPayables
    ? payablesReport.dueAlertCount + receivablesReport.dueAlertCount
    : receivablesReport.dueAlertCount;
  const combinedOverdueCount = canViewPayables
    ? payablesReport.overdueCount + receivablesReport.overdueCount
    : receivablesReport.overdueCount;
  const combinedDueSoonCount = canViewPayables
    ? payablesReport.dueSoonCount + receivablesReport.dueSoonCount
    : receivablesReport.dueSoonCount;

  const combinedDueAlertAmount = useMemo(() => {
    const payableAlertAmt = canViewPayables
      ? payablesReport.items
          .filter((i) => i.status !== 'PAID' && (i.isOverdue || i.isDueWithin7Days))
          .reduce((s, i) => s + i.remainingAmount, 0)
      : 0;
    const receivableAlertAmt = receivablesReport.items
      .filter((i) => i.status !== 'PAID' && (i.isOverdue || i.isDueWithin7Days))
      .reduce((s, i) => s + i.remainingAmount, 0);
    return round2(payableAlertAmt + receivableAlertAmt);
  }, [canViewPayables, payablesReport.items, receivablesReport.items]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeReport.items.filter((item) => {
      if (statusFilter === 'DUE_ALERT') {
        if (item.status === 'PAID' || (!item.isOverdue && !item.isDueWithin7Days)) {
          return false;
        }
      } else if (statusFilter !== 'ALL' && item.status !== statusFilter) {
        return false;
      }

      if (!q) return true;
      return (
        item.referenceNo.toLowerCase().includes(q) ||
        item.counterpartyName.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.entryDate.includes(q) ||
        item.dueDate.includes(q)
      );
    });
  }, [activeReport.items, searchQuery, statusFilter]);

  useEffect(() => {
    if (!settleTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        setSettleTarget(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settleTarget, submitting]);

  const openSettlementModal = (item: SubLedgerItem) => {
    const actionLabel =
      item.type === 'PAYABLE' ? 'Catat Pembayaran Utang' : 'Terima Pembayaran Piutang';
    if (!guardProAction(actionLabel)) return;

    const today = new Date().toISOString().slice(0, 10);
    const prefix = item.type === 'PAYABLE' ? 'PAY' : 'RCV';
    const suffix = Date.now().toString().slice(-3);
    setSettleTarget(item);
    setEntryDate(today);
    setReferenceNo(`${prefix}-${today.replace(/-/g, '')}-${suffix}`);
    setAmountInput(String(item.remainingAmount));
    setPaymentMethod('BANK');
    setDescription(
      item.type === 'PAYABLE'
        ? `Pembayaran utang ${item.referenceNo} ke ${item.counterpartyName}`
        : `Penerimaan pelunasan piutang ${item.referenceNo} dari ${item.counterpartyName}`,
    );
  };

  const handleSettlementSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settleTarget) return;

    const parsedAmount = round2(Number(amountInput));
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      notify('error', 'Nominal pembayaran harus lebih besar dari Rp 0.');
      return;
    }
    if (parsedAmount - settleTarget.remainingAmount > 0.01) {
      notify(
        'error',
        `Nominal melebihi sisa tagihan (${formatIDR(settleTarget.remainingAmount)}).`,
      );
      return;
    }
    if (!referenceNo.trim()) {
      notify('error', 'Nomor bukti transaksi wajib diisi.');
      return;
    }

    setSubmitting(true);
    try {
      await submitSubLedgerSettlement({
        type: settleTarget.type,
        targetJournalId: settleTarget.journalId,
        targetReferenceNo: settleTarget.referenceNo,
        counterpartyName: settleTarget.counterpartyName,
        entryDate,
        referenceNo: referenceNo.trim(),
        amount: Math.min(parsedAmount, settleTarget.remainingAmount),
        paymentMethod,
        description: description.trim() || undefined,
      });
      setExpandedIds((prev) => ({ ...prev, [settleTarget.journalId]: true }));
      setSettleTarget(null);
    } catch (err) {
      notify(
        'error',
        err instanceof Error ? err.message : 'Gagal menyimpan pelunasan utang / piutang.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const parsedDraftAmount = round2(Number(amountInput) || 0);
  const toggleExpand = (id: string) =>
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));

  return (
    <div className="space-y-6">
      {mode === 'auth' && hasMoreJournals && (
        <div className="px-4 py-2.5 bg-sky-50 border border-sky-200 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs text-sky-900">
          <span>
            Sebagian arsip jurnal belum termuat. Muat seluruh jurnal agar saldo Utang (2101) &amp;
            Piutang (1201) tersinkron penuh.
          </span>
          <button
            type="button"
            disabled={loadingMoreJournals}
            onClick={() => void ensureAllJournalsLoaded()}
            className="px-3 py-1.5 font-semibold bg-white border border-sky-300 text-sky-800 hover:bg-sky-100 rounded-md disabled:opacity-50 whitespace-nowrap"
          >
            {loadingMoreJournals ? 'Menyinkronkan...' : 'Sinkronkan Semua Jurnal'}
          </button>
        </div>
      )}

      {/* Top KPI Summary Cards */}
      <div className={`grid grid-cols-1 ${canViewPayables ? 'md:grid-cols-3' : 'md:grid-cols-2'} gap-4`}>
        {canViewPayables && (
        <section className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-600">Total Utang Berjalan (2101)</span>
            <ArrowUpRight className="w-4 h-4 text-rose-600 shrink-0" />
          </div>
          <div className="mt-2 text-xl font-semibold font-mono tabular-nums text-slate-900">
            {formatIDR(payablesReport.totalRemaining)}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span>{payablesReport.openCount} faktur supplier aktif</span>
            <span className="font-mono tabular-nums">
              Terbayar: {formatIDR(payablesReport.totalPaid)}
            </span>
          </div>
        </section>
        )}

        <section className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-600">
              Total Piutang Pelanggan (1201)
            </span>
            <ArrowDownLeft className="w-4 h-4 text-sky-600 shrink-0" />
          </div>
          <div className="mt-2 text-xl font-semibold font-mono tabular-nums text-slate-900">
            {formatIDR(receivablesReport.totalRemaining)}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span>{receivablesReport.openCount} faktur pelanggan aktif</span>
            <span className="font-mono tabular-nums">
              Diterima: {formatIDR(receivablesReport.totalPaid)}
            </span>
          </div>
        </section>

        <section
          className={`border rounded-lg p-5 ${
            combinedOverdueCount > 0
              ? 'bg-red-50/60 border-red-200'
              : combinedDueSoonCount > 0
              ? 'bg-amber-50/70 border-amber-200'
              : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-700">
              Jatuh Tempo ≤ 7 Hari / Lewat Jatuh Tempo
            </span>
            {combinedAlertIcon(combinedOverdueCount, combinedDueSoonCount)}
          </div>
          <div className="mt-2 text-xl font-semibold font-mono tabular-nums text-slate-900">
            {combinedDueAlertCount} faktur
          </div>
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700">
            <span>
              {combinedOverdueCount} lewat tempo · {combinedDueSoonCount} jatuh tempo ≤ 7 hari
            </span>
            <span className="font-mono tabular-nums font-medium">
              {formatIDR(combinedDueAlertAmount)}
            </span>
          </div>
        </section>
      </div>

      {/* Live GL Reconciliation Banner */}
      <section className="bg-slate-900 text-white rounded-lg px-5 py-3.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            Rekonsiliasi Sub-Buku vs Buku Besar &amp; Neraca:
          </span>
          {canViewPayables && (
            <span className="font-mono tabular-nums text-slate-200">
              Akun 2101:{' '}
              <strong className="text-white">{formatIDR(payablesReport.totalRemaining)}</strong>{' '}
              <span className="text-slate-400">
                (GL: {formatIDR(payablesReport.glBalance)} ·{' '}
                {payablesReport.isReconciled ? 'Cocok' : `Selisih ${formatIDR(payablesReport.difference)}`})
              </span>
            </span>
          )}
          <span className="font-mono tabular-nums text-slate-200">
            Akun 1201:{' '}
            <strong className="text-white">{formatIDR(receivablesReport.totalRemaining)}</strong>{' '}
            <span className="text-slate-400">
              (GL: {formatIDR(receivablesReport.glBalance)} ·{' '}
              {receivablesReport.isReconciled
                ? 'Cocok'
                : `Selisih ${formatIDR(receivablesReport.difference)}`})
            </span>
          </span>
        </div>

        {hasPermission(userRole, 'journals', 'view') && (
          <button
            type="button"
            onClick={() => setActiveNav('journals')}
            className="text-xs font-medium text-sky-300 hover:text-sky-200 underline underline-offset-4 self-start lg:self-auto whitespace-nowrap"
          >
            Lihat Buku Besar &amp; Jurnal
          </button>
        )}
      </section>

      {/* Sub-Ledger Tabs & Filter Toolbar */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div
            role="tablist"
            aria-label="Pilih sub-buku utang atau piutang"
            className="inline-flex flex-wrap p-1 bg-slate-100 border border-slate-200 rounded-lg gap-1 self-start"
          >
            {canViewPayables && (
              <button
                type="button"
                role="tab"
                aria-selected={effectiveTab === 'PAYABLE'}
                onClick={() => {
                  setActiveTab('PAYABLE');
                  setStatusFilter('ALL');
                }}
                className={`min-h-[40px] px-4 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  effectiveTab === 'PAYABLE'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Utang Usaha / Supplier (2101) · {payablesReport.openCount} aktif
              </button>
            )}
            <button
              type="button"
              role="tab"
              aria-selected={effectiveTab === 'RECEIVABLE'}
              onClick={() => {
                setActiveTab('RECEIVABLE');
                setStatusFilter('ALL');
              }}
              className={`min-h-[40px] px-4 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                effectiveTab === 'RECEIVABLE'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Piutang / Hutang Pelanggan (1201) · {receivablesReport.openCount} aktif
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:flex-initial">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="Cari faktur, supplier, atau pelanggan"
                placeholder={
                  effectiveTab === 'PAYABLE'
                    ? 'Cari PO / Supplier...'
                    : 'Cari Faktur / Pelanggan...'
                }
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full sm:w-56 min-h-[40px] pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>

            <select
              aria-label="Filter status pelunasan"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
              className="min-h-[40px] px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
            >
              <option value="ALL">Semua Status ({activeReport.items.length})</option>
              <option value="UNPAID">Belum Lunas</option>
              <option value="PARTIAL">Sebagian</option>
              <option value="PAID">Lunas</option>
              <option value="DUE_ALERT">Jatuh Tempo ≤ 7 Hari / Lewat</option>
            </select>
          </div>
        </div>

        {/* Shortcut callout when empty */}
        {activeReport.items.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <Wallet className="w-8 h-8 mx-auto text-slate-400" />
            <div className="text-sm font-medium text-slate-800">
              {effectiveTab === 'PAYABLE'
                ? 'Belum ada catatan Utang Usaha (2101).'
                : 'Belum ada catatan Piutang Pelanggan (1201).'}
            </div>
            <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
              {effectiveTab === 'PAYABLE'
                ? 'Catat Pembelian Stok (FIFO) dengan metode "Utang Usaha / Tempo (2101)" agar tagihan supplier otomatis masuk ke buku ini.'
                : 'Catat Penjualan Stok (POS) dengan metode "Tempo / Piutang Pelanggan (1201)" agar tagihan pelanggan otomatis tercatat.'}
            </p>
            <button
              type="button"
              onClick={() => setActiveNav(effectiveTab === 'PAYABLE' ? 'purchases' : 'sales')}
              className="inline-flex items-center px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md"
            >
              {effectiveTab === 'PAYABLE'
                ? 'Buka Pembelian Stok (FIFO)'
                : 'Buka Penjualan Stok (POS)'}
            </button>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            Tidak ada faktur yang cocok dengan pencarian atau filter status saat ini.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {filteredItems.map((item) => {
              const badge = STATUS_BADGES[item.status];
              const dueTag = renderDueTag(item);
              const isExpanded = Boolean(expandedIds[item.journalId]);

              return (
                <article key={item.journalId} className="p-4 sm:p-5 hover:bg-slate-50/70 transition-colors">
                  <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-slate-900">
                          {item.referenceNo}
                        </span>
                        <span
                          className={`inline-flex items-center px-2 py-0.5 text-[11px] font-semibold border rounded ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                        <span className="text-xs font-semibold text-slate-800">
                          {item.counterpartyName}
                        </span>
                      </div>

                      <p className="text-xs text-slate-600 leading-relaxed">{item.description}</p>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                        <span className="font-mono tabular-nums">
                          Tanggal Faktur: <strong className="text-slate-700">{item.entryDate}</strong>
                        </span>
                        {dueTag && (
                          <span className={`inline-flex items-center gap-1 ${dueTag.className}`}>
                            <CalendarClock className="w-3.5 h-3.5 shrink-0" />
                            {dueTag.label}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Amounts + Actions */}
                    <div className="flex flex-col sm:flex-row sm:items-center gap-4 lg:shrink-0">
                      <div className="grid grid-cols-3 gap-3 sm:gap-5 text-left sm:text-right bg-slate-50 sm:bg-transparent p-3 sm:p-0 rounded-md border border-slate-200 sm:border-0">
                        <div>
                          <div className="text-[11px] text-slate-500">Nilai Tagihan</div>
                          <div className="text-xs font-mono tabular-nums font-medium text-slate-800">
                            {formatIDR(item.originalAmount)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500">
                            {item.type === 'PAYABLE' ? 'Dibayar' : 'Diterima'}
                          </div>
                          <div className="text-xs font-mono tabular-nums font-medium text-emerald-700">
                            {formatIDR(item.paidAmount)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500">Sisa Tagihan</div>
                          <div
                            className={`text-xs font-mono tabular-nums font-semibold ${
                              item.remainingAmount > 0 ? 'text-slate-900' : 'text-emerald-700'
                            }`}
                          >
                            {formatIDR(item.remainingAmount)}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {item.type === 'RECEIVABLE' && (
                          <button
                            type="button"
                            onClick={() => {
                              const found = journals.find((j) => j.id === item.journalId);
                              if (!found) {
                                notify('info', 'Jurnal faktur sedang dimuat. Silakan coba lagi.');
                                return;
                              }
                              setInvoiceTarget({ journal: found, receivable: item });
                            }}
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-800 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-md whitespace-nowrap"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            Invoice
                          </button>
                        )}

                        {item.type === 'RECEIVABLE' && item.remainingAmount > 0 && (
                          <button
                            type="button"
                            onClick={() => setWaTarget(item)}
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md whitespace-nowrap"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            Ingatkan WA
                          </button>
                        )}

                        {item.payments.length > 0 && (
                          <button
                            type="button"
                            onClick={() => toggleExpand(item.journalId)}
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap"
                          >
                            <History className="w-3.5 h-3.5" />
                            Riwayat ({item.payments.length})
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}

                        {item.status !== 'PAID' && (
                          <button
                            type="button"
                            onClick={() => openSettlementModal(item)}
                            className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white rounded-md whitespace-nowrap ${
                              item.type === 'PAYABLE'
                                ? 'bg-slate-900 hover:bg-slate-800'
                                : 'bg-sky-600 hover:bg-sky-700'
                            }`}
                          >
                            {item.type === 'PAYABLE'
                              ? 'Catat Pembayaran Utang'
                              : 'Terima Pembayaran Piutang'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Payment History Sub-List */}
                  {isExpanded && item.payments.length > 0 && (
                    <div className="mt-4 pt-3 border-t border-slate-200">
                      <div className="text-[11px] font-semibold text-slate-600 mb-2">
                        Riwayat {item.type === 'PAYABLE' ? 'Pembayaran Utang' : 'Penerimaan Piutang'}
                      </div>
                      <div className="space-y-1.5">
                        {item.payments.map((p) => (
                          <div
                            key={`${p.journalId}-${p.referenceNo}`}
                            className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-slate-50 border border-slate-200 rounded text-xs"
                          >
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                              <span className="font-mono font-medium text-slate-800">
                                {p.referenceNo}
                              </span>
                              <span className="font-mono tabular-nums text-slate-500">
                                {p.entryDate}
                              </span>
                              <span className="text-slate-600">
                                {p.paymentAccountCode
                                  ? `${p.paymentAccountCode} ${p.paymentAccountName}`
                                  : p.paymentAccountName}
                              </span>
                              {p.description && (
                                <span className="text-slate-500">· {p.description}</span>
                              )}
                            </div>
                            <span className="font-mono tabular-nums font-semibold text-emerald-700">
                              {formatIDR(p.amount)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Settlement Modal */}
      {settleTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="subledger-settle-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
        >
          <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-lg overflow-hidden">
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-3">
              <div>
                <h3 id="subledger-settle-title" className="text-sm font-semibold">
                  {settleTarget.type === 'PAYABLE'
                    ? 'Catat Pembayaran Utang Usaha (2101)'
                    : 'Terima Pembayaran Piutang Pelanggan (1201)'}
                </h3>
                <p className="text-xs text-slate-300 mt-0.5">
                  {settleTarget.referenceNo} · {settleTarget.counterpartyName}
                </p>
              </div>
              <button
                type="button"
                disabled={submitting}
                aria-label="Tutup dialog pelunasan"
                onClick={() => setSettleTarget(null)}
                className="p-1.5 text-slate-300 hover:text-white rounded-md"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSettlementSubmit} className="p-5 space-y-4">
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md grid grid-cols-3 gap-3 text-xs">
                <div>
                  <span className="text-slate-500 block">Nilai Awal</span>
                  <strong className="font-mono tabular-nums text-slate-800">
                    {formatIDR(settleTarget.originalAmount)}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 block">Sudah Diproses</span>
                  <strong className="font-mono tabular-nums text-emerald-700">
                    {formatIDR(settleTarget.paidAmount)}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 block">Sisa Tagihan</span>
                  <strong className="font-mono tabular-nums text-slate-900">
                    {formatIDR(settleTarget.remainingAmount)}
                  </strong>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label htmlFor="stl-date" className="block text-xs font-medium text-slate-700 mb-1">
                    {settleTarget.type === 'PAYABLE' ? 'Tanggal Pembayaran' : 'Tanggal Diterima'}
                  </label>
                  <input
                    id="stl-date"
                    type="date"
                    required
                    value={entryDate}
                    onChange={(e) => setEntryDate(e.target.value)}
                    className="w-full min-h-[40px] px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label htmlFor="stl-ref" className="block text-xs font-medium text-slate-700 mb-1">
                    No. Bukti Transaksi
                  </label>
                  <input
                    id="stl-ref"
                    type="text"
                    required
                    value={referenceNo}
                    onChange={(e) => setReferenceNo(e.target.value)}
                    className="w-full min-h-[40px] px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="stl-amount" className="text-xs font-medium text-slate-700">
                      Nominal (Rp) — Cicil / Lunas
                    </label>
                    <button
                      type="button"
                      onClick={() => setAmountInput(String(settleTarget.remainingAmount))}
                      className="text-[11px] font-semibold text-sky-700 hover:text-sky-900"
                    >
                      Lunasi Penuh
                    </button>
                  </div>
                  <input
                    id="stl-amount"
                    type="number"
                    min={1}
                    max={settleTarget.remainingAmount}
                    step="any"
                    required
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    className="w-full min-h-[40px] px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
                  />
                </div>

                <div>
                  <label htmlFor="stl-method" className="block text-xs font-medium text-slate-700 mb-1">
                    Akun Kas / Bank
                  </label>
                  <select
                    id="stl-method"
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as 'BANK' | 'CASH')}
                    className="w-full min-h-[40px] px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    <option value="BANK">Bank Operasional (1102)</option>
                    <option value="CASH">Kas Tunai (1101)</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="stl-desc" className="block text-xs font-medium text-slate-700 mb-1">
                  Keterangan Jurnal
                </label>
                <input
                  id="stl-desc"
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>

              {/* Live Double-Entry Preview */}
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-md text-xs font-mono tabular-nums text-slate-700 space-y-1">
                <div className="text-[11px] font-sans font-semibold text-slate-600">
                  Jurnal Otomatis Double-Entry:
                </div>
                {settleTarget.type === 'PAYABLE' ? (
                  <div>
                    (D) 2101 Utang Usaha {formatIDR(parsedDraftAmount)} · (K){' '}
                    {paymentMethod === 'CASH' ? '1101 Kas Tunai' : '1102 Bank Operasional'}{' '}
                    {formatIDR(parsedDraftAmount)}
                  </div>
                ) : (
                  <div>
                    (D) {paymentMethod === 'CASH' ? '1101 Kas Tunai' : '1102 Bank Operasional'}{' '}
                    {formatIDR(parsedDraftAmount)} · (K) 1201 Piutang Usaha{' '}
                    {formatIDR(parsedDraftAmount)}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setSettleTarget(null)}
                  className="min-h-[40px] px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[40px] px-5 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-md"
                >
                  {submitting
                    ? 'Memposting Jurnal...'
                    : settleTarget.type === 'PAYABLE'
                    ? 'Simpan Pembayaran Utang'
                    : 'Simpan Penerimaan Piutang'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <InvoicePrintView
        open={Boolean(invoiceTarget)}
        journal={invoiceTarget?.journal ?? null}
        company={activeCompany}
        items={items}
        stockMovements={stockMovements}
        receivableItem={invoiceTarget?.receivable ?? null}
        onClose={() => setInvoiceTarget(null)}
        onEnsureStockMovements={ensureStockMovementsLoaded}
        onNotify={notify}
      />

      <WhatsAppReminderModal
        item={waTarget}
        onClose={() => setWaTarget(null)}
      />
    </div>
  );
};

function combinedAlertIcon(overdueCount: number, dueSoonCount: number) {
  if (overdueCount > 0) {
    return <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />;
  }
  if (dueSoonCount > 0) {
    return <CalendarClock className="w-4 h-4 text-amber-600 shrink-0" />;
  }
  return <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />;
}
