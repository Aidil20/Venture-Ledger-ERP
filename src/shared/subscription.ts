import type { CompanySubscription, SubscriptionStatus } from './erp-types.js';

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

export const PENDING_ORDER_STORAGE_PREFIX = 'ventureledger_pending_order';

const MIDTRANS_ORDER_ID_RE = /^VLD-(?:PRO|SBX)-[A-Za-z0-9_-]{4,100}$/;

export function isValidMidtransOrderId(orderId: string | null | undefined): boolean {
  if (typeof orderId !== 'string') return false;
  return MIDTRANS_ORDER_ID_RE.test(orderId.trim());
}

export function buildPendingOrderStorageKey(uid: string, companyId: string): string {
  return `${PENDING_ORDER_STORAGE_PREFIX}:${uid}:${companyId}`;
}

const TERMINAL_FAILURE_STATUSES = new Set([
  'expire',
  'cancel',
  'deny',
  'failure',
  'refund',
  'partial_refund',
  'chargeback',
  'partial_chargeback',
]);

export function isMidtransTerminalFailure(transactionStatus: string | null | undefined): boolean {
  if (!transactionStatus) return false;
  return TERMINAL_FAILURE_STATUSES.has(transactionStatus.trim().toLowerCase());
}

export interface BillingVerificationEvaluation {
  processed: boolean;
  alreadyPaid: boolean;
  transactionStatus: string;
  fraudStatus?: string;
  pendingOrderStatus: 'PAID' | 'PENDING' | 'FAILED';
  subscription: CompanySubscription | null;
}

/**
 * Evaluates a verified Midtrans transaction status idempotently.
 * Never double-extends if orderId matches lastActivatedOrderId.
 */
export function evaluateBillingVerificationResult(params: {
  orderId: string;
  transactionStatus: string;
  fraudStatus?: string;
  currentExpiresAtIso?: string | null;
  lastActivatedOrderId?: string | null;
  now?: Date;
}): BillingVerificationEvaluation {
  const status = (params.transactionStatus || '').trim().toLowerCase();
  const fraud = params.fraudStatus ? params.fraudStatus.trim().toLowerCase() : undefined;
  const orderId = params.orderId.trim();

  const isSuccess =
    status === 'settlement' || (status === 'capture' && (!fraud || fraud === 'accept'));

  if (params.lastActivatedOrderId && params.lastActivatedOrderId.trim() === orderId) {
    return {
      processed: false,
      alreadyPaid: true,
      transactionStatus: params.transactionStatus,
      fraudStatus: params.fraudStatus,
      pendingOrderStatus: 'PAID',
      subscription: null,
    };
  }

  if (isSuccess) {
    const nextExpiry = computeExtendedExpiresAt(params.currentExpiresAtIso, params.now);
    return {
      processed: true,
      alreadyPaid: false,
      transactionStatus: params.transactionStatus,
      fraudStatus: params.fraudStatus,
      pendingOrderStatus: 'PAID',
      subscription: {
        plan: 'PRO',
        status: 'ACTIVE',
        expiresAt: nextExpiry.toISOString(),
        lastOrderId: orderId,
      },
    };
  }

  if (isMidtransTerminalFailure(status)) {
    return {
      processed: false,
      alreadyPaid: false,
      transactionStatus: params.transactionStatus,
      fraudStatus: params.fraudStatus,
      pendingOrderStatus: 'FAILED',
      subscription: null,
    };
  }

  return {
    processed: false,
    alreadyPaid: false,
    transactionStatus: params.transactionStatus,
    fraudStatus: params.fraudStatus,
    pendingOrderStatus: 'PENDING',
    subscription: null,
  };
}

