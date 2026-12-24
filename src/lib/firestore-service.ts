import {
  Timestamp,
  type DocumentData,
  type QueryDocumentSnapshot,
  type WriteBatch,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db } from './firebase';
import { OperationType, handleFirestoreError } from './firestore-errors';
import { buildTrialExpiryDate } from '../shared/subscription';
import {
  assertBalancedJournal,
  buildClosingDividendPayoutJournalLines,
  buildClosingTaxSettlementJournalLines,
  buildCoaTemplate,
  buildPurchaseJournalLines,
  buildSaleJournalLines,
  buildStockInJournalLines,
  buildStockOutJournalLines,
  computeFifoConsumption,
  computeVEquityDistribution,
  getSettlementAccount,
  normalizeClosingRecord,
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
  InventoryBatch,
  InventoryItem,
  JournalEntry,
  JournalLine,
  OwnerTaxType,
  PaymentMethod,
  StockMovementDirection,
  StockMovementReason,
  StockMovementRecord,
  SubscriptionStatus,
  TaxRegime,
} from '../shared/erp-types';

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

// Firestore rules limit total exists()/get()/existsAfter()/getAfter() calls to 20 per writeBatch.
// companyOwnedAndActive performs only 1 getAfter() lookup per child document, so 15 ops/batch stays safely under 20.
const MAX_SUBCOLLECTION_OPS_PER_BATCH = 15;

export const JOURNALS_PAGE_SIZE = 150;
export const MOVEMENTS_PAGE_SIZE = 100;
export type FirestoreCursor = QueryDocumentSnapshot<DocumentData> | null;

async function commitSubcollectionChunks(
  ops: Array<(wb: WriteBatch) => void>,
  initialBatch?: WriteBatch,
): Promise<void> {
  if (initialBatch) {
    const firstSlice = ops.slice(0, MAX_SUBCOLLECTION_OPS_PER_BATCH);
    for (const op of firstSlice) op(initialBatch);
    await initialBatch.commit();
    for (let i = MAX_SUBCOLLECTION_OPS_PER_BATCH; i < ops.length; i += MAX_SUBCOLLECTION_OPS_PER_BATCH) {
      const wb = writeBatch(db);
      for (const op of ops.slice(i, i + MAX_SUBCOLLECTION_OPS_PER_BATCH)) op(wb);
      await wb.commit();
    }
    return;
  }

  for (let i = 0; i < ops.length; i += MAX_SUBCOLLECTION_OPS_PER_BATCH) {
    const wb = writeBatch(db);
    for (const op of ops.slice(i, i + MAX_SUBCOLLECTION_OPS_PER_BATCH)) op(wb);
    await wb.commit();
  }
}

export async function ensureUserProfileDoc(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, path);
  try {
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
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fsListCompanies(uid: string): Promise<CompanyProfile[]> {
  const path = `users/${uid}/companies`;
  try {
    const q = query(collection(db, path), where('ownerUid', '==', uid), limit(25));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: String(data.name ?? ''),
        entityType: data.entityType as EntityType,
        accountingStandard: data.accountingStandard as AccountingStandard,
        inventoryMethod: 'FIFO',
        taxRegime: data.taxRegime as TaxRegime,
        npwp: String(data.npwp ?? ''),
        nitku: String(data.nitku ?? ''),
        address: String(data.address ?? ''),
        fiscalYearStartMonth: Number(data.fiscalYearStartMonth ?? 1),
        subscription: parseCompanySubscription(data.subscription),
        createdAt: data.createdAt?.toDate ? data.createdAt.toDate().toISOString() : undefined,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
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
    createdAt: r.createdAt?.toDate ? r.createdAt.toDate().toISOString() : undefined,
  };
}

function mapJournalDoc(
  companyId: string,
  d: QueryDocumentSnapshot<DocumentData>,
): JournalEntry {
  const r = d.data();
  return {
    id: d.id,
    companyId,
    entryDate: String(r.entryDate ?? ''),
    referenceType: r.referenceType as JournalEntry['referenceType'],
    referenceNo: String(r.referenceNo ?? ''),
    description: String(r.description ?? ''),
    lines: Array.isArray(r.lines) ? (r.lines as JournalLine[]) : [],
    createdAt: r.createdAt?.toDate ? r.createdAt.toDate().toISOString() : undefined,
  };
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

    const [coSnap, accSnap, ownSnap, itemSnap, batchSnap, movSnap, jrnSnap, clsSnap] =
      await Promise.all([
        companyPromise,
        getDocs(
          query(
            collection(db, `${base}/accounts`),
            where('ownerUid', '==', uid),
            orderBy('code', 'asc'),
            limit(100),
          ),
        ),
        getDocs(query(collection(db, `${base}/owners`), where('ownerUid', '==', uid), limit(30))),
        getDocs(
          query(
            collection(db, `${base}/items`),
            where('ownerUid', '==', uid),
            orderBy('sku', 'asc'),
            limit(200),
          ),
        ),
        getDocs(
          query(
            collection(db, `${base}/batches`),
            where('ownerUid', '==', uid),
            where('qtyRemaining', '>', 0),
            orderBy('qtyRemaining', 'asc'),
            orderBy('receivedDate', 'asc'),
            limit(250),
          ),
        ),
        getDocs(
          query(
            collection(db, `${base}/stockMovements`),
            where('ownerUid', '==', uid),
            orderBy('movementDate', 'desc'),
            limit(MOVEMENTS_PAGE_SIZE),
          ),
        ),
        getDocs(
          query(
            collection(db, `${base}/journals`),
            where('ownerUid', '==', uid),
            orderBy('entryDate', 'desc'),
            limit(JOURNALS_PAGE_SIZE),
          ),
        ),
        getDocs(
          query(
            collection(db, `${base}/closings`),
            where('ownerUid', '==', uid),
            orderBy('fiscalYear', 'desc'),
            limit(50),
          ),
        ),
      ]);

    let company: CompanyProfile;
    if (options?.existingCompany) {
      company = options.existingCompany;
    } else {
      if (!coSnap || !coSnap.exists()) {
        throw new Error('Entitas perusahaan tidak ditemukan.');
      }
      const cd = coSnap.data();
      company = {
        id: coSnap.id,
        name: String(cd.name ?? ''),
        entityType: cd.entityType as EntityType,
        accountingStandard: cd.accountingStandard as AccountingStandard,
        inventoryMethod: 'FIFO',
        taxRegime: cd.taxRegime as TaxRegime,
        npwp: String(cd.npwp ?? ''),
        nitku: String(cd.nitku ?? ''),
        address: String(cd.address ?? ''),
        fiscalYearStartMonth: Number(cd.fiscalYearStartMonth ?? 1),
        subscription: parseCompanySubscription(cd.subscription),
        createdAt: cd.createdAt?.toDate ? cd.createdAt.toDate().toISOString() : undefined,
      };
    }

    const accounts: ChartOfAccount[] = accSnap.docs
      .map((d) => {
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
      })
      .sort((a, b) => a.code.localeCompare(b.code));

    const owners: CompanyOwner[] = ownSnap.docs.map((d) => {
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
    });

    const items: InventoryItem[] = itemSnap.docs
      .map((d) => {
        const r = d.data();
        return {
          id: d.id,
          companyId,
          sku: String(r.sku ?? ''),
          name: String(r.name ?? ''),
          unit: String(r.unit ?? 'Pcs'),
          defaultSellingPrice: Number(r.defaultSellingPrice ?? 0),
          reorderPoint: Number(r.reorderPoint ?? 0),
        };
      })
      .sort((a, b) => a.sku.localeCompare(b.sku));

    const batches: InventoryBatch[] = batchSnap.docs
      .map((d) => {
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
      })
      .sort((a, b) => {
        const cmp = a.receivedDate.localeCompare(b.receivedDate);
        return cmp !== 0 ? cmp : a.batchCode.localeCompare(b.batchCode);
      });

    const stockMovements: StockMovementRecord[] = movSnap.docs
      .map((d) => mapStockMovementDoc(companyId, d))
      .sort((a, b) => {
        const dCmp = b.movementDate.localeCompare(a.movementDate);
        return dCmp !== 0 ? dCmp : (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
      });

    const journals: JournalEntry[] = jrnSnap.docs
      .map((d) => mapJournalDoc(companyId, d))
      .sort((a, b) => {
        const dCmp = b.entryDate.localeCompare(a.entryDate);
        return dCmp !== 0 ? dCmp : (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
      });

    const closingHistory: ClosingHistoryRecord[] = clsSnap.docs
      .map((d) => {
        const r = d.data();
        const baseRecord: ClosingHistoryRecord = {
          id: d.id,
          companyId,
          fiscalYear: Number(r.fiscalYear ?? 2026),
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
      })
      .sort((a, b) => {
        const yr = b.fiscalYear - a.fiscalYear;
        if (yr !== 0) return yr;
        return (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
      });

    const journalsCursor: FirestoreCursor =
      jrnSnap.docs.length > 0 ? jrnSnap.docs[jrnSnap.docs.length - 1] : null;
    const stockMovementsCursor: FirestoreCursor =
      movSnap.docs.length > 0 ? movSnap.docs[movSnap.docs.length - 1] : null;

    return {
      company,
      accounts,
      owners,
      items,
      batches,
      stockMovements,
      journals,
      closingHistory,
      journalsCursor,
      hasMoreJournals: jrnSnap.docs.length === JOURNALS_PAGE_SIZE,
      stockMovementsCursor,
      hasMoreStockMovements: movSnap.docs.length === MOVEMENTS_PAGE_SIZE,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, base);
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
    const snap = await getDocs(
      query(
        collection(db, path),
        where('ownerUid', '==', uid),
        orderBy('entryDate', 'desc'),
        startAfter(cursor),
        limit(pageSize),
      ),
    );
    return {
      items: snap.docs.map((d) => mapJournalDoc(companyId, d)),
      nextCursor: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
      hasMore: snap.docs.length === pageSize,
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
  const path = `${companyBasePath(uid, companyId)}/stockMovements`;
  try {
    const snap = await getDocs(
      query(
        collection(db, path),
        where('ownerUid', '==', uid),
        orderBy('movementDate', 'desc'),
        startAfter(cursor),
        limit(pageSize),
      ),
    );
    return {
      items: snap.docs.map((d) => mapStockMovementDoc(companyId, d)),
      nextCursor: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
      hasMore: snap.docs.length === pageSize,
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
    openingCash: number;
    openingBank: number;
    seedSampleItems: boolean;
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

  if (payload.seedSampleItems) {
    const samples = [
      { sku: 'SKU-001', name: 'Produk Unggulan Utama', unit: 'Pcs', price: 140000, min: 20 },
      { sku: 'SKU-002', name: 'Paket Bundling Grosir', unit: 'Box', price: 320000, min: 10 },
    ];
    for (const s of samples) {
      const itemId = makeId('itm');
      subOps.push((wb) =>
        wb.set(doc(db, `${base}/items/${itemId}`), {
          ownerUid: uid,
          companyId,
          sku: s.sku,
          name: s.name,
          unit: s.unit,
          defaultSellingPrice: s.price,
          reorderPoint: s.min,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
    }
  }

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

  try {
    await commitSubcollectionChunks(subOps, initialBatch);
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
      fiscalYearStartMonth: 1,
      subscription: {
        plan: 'PRO',
        status: 'TRIAL',
        expiresAt: trialExpiresAt.toISOString(),
        lastOrderId: '',
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, base);
  }
}

export async function fsUpdateCompany(
  uid: string,
  companyId: string,
  patch: Partial<Pick<CompanyProfile, 'name' | 'entityType' | 'accountingStandard' | 'taxRegime' | 'npwp' | 'nitku' | 'address'>>,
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

  try {
    await updateDoc(doc(db, path), updateData);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fsReplaceOwners(
  uid: string,
  companyId: string,
  existingOwners: CompanyOwner[],
  newOwners: Omit<CompanyOwner, 'id' | 'companyId'>[],
): Promise<CompanyOwner[]> {
  const totalPct = round2(newOwners.reduce((s, o) => s + o.profitSharePercentage, 0));
  if (newOwners.length === 0 || Math.abs(totalPct - 100) > 0.05) {
    throw new Error(`Total persentase bagi hasil wajib 100% (saat ini ${totalPct}%).`);
  }
  const base = `${companyBasePath(uid, companyId)}/owners`;
  const ops: Array<(wb: WriteBatch) => void> = [];
  for (const old of existingOwners) {
    ops.push((wb) => wb.delete(doc(db, `${base}/${old.id}`)));
  }
  const createdOwners: CompanyOwner[] = [];
  for (const o of newOwners) {
    const ownId = makeId('own');
    const cleanOwner: CompanyOwner = {
      id: ownId,
      companyId,
      ownerName: clampStr(o.ownerName, 120),
      ownerTaxType: o.ownerTaxType,
      npwpOrNik: clampStr(o.npwpOrNik, 40),
      role: clampStr(o.role || 'Pemilik', 80),
      profitSharePercentage: round2(o.profitSharePercentage),
      capitalContribution: round2(Math.max(0, o.capitalContribution)),
    };
    createdOwners.push(cleanOwner);
    ops.push((wb) =>
      wb.set(doc(db, `${base}/${ownId}`), {
        ownerUid: uid,
        companyId,
        ownerName: cleanOwner.ownerName,
        ownerTaxType: cleanOwner.ownerTaxType,
        npwpOrNik: cleanOwner.npwpOrNik,
        role: cleanOwner.role,
        profitSharePercentage: cleanOwner.profitSharePercentage,
        capitalContribution: cleanOwner.capitalContribution,
        createdAt: serverTimestamp(),
      }),
    );
  }
  try {
    await commitSubcollectionChunks(ops);
    return createdOwners;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, base);
  }
}

export async function fsAddInventoryItem(
  uid: string,
  companyId: string,
  existingItems: InventoryItem[],
  payload: { sku: string; name: string; unit: string; defaultSellingPrice: number; reorderPoint: number },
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
  };
  try {
    await setDoc(doc(db, path), {
      ownerUid: uid,
      companyId,
      sku: createdItem.sku,
      name: createdItem.name,
      unit: createdItem.unit,
      defaultSellingPrice: createdItem.defaultSellingPrice,
      reorderPoint: createdItem.reorderPoint,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return createdItem;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fsUpdateInventoryItem(
  uid: string,
  companyId: string,
  itemId: string,
  patch: Partial<Pick<InventoryItem, 'name' | 'unit' | 'defaultSellingPrice' | 'reorderPoint'>>,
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
  try {
    await updateDoc(doc(db, path), updateData);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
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
  },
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
  const refNo = clampStr(payload.referenceNo, 60);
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
  const jrnDesc = clampStr(
    payload.description || `Pembelian stok ${item.name} (${payload.qty} ${item.unit})`,
    300,
  );
  const movNotes = clampStr(payload.description || `Pembelian stok ${item.name}`, 300);
  const qtyRounded = round2(payload.qty);
  const unitCostRounded = round2(payload.unitCost);
  const nowIso = new Date().toISOString();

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
  wb.set(doc(db, `${base}/journals/${journalId}`), {
    ownerUid: uid,
    companyId,
    entryDate,
    referenceType: 'PURCHASE',
    referenceNo: refNo,
    description: jrnDesc,
    lines: jrnLines,
    createdAt: serverTimestamp(),
  });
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

  try {
    await wb.commit();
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
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, base);
  }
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
    items: Array<{ sku: string; qty: number; unitPrice: number }>;
  },
): Promise<{
  totalCogs: number;
  updatedBatches: Array<{ id: string; qtyRemaining: number }>;
  newMovements: StockMovementRecord[];
  newJournal: JournalEntry;
}> {
  if (payload.items.length === 0) throw new Error('Daftar barang penjualan tidak boleh kosong.');
  const base = companyBasePath(uid, companyId);
  const entryDate = safeDateStr(payload.entryDate);
  const invoiceNo = clampStr(payload.invoiceNo, 60);
  const workingBatches = batches.map((b) => ({ ...b }));
  const journalId = makeId('jrn');
  const wb = writeBatch(db);
  const nowIso = new Date().toISOString();

  let totalRev = 0;
  let totalCogs = 0;
  const names: string[] = [];
  const batchUpdates = new Map<string, number>();
  const newMovements: StockMovementRecord[] = [];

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
      wb.update(doc(db, `${base}/batches/${upd.id}`), { qtyRemaining: upd.qtyRemaining });
    }
    totalRev += round2(reqItem.qty * reqItem.unitPrice);
    totalCogs += fifo.totalCogs;
    names.push(`${item.name} (${reqItem.qty} ${item.unit})`);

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
      qty: round2(reqItem.qty),
      unitCost: reqItem.qty > 0 ? round2(fifo.totalCogs / reqItem.qty) : 0,
      totalValue: round2(fifo.totalCogs),
      balanceAfter: round2(Math.max(0, beforeQty - reqItem.qty)),
      notes: clampStr(payload.description || 'Penjualan stok (POS / Faktur)', 300),
      journalEntryId: journalId,
      createdAt: nowIso,
    };
    newMovements.push(movRecord);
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
    });
  }

  const rawLines = buildSaleJournalLines(totalRev, totalCogs, payload.paymentMethod);
  const jrnLines: JournalLine[] = rawLines.map((l, idx) => ({ id: `l-${idx}`, ...l }));
  const jrnDesc = clampStr(payload.description || `Penjualan stok ${names.join(', ')}`, 300);
  wb.set(doc(db, `${base}/journals/${journalId}`), {
    ownerUid: uid,
    companyId,
    entryDate,
    referenceType: 'SALE',
    referenceNo: invoiceNo,
    description: jrnDesc,
    lines: jrnLines,
    createdAt: serverTimestamp(),
  });

  try {
    await wb.commit();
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
        createdAt: nowIso,
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, base);
  }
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
  },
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
  const refNo = clampStr(payload.referenceNo, 60);
  const beforeQty = round2(
    batches.filter((b) => b.itemId === item.id).reduce((s, b) => s + b.qtyRemaining, 0),
  );
  const wb = writeBatch(db);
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
    totalValue = round2(payload.qty * unitCost);
    const batchId = makeId('bch');
    const batchCode = clampStr(`BCH-${item.sku.replace(/[^A-Z0-9]/g, '').slice(-4)}-${Date.now().toString().slice(-4)}`, 60);
    const qtyRounded = round2(payload.qty);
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
    });
    balanceAfter = round2(beforeQty + payload.qty);

    if (shouldPost) {
      journalEntryId = makeId('jrn');
      const lines = buildStockInJournalLines(totalValue, payload.reason, payload.paymentMethod ?? 'BANK');
      const jrnLines: JournalLine[] = lines.map((l, idx) => ({ id: `l-${idx}`, ...l }));
      const refType = payload.reason === 'PURCHASE' ? 'PURCHASE' : 'MANUAL';
      const desc = clampStr(
        payload.notes || `Barang masuk (${payload.reason}) — ${item.name} (${payload.qty} ${item.unit})`,
        300,
      );
      newJournal = {
        id: journalEntryId,
        companyId,
        entryDate: movementDate,
        referenceType: refType,
        referenceNo: refNo,
        description: desc,
        lines: jrnLines,
        createdAt: nowIso,
      };
      wb.set(doc(db, `${base}/journals/${journalEntryId}`), {
        ownerUid: uid,
        companyId,
        entryDate: movementDate,
        referenceType: refType,
        referenceNo: refNo,
        description: desc,
        lines: jrnLines,
        createdAt: serverTimestamp(),
      });
    }
  } else {
    const itemBatches = batches.filter((b) => b.itemId === item.id);
    const fifo = computeFifoConsumption(itemBatches, payload.qty);
    updatedBatches = fifo.updatedBatches.map((u) => ({ id: u.id, qtyRemaining: u.qtyRemaining }));
    for (const upd of fifo.updatedBatches) {
      wb.update(doc(db, `${base}/batches/${upd.id}`), { qtyRemaining: upd.qtyRemaining });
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
      newJournal = {
        id: journalEntryId,
        companyId,
        entryDate: movementDate,
        referenceType: 'MANUAL',
        referenceNo: refNo,
        description: desc,
        lines: jrnLines,
        createdAt: nowIso,
      };
      wb.set(doc(db, `${base}/journals/${journalEntryId}`), {
        ownerUid: uid,
        companyId,
        entryDate: movementDate,
        referenceType: 'MANUAL',
        referenceNo: refNo,
        description: desc,
        lines: jrnLines,
        createdAt: serverTimestamp(),
      });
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
  });

  try {
    await wb.commit();
    return { newBatch, updatedBatches, newJournal, newMovement };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, base);
  }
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
  const referenceNo = clampStr(payload.referenceNo, 60);
  const description = clampStr(payload.description, 300);
  const jrnLines: JournalLine[] = rawLines.map((l, idx) => ({ id: `l-${idx}`, ...l }));

  try {
    await setDoc(doc(db, path), {
      ownerUid: uid,
      companyId,
      entryDate,
      referenceType,
      referenceNo,
      description,
      lines: jrnLines,
      createdAt: serverTimestamp(),
    });
    return {
      id: journalId,
      companyId,
      entryDate,
      referenceType,
      referenceNo,
      description,
      lines: jrnLines,
      createdAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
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

  try {
    await wb.commit();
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
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, base);
  }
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

  try {
    await wb.commit();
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
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${base}/closings/${norm.id}`);
  }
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

  try {
    await wb.commit();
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
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${base}/closings/${norm.id}`);
  }
}
