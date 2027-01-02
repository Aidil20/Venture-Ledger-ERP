import type { LockedPeriodRecord, PeriodLockScope } from './erp-types';

export const PERIOD_LOCK_ERROR_MESSAGE =
  'Periode ini sudah ditutup/dikunci. Hubungi Owner jika perlu penyesuaian.';

export const PERIOD_LOCK_MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

export function buildLockedPeriodId(
  scope: PeriodLockScope,
  year: number,
  month = 0,
): string {
  const safeYear = Math.trunc(year);
  if (scope === 'YEAR') {
    return `Y-${safeYear}`;
  }
  const safeMonth = Math.min(12, Math.max(1, Math.trunc(month)));
  return `M-${safeYear}-${String(safeMonth).padStart(2, '0')}`;
}

export function formatLockedPeriodLabel(
  scope: PeriodLockScope,
  year: number,
  month = 0,
): string {
  const safeYear = Math.trunc(year);
  if (scope === 'YEAR') {
    return `Tahun Buku ${safeYear}`;
  }
  const safeMonth = Math.min(12, Math.max(1, Math.trunc(month)));
  const monthName = PERIOD_LOCK_MONTH_NAMES_ID[safeMonth - 1] ?? `Bulan ${safeMonth}`;
  return `${monthName} ${safeYear}`;
}

export function parseDateYearMonth(dateStr: string): { year: number; month: number } | null {
  const trimmed = String(dateStr ?? '').trim();
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return null;
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  return { year, month };
}

export function findLockedPeriodForDate(
  dateStr: string,
  lockedPeriods: LockedPeriodRecord[],
): LockedPeriodRecord | null {
  if (!lockedPeriods || lockedPeriods.length === 0) return null;
  const parsed = parseDateYearMonth(dateStr);
  if (!parsed) return null;

  const yearLock = lockedPeriods.find(
    (p) => p.scope === 'YEAR' && p.year === parsed.year,
  );
  if (yearLock) return yearLock;

  const monthLock = lockedPeriods.find(
    (p) => p.scope === 'MONTH' && p.year === parsed.year && p.month === parsed.month,
  );
  return monthLock ?? null;
}

export function isDateInLockedPeriod(
  dateStr: string,
  lockedPeriods: LockedPeriodRecord[],
): boolean {
  return findLockedPeriodForDate(dateStr, lockedPeriods) !== null;
}

export function getPeriodLockErrorMessage(locked?: LockedPeriodRecord | null): string {
  if (!locked) return PERIOD_LOCK_ERROR_MESSAGE;
  const label = locked.label || formatLockedPeriodLabel(locked.scope, locked.year, locked.month);
  return `${PERIOD_LOCK_ERROR_MESSAGE} (${label})`;
}

export function sortLockedPeriods(periods: LockedPeriodRecord[]): LockedPeriodRecord[] {
  return [...periods].sort((a, b) => {
    if (b.year !== a.year) return b.year - a.year;
    if (a.scope !== b.scope) return a.scope === 'YEAR' ? -1 : 1;
    return b.month - a.month;
  });
}

export function validateLockedPeriodInput(
  scope: PeriodLockScope,
  year: number,
  month: number,
): string | null {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    return 'Tahun buku harus antara 2000 hingga 2100.';
  }
  if (scope === 'MONTH' && (!Number.isInteger(month) || month < 1 || month > 12)) {
    return 'Bulan harus antara 1 (Januari) hingga 12 (Desember).';
  }
  return null;
}
