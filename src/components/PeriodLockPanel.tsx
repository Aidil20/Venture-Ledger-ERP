import React, { useMemo, useState } from 'react';
import { Lock, ShieldAlert, Unlock } from 'lucide-react';
import { useErp } from '../context/ErpContext';
import {
  PERIOD_LOCK_MONTH_NAMES_ID,
  buildLockedPeriodId,
  formatLockedPeriodLabel,
} from '../shared/period-lock';
import type { PeriodLockScope } from '../shared/erp-types';

export const PeriodLockPanel: React.FC = () => {
  const {
    can,
    fiscalYear,
    availableFiscalYears,
    lockedPeriods,
    lockPeriod,
    unlockPeriod,
    notify,
  } = useErp();

  const canLock = can('reports', 'lock_period');
  const canUnlock = can('reports', 'unlock_period');

  const [scope, setScope] = useState<PeriodLockScope>('MONTH');
  const [selectedYear, setSelectedYear] = useState<number>(() => fiscalYear || new Date().getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number>(() => new Date().getMonth() + 1);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [unlockTargetId, setUnlockTargetId] = useState<string | null>(null);
  const [unlockingId, setUnlockingId] = useState<string | null>(null);

  const yearOptions = useMemo(() => {
    const base = new Set<number>(availableFiscalYears);
    const nowYr = new Date().getFullYear();
    base.add(nowYr - 1);
    base.add(nowYr);
    base.add(nowYr + 1);
    base.add(selectedYear);
    return Array.from(base).sort((a, b) => b - a);
  }, [availableFiscalYears, selectedYear]);

  if (!canLock) return null;

  const targetPeriodId = buildLockedPeriodId(scope, selectedYear, scope === 'YEAR' ? 0 : selectedMonth);
  const targetLabel = formatLockedPeriodLabel(scope, selectedYear, scope === 'YEAR' ? 0 : selectedMonth);
  const isAlreadyLocked = lockedPeriods.some((p) => p.id === targetPeriodId);
  const isYearAlreadyLocked =
    scope === 'MONTH' && lockedPeriods.some((p) => p.scope === 'YEAR' && p.year === selectedYear);

  const handleLock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isAlreadyLocked) {
      notify('info', `Periode ${targetLabel} sudah berstatus terkunci.`);
      return;
    }
    setSubmitting(true);
    try {
      await lockPeriod({
        scope,
        year: selectedYear,
        month: scope === 'YEAR' ? 0 : selectedMonth,
        reason: reason.trim() || undefined,
      });
      setReason('');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal mengunci periode.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUnlock = async (periodId: string) => {
    setUnlockingId(periodId);
    try {
      await unlockPeriod(periodId);
      setUnlockTargetId(null);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal membuka kunci periode.');
    } finally {
      setUnlockingId(null);
    }
  };

  return (
    <section
      aria-label="Kunci Periode dan Tutup Buku"
      className="bg-white border border-slate-200 rounded-lg overflow-hidden no-print"
    >
      <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <Lock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Kunci Periode / Tutup Buku (Period Lock)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Cegah penambahan transaksi, retur, atau stok opname pada bulan atau tahun buku yang sudah ditutup.
              {!canUnlock && ' Pembukaan kembali kunci hanya dapat dilakukan oleh Owner.'}
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded bg-slate-100 text-slate-700 border border-slate-200">
          {lockedPeriods.length} periode terkunci
        </span>
      </div>

      <div className="p-4 sm:p-6 space-y-5">
        <form onSubmit={handleLock} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
          <div className="lg:col-span-3">
            <label htmlFor="pl-scope" className="block text-xs font-medium text-slate-700 mb-1">
              Cakupan Kunci
            </label>
            <select
              id="pl-scope"
              value={scope}
              onChange={(e) => setScope(e.target.value as PeriodLockScope)}
              className="w-full min-h-[38px] px-3 py-2 text-xs font-medium border border-slate-300 rounded-md bg-white text-slate-900"
            >
              <option value="MONTH">Per Bulan</option>
              <option value="YEAR">Seluruh Tahun Buku</option>
            </select>
          </div>

          <div className="lg:col-span-2">
            <label htmlFor="pl-year" className="block text-xs font-medium text-slate-700 mb-1">
              Tahun Buku
            </label>
            <select
              id="pl-year"
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              className="w-full min-h-[38px] px-3 py-2 text-xs font-mono font-semibold border border-slate-300 rounded-md bg-white text-slate-900"
            >
              {yearOptions.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          </div>

          {scope === 'MONTH' && (
            <div className="lg:col-span-2">
              <label htmlFor="pl-month" className="block text-xs font-medium text-slate-700 mb-1">
                Bulan
              </label>
              <select
                id="pl-month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(Number(e.target.value))}
                className="w-full min-h-[38px] px-3 py-2 text-xs border border-slate-300 rounded-md bg-white text-slate-900"
              >
                {PERIOD_LOCK_MONTH_NAMES_ID.map((mName, idx) => (
                  <option key={mName} value={idx + 1}>
                    {mName}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className={scope === 'MONTH' ? 'sm:col-span-2 lg:col-span-3' : 'sm:col-span-2 lg:col-span-5'}>
            <label htmlFor="pl-reason" className="block text-xs font-medium text-slate-700 mb-1">
              Catatan (Opsional)
            </label>
            <input
              id="pl-reason"
              type="text"
              maxLength={240}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Mis. Tutup buku bulanan / audit selesai"
              className="w-full min-h-[38px] px-3 py-2 text-xs border border-slate-300 rounded-md text-slate-900"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-2">
            <button
              type="submit"
              disabled={submitting || isAlreadyLocked || isYearAlreadyLocked}
              className="w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 disabled:bg-slate-300 disabled:text-slate-600 rounded-md transition-colors whitespace-nowrap"
            >
              <Lock className="w-3.5 h-3.5" />
              {submitting ? 'Mengunci...' : isAlreadyLocked ? 'Sudah Terkunci' : 'Kunci Periode'}
            </button>
          </div>
        </form>

        {(isAlreadyLocked || isYearAlreadyLocked) && (
          <div className="flex items-center gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
            <ShieldAlert className="w-4 h-4 shrink-0 text-amber-600" />
            <span>
              {isYearAlreadyLocked
                ? `Seluruh Tahun Buku ${selectedYear} sudah terkunci sehingga bulan ${PERIOD_LOCK_MONTH_NAMES_ID[selectedMonth - 1]} ${selectedYear} otomatis ikut terkunci.`
                : `Periode ${targetLabel} sudah berstatus terkunci.`}
            </span>
          </div>
        )}

        <div className="border-t border-slate-200 pt-4">
          <h4 className="text-xs font-semibold text-slate-700 mb-2.5">
            Daftar Periode Terkunci
          </h4>
          {lockedPeriods.length === 0 ? (
            <p className="text-xs text-slate-500 py-2">
              Belum ada periode yang dikunci. Seluruh bulan dan tahun buku saat ini terbuka untuk pencatatan transaksi.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-md overflow-hidden">
              {lockedPeriods.map((p) => {
                const confirming = unlockTargetId === p.id;
                const isBusy = unlockingId === p.id;
                return (
                  <div
                    key={p.id}
                    className="p-3 bg-white flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 text-xs"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-amber-300 bg-amber-50 text-amber-900 font-semibold">
                          <Lock className="w-3 h-3" />
                          {p.label}
                        </span>
                        <span className="text-[11px] font-mono text-slate-500">
                          {p.scope === 'YEAR' ? 'Tahunan' : 'Bulanan'} · {p.id}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600 break-words">
                        {p.reason ? `${p.reason} · ` : ''}
                        Dikunci oleh <strong>{p.lockedByName || p.lockedByRole || 'Owner'}</strong>
                        {p.lockedByRole ? ` (${p.lockedByRole})` : ''}
                        {p.lockedAt ? ` · ${p.lockedAt.slice(0, 10)}` : ''}
                      </div>
                    </div>

                    <div className="shrink-0 flex flex-wrap items-center gap-2">
                      {!canUnlock ? (
                        <span className="text-[11px] font-medium text-slate-500">
                          Buka kunci: Khusus Owner
                        </span>
                      ) : confirming ? (
                        <>
                          <span className="text-[11px] text-slate-600">Buka kembali?</span>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleUnlock(p.id)}
                            className="px-2.5 py-1.5 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded"
                          >
                            {isBusy ? 'Membuka...' : 'Ya, Buka'}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setUnlockTargetId(null)}
                            className="px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded"
                          >
                            Batal
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setUnlockTargetId(p.id)}
                          aria-label={`Buka kunci ${p.label}`}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-md"
                        >
                          <Unlock className="w-3.5 h-3.5" />
                          Buka Kunci
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
