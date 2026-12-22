import type { CompanySubscription, SubscriptionStatus } from './erp-types.ts';

export const PRO_MONTHLY_PRICE_IDR = 150_000;
export const PRO_EXTENSION_DAYS = 30;
export const TRIAL_DAYS = 14;
export const EXPIRY_REMINDER_WINDOW_DAYS = 3;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface EvaluatedSubscription {
  plan: 'PRO';
  status: SubscriptionStatus;
  isProActive: boolean;
  isTrial: boolean;
  daysLeft: number;
  isExpiringSoon: boolean;
  expiresAtIso: string | null;
  lastOrderId: string;
}

export function buildTrialExpiryDate(now: Date = new Date()): Date {
  return new Date(now.getTime() + TRIAL_DAYS * MS_PER_DAY);
}

/**
 * Early Renewal rule:
 * If currentExpiresAt is still in the future relative to `now`,
 * add 30 days on top of currentExpiresAt (e.g. 5 days left -> 35 days).
 * Otherwise extend 30 days from `now`.
 */
export function computeExtendedExpiresAt(
  currentExpiresAt: Date | string | null | undefined,
  now: Date = new Date(),
  daysToAdd: number = PRO_EXTENSION_DAYS,
): Date {
  const parsedCurrent =
    currentExpiresAt instanceof Date
      ? currentExpiresAt
      : typeof currentExpiresAt === 'string' && currentExpiresAt
      ? new Date(currentExpiresAt)
      : null;

  const baseMs =
    parsedCurrent && !Number.isNaN(parsedCurrent.getTime()) && parsedCurrent.getTime() > now.getTime()
      ? parsedCurrent.getTime()
      : now.getTime();

  return new Date(baseMs + daysToAdd * MS_PER_DAY);
}

export function evaluateSubscriptionState(
  sub: Partial<CompanySubscription> | null | undefined,
  now: Date = new Date(),
): EvaluatedSubscription {
  const lastOrderId = typeof sub?.lastOrderId === 'string' ? sub.lastOrderId : '';
  const rawExpires = sub?.expiresAt ? new Date(sub.expiresAt) : null;
  const validExpires =
    rawExpires && !Number.isNaN(rawExpires.getTime()) ? rawExpires : null;

  if (
    validExpires &&
    validExpires.getTime() > now.getTime() &&
    (sub?.status === 'ACTIVE' || sub?.status === 'TRIAL')
  ) {
    const diffMs = validExpires.getTime() - now.getTime();
    const daysLeft = Math.max(1, Math.ceil(diffMs / MS_PER_DAY));
    return {
      plan: 'PRO',
      status: sub.status,
      isProActive: true,
      isTrial: sub.status === 'TRIAL',
      daysLeft,
      isExpiringSoon: daysLeft <= EXPIRY_REMINDER_WINDOW_DAYS,
      expiresAtIso: validExpires.toISOString(),
      lastOrderId,
    };
  }

  return {
    plan: 'PRO',
    status: 'EXPIRED',
    isProActive: false,
    isTrial: false,
    daysLeft: 0,
    isExpiringSoon: false,
    expiresAtIso: validExpires ? validExpires.toISOString() : null,
    lastOrderId,
  };
}

export function formatSubscriptionExpiryID(iso: string | null | undefined): string {
  if (!iso) return 'Belum aktif';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Belum aktif';
  return d.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}
