import React, { useState } from 'react';
import { useErp } from '../../context/ErpContext';
import { FISCAL_RULES_MAP, formatIDR } from '../../shared/erp-engine';
import type { PaymentMethod } from '../../shared/erp-types';
import { PeriodLockBanner } from '../PeriodLockBanner';

export const ExpensesView: React.FC = () => {
  const { accounts, journals, submitExpense, findLockedPeriod, guardProAction, notify } = useErp();
  const selectableAccounts = accounts.filter(
    (a) =>
      a.category === 'EXPENSE' ||
      (a.category === 'REVENUE' && (a.code === '4201' || a.code === '4202')),
  );

  const [accountCode, setAccountCode] = useState(selectableAccounts[0]?.code ?? '6101');
  const [entryDate, setEntryDate] = useState(new Date().toISOString().slice(0, 10));
  const [referenceNo, setReferenceNo] = useState(
    () => `EXP-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Date.now().toString().slice(-3)}`,
  );
  const [amount, setAmount] = useState(2500000);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('BANK');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const activeAccount = selectableAccounts.find((a) => a.code === accountCode) ?? selectableAccounts[0];
  const fiscalRule = activeAccount ? FISCAL_RULES_MAP[activeAccount.fiscalRuleCode] : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAccount) return;
    if (!guardProAction('Catat Biaya & Pendapatan Lainnya')) return;
    setSubmitting(true);
    try {
      await submitExpense({
        entryDate,
        referenceNo,
        accountCode: activeAccount.code,
        amount,
        paymentMethod,
        description: description.trim() || `${activeAccount.name}`,
      });
      setDescription('');
      setReferenceNo(
        `${activeAccount.category === 'REVENUE' ? 'INC' : 'EXP'}-${entryDate.replace(/-/g, '')}-${Math.floor(100 + Math.random() * 899)}`,
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal menyimpan transaksi.');
    } finally {
      setSubmitting(false);
    }
  };

  const expenseAndOtherJournals = journals.filter(
    (j) => j.referenceType === 'EXPENSE' || j.referenceType === 'OTHER_INCOME',
  );

  return (
    <div className="space-y-6">
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">
            Catat Biaya Operasional &amp; Pendapatan Lain-Lain
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Setiap akun otomatis memiliki penanda pasal UU PPh untuk kesiapan rekonsiliasi fiskal Coretax.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <PeriodLockBanner lockedPeriod={findLockedPeriod(entryDate)} />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="exp-account" className="block text-xs font-medium text-slate-700 mb-1">
                Akun Beban / Pendapatan Non-Operasional
              </label>
              <select
                id="exp-account"
                value={activeAccount?.code ?? ''}
                onChange={(e) => setAccountCode(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
              >
                {selectableAccounts.map((acc) => (
                  <option key={acc.code} value={acc.code}>
                    {acc.code} — {acc.name} ({acc.category === 'REVENUE' ? 'Pendapatan' : 'Beban'})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="exp-ref" className="block text-xs font-medium text-slate-700 mb-1">
                No. Bukti
              </label>
              <input
                id="exp-ref"
                type="text"
                required
                value={referenceNo}
                onChange={(e) => setReferenceNo(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="exp-date" className="block text-xs font-medium text-slate-700 mb-1">
                Tanggal
              </label>
              <input
                id="exp-date"
                type="date"
                required
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>

            <div>
              <label htmlFor="exp-amount" className="block text-xs font-medium text-slate-700 mb-1">
                Nominal (Rp)
              </label>
              <input
                id="exp-amount"
                type="number"
                min={1}
                required
                value={amount}
                onChange={(e) => setAmount(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="exp-method" className="block text-xs font-medium text-slate-700 mb-1">
                Kas / Bank / Tempo
              </label>
              <select
                id="exp-method"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
              >
                <option value="BANK">Transfer Bank (1102)</option>
                <option value="CASH">Kas Tunai (1101)</option>
                <option value="CREDIT">Utang / Piutang</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="exp-desc" className="block text-xs font-medium text-slate-700 mb-1">
                Keterangan Transaksi
              </label>
              <input
                id="exp-desc"
                type="text"
                required
                placeholder="Contoh: Bayar tagihan listrik, gaji bulanan, atau dividen saham DN"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
          </div>

          {fiscalRule && (
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-md text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <span className="font-semibold text-slate-800">Auto-Tagging Fiskal:</span>{' '}
                <span className="text-slate-700">{fiscalRule.legalCitation}</span>
                <span className="block text-slate-500 mt-0.5">{fiscalRule.description}</span>
              </div>
              <span className="font-medium text-slate-700 whitespace-nowrap shrink-0">
                {fiscalRule.adjustmentType === 'POSITIVE'
                  ? 'Koreksi Positif (+)'
                  : fiscalRule.adjustmentType === 'NEGATIVE'
                  ? 'Koreksi Negatif (-)'
                  : fiscalRule.adjustmentType === 'PROPORTIONAL'
                  ? 'Proporsional'
                  : 'Normal / Non-Koreksi'}
              </span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || Boolean(findLockedPeriod(entryDate))}
            className="px-5 py-2.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-md"
          >
            {submitting ? 'Memposting...' : 'Simpan & Posting ke Buku Besar'}
          </button>
        </form>
      </section>

      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h3 className="text-sm font-semibold text-slate-900">
            Riwayat Biaya &amp; Pendapatan Non-Operasional
          </h3>
        </div>
        {expenseAndOtherJournals.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Belum ada catatan biaya atau pendapatan lain-lain.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                  <th className="py-2.5 px-4 font-medium">Tanggal</th>
                  <th className="py-2.5 px-4 font-medium">No. Bukti</th>
                  <th className="py-2.5 px-4 font-medium">Jenis</th>
                  <th className="py-2.5 px-4 font-medium">Keterangan</th>
                  <th className="py-2.5 px-4 font-medium text-right">Nominal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {expenseAndOtherJournals.map((j) => {
                  const total = j.lines.reduce((s, l) => s + l.debit, 0);
                  return (
                    <tr key={j.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600">{j.entryDate}</td>
                      <td className="py-2.5 px-4 font-mono text-slate-900">{j.referenceNo}</td>
                      <td className="py-2.5 px-4 text-slate-700">
                        {j.referenceType === 'OTHER_INCOME' ? 'Pendapatan Lain' : 'Biaya'}
                      </td>
                      <td className="py-2.5 px-4 text-slate-800">{j.description}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right font-medium text-slate-900">
                        {formatIDR(total)}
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
