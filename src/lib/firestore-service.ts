import {
  Timestamp,
  type DocumentData,
  type Query,
  type QueryConstraint,
  type QueryDocumentSnapshot,
  type WriteBatch,
  collection,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  auth,
  db,
  ensureVerifiedUserToken,
  refreshAuthTokenAfterPermissionDenied,
} from './firebase';
import { OperationType, handleFirestoreError } from './firestore-errors';
import {
  PRO_MONTHLY_PRICE_IDR,
  buildTrialExpiryDate,
  computeExtendedExpiresAt,
  isValidMidtransOrderId,
} from '../shared/subscription';
import {
  type OwnerDraftInput,
  STOCK_OPNAME_REASON_LABELS,
  assertBalancedJournal,
  buildCapitalContributionJournalLines,
  buildClosingDividendPayoutJournalLines,
  buildClosingTaxSettlementJournalLines,
  buildCoaTemplate,
  buildPayablesSettlementJournalLines,
  buildPurchaseJournalLines,
  buildPurchaseReturnJournalLines,
  buildReceivablesSettlementJournalLines,
  buildSaleJournalLines,
  buildSalesReturnJournalLines,
  buildStockInJournalLines,
  buildStockOutJournalLines,
  computeFifoConsumption,
  computeOwnerSyncPlan,
  computeStockOpnamePlan,
  computeVEquityDistribution,
  getSettlementAccount,
  normalizeClosingRecord,
  partitionBatchOps,
  resolveEquityRatioMode,
  round2,
} from '../shared/erp-engine';
import type {
  AccountingStandard,
  ChartOfAccount,
  ClosingHistoryRecord,
  ClosingSettlementMethod,
  CompanyOwner,
  CompanyProfile,
  CompanySubscription,
  EntityType,
  EquityRatioMode,
  FixedAssetCategory,
  FixedAssetDepreciationMethod,
  FixedAssetPurchaseSource,
  FixedAssetRecord,
  InventoryBatch,
  InventoryItem,
  JournalEntry,
  JournalLine,
  JournalSaleLineItem,
  LockedPeriodRecord,
  OwnerTaxType,
  PaymentMethod,
  PeriodLockScope,
  StockMovementDirection,
  StockMovementReason,
  StockMovementRecord,
  StockOpnameReason,
  SubLedgerType,
  SubscriptionStatus,
  TaxRegime,
} from '../shared/erp-types';
import {
  type FixedAssetCreateInput,
  buildFixedAssetAcquisitionJournalLines,
  computeMonthlyDepreciationPlan,
  formatMonthPeriodLabelId,
  roundRupiah,
  validateFixedAssetInput,
} from '../shared/fixed-assets';
import {
  buildLockedPeriodId,
  formatLockedPeriodLabel,
  sortLockedPeriods,
  validateLockedPeriodInput,
} from '../shared/period-lock';
import {
  inspectSaleBatchRuleMismatch,
  isPermissionDeniedError,
  normalizeEmail,
  sanitizeJournalReferenceNo,
} from '../shared/auth-helpers';
import type {
  MemberStatus,
  TenantMember,
  UserMembershipIndex,
  UserRole,
} from '../shared/rbac';

export interface AuditActor {
  uid: string;
  email?: string;
  displayName?: string;
  role: UserRole;
}

function applyAuditActorFields(
  target: Record<string, unknown>,
  actor?: AuditActor,
): {
  createdByUid?: string;
  createdByEmail?: string;
  createdByName?: string;
  createdByRole?: UserRole;
} {
  const effectiveActorUid = auth.currentUser?.uid || actor?.uid || '';
  if (!effectiveActorUid) return {};
  const createdByUid = clampStr(effectiveActorUid, 128);
  const createdByEmail = clampStr(actor?.email || auth.currentUser?.email, 180) || undefined;
  const createdByName = clampStr(actor?.displayName || auth.currentUser?.displayName, 120) || undefined;
  const createdByRole = actor?.role;
  target.createdByUid = createdByUid;
  if (createdByEmail) target.createdByEmail = createdByEmail;
  if (createdByName) target.createdByName = createdByName;
  if (createdByRole) target.createdByRole = createdByRole;
  return { createdByUid, createdByEmail, createdByName, createdByRole };
}

async function runVerifiedFirestoreWrite<T>(
  operation: () => Promise<T>,
  opType: OperationType,
  path: string,
  onPermissionDeniedDiagnose?: () => Promise<string | null>,
): Promise<T> {
  await ensureVerifiedUserToken();
  try {
    return await operation();
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      const { emailVerified } = await refreshAuthTokenAfterPermissionDenied();
      if (!emailVerified) {
        handleFirestoreError(
          new Error('Email akun Anda belum terverifikasi (emailVerified = false).'),
          opType,
          path,
        );
      }
      try {
        return await operation();
      } catch (retryError) {
        if (onPermissionDeniedDiagnose) {
          const detail = await onPermissionDeniedDiagnose().catch(() => null);
          if (detail) {
            const baseMsg = retryError instanceof Error ? retryError.message : String(retryError);
            handleFirestoreError(new Error(`${baseMsg} | Detail: ${detail}`), opType, path);
          }
        }
        handleFirestoreError(retryError, opType, path);
      }
    }
    handleFirestoreError(error, opType, path);
  }
}

function parseCompanySubscription(raw: unknown): CompanySubscription | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const expiresRaw = r.expiresAt as { toDate?: () => Date } | string | undefined;
  const expiresAt =
    expiresRaw && typeof (expiresRaw as { toDate?: () => Date }).toDate === 'function'
      ? (expiresRaw as { toDate: () => Date }).toDate().toISOString()
      : typeof expiresRaw === 'string'
      ? expiresRaw
      : '';
  const status: SubscriptionStatus =
    r.status === 'ACTIVE' || r.status === 'TRIAL' || r.status === 'EXPIRED'
      ? r.status
      : 'EXPIRED';
  return {
    plan: 'PRO',
    status,
    expiresAt,
    lastOrderId: typeof r.lastOrderId === 'string' ? r.lastOrderId : '',
  };
}

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now()}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}

function clampStr(value: string | undefined | null, maxLen: number): string {
  return String(value ?? '').trim().slice(0, maxLen);
}

function safeDateStr(val: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(val) ? val : new Date().toISOString().slice(0, 10);
}

function companyBasePath(uid: string, companyId: string): string {
  return `users/${uid}/companies/${companyId}`;
}

function describeBatchTargets(base: string, targets: string[]): string {
  const unique = Array.from(new Set(targets.filter(Boolean)));
  if (unique.length === 0) return base;
  return `${base} [batch: ${unique.join(', ')}]`;
}

// Firestore rules limit total exists()/get()/existsAfter()/getAfter() calls to 20 per writeBatch.
// Staff writes execute companyIsActive() (getAfter) + isActiveMemberWithRole() (get) = 2 lookups/op,
// plus 2 exists(lockedPeriods) calls on journal create => 6 * 2 + 2 = 14 <= 20.
const MAX_SUBCOLLECTION_OPS_PER_BATCH = 6;

export const ACCOUNTS_PAGE_SIZE = 100;
export const OWNERS_PAGE_SIZE = 30;
export const ITEMS_PAGE_SIZE = 100;
export const BATCHES_PAGE_SIZE = 100;
export const JOURNALS_PAGE_SIZE = 20;
export const MOVEMENTS_PAGE_SIZE = 20;
export const CLOSINGS_PAGE_SIZE = 20;
export type FirestoreCursor = QueryDocumentSnapshot<DocumentData> | null;

function sliceCursorPage(
  docs: QueryDocumentSnapshot<DocumentData>[],
  pageSize: number,
): {
  pageDocs: QueryDocumentSnapshot<DocumentData>[];
  nextCursor: FirestoreCursor;
  hasMore: boolean;
} {
  const hasMore = docs.length > pageSize;
  const pageDocs = hasMore ? docs.slice(0, pageSize) : docs;
  return {
    pageDocs,
    nextCursor: pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null,
    hasMore,
  };
}

let warnedMissingCompositeIndex = false;

function isMissingIndexError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err ?? '').toLowerCase();
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code ?? '').toLowerCase()
      : '';
  return code === 'failed-precondition' || msg.includes('requires an index');
}

async function getDocsWithTieBreakerFallback(
  buildQuery: (withDocIdTieBreaker: boolean) => Query<DocumentData>,
) {
  try {
    return await getDocs(buildQuery(true));
  } catch (err) {
    if (isMissingIndexError(err)) {
      if (!warnedMissingCompositeIndex) {
        warnedMissingCompositeIndex = true;
        console.warn(
          'Composite index with __name__ tie-breaker is not yet deployed; falling back to base orderBy query.',
          err,
        );
      }
      return await getDocs(buildQuery(false));
    }
    throw err;
  }
}

async function commitSubcollectionChunks(
  ops: Array<(wb: WriteBatch) => void>,
  initialBatch?: WriteBatch,
): Promise<void> {
  if (ops.length === 0) {
    if (initialBatch) {
      await initialBatch.commit();
    }
    return;
  }

  const chunks = partitionBatchOps(ops, MAX_SUBCOLLECTION_OPS_PER_BATCH);
  if (initialBatch) {
    for (const op of chunks[0]) op(initialBatch);
    await initialBatch.commit();
    for (let i = 1; i < chunks.length; i += 1) {
      const wb = writeBatch(db);
      for (const op of chunks[i]) op(wb);
      await wb.commit();
    }
    return;
  }

  for (const chunk of chunks) {
    const wb = writeBatch(db);
    for (const op of chunk) op(wb);
    await wb.commit();
  }
}

export async function ensureUserProfileDoc(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, path);
  await runVerifiedFirestoreWrite(
    async () => {
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, {
          uid: user.uid,
          email: clampStr(user.email || 'user@example.com', 180),
          displayName: clampStr(user.displayName || user.email?.split('@')[0] || '', 120),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const data = snap.data();
        const nextEmail = clampStr(user.email || String(data.email || ''), 180);
        const nextName = clampStr(user.displayName || String(data.displayName || ''), 120);
        if (nextEmail !== data.email || nextName !== data.displayName) {
          await updateDoc(ref, {
            email: nextEmail,
            displayName: nextName,
            updatedAt: serverTimestamp(),
          });
        }
      }
    },
    OperationType.WRITE,
    path,
  );
}

function mapCompanyDoc(id: string, data: DocumentData): CompanyProfile {
  return {
    id,
    name: String(data.name ?? ''),
    entityType: data.entityType as EntityType,
    accountingStandard: data.accountingStandard as AccountingStandard,
    inventoryMethod: 'FIFO',
    taxRegime: data.taxRegime as TaxRegime,
    npwp: String(data.npwp ?? ''),
    nitku: String(data.nitku ?? ''),
    address: String(data.address ?? ''),
    phone: typeof data.phone === 'string' ? data.phone : '',
    email: typeof data.email === 'string' ? data.email : '',
    bankName: typeof data.bankName === 'string' ? data.bankName : '',
    bankAccountNo: typeof data.bankAccountNo === 'string' ? data.bankAccountNo : '',
    bankAccountHolder: typeof data.bankAccountHolder === 'string' ? data.bankAccountHolder : '',
    invoiceFooter: typeof data.invoiceFooter === 'string' ? data.invoiceFooter : '',
    businessSector: typeof data.businessSector === 'string' ? data.businessSector : '',
    calkAdditionalNotes: typeof data.calkAdditionalNotes === 'string' ? data.calkAdditionalNotes : '',
    calkSignCity: typeof data.calkSignCity === 'string' ? data.calkSignCity : '',
    calkSignName: typeof data.calkSignName === 'string' ? data.calkSignName : '',
    calkSignRole: typeof data.calkSignRole === 'string' ? data.calkSignRole : '',
    fiscalYearStartMonth: Number(data.fiscalYearStartMonth ?? 1),
    equityRatioMode: resolveEquityRatioMode(data.equityRatioMode as EquityRatioMode | undefined),
    subscription: parseCompanySubscription(data.subscription),
    createdAt: data.createdAt?.toDate ? data.createdAt.toDate().toISOString() : undefined,
  };
}

export async function fsListCompanies(uid: string): Promise<CompanyProfile[]> {
  const path = `users/${uid}/companies`;
  try {
    const q = query(collection(db, path), where('ownerUid', '==', uid), limit(25));
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapCompanyDoc(d.id, d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

function mapAccountDoc(
  companyId: string,
  d: QueryDocumentSnapshot<DocumentData>,
): ChartOfAccount {
  const r = d.data();
  return {
    id: d.id,
    companyId,
    code: String(r.code ?? ''),
    name: String(r.name ?? ''),
    category: r.category as ChartOfAccount['category'],
    normalBalance: r.normalBalance as ChartOfAccount['normalBalance'],
    fiscalRuleCode: String(r.fiscalRuleCode ?? 'NON_TAX_BS'),
  };
}

function mapOwnerDoc(
  companyId: string,
  d: QueryDocumentSnapshot<DocumentData>,
): CompanyOwner {
  const r = d.data();
  return {
    id: d.id,
    companyId,
    ownerName: String(r.ownerName ?? ''),
    ownerTaxType: r.ownerTaxType as OwnerTaxType,
    npwpOrNik: String(r.npwpOrNik ?? ''),
    role: String(r.role ?? ''),
    profitSharePercentage: Number(r.profitSharePercentage ?? 0),
    capitalContribution: Number(r.capitalContribution ?? 0),
  };
}

function mapItemDoc(
  companyId: string,
  d: QueryDocumentSnapshot<DocumentData>,
): InventoryItem {
  const r = d.data();
  return {
    id: d.id,
    companyId,
    sku: String(r.sku ?? ''),
    name: String(r.name ?? ''),
    unit: String(r.unit ?? 'Pcs'),
    defaultSellingPrice: Number(r.defaultSellingPrice ?? 0),
    reorderPoint: Number(r.reorderPoint ?? 0),
    isActive: r.isActive === undefined ? undefined : Boolean(r.isActive),
  };
}

function mapBatchDoc(
  companyId: string,
  d: QueryDocumentSnapshot<DocumentData>,
): InventoryBatch {
  const r = d.data();
  return {
    id: d.id,
    companyId,
    itemId: String(r.itemId ?? ''),
    batchCode: String(r.batchCode ?? ''),
    receivedDate: String(r.receivedDate ?? ''),
    qtyReceived: Number(r.qtyReceived ?? 0),
    qtyRemaining: Number(r.qtyRemaining ?? 0),
    unitCost: Number(r.unitCost ?? 0),
    referenceNo: String(r.referenceNo ?? ''),
  };
}

function mapStockMovementDoc(
  companyId: string,
  d: QueryDocumentSnapshot<DocumentData>,
): StockMovementRecord {
  const r = d.data();
  return {
    id: d.id,
    companyId,
    itemId: String(r.itemId ?? ''),
    sku: String(r.sku ?? ''),
    itemName: String(r.itemName ?? ''),
    unit: String(r.unit ?? 'Pcs'),
    movementDate: String(r.movementDate ?? ''),
    direction: r.direction as StockMovementDirection,
    reason: r.reason as StockMovementReason,
    referenceNo: String(r.referenceNo ?? ''),
    qty: Number(r.qty ?? 0),
    unitCost: Number(r.unitCost ?? 0),
    totalValue: Number(r.totalValue ?? 0),
    balanceAfter: Number(r.balanceAfter ?? 0),
    notes: String(r.notes ?? ''),
    journalEntryId: r.journalEntryId ? String(r.journalEntryId) : null,
    sourceJournalId: r.sourceJournalId ? String(r.sourceJournalId) : null,
    sourceBatchId: r.sourceBatchId ? String(r.sourceBatchId) : null,
    createdByUid: typeof r.createdByUid === 'string' ? r.createdByUid : undefined,
    createdByEmail: typeof r.createdByEmail === 'string' ? r.createdByEmail : undefined,
    createdByName: typeof r.createdByName === 'string' ? r.createdByName : undefined,
    createdByRole:
      r.createdByRole === 'owner' || r.createdByRole === 'akuntan' || r.createdByRole === 'kasir'
        ? r.createdByRole
        : undefined,
    createdAt: r.createdAt?.toDate ? r.createdAt.toDate().toISOString() : undefined,
  };
}

function mapFixedAssetDoc(
  companyId: string,
  d: QueryDocumentSnapshot<DocumentData>,
): FixedAssetRecord {
  const r = d.data();
  const categoryRaw = String(r.category ?? 'PERALATAN');
  const category: FixedAssetCategory =
    categoryRaw === 'KENDARAAN' || categoryRaw === 'MESIN' || categoryRaw === 'BANGUNAN'
      ? categoryRaw
      : 'PERALATAN';
  const sourceRaw = String(r.purchaseSource ?? 'BANK');
  const purchaseSource: FixedAssetPurchaseSource =
    sourceRaw === 'CASH' || sourceRaw === 'PAYABLE' || sourceRaw === 'OPENING'
      ? sourceRaw
      : 'BANK';
  const method: FixedAssetDepreciationMethod = 'STRAIGHT_LINE';
  return {
    id: d.id,
    companyId,
    assetName: String(r.assetName ?? ''),
    category,
    acquisitionDate: String(r.acquisitionDate ?? ''),
    acquisitionCost: Number(r.acquisitionCost ?? 0),
    residualValue: Number(r.residualValue ?? 0),
    usefulLifeMonths: Number(r.usefulLifeMonths ?? 12),
    depreciationMethod: method,
    purchaseSource,
    counterpartyName:
      typeof r.counterpartyName === 'string' && r.counterpartyName.trim()
        ? r.counterpartyName.trim()
        : undefined,
    dueDate: typeof r.dueDate === 'string' && r.dueDate.trim() ? r.dueDate.trim() : undefined,
    notes: typeof r.notes === 'string' && r.notes.trim() ? r.notes.trim() : undefined,
    accumulatedDepreciation: Number(r.accumulatedDepreciation ?? 0),
    lastDepreciatedPeriod:
      typeof r.lastDepreciatedPeriod === 'string' && r.lastDepreciatedPeriod.trim()
        ? r.lastDepreciatedPeriod.trim()
        : null,
    depreciatedPeriods: Array.isArray(r.depreciatedPeriods)
      ? r.depreciatedPeriods.map((p) => String(p)).filter(Boolean)
      : [],
    acquisitionJournalId:
      typeof r.acquisitionJournalId === 'string' && r.acquisitionJournalId.trim()
        ? r.acquisitionJournalId.trim()
        : null,
    acquisitionReferenceNo:
      typeof r.acquisitionReferenceNo === 'string' && r.acquisitionReferenceNo.trim()
        ? r.acquisitionReferenceNo.trim()
        : undefined,
    createdByUid: typeof r.createdByUid === 'string' ? r.createdByUid : undefined,
    createdByEmail: typeof r.createdByEmail === 'string' ? r.createdByEmail : undefined,
    createdByName: typeof r.createdByName === 'string' ? r.createdByName : undefined,
    createdByRole:
      r.createdByRole === 'owner' || r.createdByRole === 'akuntan' || r.createdByRole === 'kasir'
        ? r.createdByRole
        : undefined,
    createdAt: r.createdAt?.toDate ? r.createdAt.toDate().toISOString() : undefined,
    updatedAt: r.updatedAt?.toDate ? r.updatedAt.toDate().toISOString() : undefined,
  };
}

function mapJournalDoc(
  companyId: string,
  d: QueryDocumentSnapshot<DocumentData>,
): JournalEntry {
  const r = d.data();
  const parsedLineItems: JournalSaleLineItem[] | undefined = Array.isArray(r.lineItems)
    ? (r.lineItems as Array<Record<string, unknown>>)
        .filter((item) => item && typeof item === 'object')
        .map((item) => ({
          sku: String(item.sku ?? ''),
          itemName: String(item.itemName ?? ''),
          qty: Number(item.qty ?? 0),
          unit: String(item.unit ?? 'Pcs'),
          unitPrice: Number(item.unitPrice ?? 0),
        }))
    : undefined;
  return {
    id: d.id,
    companyId,
    entryDate: String(r.entryDate ?? ''),
    referenceType: r.referenceType as JournalEntry['referenceType'],
    referenceNo: String(r.referenceNo ?? ''),
    description: String(r.description ?? ''),
    lines: Array.isArray(r.lines) ? (r.lines as JournalLine[]) : [],
    lineItems: parsedLineItems,
    capitalOwnerId: typeof r.capitalOwnerId === 'string' && r.capitalOwnerId.trim() ? r.capitalOwnerId.trim() : undefined,
    capitalOwnerName: typeof r.capitalOwnerName === 'string' && r.capitalOwnerName.trim() ? r.capitalOwnerName.trim() : undefined,
    counterpartyName: typeof r.counterpartyName === 'string' && r.counterpartyName.trim() ? r.counterpartyName.trim() : undefined,
    counterpartyPhone: typeof r.counterpartyPhone === 'string' && r.counterpartyPhone.trim() ? r.counterpartyPhone.trim() : undefined,
    dueDate: typeof r.dueDate === 'string' && r.dueDate.trim() ? r.dueDate.trim() : undefined,
    settlementTargetId: typeof r.settlementTargetId === 'string' && r.settlementTargetId.trim() ? r.settlementTargetId.trim() : undefined,
    cashReceived: typeof r.cashReceived === 'number' ? Number(r.cashReceived) : undefined,
    changeAmount: typeof r.changeAmount === 'number' ? Number(r.changeAmount) : undefined,
    createdByUid: typeof r.createdByUid === 'string' && r.createdByUid.trim() ? r.createdByUid.trim() : undefined,
    createdByEmail: typeof r.createdByEmail === 'string' && r.createdByEmail.trim() ? r.createdByEmail.trim() : undefined,
    createdByName: typeof r.createdByName === 'string' && r.createdByName.trim() ? r.createdByName.trim() : undefined,
    createdByRole:
      r.createdByRole === 'owner' || r.createdByRole === 'akuntan' || r.createdByRole === 'kasir'
        ? (r.createdByRole as UserRole)
        : undefined,
    createdAt: r.createdAt?.toDate ? r.createdAt.toDate().toISOString() : undefined,
  };
}

function mapClosingDoc(
  companyId: string,
  d: QueryDocumentSnapshot<DocumentData>,
): ClosingHistoryRecord {
  const r = d.data();
  const baseRecord: ClosingHistoryRecord = {
    id: d.id,
    companyId,
    fiscalYear: Number(r.fiscalYear ?? new Date().getFullYear()),
    closingDate: String(r.closingDate ?? ''),
    netProfitAfterTax: Number(r.netProfitAfterTax ?? 0),
    retainedEarningsPct: Number(r.retainedEarningsPct ?? 0),
    retainedEarningsAmount: Number(r.retainedEarningsAmount ?? 0),
    distributableProfit: Number(r.distributableProfit ?? 0),
    reinvestDividendInId: Boolean(r.reinvestDividendInId),
    totalPphWithheld: Number(r.totalPphWithheld ?? 0),
    totalNetDistributed:
      typeof r.totalNetDistributed === 'number' ? Number(r.totalNetDistributed) : undefined,
    corporateTaxPayable:
      typeof r.corporateTaxPayable === 'number' ? Number(r.corporateTaxPayable) : undefined,
    pph29Underpayment:
      typeof r.pph29Underpayment === 'number' ? Number(r.pph29Underpayment) : undefined,
    journalReferenceNo: String(r.journalReferenceNo ?? ''),
    allocations: Array.isArray(r.allocations) ? r.allocations : [],
    dividendPayoutStatus: r.dividendPayoutStatus as ClosingHistoryRecord['dividendPayoutStatus'],
    dividendPaidDate: r.dividendPaidDate ? String(r.dividendPaidDate) : '',
    dividendPaymentMethod: r.dividendPaymentMethod
      ? (String(r.dividendPaymentMethod) as ClosingSettlementMethod)
      : '',
    dividendSettlementRefNo: r.dividendSettlementRefNo
      ? String(r.dividendSettlementRefNo)
      : '',
    taxPaymentStatus: r.taxPaymentStatus as ClosingHistoryRecord['taxPaymentStatus'],
    taxPaidDate: r.taxPaidDate ? String(r.taxPaidDate) : '',
    taxPaymentMethod: r.taxPaymentMethod
      ? (String(r.taxPaymentMethod) as ClosingSettlementMethod)
      : '',
    taxNtpn: r.taxNtpn ? String(r.taxNtpn) : '',
    taxSettlementRefNo: r.taxSettlementRefNo ? String(r.taxSettlementRefNo) : '',
    createdAt: r.createdAt?.toDate ? r.createdAt.toDate().toISOString() : undefined,
    updatedAt: r.updatedAt?.toDate ? r.updatedAt.toDate().toISOString() : undefined,
  };
  return normalizeClosingRecord(baseRecord);
}

export async function fsLoadCompanyWorkspace(
  uid: string,
  companyId: string,
  options?: { existingCompany?: CompanyProfile },
) {
  const base = companyBasePath(uid, companyId);
  try {
    const companyPromise = options?.existingCompany
      ? Promise.resolve(null)
      : getDoc(doc(db, base));

    const [coSnap, accSnap, itemSnap, batchSnap, jrnSnap, lockedSnap, fixedAssetsSnap] = await Promise.all([
      companyPromise,
      getDocsWithTieBreakerFallback((withDocId) => {
        const constraints: QueryConstraint[] = [
          where('ownerUid', '==', uid),
          orderBy('code', 'asc'),
        ];
        if (withDocId) constraints.push(orderBy(documentId(), 'asc'));
        constraints.push(limit(ACCOUNTS_PAGE_SIZE));
        return query(collection(db, `${base}/accounts`), ...constraints);
      }),
      getDocsWithTieBreakerFallback((withDocId) => {
        const constraints: QueryConstraint[] = [
          where('ownerUid', '==', uid),
          orderBy('sku', 'asc'),
        ];
        if (withDocId) constraints.push(orderBy(documentId(), 'asc'));
        constraints.push(limit(ITEMS_PAGE_SIZE + 1));
        return query(collection(db, `${base}/items`), ...constraints);
      }),
      getDocsWithTieBreakerFallback((withDocId) => {
        const constraints: QueryConstraint[] = [
          where('ownerUid', '==', uid),
          where('qtyRemaining', '>', 0),
          orderBy('qtyRemaining', 'asc'),
          orderBy('receivedDate', 'asc'),
        ];
        if (withDocId) constraints.push(orderBy(documentId(), 'asc'));
        constraints.push(limit(BATCHES_PAGE_SIZE + 1));
        return query(collection(db, `${base}/batches`), ...constraints);
      }),
      getDocsWithTieBreakerFallback((withDocId) => {
        const constraints: QueryConstraint[] = [
          where('ownerUid', '==', uid),
          orderBy('entryDate', 'desc'),
        ];
        if (withDocId) constraints.push(orderBy(documentId(), 'desc'));
        constraints.push(limit(JOURNALS_PAGE_SIZE + 1));
        return query(collection(db, `${base}/journals`), ...constraints);
      }),
      getDocs(
        query(
          collection(db, `${base}/lockedPeriods`),
          where('ownerUid', '==', uid),
          limit(200),
        ),
      ).catch((err) => {
        console.warn('Gagal memuat daftar periode terkunci:', err);
        return null;
      }),
      getDocs(
        query(
          collection(db, `${base}/fixedAssets`),
          where('ownerUid', '==', uid),
          limit(500),
        ),
      ).catch((err) => {
        console.warn('Gagal memuat daftar aset tetap:', err);
        return null;
      }),
    ]);

    let company: CompanyProfile;
    if (options?.existingCompany) {
      company = options.existingCompany;
    } else {
      if (!coSnap || !coSnap.exists()) {
        throw new Error('Entitas perusahaan tidak ditemukan.');
      }
      company = mapCompanyDoc(coSnap.id, coSnap.data());
    }

    const itemsPage = sliceCursorPage(itemSnap.docs, ITEMS_PAGE_SIZE);
    const batchesPage = sliceCursorPage(batchSnap.docs, BATCHES_PAGE_SIZE);
    const journalsPage = sliceCursorPage(jrnSnap.docs, JOURNALS_PAGE_SIZE);

    const accounts: ChartOfAccount[] = accSnap.docs
      .map((d) => mapAccountDoc(companyId, d))
      .sort((a, b) => a.code.localeCompare(b.code));

    const items: InventoryItem[] = itemsPage.pageDocs
      .map((d) => mapItemDoc(companyId, d))
      .sort((a, b) => a.sku.localeCompare(b.sku));

    const batches: InventoryBatch[] = batchesPage.pageDocs
      .map((d) => mapBatchDoc(companyId, d))
      .sort((a, b) => {
        const cmp = a.receivedDate.localeCompare(b.receivedDate);
        return cmp !== 0 ? cmp : a.batchCode.localeCompare(b.batchCode);
      });

    const journals: JournalEntry[] = journalsPage.pageDocs
      .map((d) => mapJournalDoc(companyId, d))
      .sort((a, b) => {
        const dCmp = b.entryDate.localeCompare(a.entryDate);
        return dCmp !== 0 ? dCmp : (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
      });

    const lockedPeriods: LockedPeriodRecord[] = lockedSnap
      ? sortLockedPeriods(lockedSnap.docs.map((d) => mapLockedPeriodDoc(companyId, d)))
      : [];

    const fixedAssets: FixedAssetRecord[] = fixedAssetsSnap
      ? fixedAssetsSnap.docs
          .map((d) => mapFixedAssetDoc(companyId, d))
          .sort((a, b) => b.acquisitionDate.localeCompare(a.acquisitionDate))
      : [];

    return {
      company,
      accounts,
      items,
      batches,
      journals,
      lockedPeriods,
      fixedAssets,
      itemsCursor: itemsPage.nextCursor,
      hasMoreItems: itemsPage.hasMore,
      batchesCursor: batchesPage.nextCursor,
      hasMoreBatches: batchesPage.hasMore,
      journalsCursor: journalsPage.nextCursor,
      hasMoreJournals: journalsPage.hasMore,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, base);
  }
}

export async function fsLoadOwners(
  uid: string,
  companyId: string,
): Promise<CompanyOwner[]> {
  const path = `${companyBasePath(uid, companyId)}/owners`;
  try {
    const snap = await getDocs(
      query(collection(db, path), where('ownerUid', '==', uid), limit(OWNERS_PAGE_SIZE)),
    );
    return snap.docs.map((d) => mapOwnerDoc(companyId, d));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fsLoadMoreItems(
  uid: string,
  companyId: string,
  cursor: NonNullable<FirestoreCursor>,
  pageSize = ITEMS_PAGE_SIZE,
): Promise<{
  items: InventoryItem[];
  nextCursor: FirestoreCursor;
  hasMore: boolean;
}> {
  const path = `${companyBasePath(uid, companyId)}/items`;
  try {
    const snap = await getDocsWithTieBreakerFallback((withDocId) => {
      const constraints: QueryConstraint[] = [
        where('ownerUid', '==', uid),
        orderBy('sku', 'asc'),
      ];
      if (withDocId) constraints.push(orderBy(documentId(), 'asc'));
      constraints.push(startAfter(cursor), limit(pageSize + 1));
      return query(collection(db, path), ...constraints);
    });
    const page = sliceCursorPage(snap.docs, pageSize);
    return {
      items: page.pageDocs.map((d) => mapItemDoc(companyId, d)),
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fsLoadMoreBatches(
  uid: string,
  companyId: string,
  cursor: NonNullable<FirestoreCursor>,
  pageSize = BATCHES_PAGE_SIZE,
): Promise<{
  items: InventoryBatch[];
  nextCursor: FirestoreCursor;
  hasMore: boolean;
}> {
  const path = `${companyBasePath(uid, companyId)}/batches`;
  try {
    const snap = await getDocsWithTieBreakerFallback((withDocId) => {
      const constraints: QueryConstraint[] = [
        where('ownerUid', '==', uid),
        where('qtyRemaining', '>', 0),
        orderBy('qtyRemaining', 'asc'),
        orderBy('receivedDate', 'asc'),
      ];
      if (withDocId) constraints.push(orderBy(documentId(), 'asc'));
      constraints.push(startAfter(cursor), limit(pageSize + 1));
      return query(collection(db, path), ...constraints);
    });
    const page = sliceCursorPage(snap.docs, pageSize);
    return {
      items: page.pageDocs.map((d) => mapBatchDoc(companyId, d)),
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fsLoadMoreJournals(
  uid: string,
  companyId: string,
  cursor: NonNullable<FirestoreCursor>,
  pageSize = JOURNALS_PAGE_SIZE,
): Promise<{
  items: JournalEntry[];
  nextCursor: FirestoreCursor;
  hasMore: boolean;
}> {
  const path = `${companyBasePath(uid, companyId)}/journals`;
  try {
    const snap = await getDocsWithTieBreakerFallback((withDocId) => {
      const constraints: QueryConstraint[] = [
        where('ownerUid', '==', uid),
        orderBy('entryDate', 'desc'),
      ];
      if (withDocId) constraints.push(orderBy(documentId(), 'desc'));
      constraints.push(startAfter(cursor), limit(pageSize + 1));
      return query(collection(db, path), ...constraints);
    });
    const page = sliceCursorPage(snap.docs, pageSize);
    return {
      items: page.pageDocs.map((d) => mapJournalDoc(companyId, d)),
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fsQueryJournalsPage(
  uid: string,
  companyId: string,
  options: {
    referenceType?: JournalEntry['referenceType'] | 'ALL';
    startDate?: string;
    endDate?: string;
    cursor?: FirestoreCursor;
    pageSize?: number;
  } = {},
): Promise<{
  items: JournalEntry[];
  nextCursor: FirestoreCursor;
  hasMore: boolean;
}> {
  const path = `${companyBasePath(uid, companyId)}/journals`;
  const pageSize = Math.max(1, Math.min(50, options.pageSize ?? JOURNALS_PAGE_SIZE));
  const refType = options.referenceType && options.referenceType !== 'ALL' ? options.referenceType : null;
  const startDate =
    options.startDate && /^\d{4}-\d{2}-\d{2}$/.test(options.startDate) ? options.startDate : null;
  const endDate =
    options.endDate && /^\d{4}-\d{2}-\d{2}$/.test(options.endDate) ? options.endDate : null;
  try {
    const snap = await getDocsWithTieBreakerFallback((withDocId) => {
      const constraints: QueryConstraint[] = [where('ownerUid', '==', uid)];
      if (refType) {
        constraints.push(where('referenceType', '==', refType));
      }
      if (startDate) {
        constraints.push(where('entryDate', '>=', startDate));
      }
      if (endDate) {
        constraints.push(where('entryDate', '<=', endDate));
      }
      constraints.push(orderBy('entryDate', 'desc'));
      if (withDocId) constraints.push(orderBy(documentId(), 'desc'));
      if (options.cursor) constraints.push(startAfter(options.cursor));
      constraints.push(limit(pageSize + 1));
      return query(collection(db, path), ...constraints);
    });
    const page = sliceCursorPage(snap.docs, pageSize);
    const items = page.pageDocs
      .map((d) => mapJournalDoc(companyId, d))
      .sort((a, b) => {
        const dCmp = b.entryDate.localeCompare(a.entryDate);
        return dCmp !== 0 ? dCmp : (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
      });
    return {
      items,
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fsLoadStockMovements(
  uid: string,
  companyId: string,
  cursor: FirestoreCursor = null,
  pageSize = MOVEMENTS_PAGE_SIZE,
): Promise<{
  items: StockMovementRecord[];
  nextCursor: FirestoreCursor;
  hasMore: boolean;
}> {
  const path = `${companyBasePath(uid, companyId)}/stockMovements`;
  try {
    const snap = await getDocsWithTieBreakerFallback((withDocId) => {
      const constraints: QueryConstraint[] = [
        where('ownerUid', '==', uid),
        orderBy('movementDate', 'desc'),
      ];
      if (withDocId) constraints.push(orderBy(documentId(), 'desc'));
      if (cursor) constraints.push(startAfter(cursor));
      constraints.push(limit(pageSize + 1));
      return query(collection(db, path), ...constraints);
    });
    const page = sliceCursorPage(snap.docs, pageSize);
    const items = page.pageDocs
      .map((d) => mapStockMovementDoc(companyId, d))
      .sort((a, b) => {
        const dCmp = b.movementDate.localeCompare(a.movementDate);
        return dCmp !== 0 ? dCmp : (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
      });
    return {
      items,
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fsLoadMoreStockMovements(
  uid: string,
  companyId: string,
  cursor: NonNullable<FirestoreCursor>,
  pageSize = MOVEMENTS_PAGE_SIZE,
): Promise<{
  items: StockMovementRecord[];
  nextCursor: FirestoreCursor;
  hasMore: boolean;
}> {
  return fsLoadStockMovements(uid, companyId, cursor, pageSize);
}

export async function fsQueryStockMovementsPage(
  uid: string,
  companyId: string,
  options: {
    itemId?: string;
    direction?: 'ALL' | StockMovementDirection;
    startDate?: string;
    endDate?: string;
    cursor?: FirestoreCursor;
    pageSize?: number;
  } = {},
): Promise<{
  items: StockMovementRecord[];
  nextCursor: FirestoreCursor;
  hasMore: boolean;
}> {
  const path = `${companyBasePath(uid, companyId)}/stockMovements`;
  const pageSize = Math.max(1, Math.min(50, options.pageSize ?? MOVEMENTS_PAGE_SIZE));
  const itemFilter = options.itemId && options.itemId !== 'ALL' ? options.itemId : null;
  const dirFilter = options.direction && options.direction !== 'ALL' ? options.direction : null;
  const startDate = options.startDate && /^\d{4}-\d{2}-\d{2}$/.test(options.startDate) ? options.startDate : null;
  const endDate = options.endDate && /^\d{4}-\d{2}-\d{2}$/.test(options.endDate) ? options.endDate : null;

  const runQuery = async (includeDirInQuery: boolean) =>
    getDocsWithTieBreakerFallback((withDocId) => {
      const constraints: QueryConstraint[] = [where('ownerUid', '==', uid)];
      if (itemFilter) constraints.push(where('itemId', '==', itemFilter));
      if (includeDirInQuery && dirFilter) constraints.push(where('direction', '==', dirFilter));
      if (startDate) constraints.push(where('movementDate', '>=', startDate));
      if (endDate) constraints.push(where('movementDate', '<=', endDate));
      constraints.push(orderBy('movementDate', 'desc'));
      if (withDocId) constraints.push(orderBy(documentId(), 'desc'));
      if (options.cursor) constraints.push(startAfter(options.cursor));
      constraints.push(limit(pageSize + 1));
      return query(collection(db, path), ...constraints);
    });

  try {
    let snap;
    let filteredInMemoryDir = false;
    try {
      snap = await runQuery(true);
    } catch (err) {
      if (itemFilter && dirFilter && isMissingIndexError(err)) {
        filteredInMemoryDir = true;
        snap = await runQuery(false);
      } else {
        throw err;
      }
    }

    const page = sliceCursorPage(snap.docs, pageSize);
    let items = page.pageDocs
      .map((d) => mapStockMovementDoc(companyId, d))
      .sort((a, b) => {
        const dCmp = b.movementDate.localeCompare(a.movementDate);
        return dCmp !== 0 ? dCmp : (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
      });
    if (filteredInMemoryDir && dirFilter) {
      items = items.filter((m) => m.direction === dirFilter);
    }
    return {
      items,
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fsLoadClosings(
  uid: string,
  companyId: string,
  cursor: FirestoreCursor = null,
  pageSize = CLOSINGS_PAGE_SIZE,
): Promise<{
  items: ClosingHistoryRecord[];
  nextCursor: FirestoreCursor;
  hasMore: boolean;
}> {
  const path = `${companyBasePath(uid, companyId)}/closings`;
  try {
    const snap = await getDocsWithTieBreakerFallback((withDocId) => {
      const constraints: QueryConstraint[] = [
        where('ownerUid', '==', uid),
        orderBy('fiscalYear', 'desc'),
      ];
      if (withDocId) constraints.push(orderBy(documentId(), 'desc'));
      if (cursor) constraints.push(startAfter(cursor));
      constraints.push(limit(pageSize + 1));
      return query(collection(db, path), ...constraints);
    });
    const page = sliceCursorPage(snap.docs, pageSize);
    const items = page.pageDocs
      .map((d) => mapClosingDoc(companyId, d))
      .sort((a, b) => {
        const yr = b.fiscalYear - a.fiscalYear;
        if (yr !== 0) return yr;
        return (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
      });
    return {
      items,
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fsSetupCompany(
  uid: string,
  payload: {
    name: string;
    entityType: EntityType;
    accountingStandard: AccountingStandard;
    taxRegime: TaxRegime;
    npwp?: string;
    nitku?: string;
    address?: string;
    phone?: string;
    email?: string;
    bankName?: string;
    bankAccountNo?: string;
    bankAccountHolder?: string;
    invoiceFooter?: string;
    openingCash: number;
    openingBank: number;
    seedSampleItems: boolean;
    creatorInfo?: { email?: string; displayName?: string };
    owners: Array<{
      ownerName: string;
      ownerTaxType: OwnerTaxType;
      npwpOrNik?: string;
      role: string;
      profitSharePercentage: number;
      capitalContribution: number;
    }>;
  },
): Promise<CompanyProfile> {
  const totalPct = round2(payload.owners.reduce((s, o) => s + o.profitSharePercentage, 0));
  if (payload.owners.length === 0 || Math.abs(totalPct - 100) > 0.05) {
    throw new Error(`Total persentase bagi hasil pemilik wajib 100% (saat ini ${totalPct}%).`);
  }

  const companyId = makeId('co');
  const base = companyBasePath(uid, companyId);
  const initialBatch = writeBatch(db);
  const trialExpiresAt = buildTrialExpiryDate();

  initialBatch.set(doc(db, base), {
    ownerUid: uid,
    name: clampStr(payload.name, 180),
    entityType: payload.entityType,
    accountingStandard: payload.accountingStandard,
    inventoryMethod: 'FIFO',
    taxRegime: payload.taxRegime,
    npwp: clampStr(payload.npwp, 40),
    nitku: clampStr(payload.nitku, 40),
    address: clampStr(payload.address, 300),
    phone: clampStr(payload.phone, 40),
    email: clampStr(payload.email, 180),
    bankName: clampStr(payload.bankName, 80),
    bankAccountNo: clampStr(payload.bankAccountNo, 60),
    bankAccountHolder: clampStr(payload.bankAccountHolder, 120),
    invoiceFooter: clampStr(payload.invoiceFooter, 300),
    fiscalYearStartMonth: 1,
    subscription: {
      plan: 'PRO',
      status: 'TRIAL',
      expiresAt: Timestamp.fromDate(trialExpiresAt),
      lastOrderId: '',
    },
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const subOps: Array<(wb: WriteBatch) => void> = [];
  const coaTpl = buildCoaTemplate(payload.entityType);

  const creatorEmail = normalizeEmail(payload.creatorInfo?.email || 'owner@example.com');
  const creatorName = clampStr(
    payload.creatorInfo?.displayName || payload.owners[0]?.ownerName || 'Pemilik Perusahaan',
    120,
  );
  subOps.push((wb) =>
    wb.set(doc(db, `${base}/members/${uid}`), {
      tenantOwnerUid: uid,
      companyId,
      uid,
      email: creatorEmail,
      displayName: creatorName,
      role: 'owner',
      status: 'active',
      invitedBy: uid,
      invitedAt: serverTimestamp(),
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }),
  );

  for (const o of payload.owners) {
    const ownId = makeId('own');
    subOps.push((wb) =>
      wb.set(doc(db, `${base}/owners/${ownId}`), {
        ownerUid: uid,
        companyId,
        ownerName: clampStr(o.ownerName, 120),
        ownerTaxType: o.ownerTaxType,
        npwpOrNik: clampStr(o.npwpOrNik, 40),
        role: clampStr(o.role || 'Pemilik', 80),
        profitSharePercentage: round2(o.profitSharePercentage),
        capitalContribution: round2(Math.max(0, o.capitalContribution)),
        createdAt: serverTimestamp(),
      }),
    );
  }

  const openingCash = round2(Math.max(0, payload.openingCash));
  const openingBank = round2(Math.max(0, payload.openingBank));
  const totalOpening = round2(openingCash + openingBank);
  if (totalOpening > 0) {
    const lines: JournalLine[] = [];
    if (openingCash > 0) {
      lines.push({ id: 'l-1101', accountCode: '1101', accountName: 'Kas Operasional', debit: openingCash, credit: 0 });
    }
    if (openingBank > 0) {
      lines.push({ id: 'l-1102', accountCode: '1102', accountName: 'Bank Operasional', debit: openingBank, credit: 0 });
    }
    const capitalAccName = coaTpl.find((a) => a.code === '3101')?.name ?? 'Modal Disetor';
    lines.push({ id: 'l-3101', accountCode: '3101', accountName: capitalAccName, debit: 0, credit: totalOpening });
    assertBalancedJournal(lines);

    const today = safeDateStr(new Date().toISOString().slice(0, 10));
    const journalId = makeId('jrn');
    subOps.push((wb) =>
      wb.set(doc(db, `${base}/journals/${journalId}`), {
        ownerUid: uid,
        companyId,
        entryDate: today,
        referenceType: 'OPENING',
        referenceNo: `OPN-${today.replace(/-/g, '')}-001`,
        description: 'Saldo awal kas & bank operasional saat pendaftaran entitas',
        lines,
        createdAt: serverTimestamp(),
      }),
    );
  }

  // Akun pengguna nyata selalu memulai dengan daftar SKU/produk kosong (tanpa seed dummy SKU-001/SKU-002).
  for (const tpl of coaTpl) {
    const accId = `acc-${tpl.code}`;
    subOps.push((wb) =>
      wb.set(doc(db, `${base}/accounts/${accId}`), {
        ownerUid: uid,
        companyId,
        code: tpl.code,
        name: clampStr(tpl.name, 160),
        category: tpl.category,
        normalBalance: tpl.normalBalance,
        fiscalRuleCode: tpl.fiscalRuleCode,
        createdAt: serverTimestamp(),
      }),
    );
  }

  const batchTargets = [
    base,
    `${base}/members/${uid}`,
    `${base}/owners`,
    ...(totalOpening > 0 ? [`${base}/journals`] : []),
    `${base}/accounts`,
  ];
  await runVerifiedFirestoreWrite(
    () => commitSubcollectionChunks(subOps, initialBatch),
    OperationType.WRITE,
    describeBatchTargets(base, batchTargets.map((t) => t.replace(`${base}/`, ''))),
  );
  return {
    id: companyId,
    name: clampStr(payload.name, 180),
    entityType: payload.entityType,
    accountingStandard: payload.accountingStandard,
    inventoryMethod: 'FIFO',
    taxRegime: payload.taxRegime,
    npwp: clampStr(payload.npwp, 40),
    nitku: clampStr(payload.nitku, 40),
    address: clampStr(payload.address, 300),
    phone: clampStr(payload.phone, 40),
    email: clampStr(payload.email, 180),
    bankName: clampStr(payload.bankName, 80),
    bankAccountNo: clampStr(payload.bankAccountNo, 60),
    bankAccountHolder: clampStr(payload.bankAccountHolder, 120),
    invoiceFooter: clampStr(payload.invoiceFooter, 300),
    fiscalYearStartMonth: 1,
    subscription: {
      plan: 'PRO',
      status: 'TRIAL',
      expiresAt: trialExpiresAt.toISOString(),
      lastOrderId: '',
    },
  };
}

export async function fsUpdateCompany(
  uid: string,
  companyId: string,
  patch: Partial<
    Pick<
      CompanyProfile,
      | 'name'
      | 'entityType'
      | 'accountingStandard'
      | 'taxRegime'
      | 'npwp'
      | 'nitku'
      | 'address'
      | 'phone'
      | 'email'
      | 'bankName'
      | 'bankAccountNo'
      | 'bankAccountHolder'
      | 'invoiceFooter'
      | 'businessSector'
      | 'calkAdditionalNotes'
      | 'calkSignCity'
      | 'calkSignName'
      | 'calkSignRole'
      | 'equityRatioMode'
    >
  >,
): Promise<void> {
  const path = companyBasePath(uid, companyId);
  const updateData: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.name !== undefined) updateData.name = clampStr(patch.name, 180);
  if (patch.entityType !== undefined) updateData.entityType = patch.entityType;
  if (patch.accountingStandard !== undefined) updateData.accountingStandard = patch.accountingStandard;
  if (patch.taxRegime !== undefined) updateData.taxRegime = patch.taxRegime;
  if (patch.npwp !== undefined) updateData.npwp = clampStr(patch.npwp, 40);
  if (patch.nitku !== undefined) updateData.nitku = clampStr(patch.nitku, 40);
  if (patch.address !== undefined) updateData.address = clampStr(patch.address, 300);
  if (patch.phone !== undefined) updateData.phone = clampStr(patch.phone, 40);
  if (patch.email !== undefined) updateData.email = clampStr(patch.email, 180);
  if (patch.bankName !== undefined) updateData.bankName = clampStr(patch.bankName, 80);
  if (patch.bankAccountNo !== undefined) updateData.bankAccountNo = clampStr(patch.bankAccountNo, 60);
  if (patch.bankAccountHolder !== undefined) updateData.bankAccountHolder = clampStr(patch.bankAccountHolder, 120);
  if (patch.invoiceFooter !== undefined) updateData.invoiceFooter = clampStr(patch.invoiceFooter, 300);
  if (patch.businessSector !== undefined) updateData.businessSector = clampStr(patch.businessSector, 160);
  if (patch.calkAdditionalNotes !== undefined) updateData.calkAdditionalNotes = clampStr(patch.calkAdditionalNotes, 1500);
  if (patch.calkSignCity !== undefined) updateData.calkSignCity = clampStr(patch.calkSignCity, 80);
  if (patch.calkSignName !== undefined) updateData.calkSignName = clampStr(patch.calkSignName, 120);
  if (patch.calkSignRole !== undefined) updateData.calkSignRole = clampStr(patch.calkSignRole, 100);
  if (patch.equityRatioMode !== undefined) {
    updateData.equityRatioMode = resolveEquityRatioMode(patch.equityRatioMode);
  }

  await runVerifiedFirestoreWrite(
    () => updateDoc(doc(db, path), updateData),
    OperationType.UPDATE,
    path,
  );
}

export async function fsBackfillLegacyTrialSubscription(
  uid: string,
  companyId: string,
): Promise<CompanySubscription> {
  const path = companyBasePath(uid, companyId);
  const trialExpiresAt = buildTrialExpiryDate();
  await runVerifiedFirestoreWrite(
    () =>
      updateDoc(doc(db, path), {
        subscription: {
          plan: 'PRO',
          status: 'TRIAL',
          expiresAt: Timestamp.fromDate(trialExpiresAt),
          lastOrderId: '',
        },
        updatedAt: serverTimestamp(),
      }),
    OperationType.UPDATE,
    path,
  );
  return {
    plan: 'PRO',
    status: 'TRIAL',
    expiresAt: trialExpiresAt.toISOString(),
    lastOrderId: '',
  };
}

export async function fsReplaceOwners(
  uid: string,
  companyId: string,
  existingOwners: CompanyOwner[],
  newOwners: OwnerDraftInput[],
  options?: { skipPctValidation?: boolean },
): Promise<CompanyOwner[]> {
  if (newOwners.length === 0) {
    throw new Error('Minimal wajib terdapat 1 pemilik / sekutu.');
  }
  const totalPct = round2(newOwners.reduce((s, o) => s + o.profitSharePercentage, 0));
  if (!options?.skipPctValidation && Math.abs(totalPct - 100) > 0.05) {
    throw new Error(`Total persentase bagi hasil wajib 100% (saat ini ${totalPct}%).`);
  }
  const base = `${companyBasePath(uid, companyId)}/owners`;
  const plan = computeOwnerSyncPlan(companyId, existingOwners, newOwners, () => makeId('own'));
  const ops: Array<(wb: WriteBatch) => void> = [];

  for (const upd of plan.updates) {
    ops.push((wb) =>
      wb.update(doc(db, `${base}/${upd.id}`), {
        ownerName: upd.ownerName,
        ownerTaxType: upd.ownerTaxType,
        npwpOrNik: upd.npwpOrNik ?? '',
        role: upd.role,
        profitSharePercentage: upd.profitSharePercentage,
        capitalContribution: upd.capitalContribution,
      }),
    );
  }

  for (const crt of plan.creates) {
    ops.push((wb) =>
      wb.set(doc(db, `${base}/${crt.id}`), {
        ownerUid: uid,
        companyId,
        ownerName: crt.ownerName,
        ownerTaxType: crt.ownerTaxType,
        npwpOrNik: crt.npwpOrNik ?? '',
        role: crt.role,
        profitSharePercentage: crt.profitSharePercentage,
        capitalContribution: crt.capitalContribution,
        createdAt: serverTimestamp(),
      }),
    );
  }

  for (const delId of plan.deleteIds) {
    ops.push((wb) => wb.delete(doc(db, `${base}/${delId}`)));
  }

  if (ops.length === 0) {
    return plan.resultingOwners;
  }

  await runVerifiedFirestoreWrite(
    () => commitSubcollectionChunks(ops),
    OperationType.WRITE,
    describeBatchTargets(base, ['owners']),
  );
  return plan.resultingOwners;
}

export async function fsAddInventoryItem(
  uid: string,
  companyId: string,
  existingItems: InventoryItem[],
  payload: { sku: string; name: string; unit: string; defaultSellingPrice: number; reorderPoint: number; isActive?: boolean },
): Promise<InventoryItem> {
  const sku = clampStr(payload.sku.toUpperCase(), 40);
  if (existingItems.some((i) => i.sku.toUpperCase() === sku)) {
    throw new Error(`SKU ${sku} sudah terdaftar.`);
  }
  const itemId = makeId('itm');
  const path = `${companyBasePath(uid, companyId)}/items/${itemId}`;
  const createdItem: InventoryItem = {
    id: itemId,
    companyId,
    sku,
    name: clampStr(payload.name, 160),
    unit: clampStr(payload.unit || 'Pcs', 24),
    defaultSellingPrice: round2(Math.max(0, payload.defaultSellingPrice)),
    reorderPoint: round2(Math.max(0, payload.reorderPoint)),
    isActive: payload.isActive !== false,
  };
  await runVerifiedFirestoreWrite(
    () =>
      setDoc(doc(db, path), {
        ownerUid: uid,
        companyId,
        sku: createdItem.sku,
        name: createdItem.name,
        unit: createdItem.unit,
        defaultSellingPrice: createdItem.defaultSellingPrice,
        reorderPoint: createdItem.reorderPoint,
        isActive: createdItem.isActive,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    OperationType.CREATE,
    path,
  );
  return createdItem;
}

export async function fsUpdateInventoryItem(
  uid: string,
  companyId: string,
  itemId: string,
  patch: Partial<Pick<InventoryItem, 'name' | 'unit' | 'defaultSellingPrice' | 'reorderPoint' | 'isActive'>>,
): Promise<void> {
  const path = `${companyBasePath(uid, companyId)}/items/${itemId}`;
  const updateData: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.name !== undefined) updateData.name = clampStr(patch.name, 160);
  if (patch.unit !== undefined) updateData.unit = clampStr(patch.unit, 24);
  if (patch.defaultSellingPrice !== undefined) {
    updateData.defaultSellingPrice = round2(Math.max(0, patch.defaultSellingPrice));
  }
  if (patch.reorderPoint !== undefined) {
    updateData.reorderPoint = round2(Math.max(0, patch.reorderPoint));
  }
  if (patch.isActive !== undefined) {
    updateData.isActive = Boolean(patch.isActive);
  }
  await runVerifiedFirestoreWrite(
    () => updateDoc(doc(db, path), updateData),
    OperationType.UPDATE,
    path,
  );
}

export async function fsDeleteInventoryItem(
  uid: string,
  companyId: string,
  itemId: string,
): Promise<void> {
  const base = companyBasePath(uid, companyId);
  const itemPath = `${base}/items/${itemId}`;
  try {
    const [batchSnap, movementSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, `${base}/batches`),
          where('ownerUid', '==', uid),
          where('itemId', '==', itemId),
          limit(1),
        ),
      ),
      getDocs(
        query(
          collection(db, `${base}/stockMovements`),
          where('ownerUid', '==', uid),
          where('itemId', '==', itemId),
          limit(1),
        ),
      ),
    ]);
    if (!batchSnap.empty || !movementSnap.empty) {
      throw new Error(
        'SKU sudah memiliki riwayat mutasi atau layer stok FIFO sehingga tidak dapat dihapus. Ubah batas stok minimum ke 0 jika tidak ingin memicu peringatan.',
      );
    }
    await runVerifiedFirestoreWrite(
      () => deleteDoc(doc(db, itemPath)),
      OperationType.DELETE,
      itemPath,
    );
  } catch (error) {
    if (error instanceof Error && (error.message.includes('riwayat mutasi') || error.message.includes('emailVerified = false') || error.message.includes('Sesi login'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.DELETE, itemPath);
  }
}

export async function fsRecordPurchase(
  uid: string,
  companyId: string,
  items: InventoryItem[],
  batches: InventoryBatch[],
  payload: {
    itemId: string;
    entryDate: string;
    referenceNo: string;
    qty: number;
    unitCost: number;
    paymentMethod: PaymentMethod;
    description?: string;
    counterpartyName?: string;
    dueDate?: string;
  },
  actor?: AuditActor,
): Promise<{
  newBatch: InventoryBatch;
  newJournal: JournalEntry;
  newMovement: StockMovementRecord;
}> {
  const item = items.find((i) => i.id === payload.itemId);
  if (!item) throw new Error('Barang tidak ditemukan.');
  if (payload.qty <= 0 || payload.unitCost <= 0) {
    throw new Error('Kuantitas dan harga beli satuan wajib lebih besar dari 0.');
  }
  const base = companyBasePath(uid, companyId);
  const entryDate = safeDateStr(payload.entryDate);
  const refNo = sanitizeJournalReferenceNo(payload.referenceNo, 'PUR');
  const totalCost = round2(payload.qty * payload.unitCost);
  const beforeQty = round2(
    batches.filter((b) => b.itemId === item.id).reduce((s, b) => s + b.qtyRemaining, 0),
  );
  const batchId = makeId('bch');
  const journalId = makeId('jrn');
  const movementId = makeId('mov');
  const batchCode = clampStr(`BCH-${item.sku.replace(/[^A-Z0-9]/g, '').slice(-4)}-${Date.now().toString().slice(-4)}`, 60);
  const rawLines = buildPurchaseJournalLines(totalCost, payload.paymentMethod);
  const jrnLines: JournalLine[] = rawLines.map((l, idx) => ({ id: `l-${idx}`, ...l }));
  const counterpartyName = clampStr(payload.counterpartyName, 120) || undefined;
  const dueDate = payload.dueDate && payload.dueDate.trim() ? safeDateStr(payload.dueDate) : undefined;
  const jrnDesc = clampStr(
    payload.description ||
      `Pembelian stok ${item.name} (${payload.qty} ${item.unit})${counterpartyName ? ` — ${counterpartyName}` : ''}`,
    300,
  );
  const movNotes = clampStr(payload.description || `Pembelian stok ${item.name}`, 300);
  const qtyRounded = round2(payload.qty);
  const unitCostRounded = round2(payload.unitCost);
  if (qtyRounded <= 0 || unitCostRounded <= 0) {
    throw new Error('Kuantitas dan harga beli satuan minimal 0,01 setelah pembulatan.');
  }
  const nowIso = new Date().toISOString();

  const journalDoc: Record<string, unknown> = {
    ownerUid: uid,
    companyId,
    entryDate,
    referenceType: 'PURCHASE',
    referenceNo: refNo,
    description: jrnDesc,
    lines: jrnLines,
    createdAt: serverTimestamp(),
  };
  if (counterpartyName) journalDoc.counterpartyName = counterpartyName;
  if (dueDate) journalDoc.dueDate = dueDate;
  const auditMeta = applyAuditActorFields(journalDoc, actor);

  const wb = writeBatch(db);
  wb.set(doc(db, `${base}/batches/${batchId}`), {
    ownerUid: uid,
    companyId,
    itemId: item.id,
    batchCode,
    receivedDate: entryDate,
    qtyReceived: qtyRounded,
    qtyRemaining: qtyRounded,
    unitCost: unitCostRounded,
    referenceNo: refNo,
    createdAt: serverTimestamp(),
  });
  wb.set(doc(db, `${base}/journals/${journalId}`), journalDoc);
  wb.set(doc(db, `${base}/stockMovements/${movementId}`), {
    ownerUid: uid,
    companyId,
    itemId: item.id,
    sku: clampStr(item.sku, 40),
    itemName: clampStr(item.name, 160),
    unit: clampStr(item.unit, 24),
    movementDate: entryDate,
    direction: 'IN',
    reason: 'PURCHASE',
    referenceNo: refNo,
    qty: qtyRounded,
    unitCost: unitCostRounded,
    totalValue: totalCost,
    balanceAfter: round2(beforeQty + payload.qty),
    notes: movNotes,
    journalEntryId: journalId,
    createdAt: serverTimestamp(),
  });

  await runVerifiedFirestoreWrite(
    () => wb.commit(),
    OperationType.WRITE,
    describeBatchTargets(base, [
      `batches/${batchId}`,
      `journals/${journalId}`,
      `stockMovements/${movementId}`,
    ]),
  );
  return {
    newBatch: {
      id: batchId,
      companyId,
      itemId: item.id,
      batchCode,
      receivedDate: entryDate,
      qtyReceived: qtyRounded,
      qtyRemaining: qtyRounded,
      unitCost: unitCostRounded,
      referenceNo: refNo,
    },
    newJournal: {
      id: journalId,
      companyId,
      entryDate,
      referenceType: 'PURCHASE',
      referenceNo: refNo,
      description: jrnDesc,
      lines: jrnLines,
      counterpartyName,
      dueDate,
      ...auditMeta,
      createdAt: nowIso,
    },
    newMovement: {
      id: movementId,
      companyId,
      itemId: item.id,
      sku: clampStr(item.sku, 40),
      itemName: clampStr(item.name, 160),
      unit: clampStr(item.unit, 24),
      movementDate: entryDate,
      direction: 'IN',
      reason: 'PURCHASE',
      referenceNo: refNo,
      qty: qtyRounded,
      unitCost: unitCostRounded,
      totalValue: totalCost,
      balanceAfter: round2(beforeQty + payload.qty),
      notes: movNotes,
      journalEntryId: journalId,
      createdAt: nowIso,
    },
  };
}

export async function fsRecordSale(
  uid: string,
  companyId: string,
  items: InventoryItem[],
  batches: InventoryBatch[],
  payload: {
    invoiceNo: string;
    entryDate: string;
    paymentMethod: PaymentMethod;
    description?: string;
    counterpartyName?: string;
    counterpartyPhone?: string;
    dueDate?: string;
    cashReceived?: number;
    items: Array<{ sku: string; qty: number; unitPrice: number }>;
  },
  actor?: AuditActor,
): Promise<{
  totalCogs: number;
  updatedBatches: Array<{ id: string; qtyRemaining: number }>;
  newMovements: StockMovementRecord[];
  newJournal: JournalEntry;
}> {
  if (payload.items.length === 0) throw new Error('Daftar barang penjualan tidak boleh kosong.');
  const base = companyBasePath(uid, companyId);
  const entryDate = safeDateStr(payload.entryDate);
  const invoiceNo = sanitizeJournalReferenceNo(payload.invoiceNo, 'INV');
  const workingBatches = batches.map((b) => ({ ...b }));
  const journalId = makeId('jrn');
  const nowIso = new Date().toISOString();

  let totalRev = 0;
  let totalCogs = 0;
  const names: string[] = [];
  const lineItems: JournalSaleLineItem[] = [];
  const batchUpdates = new Map<string, number>();
  const newMovements: StockMovementRecord[] = [];
  const batchOps: Array<(wb: WriteBatch) => void> = [];
  const ledgerOps: Array<(wb: WriteBatch) => void> = [];

  for (const reqItem of payload.items) {
    const item = items.find((i) => i.sku.toUpperCase() === reqItem.sku.toUpperCase());
    if (!item) throw new Error(`SKU ${reqItem.sku} tidak ditemukan.`);
    const itemBatches = workingBatches.filter((b) => b.itemId === item.id);
    const beforeQty = round2(itemBatches.reduce((s, b) => s + b.qtyRemaining, 0));
    const fifo = computeFifoConsumption(itemBatches, reqItem.qty);
    for (const upd of fifo.updatedBatches) {
      const target = workingBatches.find((b) => b.id === upd.id);
      if (target) target.qtyRemaining = upd.qtyRemaining;
      batchUpdates.set(upd.id, upd.qtyRemaining);
    }
    totalRev += round2(reqItem.qty * reqItem.unitPrice);
    totalCogs += fifo.totalCogs;
    names.push(`${item.name} (${reqItem.qty} ${item.unit})`);
    const reqQtyRounded = round2(reqItem.qty);
    if (reqQtyRounded <= 0) {
      throw new Error(`Kuantitas penjualan untuk ${item.sku} minimal 0,01 setelah pembulatan.`);
    }
    lineItems.push({
      sku: clampStr(item.sku, 40),
      itemName: clampStr(item.name, 160),
      qty: reqQtyRounded,
      unit: clampStr(item.unit, 24),
      unitPrice: round2(Math.max(0, reqItem.unitPrice)),
    });

    const movId = makeId('mov');
    const movRecord: StockMovementRecord = {
      id: movId,
      companyId,
      itemId: item.id,
      sku: clampStr(item.sku, 40),
      itemName: clampStr(item.name, 160),
      unit: clampStr(item.unit, 24),
      movementDate: entryDate,
      direction: 'OUT',
      reason: 'SALE',
      referenceNo: invoiceNo,
      qty: reqQtyRounded,
      unitCost: reqQtyRounded > 0 ? round2(fifo.totalCogs / reqQtyRounded) : 0,
      totalValue: round2(fifo.totalCogs),
      balanceAfter: round2(Math.max(0, beforeQty - reqQtyRounded)),
      notes: clampStr(payload.description || 'Penjualan stok (POS / Faktur)', 300),
      journalEntryId: journalId,
      createdAt: nowIso,
    };
    newMovements.push(movRecord);
    ledgerOps.push((wb) =>
      wb.set(doc(db, `${base}/stockMovements/${movId}`), {
        ownerUid: uid,
        companyId,
        itemId: movRecord.itemId,
        sku: movRecord.sku,
        itemName: movRecord.itemName,
        unit: movRecord.unit,
        movementDate: movRecord.movementDate,
        direction: movRecord.direction,
        reason: movRecord.reason,
        referenceNo: movRecord.referenceNo,
        qty: movRecord.qty,
        unitCost: movRecord.unitCost,
        totalValue: movRecord.totalValue,
        balanceAfter: movRecord.balanceAfter,
        notes: movRecord.notes,
        journalEntryId: journalId,
        createdAt: serverTimestamp(),
      }),
    );
  }

  for (const [batchId, qtyRemaining] of batchUpdates.entries()) {
    batchOps.push((wb) =>
      wb.update(doc(db, `${base}/batches/${batchId}`), { qtyRemaining }),
    );
  }

  const rawLines = buildSaleJournalLines(totalRev, totalCogs, payload.paymentMethod);
  const jrnLines: JournalLine[] = rawLines.map((l, idx) => ({ id: `l-${idx}`, ...l }));
  const counterpartyName = clampStr(payload.counterpartyName, 120) || undefined;
  const counterpartyPhone = clampStr(payload.counterpartyPhone, 32) || undefined;
  const dueDate = payload.dueDate && payload.dueDate.trim() ? safeDateStr(payload.dueDate) : undefined;
  const cashReceived =
    payload.paymentMethod === 'CASH' &&
    typeof payload.cashReceived === 'number' &&
    Number.isFinite(payload.cashReceived) &&
    payload.cashReceived > 0
      ? round2(payload.cashReceived)
      : undefined;
  const changeAmount =
    cashReceived !== undefined ? round2(Math.max(0, cashReceived - totalRev)) : undefined;

  const jrnDesc = clampStr(
    payload.description ||
      `Penjualan stok ${names.join(', ')}${counterpartyName ? ` — ${counterpartyName}` : ''}`,
    300,
  );
  const journalDoc: Record<string, unknown> = {
    ownerUid: uid,
    companyId,
    entryDate,
    referenceType: 'SALE',
    referenceNo: invoiceNo,
    description: jrnDesc,
    lines: jrnLines,
    lineItems,
    createdAt: serverTimestamp(),
  };
  if (counterpartyName) journalDoc.counterpartyName = counterpartyName;
  if (counterpartyPhone) journalDoc.counterpartyPhone = counterpartyPhone;
  if (dueDate) journalDoc.dueDate = dueDate;
  if (cashReceived !== undefined) {
    journalDoc.cashReceived = cashReceived;
    journalDoc.changeAmount = changeAmount ?? 0;
  }
  const auditMeta = applyAuditActorFields(journalDoc, actor);

  ledgerOps.push((wb) =>
    wb.set(doc(db, `${base}/journals/${journalId}`), journalDoc),
  );

  const saleBatchTargets = [
    ...Array.from(batchUpdates.keys()).map((id) => `batches/${id}`),
    ...newMovements.map((m) => `stockMovements/${m.id}`),
    `journals/${journalId}`,
  ];
  await runVerifiedFirestoreWrite(
    () => commitSubcollectionChunks([...batchOps, ...ledgerOps]),
    OperationType.WRITE,
    describeBatchTargets(base, saleBatchTargets),
    async () => {
      const yearId = `Y-${entryDate.slice(0, 4)}`;
      const monthId = `M-${entryDate.slice(0, 7)}`;
      const [coSnap, yearSnap, monthSnap, ...batchSnaps] = await Promise.all([
        getDoc(doc(db, base)).catch(() => null),
        getDoc(doc(db, `${base}/lockedPeriods/${yearId}`)).catch(() => null),
        getDoc(doc(db, `${base}/lockedPeriods/${monthId}`)).catch(() => null),
        ...Array.from(batchUpdates.keys()).map((bId) =>
          getDoc(doc(db, `${base}/batches/${bId}`)).catch(() => null),
        ),
      ]);
      const coData = coSnap?.exists() ? coSnap.data() : null;
      const rawExp = (coData?.subscription as { expiresAt?: { toMillis?: () => number; toDate?: () => Date } | string } | undefined)?.expiresAt;
      const expMs =
        rawExp && typeof rawExp === 'object' && typeof rawExp.toMillis === 'function'
          ? rawExp.toMillis()
          : rawExp && typeof rawExp === 'object' && typeof rawExp.toDate === 'function'
          ? rawExp.toDate().getTime()
          : typeof rawExp === 'string'
          ? new Date(rawExp).getTime()
          : null;
      const batchEntries = Array.from(batchUpdates.entries());
      const issues = inspectSaleBatchRuleMismatch({
        uid,
        companyId,
        entryDate,
        companyExists: Boolean(coSnap?.exists()),
        companyData: coData,
        companyExpiresAtMs: expMs,
        yearLocked: Boolean(yearSnap?.exists()),
        monthLocked: Boolean(monthSnap?.exists()),
        batchChecks: batchEntries.map(([bId, nextQty], idx) => ({
          batchId: bId,
          exists: Boolean(batchSnaps[idx]?.exists()),
          data: batchSnaps[idx]?.exists() ? batchSnaps[idx]!.data() : null,
          incomingQtyRemaining: nextQty,
        })),
        journalDoc,
      });
      if (issues.length === 0) {
        return `no_client_rule_mismatch(uid=${auth.currentUser?.uid ?? 'none'},role=${actor?.role ?? 'none'},batches=${batchEntries.length},lines=${jrnLines.length},lineItems=${lineItems.length})`;
      }
      return issues.join('; ');
    },
  );
  return {
    totalCogs: round2(totalCogs),
    updatedBatches: Array.from(batchUpdates.entries()).map(([id, qtyRemaining]) => ({
      id,
      qtyRemaining,
    })),
    newMovements,
    newJournal: {
      id: journalId,
      companyId,
      entryDate,
      referenceType: 'SALE',
      referenceNo: invoiceNo,
      description: jrnDesc,
      lines: jrnLines,
      lineItems,
      counterpartyName,
      counterpartyPhone,
      dueDate,
      cashReceived,
      changeAmount,
      ...auditMeta,
      createdAt: nowIso,
    },
  };
}

export async function fsRecordStockMovement(
  uid: string,
  companyId: string,
  items: InventoryItem[],
  batches: InventoryBatch[],
  payload: {
    itemId: string;
    movementDate: string;
    direction: StockMovementDirection;
    reason: StockMovementReason;
    referenceNo: string;
    qty: number;
    unitCost?: number;
    paymentMethod?: PaymentMethod;
    notes?: string;
    postJournal?: boolean;
    counterpartyName?: string;
    dueDate?: string;
  },
  actor?: AuditActor,
): Promise<{
  newBatch: InventoryBatch | null;
  updatedBatches: Array<{ id: string; qtyRemaining: number }>;
  newJournal: JournalEntry | null;
  newMovement: StockMovementRecord;
}> {
  const item = items.find((i) => i.id === payload.itemId);
  if (!item) throw new Error('SKU barang tidak ditemukan.');
  if (payload.qty <= 0) throw new Error('Kuantitas mutasi stok wajib lebih besar dari 0.');

  const base = companyBasePath(uid, companyId);
  const movementDate = safeDateStr(payload.movementDate);
  const refNo = sanitizeJournalReferenceNo(payload.referenceNo, 'MOV');
  const beforeQty = round2(
    batches.filter((b) => b.itemId === item.id).reduce((s, b) => s + b.qtyRemaining, 0),
  );
  const ops: Array<(wb: WriteBatch) => void> = [];
  const nowIso = new Date().toISOString();
  let unitCost = round2(payload.unitCost ?? 0);
  let totalValue = 0;
  let balanceAfter = beforeQty;
  let journalEntryId = '';
  const shouldPost = payload.postJournal !== false;
  let newBatch: InventoryBatch | null = null;
  let updatedBatches: Array<{ id: string; qtyRemaining: number }> = [];
  let newJournal: JournalEntry | null = null;

  if (payload.direction === 'IN') {
    if (unitCost <= 0) throw new Error('Harga pokok satuan barang masuk wajib lebih besar dari 0.');
    const qtyRounded = round2(payload.qty);
    if (qtyRounded <= 0) {
      throw new Error('Kuantitas mutasi stok minimal 0,01 setelah pembulatan.');
    }
    totalValue = round2(qtyRounded * unitCost);
    const batchId = makeId('bch');
    const batchCode = clampStr(`BCH-${item.sku.replace(/[^A-Z0-9]/g, '').slice(-4)}-${Date.now().toString().slice(-4)}`, 60);
    newBatch = {
      id: batchId,
      companyId,
      itemId: item.id,
      batchCode,
      receivedDate: movementDate,
      qtyReceived: qtyRounded,
      qtyRemaining: qtyRounded,
      unitCost,
      referenceNo: refNo,
    };
    ops.push((wb) =>
      wb.set(doc(db, `${base}/batches/${batchId}`), {
        ownerUid: uid,
        companyId,
        itemId: item.id,
        batchCode,
        receivedDate: movementDate,
        qtyReceived: qtyRounded,
        qtyRemaining: qtyRounded,
        unitCost,
        referenceNo: refNo,
        createdAt: serverTimestamp(),
      }),
    );
    balanceAfter = round2(beforeQty + payload.qty);

    if (shouldPost) {
      journalEntryId = makeId('jrn');
      const lines = buildStockInJournalLines(totalValue, payload.reason, payload.paymentMethod ?? 'BANK');
      const jrnLines: JournalLine[] = lines.map((l, idx) => ({ id: `l-${idx}`, ...l }));
      const refType = payload.reason === 'PURCHASE' ? 'PURCHASE' : 'MANUAL';
      const counterpartyName = clampStr(payload.counterpartyName, 120) || undefined;
      const dueDate = payload.dueDate && payload.dueDate.trim() ? safeDateStr(payload.dueDate) : undefined;
      const desc = clampStr(
        payload.notes ||
          `Barang masuk (${payload.reason}) — ${item.name} (${payload.qty} ${item.unit})${counterpartyName ? ` — ${counterpartyName}` : ''}`,
        300,
      );
      const journalDoc: Record<string, unknown> = {
        ownerUid: uid,
        companyId,
        entryDate: movementDate,
        referenceType: refType,
        referenceNo: refNo,
        description: desc,
        lines: jrnLines,
        createdAt: serverTimestamp(),
      };
      if (counterpartyName) journalDoc.counterpartyName = counterpartyName;
      if (dueDate) journalDoc.dueDate = dueDate;
      const auditMeta = applyAuditActorFields(journalDoc, actor);
      newJournal = {
        id: journalEntryId,
        companyId,
        entryDate: movementDate,
        referenceType: refType,
        referenceNo: refNo,
        description: desc,
        lines: jrnLines,
        counterpartyName,
        dueDate,
        ...auditMeta,
        createdAt: nowIso,
      };
      ops.push((wb) =>
        wb.set(doc(db, `${base}/journals/${journalEntryId}`), journalDoc),
      );
    }
  } else {
    const itemBatches = batches.filter((b) => b.itemId === item.id);
    const fifo = computeFifoConsumption(itemBatches, payload.qty);
    updatedBatches = fifo.updatedBatches.map((u) => ({ id: u.id, qtyRemaining: u.qtyRemaining }));
    for (const upd of fifo.updatedBatches) {
      ops.push((wb) =>
        wb.update(doc(db, `${base}/batches/${upd.id}`), { qtyRemaining: upd.qtyRemaining }),
      );
    }
    totalValue = round2(fifo.totalCogs);
    unitCost = payload.qty > 0 ? round2(totalValue / payload.qty) : 0;
    balanceAfter = round2(Math.max(0, beforeQty - payload.qty));

    if (shouldPost && totalValue > 0) {
      journalEntryId = makeId('jrn');
      const lines = buildStockOutJournalLines(totalValue, payload.reason, payload.paymentMethod ?? 'CREDIT');
      const jrnLines: JournalLine[] = lines.map((l, idx) => ({ id: `l-${idx}`, ...l }));
      const desc = clampStr(
        payload.notes || `Barang keluar (${payload.reason}) — ${item.name} (${payload.qty} ${item.unit})`,
        300,
      );
      const journalDoc: Record<string, unknown> = {
        ownerUid: uid,
        companyId,
        entryDate: movementDate,
        referenceType: 'MANUAL',
        referenceNo: refNo,
        description: desc,
        lines: jrnLines,
        createdAt: serverTimestamp(),
      };
      const auditMeta = applyAuditActorFields(journalDoc, actor);
      newJournal = {
        id: journalEntryId,
        companyId,
        entryDate: movementDate,
        referenceType: 'MANUAL',
        referenceNo: refNo,
        description: desc,
        lines: jrnLines,
        ...auditMeta,
        createdAt: nowIso,
      };
      ops.push((wb) =>
        wb.set(doc(db, `${base}/journals/${journalEntryId}`), journalDoc),
      );
    }
  }

  const movId = makeId('mov');
  const newMovement: StockMovementRecord = {
    id: movId,
    companyId,
    itemId: item.id,
    sku: clampStr(item.sku, 40),
    itemName: clampStr(item.name, 160),
    unit: clampStr(item.unit, 24),
    movementDate,
    direction: payload.direction,
    reason: payload.reason,
    referenceNo: refNo,
    qty: round2(payload.qty),
    unitCost,
    totalValue,
    balanceAfter,
    notes: clampStr(payload.notes, 300),
    journalEntryId: journalEntryId || null,
    createdAt: nowIso,
  };

  ops.push((wb) =>
    wb.set(doc(db, `${base}/stockMovements/${movId}`), {
      ownerUid: uid,
      companyId,
      itemId: newMovement.itemId,
      sku: newMovement.sku,
      itemName: newMovement.itemName,
      unit: newMovement.unit,
      movementDate: newMovement.movementDate,
      direction: newMovement.direction,
      reason: newMovement.reason,
      referenceNo: newMovement.referenceNo,
      qty: newMovement.qty,
      unitCost: newMovement.unitCost,
      totalValue: newMovement.totalValue,
      balanceAfter: newMovement.balanceAfter,
      notes: newMovement.notes,
      journalEntryId,
      createdAt: serverTimestamp(),
    }),
  );

  const movTargets = [
    ...(newBatch ? [`batches/${newBatch.id}`] : updatedBatches.map((u) => `batches/${u.id}`)),
    ...(journalEntryId ? [`journals/${journalEntryId}`] : []),
    `stockMovements/${movId}`,
  ];
  await runVerifiedFirestoreWrite(
    () => commitSubcollectionChunks(ops),
    OperationType.WRITE,
    describeBatchTargets(base, movTargets),
  );
  return { newBatch, updatedBatches, newJournal, newMovement };
}

export async function fsRecordExpense(
  uid: string,
  companyId: string,
  accounts: ChartOfAccount[],
  payload: {
    entryDate: string;
    referenceNo: string;
    accountCode: string;
    amount: number;
    paymentMethod: PaymentMethod;
    description: string;
  },
  actor?: AuditActor,
): Promise<JournalEntry> {
  const target = accounts.find((a) => a.code === payload.accountCode);
  if (!target) throw new Error(`Kode akun ${payload.accountCode} tidak ditemukan.`);
  if (payload.amount <= 0) throw new Error('Nominal transaksi wajib lebih besar dari 0.');
  const isRev = target.category === 'REVENUE';
  const settlement = getSettlementAccount(payload.paymentMethod, isRev ? 'SALE' : 'EXPENSE');
  const amount = round2(payload.amount);
  const rawLines = isRev
    ? [
        { accountCode: settlement.code, accountName: settlement.name, debit: amount, credit: 0 },
        { accountCode: target.code, accountName: target.name, debit: 0, credit: amount },
      ]
    : [
        { accountCode: target.code, accountName: target.name, debit: amount, credit: 0 },
        { accountCode: settlement.code, accountName: settlement.name, debit: 0, credit: amount },
      ];
  assertBalancedJournal(rawLines);

  const journalId = makeId('jrn');
  const path = `${companyBasePath(uid, companyId)}/journals/${journalId}`;
  const entryDate = safeDateStr(payload.entryDate);
  const referenceType = isRev ? 'OTHER_INCOME' : 'EXPENSE';
  const referenceNo = sanitizeJournalReferenceNo(payload.referenceNo, isRev ? 'INC' : 'EXP');
  const description = clampStr(payload.description || target.name, 300);
  const jrnLines: JournalLine[] = rawLines.map((l, idx) => ({ id: `l-${idx}`, ...l }));
  const docData: Record<string, unknown> = {
    ownerUid: uid,
    companyId,
    entryDate,
    referenceType,
    referenceNo,
    description,
    lines: jrnLines,
    createdAt: serverTimestamp(),
  };
  const auditMeta = applyAuditActorFields(docData, actor);

  await runVerifiedFirestoreWrite(() => setDoc(doc(db, path), docData), OperationType.CREATE, path);
  return {
    id: journalId,
    companyId,
    entryDate,
    referenceType,
    referenceNo,
    description,
    lines: jrnLines,
    ...auditMeta,
    createdAt: new Date().toISOString(),
  };
}

export async function fsRecordCapitalContribution(
  uid: string,
  companyId: string,
  accounts: ChartOfAccount[],
  payload: {
    entryDate: string;
    referenceNo: string;
    referenceType: 'OPENING' | 'MANUAL';
    cashAmount: number;
    bankAmount: number;
    description: string;
    ownerId?: string;
    ownerName?: string;
  },
  actor?: AuditActor,
): Promise<JournalEntry> {
  const capitalAccountName =
    accounts.find((a) => a.code === '3101')?.name ?? 'Modal Disetor Pemegang Saham';
  const rawLines = buildCapitalContributionJournalLines({
    cashAmount: payload.cashAmount,
    bankAmount: payload.bankAmount,
    capitalAccountName,
  });

  const journalId = makeId('jrn');
  const path = `${companyBasePath(uid, companyId)}/journals/${journalId}`;
  const entryDate = safeDateStr(payload.entryDate);
  const referenceType = payload.referenceType;
  const referenceNo = sanitizeJournalReferenceNo(payload.referenceNo, 'MOD');
  const description = clampStr(
    payload.description || `${referenceType === 'OPENING' ? 'Saldo awal modal' : 'Setoran modal'} (${referenceNo})`,
    300,
  );
  const jrnLines: JournalLine[] = rawLines.map((l, idx) => ({ id: `l-${idx}`, ...l }));
  const capitalOwnerId = payload.ownerId ? clampStr(payload.ownerId, 128) : undefined;
  const capitalOwnerName = payload.ownerName ? clampStr(payload.ownerName, 120) : undefined;

  const docData: Record<string, unknown> = {
    ownerUid: uid,
    companyId,
    entryDate,
    referenceType,
    referenceNo,
    description,
    lines: jrnLines,
    createdAt: serverTimestamp(),
  };
  if (capitalOwnerId) {
    docData.capitalOwnerId = capitalOwnerId;
  }
  if (capitalOwnerName) {
    docData.capitalOwnerName = capitalOwnerName;
  }
  const auditMeta = applyAuditActorFields(docData, actor);

  await runVerifiedFirestoreWrite(() => setDoc(doc(db, path), docData), OperationType.CREATE, path);
  return {
    id: journalId,
    companyId,
    entryDate,
    referenceType,
    referenceNo,
    description,
    lines: jrnLines,
    capitalOwnerId,
    capitalOwnerName,
    ...auditMeta,
    createdAt: new Date().toISOString(),
  };
}

export async function fsExecuteProfitClosing(
  uid: string,
  company: CompanyProfile,
  accounts: ChartOfAccount[],
  owners: CompanyOwner[],
  params: {
    fiscalYear: number;
    netProfitAfterTax: number;
    retainedEarningsPct: number;
    reinvestDividendInId: boolean;
    corporateTaxPayable?: number;
    pph29Underpayment?: number;
    disburseImmediately?: boolean;
    paymentMethod?: ClosingSettlementMethod;
    paidDate?: string;
  },
): Promise<{ record: ClosingHistoryRecord; newJournals: JournalEntry[] }> {
  const dist = computeVEquityDistribution({
    entityType: company.entityType,
    fiscalYear: params.fiscalYear,
    netProfitAfterTax: params.netProfitAfterTax,
    retainedEarningsPct: params.retainedEarningsPct,
    reinvestDividendInId: params.reinvestDividendInId,
    owners,
  });

  const base = companyBasePath(uid, company.id);
  const closingId = makeId('cls');
  const refNo = clampStr(`CLS-${params.fiscalYear}-${Date.now().toString().slice(-4)}`, 60);
  const closingDate = `${params.fiscalYear}-12-31`;
  const corporateTaxPayable = round2(Math.max(0, params.corporateTaxPayable ?? 0));
  const pph29Underpayment = round2(Math.max(0, params.pph29Underpayment ?? corporateTaxPayable));
  const totalTaxObligation = round2(dist.totalPphWithheld + pph29Underpayment);

  const shouldPayNow = Boolean(params.disburseImmediately && dist.totalNetDistributed > 0);
  const payMethod: ClosingSettlementMethod = params.paymentMethod ?? 'BANK';
  const paidDate = shouldPayNow
    ? safeDateStr(params.paidDate || new Date().toISOString().slice(0, 10))
    : '';
  const payRefNo = shouldPayNow
    ? clampStr(`DIV-${params.fiscalYear}-${Date.now().toString().slice(-4)}`, 60)
    : '';

  const dividendPayoutStatus: ClosingHistoryRecord['dividendPayoutStatus'] =
    dist.totalNetDistributed <= 0 ? 'NIHIL' : shouldPayNow ? 'DIBAYAR' : 'TERUTANG';
  const taxPaymentStatus: ClosingHistoryRecord['taxPaymentStatus'] =
    totalTaxObligation <= 0 ? 'NIHIL' : 'TERUTANG';

  const wb = writeBatch(db);
  const nowIso = new Date().toISOString();
  const newJournals: JournalEntry[] = [];

  const lines: JournalLine[] = [];
  if (dist.distributableProfit > 0) {
    lines.push({
      id: 'l-3401',
      accountCode: '3401',
      accountName: accounts.find((a) => a.code === '3401')?.name ?? 'Dividen / Bagi Hasil',
      debit: dist.distributableProfit,
      credit: 0,
    });
    if (dist.totalNetDistributed > 0) {
      lines.push({
        id: 'l-2205',
        accountCode: '2205',
        accountName: 'Utang Dividen / Bagi Hasil',
        debit: 0,
        credit: dist.totalNetDistributed,
      });
    }
    if (dist.totalPphWithheld > 0) {
      lines.push({
        id: 'l-2202',
        accountCode: '2202',
        accountName: 'Utang PPh',
        debit: 0,
        credit: dist.totalPphWithheld,
      });
    }
  }
  if (lines.length >= 2) {
    assertBalancedJournal(lines);
    const jrnId = makeId('jrn');
    const desc = clampStr(
      `Tutup buku & distribusi dividen Tahun Pajak ${params.fiscalYear} (Laba Ditahan ${params.retainedEarningsPct}%)`,
      300,
    );
    newJournals.push({
      id: jrnId,
      companyId: company.id,
      entryDate: closingDate,
      referenceType: 'CLOSING',
      referenceNo: refNo,
      description: desc,
      lines,
      createdAt: nowIso,
    });
    wb.set(doc(db, `${base}/journals/${jrnId}`), {
      ownerUid: uid,
      companyId: company.id,
      entryDate: closingDate,
      referenceType: 'CLOSING',
      referenceNo: refNo,
      description: desc,
      lines,
      createdAt: serverTimestamp(),
    });
  }

  if (shouldPayNow) {
    const payoutLines = buildClosingDividendPayoutJournalLines(dist.totalNetDistributed, payMethod);
    const jrnLines: JournalLine[] = payoutLines.map((l, idx) => ({ id: `lp-${idx}`, ...l }));
    const jrnId = makeId('jrn');
    const desc = clampStr(
      `Pencairan dividen / bagi hasil neto Tahun Pajak ${params.fiscalYear} (${refNo})`,
      300,
    );
    newJournals.unshift({
      id: jrnId,
      companyId: company.id,
      entryDate: paidDate,
      referenceType: 'CLOSING',
      referenceNo: payRefNo,
      description: desc,
      lines: jrnLines,
      createdAt: nowIso,
    });
    wb.set(doc(db, `${base}/journals/${jrnId}`), {
      ownerUid: uid,
      companyId: company.id,
      entryDate: paidDate,
      referenceType: 'CLOSING',
      referenceNo: payRefNo,
      description: desc,
      lines: jrnLines,
      createdAt: serverTimestamp(),
    });
  }

  wb.set(doc(db, `${base}/closings/${closingId}`), {
    ownerUid: uid,
    companyId: company.id,
    fiscalYear: params.fiscalYear,
    closingDate,
    netProfitAfterTax: dist.netProfitAfterTax,
    retainedEarningsPct: dist.retainedEarningsPct,
    retainedEarningsAmount: dist.retainedEarningsAmount,
    distributableProfit: dist.distributableProfit,
    reinvestDividendInId: dist.reinvestDividendInId,
    totalPphWithheld: dist.totalPphWithheld,
    totalNetDistributed: dist.totalNetDistributed,
    corporateTaxPayable,
    pph29Underpayment,
    journalReferenceNo: refNo,
    allocations: dist.allocations,
    dividendPayoutStatus,
    dividendPaidDate: paidDate,
    dividendPaymentMethod: shouldPayNow ? payMethod : '',
    dividendSettlementRefNo: payRefNo,
    taxPaymentStatus,
    taxPaidDate: '',
    taxPaymentMethod: '',
    taxNtpn: '',
    taxSettlementRefNo: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const closingTargets = [
    ...newJournals.map((j) => `journals/${j.id}`),
    `closings/${closingId}`,
  ];
  await runVerifiedFirestoreWrite(
    () => wb.commit(),
    OperationType.WRITE,
    describeBatchTargets(base, closingTargets),
  );
  return {
    record: normalizeClosingRecord({
      id: closingId,
      companyId: company.id,
      fiscalYear: params.fiscalYear,
      closingDate,
      netProfitAfterTax: dist.netProfitAfterTax,
      retainedEarningsPct: dist.retainedEarningsPct,
      retainedEarningsAmount: dist.retainedEarningsAmount,
      distributableProfit: dist.distributableProfit,
      reinvestDividendInId: dist.reinvestDividendInId,
      totalPphWithheld: dist.totalPphWithheld,
      totalNetDistributed: dist.totalNetDistributed,
      corporateTaxPayable,
      pph29Underpayment,
      journalReferenceNo: refNo,
      allocations: dist.allocations,
      dividendPayoutStatus,
      dividendPaidDate: paidDate,
      dividendPaymentMethod: shouldPayNow ? payMethod : '',
      dividendSettlementRefNo: payRefNo,
      taxPaymentStatus,
      taxPaidDate: '',
      taxPaymentMethod: '',
      taxNtpn: '',
      taxSettlementRefNo: '',
      createdAt: nowIso,
      updatedAt: nowIso,
    }),
    newJournals,
  };
}

export async function fsSettleClosingDividend(
  uid: string,
  companyId: string,
  record: ClosingHistoryRecord,
  payload: {
    paidDate: string;
    paymentMethod: ClosingSettlementMethod;
  },
): Promise<{ settlementRefNo: string; newJournal: JournalEntry }> {
  const norm = normalizeClosingRecord(record);
  if (norm.totalNetDistributed <= 0) {
    throw new Error('Tidak ada saldo dividen neto untuk dicairkan.');
  }
  const base = companyBasePath(uid, companyId);
  const paidDate = safeDateStr(payload.paidDate);
  const settleRef = clampStr(`DIV-${norm.fiscalYear}-${Date.now().toString().slice(-4)}`, 60);
  const payoutLines = buildClosingDividendPayoutJournalLines(
    norm.totalNetDistributed,
    payload.paymentMethod,
  );
  const jrnLines: JournalLine[] = payoutLines.map((l, idx) => ({ id: `l-${idx}`, ...l }));
  const jrnId = makeId('jrn');
  const desc = clampStr(
    `Pencairan dividen / bagi hasil neto Tahun Pajak ${norm.fiscalYear} (${norm.journalReferenceNo})`,
    300,
  );

  const wb = writeBatch(db);
  wb.update(doc(db, `${base}/closings/${norm.id}`), {
    dividendPayoutStatus: 'DIBAYAR',
    dividendPaidDate: paidDate,
    dividendPaymentMethod: payload.paymentMethod,
    dividendSettlementRefNo: settleRef,
    updatedAt: serverTimestamp(),
  });
  wb.set(doc(db, `${base}/journals/${jrnId}`), {
    ownerUid: uid,
    companyId,
    entryDate: paidDate,
    referenceType: 'CLOSING',
    referenceNo: settleRef,
    description: desc,
    lines: jrnLines,
    createdAt: serverTimestamp(),
  });

  await runVerifiedFirestoreWrite(
    () => wb.commit(),
    OperationType.UPDATE,
    `${base}/closings/${norm.id}`,
  );
  return {
    settlementRefNo: settleRef,
    newJournal: {
      id: jrnId,
      companyId,
      entryDate: paidDate,
      referenceType: 'CLOSING',
      referenceNo: settleRef,
      description: desc,
      lines: jrnLines,
      createdAt: new Date().toISOString(),
    },
  };
}

export async function fsSettleClosingTax(
  uid: string,
  companyId: string,
  record: ClosingHistoryRecord,
  payload: {
    paidDate: string;
    paymentMethod: ClosingSettlementMethod;
    taxNtpn?: string;
  },
): Promise<{ settlementRefNo: string; newJournal: JournalEntry }> {
  const norm = normalizeClosingRecord(record);
  if (norm.totalTaxObligation <= 0) {
    throw new Error('Tidak ada nominal pajak terutang untuk disetor.');
  }
  const base = companyBasePath(uid, companyId);
  const paidDate = safeDateStr(payload.paidDate);
  const ntpn = clampStr(payload.taxNtpn, 60);
  const settleRef = clampStr(`SSP-${norm.fiscalYear}-${Date.now().toString().slice(-4)}`, 60);
  const taxLines = buildClosingTaxSettlementJournalLines(
    norm.totalPphWithheld,
    norm.pph29Underpayment,
    payload.paymentMethod,
  );
  const jrnLines: JournalLine[] = taxLines.map((l, idx) => ({ id: `l-${idx}`, ...l }));
  const jrnId = makeId('jrn');
  const desc = clampStr(
    `Setoran PPh dividen & PPh terutang Tahun Pajak ${norm.fiscalYear}${ntpn ? ` (NTPN: ${ntpn})` : ''}`,
    300,
  );

  const wb = writeBatch(db);
  wb.update(doc(db, `${base}/closings/${norm.id}`), {
    taxPaymentStatus: 'DISETOR',
    taxPaidDate: paidDate,
    taxPaymentMethod: payload.paymentMethod,
    taxNtpn: ntpn,
    taxSettlementRefNo: settleRef,
    updatedAt: serverTimestamp(),
  });
  wb.set(doc(db, `${base}/journals/${jrnId}`), {
    ownerUid: uid,
    companyId,
    entryDate: paidDate,
    referenceType: 'CLOSING',
    referenceNo: settleRef,
    description: desc,
    lines: jrnLines,
    createdAt: serverTimestamp(),
  });

  await runVerifiedFirestoreWrite(
    () => wb.commit(),
    OperationType.UPDATE,
    `${base}/closings/${norm.id}`,
  );
  return {
    settlementRefNo: settleRef,
    newJournal: {
      id: jrnId,
      companyId,
      entryDate: paidDate,
      referenceType: 'CLOSING',
      referenceNo: settleRef,
      description: desc,
      lines: jrnLines,
      createdAt: new Date().toISOString(),
    },
  };
}

export async function fsRecordSubLedgerSettlement(
  uid: string,
  companyId: string,
  accounts: ChartOfAccount[],
  payload: {
    type: SubLedgerType;
    targetJournalId?: string;
    targetReferenceNo?: string;
    counterpartyName?: string;
    entryDate: string;
    referenceNo: string;
    amount: number;
    paymentMethod: 'CASH' | 'BANK';
    description?: string;
  },
  actor?: AuditActor,
): Promise<JournalEntry> {
  const cashCode = payload.paymentMethod === 'CASH' ? '1101' : '1102';
  const cashAccName =
    accounts.find((a) => a.code === cashCode)?.name ??
    (payload.paymentMethod === 'CASH' ? 'Kas Operasional' : 'Bank Operasional');
  const subAccCode = payload.type === 'PAYABLE' ? '2101' : '1201';
  const subAccName =
    accounts.find((a) => a.code === subAccCode)?.name ??
    (payload.type === 'PAYABLE' ? 'Utang Usaha' : 'Piutang Usaha');

  const rawLines =
    payload.type === 'PAYABLE'
      ? buildPayablesSettlementJournalLines({
          amount: payload.amount,
          paymentMethod: payload.paymentMethod,
          payableAccountName: subAccName,
          cashBankAccountName: cashAccName,
        })
      : buildReceivablesSettlementJournalLines({
          amount: payload.amount,
          paymentMethod: payload.paymentMethod,
          receivableAccountName: subAccName,
          cashBankAccountName: cashAccName,
        });

  const journalId = makeId('jrn');
  const path = `${companyBasePath(uid, companyId)}/journals/${journalId}`;
  const entryDate = safeDateStr(payload.entryDate);
  const referenceType: JournalEntry['referenceType'] =
    payload.type === 'PAYABLE' ? 'AP_PAYMENT' : 'AR_PAYMENT';
  const referenceNo = sanitizeJournalReferenceNo(
    payload.referenceNo,
    payload.type === 'PAYABLE' ? 'AP' : 'AR',
  );
  const counterpartyName = clampStr(payload.counterpartyName, 120) || undefined;
  const settlementTargetId = clampStr(payload.targetJournalId, 128) || undefined;
  const defaultDesc =
    payload.type === 'PAYABLE'
      ? `Pembayaran utang usaha ${payload.targetReferenceNo || ''} ${counterpartyName ? `ke ${counterpartyName}` : ''}`.trim()
      : `Penerimaan pelunasan piutang ${payload.targetReferenceNo || ''} ${counterpartyName ? `dari ${counterpartyName}` : ''}`.trim();
  const description = clampStr(payload.description || defaultDesc, 300);
  const jrnLines: JournalLine[] = rawLines.map((l, idx) => ({ id: `l-${idx}`, ...l }));

  const docData: Record<string, unknown> = {
    ownerUid: uid,
    companyId,
    entryDate,
    referenceType,
    referenceNo,
    description,
    lines: jrnLines,
    createdAt: serverTimestamp(),
  };
  if (counterpartyName) docData.counterpartyName = counterpartyName;
  if (settlementTargetId) docData.settlementTargetId = settlementTargetId;
  const auditMeta = applyAuditActorFields(docData, actor);

  await runVerifiedFirestoreWrite(() => setDoc(doc(db, path), docData), OperationType.CREATE, path);
  return {
    id: journalId,
    companyId,
    entryDate,
    referenceType,
    referenceNo,
    description,
    lines: jrnLines,
    counterpartyName,
    settlementTargetId,
    ...auditMeta,
    createdAt: new Date().toISOString(),
  };
}

export async function fsUpdateJournalCounterpartyPhone(
  uid: string,
  companyId: string,
  journalId: string,
  counterpartyPhone: string,
): Promise<string> {
  const path = `${companyBasePath(uid, companyId)}/journals/${journalId}`;
  const cleaned = clampStr(counterpartyPhone, 32);
  await runVerifiedFirestoreWrite(
    () => updateDoc(doc(db, path), { counterpartyPhone: cleaned }),
    OperationType.UPDATE,
    path,
  );
  return cleaned;
}

function mapMemberDoc(d: QueryDocumentSnapshot<DocumentData>): TenantMember {
  const r = d.data();
  return {
    id: d.id,
    tenantOwnerUid: String(r.tenantOwnerUid ?? ''),
    companyId: String(r.companyId ?? ''),
    uid: typeof r.uid === 'string' && r.uid.trim() ? r.uid.trim() : null,
    email: normalizeEmail(String(r.email ?? '')),
    displayName: String(r.displayName ?? ''),
    role: (r.role === 'owner' || r.role === 'akuntan' || r.role === 'kasir' ? r.role : 'kasir') as UserRole,
    status: (r.status === 'active' || r.status === 'invited' || r.status === 'disabled' ? r.status : 'invited') as MemberStatus,
    invitedBy: String(r.invitedBy ?? ''),
    invitedAt: r.invitedAt?.toDate ? r.invitedAt.toDate().toISOString() : undefined,
    joinedAt: r.joinedAt?.toDate ? r.joinedAt.toDate().toISOString() : null,
    updatedAt: r.updatedAt?.toDate ? r.updatedAt.toDate().toISOString() : undefined,
  };
}

export type ResolvedTenantMembership =
  | { kind: 'NONE' }
  | { kind: 'DISABLED'; membership: UserMembershipIndex }
  | {
      kind: 'MEMBER';
      tenantOwnerUid: string;
      company: CompanyProfile;
      role: UserRole;
      member: TenantMember;
    };

export async function fsResolveUserMembership(user: User): Promise<ResolvedTenantMembership> {
  const emailLower = normalizeEmail(user.email || '');
  if (!emailLower || !user.emailVerified) {
    return { kind: 'NONE' };
  }
  const idxPath = `userMemberships/${emailLower}`;
  try {
    const idxSnap = await getDoc(doc(db, idxPath));
    if (!idxSnap.exists()) {
      return { kind: 'NONE' };
    }
    const r = idxSnap.data();
    const idx: UserMembershipIndex = {
      id: idxSnap.id || emailLower,
      email: normalizeEmail(String(r.email ?? emailLower)),
      tenantOwnerUid: String(r.tenantOwnerUid ?? ''),
      companyId: String(r.companyId ?? ''),
      companyName: String(r.companyName ?? ''),
      memberDocId: String(r.memberDocId ?? ''),
      uid: typeof r.uid === 'string' && r.uid.trim() ? r.uid.trim() : null,
      role: (r.role === 'akuntan' || r.role === 'kasir' ? r.role : 'kasir') as 'akuntan' | 'kasir',
      status: (r.status === 'active' || r.status === 'invited' || r.status === 'disabled' ? r.status : 'invited') as MemberStatus,
      invitedBy: String(r.invitedBy ?? ''),
      invitedAt: r.invitedAt?.toDate ? r.invitedAt.toDate().toISOString() : undefined,
      joinedAt: r.joinedAt?.toDate ? r.joinedAt.toDate().toISOString() : null,
    };

    if (!idx.tenantOwnerUid || !idx.companyId) {
      return { kind: 'NONE' };
    }

    if (idx.status === 'disabled') {
      return { kind: 'DISABLED', membership: idx };
    }

    const memberBase = `${companyBasePath(idx.tenantOwnerUid, idx.companyId)}/members`;
    const memberRef = doc(db, `${memberBase}/${user.uid}`);

    if (idx.status === 'invited' && !idx.uid) {
      const displayName = clampStr(
        user.displayName || emailLower.split('@')[0] || 'Anggota Tim',
        120,
      );
      const wb = writeBatch(db);
      wb.set(memberRef, {
        tenantOwnerUid: idx.tenantOwnerUid,
        companyId: idx.companyId,
        uid: user.uid,
        email: emailLower,
        displayName,
        role: idx.role,
        status: 'active',
        invitedBy: idx.invitedBy,
        invitedAt: serverTimestamp(),
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      wb.update(doc(db, idxPath), {
        uid: user.uid,
        memberDocId: user.uid,
        status: 'active',
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (idx.memberDocId && idx.memberDocId !== user.uid) {
        wb.delete(doc(db, `${memberBase}/${idx.memberDocId}`));
      }
      await wb.commit();
    }

    const memberSnap = await getDoc(memberRef);
    if (!memberSnap.exists()) {
      return { kind: 'NONE' };
    }
    const member = mapMemberDoc(memberSnap as QueryDocumentSnapshot<DocumentData>);
    if (member.status === 'disabled') {
      return { kind: 'DISABLED', membership: { ...idx, status: 'disabled' } };
    }
    if (member.status !== 'active') {
      return { kind: 'NONE' };
    }

    const coSnap = await getDoc(doc(db, companyBasePath(idx.tenantOwnerUid, idx.companyId)));
    if (!coSnap.exists()) {
      return { kind: 'NONE' };
    }
    const company = mapCompanyDoc(coSnap.id, coSnap.data());
    return {
      kind: 'MEMBER',
      tenantOwnerUid: idx.tenantOwnerUid,
      company,
      role: member.role,
      member,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, idxPath);
  }
}

export async function fsLazyEnsureOwnerMembership(
  ownerUser: User,
  company: CompanyProfile,
): Promise<void> {
  const memberPath = `${companyBasePath(ownerUser.uid, company.id)}/members/${ownerUser.uid}`;
  try {
    const snap = await getDoc(doc(db, memberPath));
    if (!snap.exists()) {
      const email = normalizeEmail(ownerUser.email || 'owner@example.com');
      const displayName = clampStr(
        ownerUser.displayName || email.split('@')[0] || 'Pemilik Perusahaan',
        120,
      );
      await setDoc(doc(db, memberPath), {
        tenantOwnerUid: ownerUser.uid,
        companyId: company.id,
        uid: ownerUser.uid,
        email,
        displayName,
        role: 'owner',
        status: 'active',
        invitedBy: ownerUser.uid,
        invitedAt: serverTimestamp(),
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, memberPath);
  }
}

export async function fsLoadCompanyMembers(
  tenantOwnerUid: string,
  companyId: string,
): Promise<TenantMember[]> {
  const path = `${companyBasePath(tenantOwnerUid, companyId)}/members`;
  try {
    const snap = await getDocs(
      query(collection(db, path), where('tenantOwnerUid', '==', tenantOwnerUid), limit(50)),
    );
    return snap.docs.map((d) => mapMemberDoc(d)).sort((a, b) => {
      if (a.role === 'owner' && b.role !== 'owner') return -1;
      if (b.role === 'owner' && a.role !== 'owner') return 1;
      return a.displayName.localeCompare(b.displayName);
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fsInviteCompanyMember(
  ownerUser: User,
  company: CompanyProfile,
  payload: { displayName: string; email: string; role: 'akuntan' | 'kasir' },
): Promise<TenantMember> {
  const emailLower = normalizeEmail(payload.email);
  if (!/^[^/\s@]+@[^/\s@]+\.[^/\s@]+$/.test(emailLower)) {
    throw new Error('Format alamat email anggota tidak valid.');
  }
  const ownerEmail = normalizeEmail(ownerUser.email || '');
  if (ownerEmail && emailLower === ownerEmail) {
    throw new Error('Anda tidak dapat mengundang email pemilik akun sendiri.');
  }

  const idxPath = `userMemberships/${emailLower}`;
  const memberId = `inv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const memberPath = `${companyBasePath(ownerUser.uid, company.id)}/members/${memberId}`;
  const displayName = clampStr(payload.displayName, 120);
  if (!displayName) {
    throw new Error('Nama lengkap anggota wajib diisi.');
  }

  try {
    const existingIdx = await getDoc(doc(db, idxPath));
    if (existingIdx.exists()) {
      throw new Error(
        `Email ${emailLower} sudah memiliki undangan atau terdaftar sebagai anggota aktif pada suatu entitas.`,
      );
    }
    const wb = writeBatch(db);
    wb.set(doc(db, memberPath), {
      tenantOwnerUid: ownerUser.uid,
      companyId: company.id,
      uid: null,
      email: emailLower,
      displayName,
      role: payload.role,
      status: 'invited',
      invitedBy: ownerUser.uid,
      invitedAt: serverTimestamp(),
      joinedAt: null,
      updatedAt: serverTimestamp(),
    });
    wb.set(doc(db, idxPath), {
      email: emailLower,
      tenantOwnerUid: ownerUser.uid,
      companyId: company.id,
      companyName: clampStr(company.name, 180),
      memberDocId: memberId,
      uid: null,
      role: payload.role,
      status: 'invited',
      invitedBy: ownerUser.uid,
      invitedAt: serverTimestamp(),
      joinedAt: null,
      updatedAt: serverTimestamp(),
    });
    await wb.commit();
    const nowIso = new Date().toISOString();
    return {
      id: memberId,
      tenantOwnerUid: ownerUser.uid,
      companyId: company.id,
      uid: null,
      email: emailLower,
      displayName,
      role: payload.role,
      status: 'invited',
      invitedBy: ownerUser.uid,
      invitedAt: nowIso,
      joinedAt: null,
      updatedAt: nowIso,
    };
  } catch (error) {
    if (error instanceof Error && (error.message.includes('Format alamat') || error.message.includes('sudah memiliki') || error.message.includes('tidak dapat mengundang'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, idxPath);
  }
}

export async function fsUpdateCompanyMemberRole(
  tenantOwnerUid: string,
  companyId: string,
  member: TenantMember,
  nextRole: 'akuntan' | 'kasir',
): Promise<void> {
  if (member.role === 'owner') {
    throw new Error('Peran Owner perusahaan tidak dapat diubah.');
  }
  const memberPath = `${companyBasePath(tenantOwnerUid, companyId)}/members/${member.id}`;
  const idxPath = `userMemberships/${normalizeEmail(member.email)}`;
  try {
    const wb = writeBatch(db);
    wb.update(doc(db, memberPath), {
      role: nextRole,
      updatedAt: serverTimestamp(),
    });
    wb.update(doc(db, idxPath), {
      role: nextRole,
      updatedAt: serverTimestamp(),
    });
    await wb.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, memberPath);
  }
}

export async function fsToggleCompanyMemberStatus(
  tenantOwnerUid: string,
  companyId: string,
  member: TenantMember,
  nextStatus: 'active' | 'disabled',
): Promise<void> {
  if (member.role === 'owner') {
    throw new Error('Status Owner perusahaan tidak dapat dinonaktifkan.');
  }
  const memberPath = `${companyBasePath(tenantOwnerUid, companyId)}/members/${member.id}`;
  const idxPath = `userMemberships/${normalizeEmail(member.email)}`;
  try {
    const wb = writeBatch(db);
    wb.update(doc(db, memberPath), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
    wb.update(doc(db, idxPath), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
    await wb.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, memberPath);
  }
}

export async function fsRemoveCompanyMember(
  tenantOwnerUid: string,
  companyId: string,
  member: TenantMember,
): Promise<void> {
  if (member.role === 'owner') {
    throw new Error('Owner perusahaan tidak dapat dihapus dari tim.');
  }
  const memberPath = `${companyBasePath(tenantOwnerUid, companyId)}/members/${member.id}`;
  const idxPath = `userMemberships/${normalizeEmail(member.email)}`;
  try {
    const wb = writeBatch(db);
    wb.delete(doc(db, memberPath));
    wb.delete(doc(db, idxPath));
    await wb.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, memberPath);
  }
}

export async function fsRecordPendingBillingOrder(
  uid: string,
  companyId: string,
  orderId: string,
  amount: number = PRO_MONTHLY_PRICE_IDR,
): Promise<void> {
  if (!isValidMidtransOrderId(orderId)) return;
  const path = `${companyBasePath(uid, companyId)}/billingOrders/${orderId}`;
  try {
    await setDoc(doc(db, path), {
      ownerUid: uid,
      companyId,
      orderId: orderId.trim(),
      amount: Math.round(amount),
      status: 'PENDING',
      transactionStatus: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    // Do not block checkout if rules are still awaiting deployment
    console.warn('Could not persist pending billing order to Firestore:', error);
  }
}

export async function fsLoadLatestPendingBillingOrder(
  uid: string,
  companyId: string,
): Promise<string | null> {
  const path = `${companyBasePath(uid, companyId)}/billingOrders`;
  try {
    const q = query(
      collection(db, path),
      where('ownerUid', '==', uid),
      where('status', '==', 'PENDING'),
      limit(10),
    );
    const snap = await getDocs(q);
    if (snap.empty) return null;
    const sorted = snap.docs
      .map((d) => ({
        orderId: String(d.data().orderId || d.id),
        createdMs: d.data().createdAt?.toMillis ? d.data().createdAt.toMillis() : 0,
      }))
      .filter((row) => isValidMidtransOrderId(row.orderId))
      .sort((a, b) => b.createdMs - a.createdMs);
    return sorted[0]?.orderId ?? null;
  } catch {
    return null;
  }
}

export async function fsMarkBillingOrderFailed(
  uid: string,
  companyId: string,
  orderId: string,
  transactionStatus: string,
): Promise<void> {
  if (!isValidMidtransOrderId(orderId)) return;
  const path = `${companyBasePath(uid, companyId)}/billingOrders/${orderId}`;
  try {
    const ref = doc(db, path);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    if (snap.data()?.status === 'ACTIVATED') return;
    await updateDoc(ref, {
      status: 'FAILED',
      transactionStatus: clampStr(transactionStatus || 'failed', 64),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // ignore non-fatal cleanup error
  }
}

export async function fsActivateProSubscriptionIdempotent(
  uid: string,
  companyId: string,
  params: {
    orderId: string;
    transactionStatus: string;
    amount?: number;
  },
): Promise<{
  activated: boolean;
  alreadyActivated: boolean;
  subscription: CompanySubscription | undefined;
}> {
  const cleanOrderId = params.orderId.trim();
  if (!isValidMidtransOrderId(cleanOrderId)) {
    throw new Error('Format Order ID Midtrans tidak valid.');
  }

  const companyPath = companyBasePath(uid, companyId);
  const orderPath = `${companyPath}/billingOrders/${cleanOrderId}`;
  const companyRef = doc(db, companyPath);
  const orderRef = doc(db, orderPath);

  try {
    return await runTransaction(db, async (tx) => {
      const companySnap = await tx.get(companyRef);
      if (!companySnap.exists()) {
        throw new Error('Data perusahaan tidak ditemukan.');
      }
      const orderSnap = await tx.get(orderRef);

      const currentSub = parseCompanySubscription(companySnap.data()?.subscription);
      if (
        currentSub?.lastOrderId === cleanOrderId ||
        (orderSnap.exists() && orderSnap.data()?.status === 'ACTIVATED')
      ) {
        return {
          activated: false,
          alreadyActivated: true,
          subscription: currentSub,
        };
      }

      const nextExpiresAt = computeExtendedExpiresAt(currentSub?.expiresAt);
      const nextSub: CompanySubscription = {
        plan: 'PRO',
        status: 'ACTIVE',
        expiresAt: nextExpiresAt.toISOString(),
        lastOrderId: cleanOrderId,
      };

      tx.update(companyRef, {
        subscription: {
          plan: 'PRO',
          status: 'ACTIVE',
          expiresAt: Timestamp.fromDate(nextExpiresAt),
          lastOrderId: cleanOrderId,
        },
        updatedAt: serverTimestamp(),
      });

      const txStatusClean = clampStr(params.transactionStatus || 'settlement', 64);
      const amountVal = Math.round(params.amount ?? PRO_MONTHLY_PRICE_IDR);
      if (orderSnap.exists()) {
        tx.update(orderRef, {
          status: 'ACTIVATED',
          transactionStatus: txStatusClean,
          newExpiresAt: Timestamp.fromDate(nextExpiresAt),
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(orderRef, {
          ownerUid: uid,
          companyId,
          orderId: cleanOrderId,
          amount: amountVal,
          status: 'ACTIVATED',
          transactionStatus: txStatusClean,
          newExpiresAt: Timestamp.fromDate(nextExpiresAt),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      return {
        activated: true,
        alreadyActivated: false,
        subscription: nextSub,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, companyPath);
  }
}

export async function fsRecordStockOpname(
  uid: string,
  companyId: string,
  items: InventoryItem[],
  batches: InventoryBatch[],
  payload: {
    itemId: string;
    opnameDate: string;
    physicalQty: number;
    opnameReason: StockOpnameReason;
    estimatedUnitCost?: number;
    referenceNo?: string;
    notes?: string;
  },
  actor?: AuditActor,
): Promise<{
  newBatch: InventoryBatch | null;
  updatedBatches: Array<{ id: string; qtyRemaining: number }>;
  newJournal: JournalEntry | null;
  newMovement: StockMovementRecord;
}> {
  const item = items.find((i) => i.id === payload.itemId);
  if (!item) throw new Error('SKU barang tidak ditemukan.');

  const plan = computeStockOpnamePlan({
    item,
    batches,
    physicalQty: payload.physicalQty,
    opnameReason: payload.opnameReason,
    estimatedUnitCost: payload.estimatedUnitCost,
  });
  if (plan.error) throw new Error(plan.error);
  if (plan.noChange || !plan.direction || !plan.movementReason) {
    throw new Error('Tidak ada selisih antara stok fisik dan stok sistem.');
  }

  const base = companyBasePath(uid, companyId);
  const opnameDate = safeDateStr(payload.opnameDate);
  const refNo = sanitizeJournalReferenceNo(
    payload.referenceNo?.trim() || `OPN-${opnameDate.replace(/-/g, '')}-${Date.now().toString().slice(-4)}`,
    'OPN',
  );
  const nowIso = new Date().toISOString();
  const journalId = makeId('jrn');
  const movId = makeId('mov');
  const ops: Array<(wb: WriteBatch) => void> = [];

  let newBatch: InventoryBatch | null = null;
  let updatedBatches: Array<{ id: string; qtyRemaining: number }> = [];

  if (plan.direction === 'IN') {
    const batchId = makeId('bch');
    const qtyRounded = round2(plan.varianceQty);
    const batchCode = clampStr(
      `OPN-${item.sku.replace(/[^A-Z0-9]/g, '').slice(-4)}-${Date.now().toString().slice(-4)}`,
      60,
    );
    newBatch = {
      id: batchId,
      companyId,
      itemId: item.id,
      batchCode,
      receivedDate: opnameDate,
      qtyReceived: qtyRounded,
      qtyRemaining: qtyRounded,
      unitCost: plan.unitCost,
      referenceNo: refNo,
    };
    ops.push((wb) =>
      wb.set(doc(db, `${base}/batches/${batchId}`), {
        ownerUid: uid,
        companyId,
        itemId: item.id,
        batchCode,
        receivedDate: opnameDate,
        qtyReceived: qtyRounded,
        qtyRemaining: qtyRounded,
        unitCost: plan.unitCost,
        referenceNo: refNo,
        createdAt: serverTimestamp(),
      }),
    );
  } else {
    updatedBatches = plan.updatedBatches.map((u) => ({ id: u.id, qtyRemaining: u.qtyRemaining }));
    for (const upd of updatedBatches) {
      ops.push((wb) =>
        wb.update(doc(db, `${base}/batches/${upd.id}`), { qtyRemaining: upd.qtyRemaining }),
      );
    }
  }

  const absQty = round2(Math.abs(plan.varianceQty));
  const reasonLabel = STOCK_OPNAME_REASON_LABELS[payload.opnameReason];
  const noteText = clampStr(payload.notes?.trim() || '', 300);
  const desc = clampStr(
    `Stok Opname (${reasonLabel}) — ${item.sku} ${item.name}: Sistem ${plan.systemQty} → Fisik ${plan.physicalQty} ${item.unit} (${plan.varianceQty > 0 ? '+' : ''}${plan.varianceQty})${noteText ? ` · ${noteText}` : ''}`,
    300,
  );
  const jrnLines: JournalLine[] = plan.journalLines.map((l, idx) => ({ id: `l-${idx}`, ...l }));
  const shouldPostJournal = jrnLines.length >= 2;
  const effectiveJournalId = shouldPostJournal ? journalId : '';
  let newJournal: JournalEntry | null = null;
  if (shouldPostJournal) {
    const journalDoc: Record<string, unknown> = {
      ownerUid: uid,
      companyId,
      entryDate: opnameDate,
      referenceType: 'OPNAME',
      referenceNo: refNo,
      description: desc,
      lines: jrnLines,
      createdAt: serverTimestamp(),
    };
    const auditMeta = applyAuditActorFields(journalDoc, actor);
    ops.push((wb) => wb.set(doc(db, `${base}/journals/${journalId}`), journalDoc));
    newJournal = {
      id: journalId,
      companyId,
      entryDate: opnameDate,
      referenceType: 'OPNAME',
      referenceNo: refNo,
      description: desc,
      lines: jrnLines,
      ...auditMeta,
      createdAt: nowIso,
    };
  }

  const movDoc: Record<string, unknown> = {
    ownerUid: uid,
    companyId,
    itemId: item.id,
    sku: clampStr(item.sku, 40),
    itemName: clampStr(item.name, 160),
    unit: clampStr(item.unit, 24),
    movementDate: opnameDate,
    direction: plan.direction,
    reason: plan.movementReason,
    referenceNo: refNo,
    qty: absQty,
    unitCost: plan.unitCost,
    totalValue: plan.totalValue,
    balanceAfter: plan.balanceAfter,
    notes: clampStr(`${reasonLabel}${noteText ? ` — ${noteText}` : ''}`, 300),
    journalEntryId: effectiveJournalId,
    createdAt: serverTimestamp(),
  };
  const movAudit = applyAuditActorFields(movDoc, actor);
  ops.push((wb) => wb.set(doc(db, `${base}/stockMovements/${movId}`), movDoc));

  const newMovement: StockMovementRecord = {
    id: movId,
    companyId,
    itemId: item.id,
    sku: clampStr(item.sku, 40),
    itemName: clampStr(item.name, 160),
    unit: clampStr(item.unit, 24),
    movementDate: opnameDate,
    direction: plan.direction,
    reason: plan.movementReason,
    referenceNo: refNo,
    qty: absQty,
    unitCost: plan.unitCost,
    totalValue: plan.totalValue,
    balanceAfter: plan.balanceAfter,
    notes: String(movDoc.notes),
    journalEntryId: effectiveJournalId,
    ...movAudit,
    createdAt: nowIso,
  };

  const opnameTargets = [
    ...(newBatch ? [`batches/${newBatch.id}`] : updatedBatches.map((u) => `batches/${u.id}`)),
    ...(shouldPostJournal ? [`journals/${journalId}`] : []),
    `stockMovements/${movId}`,
  ];
  await runVerifiedFirestoreWrite(
    () => commitSubcollectionChunks(ops),
    OperationType.WRITE,
    describeBatchTargets(base, opnameTargets),
  );
  return { newBatch, updatedBatches, newJournal, newMovement };
}

export async function fsRecordSalesReturn(
  uid: string,
  companyId: string,
  items: InventoryItem[],
  batches: InventoryBatch[],
  payload: {
    sourceJournal: JournalEntry;
    returnDate: string;
    paymentMethod: PaymentMethod;
    notes?: string;
    referenceNo?: string;
    lines: Array<{
      itemId: string;
      sku: string;
      itemName: string;
      unit: string;
      qty: number;
      unitPrice: number;
      unitCogs: number;
    }>;
  },
  actor?: AuditActor,
): Promise<{
  newBatches: InventoryBatch[];
  newMovements: StockMovementRecord[];
  newJournal: JournalEntry;
}> {
  const validLines = payload.lines.filter((l) => l.qty > 0);
  if (validLines.length === 0) throw new Error('Masukkan minimal 1 item dengan kuantitas retur > 0.');

  const base = companyBasePath(uid, companyId);
  const returnDate = safeDateStr(payload.returnDate);
  const refNo = sanitizeJournalReferenceNo(
    payload.referenceNo?.trim() || `RJL-${returnDate.replace(/-/g, '')}-${Date.now().toString().slice(-4)}`,
    'RJL',
  );
  const nowIso = new Date().toISOString();
  const journalId = makeId('jrn');
  const ops: Array<(wb: WriteBatch) => void> = [];
  const newBatches: InventoryBatch[] = [];
  const newMovements: StockMovementRecord[] = [];
  const stockByItem = new Map<string, number>();

  let totalReturnRev = 0;
  let totalReturnCogs = 0;
  const summaryParts: string[] = [];

  for (const line of validLines) {
    const item = items.find((i) => i.id === line.itemId || i.sku.toUpperCase() === line.sku.toUpperCase());
    if (!item) throw new Error(`SKU ${line.sku} tidak ditemukan di katalog.`);
    const qtyRounded = round2(line.qty);
    const revPart = round2(qtyRounded * line.unitPrice);
    const cogsUnit = line.unitCogs > 0 ? round2(line.unitCogs) : 0;
    const cogsPart = round2(qtyRounded * cogsUnit);
    totalReturnRev = round2(totalReturnRev + revPart);
    totalReturnCogs = round2(totalReturnCogs + cogsPart);
    summaryParts.push(`${item.sku} (${qtyRounded} ${item.unit})`);

    const currentStock =
      stockByItem.get(item.id) ??
      round2(batches.filter((b) => b.itemId === item.id).reduce((s, b) => s + b.qtyRemaining, 0));
    const balanceAfter = round2(currentStock + qtyRounded);
    stockByItem.set(item.id, balanceAfter);

    if (cogsUnit > 0) {
      const batchId = makeId('bch');
      const batchCode = clampStr(
        `RJL-${item.sku.replace(/[^A-Z0-9]/g, '').slice(-4)}-${Date.now().toString().slice(-4)}`,
        60,
      );
      const batchObj: InventoryBatch = {
        id: batchId,
        companyId,
        itemId: item.id,
        batchCode,
        receivedDate: returnDate,
        qtyReceived: qtyRounded,
        qtyRemaining: qtyRounded,
        unitCost: cogsUnit,
        referenceNo: refNo,
      };
      newBatches.push(batchObj);
      ops.push((wb) =>
        wb.set(doc(db, `${base}/batches/${batchId}`), {
          ownerUid: uid,
          companyId,
          itemId: item.id,
          batchCode,
          receivedDate: returnDate,
          qtyReceived: qtyRounded,
          qtyRemaining: qtyRounded,
          unitCost: cogsUnit,
          referenceNo: refNo,
          createdAt: serverTimestamp(),
        }),
      );
    }

    const movId = makeId('mov');
    const noteText = clampStr(
      `Retur faktur ${payload.sourceJournal.referenceNo}${payload.notes?.trim() ? ` — ${payload.notes.trim()}` : ''}`,
      300,
    );
    const movDoc: Record<string, unknown> = {
      ownerUid: uid,
      companyId,
      itemId: item.id,
      sku: clampStr(item.sku, 40),
      itemName: clampStr(item.name, 160),
      unit: clampStr(item.unit, 24),
      movementDate: returnDate,
      direction: 'IN',
      reason: 'RETURN_IN',
      referenceNo: refNo,
      qty: qtyRounded,
      unitCost: cogsUnit,
      totalValue: cogsPart,
      balanceAfter,
      notes: noteText,
      journalEntryId: journalId,
      sourceJournalId: payload.sourceJournal.id,
      createdAt: serverTimestamp(),
    };
    const movAudit = applyAuditActorFields(movDoc, actor);
    ops.push((wb) => wb.set(doc(db, `${base}/stockMovements/${movId}`), movDoc));
    newMovements.push({
      id: movId,
      companyId,
      itemId: item.id,
      sku: clampStr(item.sku, 40),
      itemName: clampStr(item.name, 160),
      unit: clampStr(item.unit, 24),
      movementDate: returnDate,
      direction: 'IN',
      reason: 'RETURN_IN',
      referenceNo: refNo,
      qty: qtyRounded,
      unitCost: cogsUnit,
      totalValue: cogsPart,
      balanceAfter,
      notes: noteText,
      journalEntryId: journalId,
      sourceJournalId: payload.sourceJournal.id,
      ...movAudit,
      createdAt: nowIso,
    });
  }

  const rawLines = buildSalesReturnJournalLines(
    totalReturnRev,
    totalReturnCogs,
    payload.paymentMethod,
  );
  const jrnLines: JournalLine[] = rawLines.map((l, idx) => ({ id: `l-${idx}`, ...l }));
  const desc = clampStr(
    `Retur penjualan atas faktur ${payload.sourceJournal.referenceNo} — ${summaryParts.join(', ')}${payload.notes?.trim() ? ` · ${payload.notes.trim()}` : ''}`,
    300,
  );
  const settlementTargetId =
    payload.paymentMethod === 'CREDIT' ? payload.sourceJournal.id : undefined;
  const counterpartyName = payload.sourceJournal.counterpartyName?.trim() || undefined;
  const journalDoc: Record<string, unknown> = {
    ownerUid: uid,
    companyId,
    entryDate: returnDate,
    referenceType: 'SALES_RETURN',
    referenceNo: refNo,
    description: desc,
    lines: jrnLines,
    createdAt: serverTimestamp(),
  };
  if (counterpartyName) journalDoc.counterpartyName = clampStr(counterpartyName, 120);
  if (settlementTargetId) journalDoc.settlementTargetId = clampStr(settlementTargetId, 128);
  const auditMeta = applyAuditActorFields(journalDoc, actor);
  ops.push((wb) => wb.set(doc(db, `${base}/journals/${journalId}`), journalDoc));

  const newJournal: JournalEntry = {
    id: journalId,
    companyId,
    entryDate: returnDate,
    referenceType: 'SALES_RETURN',
    referenceNo: refNo,
    description: desc,
    lines: jrnLines,
    counterpartyName,
    settlementTargetId,
    ...auditMeta,
    createdAt: nowIso,
  };

  const salesReturnTargets = [
    ...newBatches.map((b) => `batches/${b.id}`),
    ...newMovements.map((m) => `stockMovements/${m.id}`),
    `journals/${journalId}`,
  ];
  await runVerifiedFirestoreWrite(
    () => commitSubcollectionChunks(ops),
    OperationType.WRITE,
    describeBatchTargets(base, salesReturnTargets),
  );
  return { newBatches, newMovements, newJournal };
}

export async function fsRecordPurchaseReturn(
  uid: string,
  companyId: string,
  items: InventoryItem[],
  batches: InventoryBatch[],
  payload: {
    batch: InventoryBatch;
    sourcePurchaseJournal?: JournalEntry | null;
    returnDate: string;
    qty: number;
    paymentMethod: PaymentMethod;
    notes?: string;
    referenceNo?: string;
  },
  actor?: AuditActor,
): Promise<{
  updatedBatch: { id: string; qtyRemaining: number };
  newMovement: StockMovementRecord;
  newJournal: JournalEntry;
}> {
  const { batch } = payload;
  const qtyRounded = round2(payload.qty);
  if (qtyRounded <= 0) throw new Error('Kuantitas retur pembelian wajib lebih besar dari 0.');
  if (qtyRounded > batch.qtyRemaining + 0.0001) {
    throw new Error(`Qty retur (${qtyRounded}) melebihi sisa stok layer (${batch.qtyRemaining}).`);
  }
  const item = items.find((i) => i.id === batch.itemId);
  if (!item) throw new Error('SKU barang pada layer pembelian tidak ditemukan.');

  const base = companyBasePath(uid, companyId);
  const returnDate = safeDateStr(payload.returnDate);
  const refNo = sanitizeJournalReferenceNo(
    payload.referenceNo?.trim() || `RBL-${returnDate.replace(/-/g, '')}-${Date.now().toString().slice(-4)}`,
    'RBL',
  );
  const nowIso = new Date().toISOString();
  const journalId = makeId('jrn');
  const movId = makeId('mov');
  const nextQtyRemaining = Math.min(batch.qtyRemaining, Math.max(0, round2(batch.qtyRemaining - qtyRounded)));
  const totalCost = round2(qtyRounded * batch.unitCost);
  if (totalCost <= 0) {
    throw new Error('Nilai retur pembelian harus lebih besar dari 0 setelah pembulatan.');
  }
  const beforeTotalStock = round2(
    batches.filter((b) => b.itemId === item.id).reduce((s, b) => s + b.qtyRemaining, 0),
  );
  const balanceAfter = round2(Math.max(0, beforeTotalStock - qtyRounded));

  const ops: Array<(wb: WriteBatch) => void> = [];
  ops.push((wb) =>
    wb.update(doc(db, `${base}/batches/${batch.id}`), { qtyRemaining: nextQtyRemaining }),
  );

  const rawLines = buildPurchaseReturnJournalLines(totalCost, payload.paymentMethod);
  const jrnLines: JournalLine[] = rawLines.map((l, idx) => ({ id: `l-${idx}`, ...l }));
  const settlementTargetId =
    payload.paymentMethod === 'CREDIT' && payload.sourcePurchaseJournal
      ? payload.sourcePurchaseJournal.id
      : undefined;
  const counterpartyName = payload.sourcePurchaseJournal?.counterpartyName?.trim() || undefined;
  const desc = clampStr(
    `Retur pembelian batch ${batch.batchCode} (${batch.referenceNo}) — ${item.sku} ${qtyRounded} ${item.unit}${payload.notes?.trim() ? ` · ${payload.notes.trim()}` : ''}`,
    300,
  );
  const journalDoc: Record<string, unknown> = {
    ownerUid: uid,
    companyId,
    entryDate: returnDate,
    referenceType: 'PURCHASE_RETURN',
    referenceNo: refNo,
    description: desc,
    lines: jrnLines,
    createdAt: serverTimestamp(),
  };
  if (counterpartyName) journalDoc.counterpartyName = clampStr(counterpartyName, 120);
  if (settlementTargetId) journalDoc.settlementTargetId = clampStr(settlementTargetId, 128);
  const auditMeta = applyAuditActorFields(journalDoc, actor);
  ops.push((wb) => wb.set(doc(db, `${base}/journals/${journalId}`), journalDoc));

  const noteText = clampStr(
    `Retur pembelian ${batch.batchCode}${payload.notes?.trim() ? ` — ${payload.notes.trim()}` : ''}`,
    300,
  );
  const movDoc: Record<string, unknown> = {
    ownerUid: uid,
    companyId,
    itemId: item.id,
    sku: clampStr(item.sku, 40),
    itemName: clampStr(item.name, 160),
    unit: clampStr(item.unit, 24),
    movementDate: returnDate,
    direction: 'OUT',
    reason: 'RETURN_OUT',
    referenceNo: refNo,
    qty: qtyRounded,
    unitCost: round2(batch.unitCost),
    totalValue: totalCost,
    balanceAfter,
    notes: noteText,
    journalEntryId: journalId,
    sourceBatchId: batch.id,
    createdAt: serverTimestamp(),
  };
  if (payload.sourcePurchaseJournal) {
    movDoc.sourceJournalId = payload.sourcePurchaseJournal.id;
  }
  const movAudit = applyAuditActorFields(movDoc, actor);
  ops.push((wb) => wb.set(doc(db, `${base}/stockMovements/${movId}`), movDoc));

  const newJournal: JournalEntry = {
    id: journalId,
    companyId,
    entryDate: returnDate,
    referenceType: 'PURCHASE_RETURN',
    referenceNo: refNo,
    description: desc,
    lines: jrnLines,
    counterpartyName,
    settlementTargetId,
    ...auditMeta,
    createdAt: nowIso,
  };

  const newMovement: StockMovementRecord = {
    id: movId,
    companyId,
    itemId: item.id,
    sku: clampStr(item.sku, 40),
    itemName: clampStr(item.name, 160),
    unit: clampStr(item.unit, 24),
    movementDate: returnDate,
    direction: 'OUT',
    reason: 'RETURN_OUT',
    referenceNo: refNo,
    qty: qtyRounded,
    unitCost: round2(batch.unitCost),
    totalValue: totalCost,
    balanceAfter,
    notes: noteText,
    journalEntryId: journalId,
    sourceBatchId: batch.id,
    sourceJournalId: payload.sourcePurchaseJournal?.id ?? null,
    ...movAudit,
    createdAt: nowIso,
  };

  await runVerifiedFirestoreWrite(
    () => commitSubcollectionChunks(ops),
    OperationType.WRITE,
    describeBatchTargets(base, [
      `batches/${batch.id}`,
      `journals/${journalId}`,
      `stockMovements/${movId}`,
    ]),
  );
  return {
    updatedBatch: { id: batch.id, qtyRemaining: nextQtyRemaining },
    newMovement,
    newJournal,
  };
}

function mapLockedPeriodDoc(
  companyId: string,
  d: QueryDocumentSnapshot<DocumentData>,
): LockedPeriodRecord {
  const r = d.data();
  const scope: PeriodLockScope = r.scope === 'YEAR' ? 'YEAR' : 'MONTH';
  const year = Number(r.year ?? new Date().getFullYear());
  const month = scope === 'YEAR' ? 0 : Number(r.month ?? 1);
  return {
    id: d.id,
    companyId,
    scope,
    year,
    month,
    label: typeof r.label === 'string' && r.label.trim() ? r.label.trim() : formatLockedPeriodLabel(scope, year, month),
    reason: typeof r.reason === 'string' && r.reason.trim() ? r.reason.trim() : undefined,
    lockedByUid: String(r.lockedByUid ?? ''),
    lockedByName: typeof r.lockedByName === 'string' ? r.lockedByName : undefined,
    lockedByRole:
      r.lockedByRole === 'owner' || r.lockedByRole === 'akuntan' || r.lockedByRole === 'kasir'
        ? (r.lockedByRole as UserRole)
        : undefined,
    lockedAt: r.lockedAt?.toDate ? r.lockedAt.toDate().toISOString() : undefined,
  };
}

export async function fsLoadLockedPeriods(
  uid: string,
  companyId: string,
): Promise<LockedPeriodRecord[]> {
  const path = `${companyBasePath(uid, companyId)}/lockedPeriods`;
  try {
    const snap = await getDocs(
      query(collection(db, path), where('ownerUid', '==', uid), limit(200)),
    );
    return sortLockedPeriods(snap.docs.map((d) => mapLockedPeriodDoc(companyId, d)));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fsLockPeriod(
  uid: string,
  companyId: string,
  input: { scope: PeriodLockScope; year: number; month?: number; reason?: string },
  actor: AuditActor,
): Promise<LockedPeriodRecord> {
  const safeMonth = input.scope === 'YEAR' ? 0 : Number(input.month ?? 1);
  const validationError = validateLockedPeriodInput(input.scope, input.year, safeMonth);
  if (validationError) {
    throw new Error(validationError);
  }
  const periodId = buildLockedPeriodId(input.scope, input.year, safeMonth);
  const label = clampStr(formatLockedPeriodLabel(input.scope, input.year, safeMonth), 60);
  const reason = clampStr(input.reason, 240);
  const lockedByRole: 'owner' | 'akuntan' = actor.role === 'owner' ? 'owner' : 'akuntan';
  const path = `${companyBasePath(uid, companyId)}/lockedPeriods/${periodId}`;
  const docPayload: Record<string, unknown> = {
    ownerUid: uid,
    companyId,
    scope: input.scope,
    year: Math.trunc(input.year),
    month: Math.trunc(safeMonth),
    label,
    reason,
    lockedByUid: clampStr(actor.uid, 128),
    lockedByName: clampStr(actor.displayName || actor.email || '', 120),
    lockedByRole,
    lockedAt: serverTimestamp(),
  };
  await runVerifiedFirestoreWrite(
    () => setDoc(doc(db, path), docPayload),
    OperationType.WRITE,
    path,
  );
  return {
    id: periodId,
    companyId,
    scope: input.scope,
    year: Math.trunc(input.year),
    month: Math.trunc(safeMonth),
    label,
    reason: reason || undefined,
    lockedByUid: actor.uid,
    lockedByName: clampStr(actor.displayName || actor.email || '', 120) || undefined,
    lockedByRole,
    lockedAt: new Date().toISOString(),
  };
}

export async function fsUnlockPeriod(
  uid: string,
  companyId: string,
  periodId: string,
): Promise<void> {
  const path = `${companyBasePath(uid, companyId)}/lockedPeriods/${periodId}`;
  await runVerifiedFirestoreWrite(() => deleteDoc(doc(db, path)), OperationType.DELETE, path);
}

async function fetchAllDocsByOwner(path: string, uid: string, maxDocs = 5000): Promise<QueryDocumentSnapshot<DocumentData>[]> {
  const all: QueryDocumentSnapshot<DocumentData>[] = [];
  const pageSize = 500;
  let lastDoc: QueryDocumentSnapshot<DocumentData> | null = null;
  while (all.length < maxDocs) {
    const constraints: QueryConstraint[] = [
      where('ownerUid', '==', uid),
      orderBy(documentId(), 'asc'),
    ];
    if (lastDoc) constraints.push(startAfter(lastDoc));
    constraints.push(limit(pageSize));
    const snap = await getDocs(query(collection(db, path), ...constraints));
    if (snap.empty) break;
    all.push(...snap.docs);
    lastDoc = snap.docs[snap.docs.length - 1];
    if (snap.docs.length < pageSize) break;
  }
  return all;
}

export async function fsCreateFixedAsset(
  uid: string,
  companyId: string,
  input: FixedAssetCreateInput,
  accounts: readonly ChartOfAccount[],
  actor?: AuditActor,
): Promise<{
  fixedAsset: FixedAssetRecord;
  newJournal: JournalEntry | null;
}> {
  const errMsg = validateFixedAssetInput(input);
  if (errMsg) throw new Error(errMsg);

  const base = companyBasePath(uid, companyId);
  const assetId = makeId('ast');
  const acquisitionDate = safeDateStr(input.acquisitionDate);
  const acquisitionCost = roundRupiah(input.acquisitionCost);
  const residualValue = roundRupiah(input.residualValue ?? 0);
  const usefulLifeMonths = Math.trunc(Number(input.usefulLifeMonths));
  const refNo = clampStr(`AST-${acquisitionDate.replace(/-/g, '')}-${assetId.slice(-4).toUpperCase()}`, 60);
  const nowIso = new Date().toISOString();

  const rawJournalLines = buildFixedAssetAcquisitionJournalLines({
    assetName: input.assetName.trim(),
    acquisitionCost,
    purchaseSource: input.purchaseSource,
    postOpeningJournal: input.postOpeningJournal,
    accounts,
  });

  const wb = writeBatch(db);
  let newJournal: JournalEntry | null = null;
  let acquisitionJournalId: string | null = null;

  if (rawJournalLines.length >= 2) {
    assertBalancedJournal(rawJournalLines);
    const journalId = makeId('jrn');
    acquisitionJournalId = journalId;
    const jrnLines: JournalLine[] = rawJournalLines.map((l, idx) => ({
      id: `${journalId}-l${idx + 1}`,
      ...l,
    }));
    const description = clampStr(
      `Perolehan aset tetap: ${input.assetName.trim()}`,
      300,
    );
    const jrnDoc: Record<string, unknown> = {
      ownerUid: uid,
      companyId,
      entryDate: acquisitionDate,
      referenceType: 'FIXED_ASSET',
      referenceNo: refNo,
      description,
      lines: jrnLines,
      createdAt: serverTimestamp(),
    };
    if (input.purchaseSource === 'PAYABLE') {
      jrnDoc.counterpartyName = clampStr(input.counterpartyName?.trim() || 'Vendor Aset Tetap', 120);
      if (input.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)) {
        jrnDoc.dueDate = input.dueDate;
      }
    }
    const auditMeta = applyAuditActorFields(jrnDoc, actor);
    wb.set(doc(db, `${base}/journals/${journalId}`), jrnDoc);

    newJournal = {
      id: journalId,
      companyId,
      entryDate: acquisitionDate,
      referenceType: 'FIXED_ASSET',
      referenceNo: refNo,
      description,
      lines: jrnLines,
      counterpartyName:
        input.purchaseSource === 'PAYABLE'
          ? clampStr(input.counterpartyName?.trim() || 'Vendor Aset Tetap', 120)
          : undefined,
      dueDate:
        input.purchaseSource === 'PAYABLE' && input.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)
          ? input.dueDate
          : undefined,
      ...auditMeta,
      createdAt: nowIso,
    };
  }

  const assetDoc: Record<string, unknown> = {
    ownerUid: uid,
    companyId,
    assetName: clampStr(input.assetName, 160),
    category: input.category,
    acquisitionDate,
    acquisitionCost,
    residualValue,
    usefulLifeMonths,
    depreciationMethod: 'STRAIGHT_LINE',
    purchaseSource: input.purchaseSource,
    accumulatedDepreciation: 0,
    lastDepreciatedPeriod: null,
    depreciatedPeriods: [],
    acquisitionJournalId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (input.purchaseSource === 'PAYABLE') {
    assetDoc.counterpartyName = clampStr(input.counterpartyName?.trim() || 'Vendor Aset Tetap', 120);
    if (input.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)) {
      assetDoc.dueDate = input.dueDate;
    }
  }
  if (input.notes?.trim()) {
    assetDoc.notes = clampStr(input.notes, 300);
  }
  if (acquisitionJournalId) {
    assetDoc.acquisitionReferenceNo = refNo;
  }
  const assetAudit = applyAuditActorFields(assetDoc, actor);
  wb.set(doc(db, `${base}/fixedAssets/${assetId}`), assetDoc);

  const fixedAsset: FixedAssetRecord = {
    id: assetId,
    companyId,
    assetName: clampStr(input.assetName, 160),
    category: input.category,
    acquisitionDate,
    acquisitionCost,
    residualValue,
    usefulLifeMonths,
    depreciationMethod: 'STRAIGHT_LINE',
    purchaseSource: input.purchaseSource,
    counterpartyName:
      input.purchaseSource === 'PAYABLE'
        ? clampStr(input.counterpartyName?.trim() || 'Vendor Aset Tetap', 120)
        : undefined,
    dueDate:
      input.purchaseSource === 'PAYABLE' && input.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)
        ? input.dueDate
        : undefined,
    notes: input.notes?.trim() ? clampStr(input.notes, 300) : undefined,
    accumulatedDepreciation: 0,
    lastDepreciatedPeriod: null,
    depreciatedPeriods: [],
    acquisitionJournalId,
    acquisitionReferenceNo: acquisitionJournalId ? refNo : undefined,
    ...assetAudit,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const assetTargets = [
    ...(acquisitionJournalId ? [`journals/${acquisitionJournalId}`] : []),
    `fixedAssets/${assetId}`,
  ];
  await runVerifiedFirestoreWrite(
    () => wb.commit(),
    OperationType.WRITE,
    describeBatchTargets(base, assetTargets),
  );
  return { fixedAsset, newJournal };
}

export async function fsRunMonthlyDepreciation(
  uid: string,
  companyId: string,
  params: {
    periodKey: string;
    assets: readonly FixedAssetRecord[];
    journals: readonly JournalEntry[];
    accounts: readonly ChartOfAccount[];
  },
  actor?: AuditActor,
): Promise<{
  updatedAssets: Array<{
    id: string;
    accumulatedDepreciation: number;
    lastDepreciatedPeriod: string;
    depreciatedPeriods: string[];
  }>;
  newJournal: JournalEntry;
  totalDepreciation: number;
}> {
  const { periodKey, assets, journals, accounts } = params;
  const base = companyBasePath(uid, companyId);
  const journalDocId = `dep-${periodKey.replace('-', '')}`;

  // Server-side duplicate check for idempotency even across multi-user sessions
  const [existingDepSnap, existingByRefSnap] = await Promise.all([
    getDoc(doc(db, `${base}/journals/${journalDocId}`)),
    getDocs(
      query(
        collection(db, `${base}/journals`),
        where('ownerUid', '==', uid),
        where('referenceType', '==', 'DEPRECIATION'),
        where('referenceNo', '==', `DEP-${periodKey.replace('-', '')}`),
        limit(1),
      ),
    ),
  ]);

  if (existingDepSnap.exists() || !existingByRefSnap.empty) {
    throw new Error(
      `Penyusutan periode ${formatMonthPeriodLabelId(periodKey)} sudah pernah dijalankan.`,
    );
  }

  const plan = computeMonthlyDepreciationPlan({
    assets,
    journals,
    periodKey,
    accounts,
  });

  if (plan.alreadyPosted) {
    throw new Error(
      plan.duplicateReason ||
        `Penyusutan periode ${formatMonthPeriodLabelId(periodKey)} sudah pernah dijalankan.`,
    );
  }
  if (plan.eligibleItems.length === 0 || plan.totalDepreciation <= 0 || plan.journalLines.length < 2) {
    throw new Error(
      `Tidak ada aset tetap yang memenuhi syarat penyusutan pada periode ${formatMonthPeriodLabelId(periodKey)}.`,
    );
  }

  assertBalancedJournal(plan.journalLines);
  const nowIso = new Date().toISOString();
  const jrnLines: JournalLine[] = plan.journalLines.map((l, idx) => ({
    id: `${journalDocId}-l${idx + 1}`,
    ...l,
  }));
  const description = clampStr(
    `Penyusutan aset tetap bulanan (${formatMonthPeriodLabelId(periodKey)}) — ${plan.eligibleItems.length} aset`,
    300,
  );

  const jrnDoc: Record<string, unknown> = {
    ownerUid: uid,
    companyId,
    entryDate: plan.postingDate,
    referenceType: 'DEPRECIATION',
    referenceNo: plan.referenceNo,
    description,
    lines: jrnLines,
    createdAt: serverTimestamp(),
  };
  const auditMeta = applyAuditActorFields(jrnDoc, actor);

  const ops: Array<(wb: WriteBatch) => void> = [];
  for (const item of plan.eligibleItems) {
    ops.push((wb) =>
      wb.update(doc(db, `${base}/fixedAssets/${item.assetId}`), {
        accumulatedDepreciation: item.newAccumulated,
        lastDepreciatedPeriod: periodKey,
        depreciatedPeriods: item.nextDepreciatedPeriods,
        updatedAt: serverTimestamp(),
      }),
    );
  }
  ops.push((wb) => wb.set(doc(db, `${base}/journals/${journalDocId}`), jrnDoc));

  const depTargets = [
    ...plan.eligibleItems.map((item) => `fixedAssets/${item.assetId}`),
    `journals/${journalDocId}`,
  ];
  await runVerifiedFirestoreWrite(
    () => commitSubcollectionChunks(ops),
    OperationType.WRITE,
    describeBatchTargets(base, depTargets),
  );
  const newJournal: JournalEntry = {
    id: journalDocId,
    companyId,
    entryDate: plan.postingDate,
    referenceType: 'DEPRECIATION',
    referenceNo: plan.referenceNo,
    description,
    lines: jrnLines,
    ...auditMeta,
    createdAt: nowIso,
  };
  return {
    updatedAssets: plan.eligibleItems.map((item) => ({
      id: item.assetId,
      accumulatedDepreciation: item.newAccumulated,
      lastDepreciatedPeriod: periodKey,
      depreciatedPeriods: item.nextDepreciatedPeriods,
    })),
    newJournal,
    totalDepreciation: plan.totalDepreciation,
  };
}

export async function fsFetchFullTenantBackupData(
  uid: string,
  companyId: string,
): Promise<{
  company: CompanyProfile;
  accounts: ChartOfAccount[];
  owners: CompanyOwner[];
  items: InventoryItem[];
  batches: InventoryBatch[];
  stockMovements: StockMovementRecord[];
  fixedAssets: FixedAssetRecord[];
  journals: JournalEntry[];
  closings: ClosingHistoryRecord[];
  lockedPeriods: LockedPeriodRecord[];
}> {
  const base = companyBasePath(uid, companyId);
  try {
    const [coSnap, accDocs, ownerDocs, itemDocs, batchDocs, movDocs, assetDocs, jrnDocs, closingDocs, lockDocs] =
      await Promise.all([
        getDoc(doc(db, base)),
        fetchAllDocsByOwner(`${base}/accounts`, uid, 500),
        fetchAllDocsByOwner(`${base}/owners`, uid, 200),
        fetchAllDocsByOwner(`${base}/items`, uid, 2000),
        fetchAllDocsByOwner(`${base}/batches`, uid, 5000),
        fetchAllDocsByOwner(`${base}/stockMovements`, uid, 5000),
        fetchAllDocsByOwner(`${base}/fixedAssets`, uid, 1000),
        fetchAllDocsByOwner(`${base}/journals`, uid, 5000),
        fetchAllDocsByOwner(`${base}/closings`, uid, 500),
        fetchAllDocsByOwner(`${base}/lockedPeriods`, uid, 200),
      ]);

    if (!coSnap.exists()) {
      throw new Error('Entitas perusahaan tidak ditemukan.');
    }

    return {
      company: mapCompanyDoc(coSnap.id, coSnap.data()),
      accounts: accDocs.map((d) => mapAccountDoc(companyId, d)).sort((a, b) => a.code.localeCompare(b.code)),
      owners: ownerDocs.map((d) => mapOwnerDoc(companyId, d)),
      items: itemDocs.map((d) => mapItemDoc(companyId, d)).sort((a, b) => a.sku.localeCompare(b.sku)),
      batches: batchDocs.map((d) => mapBatchDoc(companyId, d)).sort((a, b) => a.receivedDate.localeCompare(b.receivedDate)),
      stockMovements: movDocs.map((d) => mapStockMovementDoc(companyId, d)).sort((a, b) => b.movementDate.localeCompare(a.movementDate)),
      fixedAssets: assetDocs.map((d) => mapFixedAssetDoc(companyId, d)).sort((a, b) => b.acquisitionDate.localeCompare(a.acquisitionDate)),
      journals: jrnDocs.map((d) => mapJournalDoc(companyId, d)).sort((a, b) => b.entryDate.localeCompare(a.entryDate)),
      closings: closingDocs.map((d) => mapClosingDoc(companyId, d)).sort((a, b) => b.fiscalYear - a.fiscalYear),
      lockedPeriods: sortLockedPeriods(lockDocs.map((d) => mapLockedPeriodDoc(companyId, d))),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, base);
  }
}

export async function fsLoadAiUsageToday(
  uid: string,
  companyId: string,
  dateKey: string,
): Promise<number> {
  const path = `${companyBasePath(uid, companyId)}/aiUsage/${dateKey}`;
  try {
    const snap = await getDoc(doc(db, path));
    if (!snap.exists()) return 0;
    const rawCount = snap.data().count;
    return typeof rawCount === 'number' && Number.isFinite(rawCount)
      ? Math.max(0, Math.floor(rawCount))
      : 0;
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      return 0;
    }
    console.warn('Gagal membaca kuota analisis AI hari ini:', error);
    return 0;
  }
}

export async function fsIncrementAiUsageToday(
  uid: string,
  companyId: string,
  dateKey: string,
): Promise<number> {
  const path = `${companyBasePath(uid, companyId)}/aiUsage/${dateKey}`;
  const ref = doc(db, path);
  try {
    const nextCount = await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) {
        tx.set(ref, {
          ownerUid: uid,
          companyId,
          dateKey,
          count: 1,
          updatedAt: serverTimestamp(),
        });
        return 1;
      }
      const prev =
        typeof snap.data().count === 'number' && Number.isFinite(snap.data().count)
          ? Math.max(0, Math.floor(snap.data().count))
          : 0;
      const updated = prev + 1;
      tx.update(ref, {
        count: updated,
        updatedAt: serverTimestamp(),
      });
      return updated;
    });
    return nextCount;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

