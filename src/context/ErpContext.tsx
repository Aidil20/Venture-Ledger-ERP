import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  auth,
  logOut,
  registerWithEmailPassword,
  reloadCurrentUser,
  resendVerificationEmail,
  sendResetPassword,
  signInWithEmail,
  signInWithGoogle,
} from '../lib/firebase';
import { useSubscription, type SubscriptionHookState } from '../hooks/useSubscription';
import { loadMidtransSnapScript } from '../lib/snap-loader';
import {
  PRO_MONTHLY_PRICE_IDR,
  buildPendingOrderStorageKey,
  computeExtendedExpiresAt,
  isValidMidtransOrderId,
} from '../shared/subscription';
import {
  formatFirestoreCloudError,
  mapFirebaseAuthError,
  needsEmailVerification,
} from '../shared/auth-helpers';
import {
  type AppModule,
  type ModuleAction,
  type TenantMember,
  type UserMembershipIndex,
  type UserRole,
  canAddActiveMember,
  canModifyTargetMember,
  getDefaultNavForRole,
  hasPermission,
} from '../shared/rbac';
import {
  type AuditActor,
  type FirestoreCursor,
  ensureUserProfileDoc,
  fsActivateProSubscriptionIdempotent,
  fsAddInventoryItem,
  fsBackfillLegacyTrialSubscription,
  fsCreateFixedAsset,
  fsDeleteInventoryItem,
  fsExecuteProfitClosing,
  fsFetchFullTenantBackupData,
  fsInviteCompanyMember,
  fsLazyEnsureOwnerMembership,
  fsListCompanies,
  fsLoadClosings,
  fsLoadCompanyMembers,
  fsLoadCompanyWorkspace,
  fsLoadLatestPendingBillingOrder,
  fsLoadMoreBatches,
  fsLoadMoreItems,
  fsLoadMoreJournals,
  fsLoadMoreStockMovements,
  fsLoadOwners,
  fsLoadStockMovements,
  fsLockPeriod,
  fsMarkBillingOrderFailed,
  fsQueryJournalsPage,
  fsQueryStockMovementsPage,
  fsRecordCapitalContribution,
  fsRecordExpense,
  fsRecordPendingBillingOrder,
  fsRecordPurchase,
  fsRecordPurchaseReturn,
  fsRecordSale,
  fsRecordSalesReturn,
  fsRecordStockMovement,
  fsRecordStockOpname,
  fsRecordSubLedgerSettlement,
  fsRemoveCompanyMember,
  fsReplaceOwners,
  fsResolveUserMembership,
  fsRunMonthlyDepreciation,
  fsSettleClosingDividend,
  fsSettleClosingTax,
  fsSetupCompany,
  fsToggleCompanyMemberStatus,
  fsUnlockPeriod,
  fsUpdateCompany,
  fsUpdateCompanyMemberRole,
  fsUpdateInventoryItem,
  fsUpdateJournalCounterpartyPhone,
} from '../lib/firestore-service';
import {
  downloadTenantBackupCsv,
  downloadTenantBackupJson,
  downloadTenantBackupXlsx,
} from '../lib/backup-download';
import { buildTenantBackupPayload } from '../shared/backup-export';
import {
  buildLockedPeriodId,
  findLockedPeriodForDate,
  formatLockedPeriodLabel,
  getPeriodLockErrorMessage,
  sortLockedPeriods,
  validateLockedPeriodInput,
} from '../shared/period-lock';
import {
  type CapitalContributionSummary,
  type OwnerDraftInput,
  type PreCommercialMidtransOrder,
  assertBalancedJournal,
  buildAccountActivityMap,
  buildCapitalContributionJournalLines,
  buildClosingDividendPayoutJournalLines,
  buildClosingTaxSettlementJournalLines,
  buildCoaTemplate,
  buildCoretaxCsv,
  buildCoretaxDividendEbupotXml,
  buildCoretaxSptWorksheetXml,
  buildCoretaxTaxInvoiceBulkXml,
  buildPayablesSettlementJournalLines,
  buildPreCommercialMidtransOrder,
  STOCK_OPNAME_REASON_LABELS,
  buildPurchaseJournalLines,
  buildPurchaseReturnJournalLines,
  buildReceivablesSettlementJournalLines,
  buildSaleJournalLines,
  buildSalesReturnJournalLines,
  buildStockInJournalLines,
  buildStockMutationCsv,
  buildStockOutJournalLines,
  buildSubLedgerReport,
  canDeleteInventoryItem,
  computeDailyStockMutationReport,
  computeEffectiveOwners,
  computeFifoConsumption,
  computeStockOpnamePlan,
  computeStockSummaryAndAlerts,
  computeVEquityDistribution,
  countLowStockAlerts,
  createDemoWorkspace,
  ensureTemplateAccounts,
  generateBalanceSheet,
  generateIncomeStatement,
  getAvailableFiscalYears,
  getSettlementAccount,
  mergePaginatedById,
  normalizeClosingRecord,
  resolveDefaultFiscalYear,
  resolveEquityRatioMode,
  round2,
  roundRupiah,
  summarizeCapitalContributionsByOwner,
  runVTaxFiscalReconciliation,
} from '../shared/erp-engine';
import type {
  AccountingStandard,
  BalanceSheetReport,
  ChartOfAccount,
  ClosingHistoryRecord,
  ClosingSettlementMethod,
  CompanyOwner,
  CompanyProfile,
  CoretaxDividendEbupotResult,
  CoretaxTaxInvoiceBulkResult,
  CoretaxVatCalculationMode,
  EntityType,
  FiscalReconciliationResult,
  FixedAssetRecord,
  FixedAssetSnapshot,
  IncomeStatementReport,
  InventoryBatch,
  InventoryItem,
  ItemStockSummary,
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
  SubLedgerReport,
  SubLedgerType,
  TaxRegime,
} from '../shared/erp-types';
import {
  type FixedAssetCreateInput,
  buildFixedAssetAcquisitionJournalLines,
  computeFixedAssetSnapshot,
  computeMonthlyDepreciationPlan,
  formatMonthPeriodLabelId,
  getDepreciationPostingDate,
  validateFixedAssetInput,
} from '../shared/fixed-assets';

export type NavSection =
  | 'dashboard'
  | 'inventory'
  | 'sales'
  | 'purchases'
  | 'expenses'
  | 'payables_receivables'
  | 'journals'
  | 'fixed_assets'
  | 'bank_reconciliation'
  | 'reports'
  | 'tax'
  | 'equity'
  | 'team'
  | 'settings';

export interface SetupCompanyPayload {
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
  owners: Array<{
    ownerName: string;
    ownerTaxType: OwnerTaxType;
    npwpOrNik?: string;
    role: string;
    profitSharePercentage: number;
    capitalContribution: number;
  }>;
}

export interface CreateSalePayload {
  invoiceNo: string;
  entryDate: string;
  paymentMethod: PaymentMethod;
  description?: string;
  counterpartyName?: string;
  counterpartyPhone?: string;
  dueDate?: string;
  cashReceived?: number;
  items: Array<{ sku: string; qty: number; unitPrice: number }>;
}

export interface CreatePurchasePayload {
  itemId: string;
  entryDate: string;
  referenceNo: string;
  qty: number;
  unitCost: number;
  paymentMethod: PaymentMethod;
  description?: string;
  counterpartyName?: string;
  dueDate?: string;
}

export interface CreateStockOpnamePayload {
  itemId: string;
  opnameDate: string;
  physicalQty: number;
  opnameReason: StockOpnameReason;
  estimatedUnitCost?: number;
  referenceNo?: string;
  notes?: string;
}

export interface CreateSalesReturnPayload {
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
}

export interface CreatePurchaseReturnPayload {
  batch: InventoryBatch;
  returnDate: string;
  qty: number;
  paymentMethod: PaymentMethod;
  notes?: string;
  referenceNo?: string;
}

export interface CreateExpensePayload {
  entryDate: string;
  referenceNo: string;
  accountCode: string;
  amount: number;
  paymentMethod: PaymentMethod;
  description: string;
}

export interface CreateCapitalContributionPayload {
  entryDate: string;
  referenceNo: string;
  referenceType: 'OPENING' | 'MANUAL';
  cashAmount: number;
  bankAmount: number;
  description: string;
  ownerId?: string;
  ownerName?: string;
}

export interface CreateItemPayload {
  sku: string;
  name: string;
  unit: string;
  defaultSellingPrice: number;
  reorderPoint?: number;
  isActive?: boolean;
}

export interface CreateStockMovementPayload {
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
}

export interface CreateSubLedgerSettlementPayload {
  type: SubLedgerType;
  targetJournalId?: string;
  targetReferenceNo?: string;
  counterpartyName?: string;
  entryDate: string;
  referenceNo: string;
  amount: number;
  paymentMethod: 'CASH' | 'BANK';
  description?: string;
}

interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
}

const DEMO_STORAGE_KEY = 'ventureledger_erp_demo_v1';

interface DemoStoreShape {
  activeCompanyId: string;
  companies: CompanyProfile[];
  accountsByCompany: Record<string, ChartOfAccount[]>;
  ownersByCompany: Record<string, CompanyOwner[]>;
  itemsByCompany: Record<string, InventoryItem[]>;
  batchesByCompany: Record<string, InventoryBatch[]>;
  journalsByCompany: Record<string, JournalEntry[]>;
  closingByCompany: Record<string, ClosingHistoryRecord[]>;
  stockMovementsByCompany?: Record<string, StockMovementRecord[]>;
  fixedAssetsByCompany?: Record<string, FixedAssetRecord[]>;
  membersByCompany?: Record<string, TenantMember[]>;
  lockedPeriodsByCompany?: Record<string, LockedPeriodRecord[]>;
}

function buildDemoSeedMembers(companyId: string): TenantMember[] {
  return [
    {
      id: 'demo-mem-owner',
      companyId,
      tenantOwnerUid: 'demo-owner',
      uid: 'demo-owner',
      email: 'owner@nusautility.co.id',
      displayName: 'Budi Santoso (Owner)',
      role: 'owner',
      status: 'active',
      invitedBy: 'demo-owner',
    },
    {
      id: 'demo-mem-akuntan',
      companyId,
      tenantOwnerUid: 'demo-owner',
      uid: 'demo-akuntan',
      email: 'akuntan@nusautility.co.id',
      displayName: 'Siti Rahayu (Staf Akuntansi)',
      role: 'akuntan',
      status: 'active',
      invitedBy: 'demo-owner',
    },
    {
      id: 'demo-mem-kasir',
      companyId,
      tenantOwnerUid: 'demo-owner',
      uid: 'demo-kasir',
      email: 'kasir@nusautility.co.id',
      displayName: 'Rizky Pratama (Kasir Outlet)',
      role: 'kasir',
      status: 'invited',
      invitedBy: 'demo-owner',
    },
  ];
}

function loadDemoStore(): DemoStoreShape {
  const seed = createDemoWorkspace();
  try {
    const raw = localStorage.getItem(DEMO_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DemoStoreShape;
      if (parsed?.companies?.length > 0 && parsed.activeCompanyId) {
        if (!parsed.stockMovementsByCompany) {
          parsed.stockMovementsByCompany = { [seed.company.id]: seed.stockMovements };
        }
        if (!parsed.fixedAssetsByCompany) {
          parsed.fixedAssetsByCompany = { [seed.company.id]: seed.fixedAssets };
        }
        return parsed;
      }
    }
  } catch {
    // ignore corrupt localStorage
  }
  return {
    activeCompanyId: seed.company.id,
    companies: [seed.company],
    accountsByCompany: { [seed.company.id]: seed.accounts },
    ownersByCompany: { [seed.company.id]: seed.owners },
    itemsByCompany: { [seed.company.id]: seed.items },
    batchesByCompany: { [seed.company.id]: seed.batches },
    journalsByCompany: { [seed.company.id]: seed.journals },
    closingByCompany: { [seed.company.id]: seed.closingHistory },
    stockMovementsByCompany: { [seed.company.id]: seed.stockMovements },
    fixedAssetsByCompany: { [seed.company.id]: seed.fixedAssets },
  };
}

const formatCloudError = formatFirestoreCloudError;

interface ErpContextValue {
  mode: 'landing' | 'demo' | 'auth' | 'auth-unverified';
  authReady: boolean;
  user: User | null;
  tenantOwnerUid: string;
  userRole: UserRole;
  isCompanyOwner: boolean;
  demoPreviewRole: UserRole;
  setDemoPreviewRole: (role: UserRole) => void;
  disabledMembership: UserMembershipIndex | null;
  can: (module: AppModule, action?: ModuleAction) => boolean;
  loading: boolean;
  error: string | null;
  activeNav: NavSection;
  setActiveNav: (nav: NavSection) => void;
  fiscalYear: number;
  setFiscalYear: (year: number) => void;
  availableFiscalYears: number[];
  standardOverride: AccountingStandard | null;
  setStandardOverride: (std: AccountingStandard) => void;
  taxRegimeOverride: TaxRegime | null;
  setTaxRegimeOverride: (regime: TaxRegime) => void;
  pph24Credit: number;
  setPph24Credit: (val: number) => void;
  pph25Paid: number;
  setPph25Paid: (val: number) => void;

  companies: CompanyProfile[];
  activeCompany: CompanyProfile | null;
  switchCompany: (companyId: string) => void;
  accounts: ChartOfAccount[];
  owners: CompanyOwner[];
  effectiveOwners: CompanyOwner[];
  equityRatioMode: 'AUTO_FROM_CAPITAL' | 'CUSTOM_PERCENT';
  capitalSummary: CapitalContributionSummary;
  items: InventoryItem[];
  batches: InventoryBatch[];
  stockMovements: StockMovementRecord[];
  stockSummaries: ItemStockSummary[];
  lowStockCount: number;
  journals: JournalEntry[];
  fixedAssets: FixedAssetRecord[];
  fixedAssetSnapshots: FixedAssetSnapshot[];
  closingHistory: ClosingHistoryRecord[];
  lockedPeriods: LockedPeriodRecord[];
  findLockedPeriod: (dateStr: string) => LockedPeriodRecord | null;
  lockPeriod: (params: {
    scope: PeriodLockScope;
    year: number;
    month?: number;
    reason?: string;
  }) => Promise<LockedPeriodRecord | null>;
  unlockPeriod: (periodId: string) => Promise<void>;
  exportTenantBackup: (format: 'json' | 'xlsx' | 'csv') => Promise<string | null>;
  hasMoreItems: boolean;
  loadingMoreItems: boolean;
  loadMoreItems: () => Promise<void>;
  hasMoreJournals: boolean;
  loadingMoreJournals: boolean;
  loadMoreJournals: () => Promise<void>;
  hasMoreStockMovements: boolean;
  loadingMoreStockMovements: boolean;
  loadMoreStockMovements: () => Promise<void>;
  hasMoreClosings: boolean;
  loadingMoreClosings: boolean;
  loadMoreClosings: () => Promise<void>;
  loadingOwners: boolean;
  loadingStockMovements: boolean;
  loadingClosings: boolean;
  ensureStockMovementsLoaded: () => Promise<StockMovementRecord[]>;
  ensureAllJournalsLoaded: () => Promise<void>;
  ensureAllStockMovementsLoaded: () => Promise<void>;
  queryJournalsPage: (options: {
    referenceType?: JournalEntry['referenceType'] | 'ALL';
    startDate?: string;
    endDate?: string;
    cursor?: FirestoreCursor;
    pageSize?: number;
  }) => Promise<{ items: JournalEntry[]; nextCursor: FirestoreCursor; hasMore: boolean }>;
  queryStockMovementsPage: (options: {
    itemId?: string;
    direction?: 'ALL' | StockMovementDirection;
    startDate?: string;
    endDate?: string;
    cursor?: FirestoreCursor;
    pageSize?: number;
  }) => Promise<{ items: StockMovementRecord[]; nextCursor: FirestoreCursor; hasMore: boolean }>;

  incomeStatement: IncomeStatementReport | null;
  balanceSheet: BalanceSheetReport | null;
  fiscalReconciliation: FiscalReconciliationResult | null;
  payablesReport: SubLedgerReport;
  receivablesReport: SubLedgerReport;
  inventoryValueFifo: number;

  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
  notify: (type: ToastMessage['type'], text: string) => void;

  enterDemoMode: () => void;
  returnToLanding: () => void;
  authModalOpen: boolean;
  authModalDefaultTab: 'login' | 'register';
  openAuthModal: (tab?: 'login' | 'register') => void;
  closeAuthModal: () => void;
  handleSignIn: () => Promise<void>;
  handleEmailSignIn: (email: string, password: string) => Promise<void>;
  handleEmailRegister: (displayName: string, email: string, password: string) => Promise<void>;
  handlePasswordReset: (email: string) => Promise<void>;
  handleReloadVerification: () => Promise<boolean>;
  handleResendVerification: () => Promise<void>;
  handleSignOut: () => Promise<void>;
  refreshWorkspace: () => Promise<void>;
  resetDemoData: () => void;

  members: TenantMember[];
  loadingMembers: boolean;
  ensureMembersLoaded: () => Promise<TenantMember[]>;
  inviteMember: (payload: { displayName: string; email: string; role: 'akuntan' | 'kasir' }) => Promise<TenantMember>;
  updateMemberRole: (member: TenantMember, nextRole: 'akuntan' | 'kasir') => Promise<void>;
  toggleMemberStatus: (member: TenantMember) => Promise<void>;
  removeMember: (member: TenantMember) => Promise<void>;

  createCompany: (payload: SetupCompanyPayload) => Promise<void>;
  updateCompany: (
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
  ) => Promise<void>;
  saveOwners: (owners: OwnerDraftInput[]) => Promise<void>;
  addInventoryItem: (payload: CreateItemPayload) => Promise<void>;
  updateInventoryItem: (itemId: string, patch: Partial<Pick<InventoryItem, 'name' | 'unit' | 'defaultSellingPrice' | 'reorderPoint' | 'isActive'>>) => Promise<void>;
  deleteInventoryItem: (itemId: string) => Promise<void>;
  submitStockMovement: (payload: CreateStockMovementPayload) => Promise<void>;
  submitStockOpname: (payload: CreateStockOpnamePayload) => Promise<void>;
  submitPurchase: (payload: CreatePurchasePayload) => Promise<void>;
  submitPurchaseReturn: (payload: CreatePurchaseReturnPayload) => Promise<void>;
  submitSale: (payload: CreateSalePayload) => Promise<JournalEntry | null>;
  submitSalesReturn: (payload: CreateSalesReturnPayload) => Promise<void>;
  submitExpense: (payload: CreateExpensePayload) => Promise<void>;
  submitCapitalContribution: (payload: CreateCapitalContributionPayload) => Promise<void>;
  addFixedAsset: (payload: FixedAssetCreateInput) => Promise<FixedAssetRecord | null>;
  runMonthlyDepreciation: (periodKey: string) => Promise<{
    totalDepreciation: number;
    count: number;
    referenceNo: string;
  } | null>;
  submitSubLedgerSettlement: (payload: CreateSubLedgerSettlementPayload) => Promise<void>;
  updateReceivablePhone: (journalId: string, phone: string) => Promise<string>;
  submitProfitClosing: (params: {
    retainedEarningsPct: number;
    reinvestDividendInId: boolean;
    disburseImmediately?: boolean;
    paymentMethod?: ClosingSettlementMethod;
    paidDate?: string;
  }) => Promise<ClosingHistoryRecord | null>;
  settleClosingDividend: (
    recordId: string,
    params: { paidDate: string; paymentMethod: ClosingSettlementMethod },
  ) => Promise<void>;
  settleClosingTax: (
    recordId: string,
    params: { paidDate: string; paymentMethod: ClosingSettlementMethod; taxNtpn?: string },
  ) => Promise<void>;
  exportCoretaxCsv: () => void;
  exportCoretaxSptXml: () => string | null;
  exportCoretaxFakturXml: (vatMode?: CoretaxVatCalculationMode) => CoretaxTaxInvoiceBulkResult | null;
  exportCoretaxDividendXml: (record: ClosingHistoryRecord) => CoretaxDividendEbupotResult | null;
  exportStockMutationsCsv: (filters: {
    startDate: string;
    endDate: string;
    itemId?: string | 'ALL';
    direction?: 'ALL' | StockMovementDirection;
  }) => void;

  subscription: SubscriptionHookState;
  paywallOpen: boolean;
  paywallFeature: string | null;
  openPaywall: (featureLabel?: string) => void;
  closePaywall: () => void;
  midtransFlowDocOpen: boolean;
  openMidtransFlowDoc: () => void;
  closeMidtransFlowDoc: () => void;
  guardProAction: (featureLabel: string) => boolean;
  pendingProOrderId: string | null;
  checkingPendingOrder: boolean;
  checkPendingProOrder: (options?: { silent?: boolean }) => Promise<{
    orderId: string | null;
    status: 'NONE' | 'PAID' | 'ALREADY_PAID' | 'PENDING' | 'FAILED' | 'ERROR';
  }>;
  startProCheckout: () => Promise<{
    orderId: string;
    status: 'PAID' | 'PENDING' | 'CLOSED' | 'SIMULATOR';
    simulationOrder?: PreCommercialMidtransOrder;
  }>;
  verifyProPayment: (
    orderId: string,
    simulatedMethod?: string,
    options?: { silent?: boolean },
  ) => Promise<boolean>;
}

const ErpContext = createContext<ErpContextValue | null>(null);

export const ErpProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [emailVerifiedTick, setEmailVerifiedTick] = useState(0);
  const [workspaceEntered, setWorkspaceEntered] = useState<boolean>(() => {
    const params = new URLSearchParams(window.location.search);
    return (
      params.get('autostart') === '1' ||
      localStorage.getItem('ventureledger_mode') === 'auth'
    );
  });
  const [demoActive, setDemoActive] = useState<boolean>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('autostart') === '1';
  });

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalDefaultTab, setAuthModalDefaultTab] = useState<'login' | 'register'>('login');

  const [tenantOwnerUid, setTenantOwnerUid] = useState<string>('');
  const [userRoleState, setUserRoleState] = useState<UserRole>('owner');
  const [demoPreviewRole, setDemoPreviewRoleState] = useState<UserRole>('owner');
  const [disabledMembership, setDisabledMembership] = useState<UserMembershipIndex | null>(null);

  const [demoStore, setDemoStore] = useState<DemoStoreShape>(() => loadDemoStore());
  const [cloudCompanies, setCloudCompanies] = useState<CompanyProfile[]>([]);
  const [cloudActiveId, setCloudActiveId] = useState<string>('');
  const [cloudAccounts, setCloudAccounts] = useState<ChartOfAccount[]>([]);
  const [cloudOwners, setCloudOwners] = useState<CompanyOwner[]>([]);
  const [cloudItems, setCloudItems] = useState<InventoryItem[]>([]);
  const [cloudBatches, setCloudBatches] = useState<InventoryBatch[]>([]);
  const [cloudStockMovements, setCloudStockMovements] = useState<StockMovementRecord[]>([]);
  const [cloudJournals, setCloudJournals] = useState<JournalEntry[]>([]);
  const [cloudFixedAssets, setCloudFixedAssets] = useState<FixedAssetRecord[]>([]);
  const [cloudClosingHistory, setCloudClosingHistory] = useState<ClosingHistoryRecord[]>([]);
  const [cloudLockedPeriods, setCloudLockedPeriods] = useState<LockedPeriodRecord[]>([]);
  const [cloudMembers, setCloudMembers] = useState<TenantMember[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeNavState, setActiveNavState] = useState<NavSection>('dashboard');
  const [fiscalYear, setFiscalYearState] = useState<number>(() => new Date().getFullYear());
  const manualFiscalYearCompanyRef = useRef<string | null>(null);
  const activeCompanyIdRef = useRef<string>('');
  const prevFiscalCompanyIdRef = useRef<string>('');
  const setFiscalYear = useCallback((year: number) => {
    if (activeCompanyIdRef.current) {
      manualFiscalYearCompanyRef.current = activeCompanyIdRef.current;
    }
    setFiscalYearState(year);
  }, []);
  const autoSyncFiscalYearForDate = useCallback((entryDate: string) => {
    if (typeof entryDate === 'string' && /^\d{4}-/.test(entryDate)) {
      const txYear = Number(entryDate.slice(0, 4));
      if (Number.isInteger(txYear) && txYear >= 2000 && txYear <= 2100) {
        setFiscalYearState((prev) => {
          if (txYear > prev) {
            manualFiscalYearCompanyRef.current = null;
            return txYear;
          }
          if (txYear !== prev && manualFiscalYearCompanyRef.current !== activeCompanyIdRef.current) {
            return txYear;
          }
          return prev;
        });
      }
    }
  }, []);
  const [standardOverride, setStandardOverrideState] = useState<AccountingStandard | null>(null);
  const [taxRegimeOverride, setTaxRegimeOverrideState] = useState<TaxRegime | null>(null);
  const [pph24Credit, setPph24Credit] = useState(0);
  const [pph25Paid, setPph25Paid] = useState(0);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [paywallOpen, setPaywallOpen] = useState(false);
  const [paywallFeature, setPaywallFeature] = useState<string | null>(null);
  const [midtransFlowDocOpen, setMidtransFlowDocOpen] = useState(false);
  const [hasMoreItems, setHasMoreItems] = useState(false);
  const [loadingMoreItems, setLoadingMoreItems] = useState(false);
  const [hasMoreBatches, setHasMoreBatches] = useState(false);
  const [hasMoreJournals, setHasMoreJournals] = useState(false);
  const [loadingMoreJournals, setLoadingMoreJournals] = useState(false);
  const [hasMoreStockMovements, setHasMoreStockMovements] = useState(false);
  const [loadingMoreStockMovements, setLoadingMoreStockMovements] = useState(false);
  const [hasMoreClosings, setHasMoreClosings] = useState(false);
  const [loadingMoreClosings, setLoadingMoreClosings] = useState(false);

  const [loadingOwners, setLoadingOwners] = useState(false);
  const [loadingStockMovements, setLoadingStockMovements] = useState(false);
  const [loadingClosings, setLoadingClosings] = useState(false);

  const ensuredProfileUidRef = useRef<string | null>(null);
  const cloudCompaniesRef = useRef<CompanyProfile[]>([]);
  cloudCompaniesRef.current = cloudCompanies;
  const itemsCursorRef = useRef<FirestoreCursor>(null);
  const batchesCursorRef = useRef<FirestoreCursor>(null);
  const journalsCursorRef = useRef<FirestoreCursor>(null);
  const stockMovementsCursorRef = useRef<FirestoreCursor>(null);
  const closingsCursorRef = useRef<FirestoreCursor>(null);

  const lazyLoadedRef = useRef<{
    companyId: string;
    owners: boolean;
    stockMovements: boolean;
    closings: boolean;
    allJournals: boolean;
    allBatches: boolean;
    members: boolean;
  }>({
    companyId: '',
    owners: false,
    stockMovements: false,
    closings: false,
    allJournals: false,
    allBatches: false,
    members: false,
  });

  const inFlightOwnersRef = useRef<Promise<CompanyOwner[]> | null>(null);
  const inFlightMovementsRef = useRef<Promise<StockMovementRecord[]> | null>(null);
  const inFlightClosingsRef = useRef<Promise<ClosingHistoryRecord[]> | null>(null);
  const inFlightAllJournalsRef = useRef<Promise<void> | null>(null);
  const inFlightAllBatchesRef = useRef<Promise<InventoryBatch[]> | null>(null);
  const inFlightMembersRef = useRef<Promise<TenantMember[]> | null>(null);

  const requiresEmailVerification = useMemo(
    () => Boolean(user && needsEmailVerification(user)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [user, user?.emailVerified, emailVerifiedTick],
  );

  const mode: 'landing' | 'demo' | 'auth' | 'auth-unverified' = requiresEmailVerification
    ? 'auth-unverified'
    : !workspaceEntered
    ? 'landing'
    : user
    ? 'auth'
    : demoActive
    ? 'demo'
    : 'landing';

  const userRole: UserRole = mode === 'demo' ? demoPreviewRole : userRoleState;
  const isCompanyOwner = userRole === 'owner';
  const effectiveTenantUid = tenantOwnerUid || user?.uid || '';

  const can = useCallback(
    (module: AppModule, action: ModuleAction = 'view') =>
      hasPermission(userRole, module, action),
    [userRole],
  );

  const notify = useCallback((type: ToastMessage['type'], text: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, type, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const activeNav = activeNavState;
  const setActiveNav = useCallback(
    (next: NavSection) => {
      if ((mode === 'auth' || mode === 'demo') && !hasPermission(userRole, next, 'view')) {
        const fallback = getDefaultNavForRole(userRole);
        setActiveNavState(fallback);
        notify('info', 'Akses terbatas untuk peran Anda.');
        return;
      }
      setActiveNavState(next);
    },
    [mode, userRole, notify],
  );

  useEffect(() => {
    if ((mode === 'auth' || mode === 'demo') && !hasPermission(userRole, activeNavState, 'view')) {
      setActiveNavState(getDefaultNavForRole(userRole));
    }
  }, [mode, userRole, activeNavState]);

  const setDemoPreviewRole = useCallback(
    (role: UserRole) => {
      setDemoPreviewRoleState(role);
      if (!hasPermission(role, activeNavState, 'view')) {
        setActiveNavState(getDefaultNavForRole(role));
      }
      notify('info', `Pratinjau peran Demo diubah ke ${role === 'owner' ? 'Owner' : role === 'akuntan' ? 'Akuntan' : 'Kasir'}.`);
    },
    [activeNavState, notify],
  );

  // Persist demo store
  useEffect(() => {
    if (demoActive) {
      try {
        localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(demoStore));
      } catch {
        // ignore storage quota errors
      }
    }
  }, [demoStore, demoActive]);

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (firebaseUser) {
        setDemoActive(false);
        if (localStorage.getItem('ventureledger_mode') === 'auth') {
          setWorkspaceEntered(true);
        }
      } else {
        setTenantOwnerUid('');
        setUserRoleState('owner');
        setDisabledMembership(null);
        setCloudCompanies([]);
        setCloudActiveId('');
        setCloudAccounts([]);
        setCloudOwners([]);
        setCloudItems([]);
        setCloudBatches([]);
        setCloudStockMovements([]);
        setCloudJournals([]);
        setCloudFixedAssets([]);
        setCloudClosingHistory([]);
        setCloudLockedPeriods([]);
        setCloudMembers([]);
        if (localStorage.getItem('ventureledger_mode') === 'auth') {
          localStorage.removeItem('ventureledger_mode');
          setWorkspaceEntered(false);
        }
      }
    });
    return unsub;
  }, []);

  const loadCloudWorkspace = useCallback(
    async (companyId: string) => {
      if (!user || !effectiveTenantUid) return;
      setLoading(true);
      setError(null);
      setCloudOwners([]);
      setCloudStockMovements([]);
      setCloudFixedAssets([]);
      setCloudClosingHistory([]);
      setCloudMembers([]);
      itemsCursorRef.current = null;
      batchesCursorRef.current = null;
      journalsCursorRef.current = null;
      stockMovementsCursorRef.current = null;
      closingsCursorRef.current = null;
      setHasMoreItems(false);
      setHasMoreBatches(false);
      setHasMoreJournals(false);
      setHasMoreStockMovements(false);
      setHasMoreClosings(false);
      lazyLoadedRef.current = {
        companyId,
        owners: false,
        stockMovements: false,
        closings: false,
        allJournals: false,
        allBatches: false,
        members: false,
      };
      inFlightOwnersRef.current = null;
      inFlightMovementsRef.current = null;
      inFlightClosingsRef.current = null;
      inFlightAllJournalsRef.current = null;
      inFlightAllBatchesRef.current = null;
      inFlightMembersRef.current = null;

      try {
        const existingCompany = cloudCompaniesRef.current.find((c) => c.id === companyId);
        const ws = await fsLoadCompanyWorkspace(effectiveTenantUid, companyId, { existingCompany });
        setCloudAccounts(ws.accounts);
        setCloudItems(ws.items);
        setCloudBatches(ws.batches);
        setCloudJournals(ws.journals);
        setCloudLockedPeriods(ws.lockedPeriods ?? []);
        setCloudFixedAssets(ws.fixedAssets ?? []);
        itemsCursorRef.current = ws.itemsCursor;
        setHasMoreItems(ws.hasMoreItems);
        batchesCursorRef.current = ws.batchesCursor;
        setHasMoreBatches(ws.hasMoreBatches);
        journalsCursorRef.current = ws.journalsCursor;
        setHasMoreJournals(ws.hasMoreJournals);
        if (!ws.hasMoreJournals) lazyLoadedRef.current.allJournals = true;
        if (!ws.hasMoreBatches) lazyLoadedRef.current.allBatches = true;
        if (!existingCompany) {
          setCloudCompanies((prev) =>
            prev.map((c) => (c.id === companyId ? ws.company : c)),
          );
        }
      } catch (err) {
        setError(formatCloudError(err, 'Gagal memuat data Firebase Firestore.'));
      } finally {
        setLoading(false);
      }
    },
    [user, effectiveTenantUid],
  );

  const ensureOwnersLoaded = useCallback(async (): Promise<CompanyOwner[]> => {
    if (mode !== 'auth' || !user || !effectiveTenantUid || !cloudActiveId) {
      return demoStore.ownersByCompany[demoStore.activeCompanyId] ?? [];
    }
    if (lazyLoadedRef.current.companyId === cloudActiveId && lazyLoadedRef.current.owners) {
      return cloudOwners;
    }
    if (inFlightOwnersRef.current) {
      return inFlightOwnersRef.current;
    }
    const targetCompanyId = cloudActiveId;
    setLoadingOwners(true);
    const promise = fsLoadOwners(effectiveTenantUid, targetCompanyId)
      .then((list) => {
        if (lazyLoadedRef.current.companyId === targetCompanyId) {
          setCloudOwners(list);
          lazyLoadedRef.current.owners = true;
        }
        return list;
      })
      .catch((err) => {
        notify('error', formatCloudError(err, 'Gagal memuat daftar pemilik / sekutu.'));
        return [];
      })
      .finally(() => {
        inFlightOwnersRef.current = null;
        setLoadingOwners(false);
      });
    inFlightOwnersRef.current = promise;
    return promise;
  }, [mode, user, effectiveTenantUid, cloudActiveId, cloudOwners, demoStore, notify]);

  const ensureMembersLoaded = useCallback(async (): Promise<TenantMember[]> => {
    if (mode !== 'auth' || !user || !effectiveTenantUid || !cloudActiveId) {
      const cid = demoStore.activeCompanyId;
      return demoStore.membersByCompany?.[cid] ?? buildDemoSeedMembers(cid);
    }
    if (userRoleState !== 'owner') {
      return [];
    }
    if (lazyLoadedRef.current.companyId === cloudActiveId && lazyLoadedRef.current.members) {
      return cloudMembers;
    }
    if (inFlightMembersRef.current) {
      return inFlightMembersRef.current;
    }
    const targetCompanyId = cloudActiveId;
    setLoadingMembers(true);
    const promise = (async () => {
      const co = cloudCompaniesRef.current.find((c) => c.id === targetCompanyId);
      if (co) {
        await fsLazyEnsureOwnerMembership(user, co);
      }
      return fsLoadCompanyMembers(effectiveTenantUid, targetCompanyId);
    })()
      .then((list) => {
        if (lazyLoadedRef.current.companyId === targetCompanyId) {
          setCloudMembers(list);
          lazyLoadedRef.current.members = true;
        }
        return list;
      })
      .catch((err) => {
        notify('error', formatCloudError(err, 'Gagal memuat daftar anggota tim.'));
        return [];
      })
      .finally(() => {
        inFlightMembersRef.current = null;
        setLoadingMembers(false);
      });
    inFlightMembersRef.current = promise;
    return promise;
  }, [mode, user, effectiveTenantUid, userRoleState, cloudActiveId, cloudMembers, demoStore, notify]);

  const ensureStockMovementsLoaded = useCallback(async (): Promise<StockMovementRecord[]> => {
    if (mode !== 'auth' || !user || !effectiveTenantUid || !cloudActiveId) {
      return demoStore.stockMovementsByCompany?.[demoStore.activeCompanyId] ?? [];
    }
    if (lazyLoadedRef.current.companyId === cloudActiveId && lazyLoadedRef.current.stockMovements) {
      return cloudStockMovements;
    }
    if (inFlightMovementsRef.current) {
      return inFlightMovementsRef.current;
    }
    const targetCompanyId = cloudActiveId;
    setLoadingStockMovements(true);
    const promise = fsLoadStockMovements(effectiveTenantUid, targetCompanyId, null)
      .then((page) => {
        if (lazyLoadedRef.current.companyId === targetCompanyId) {
          setCloudStockMovements((prev) => mergePaginatedById(page.items, prev));
          stockMovementsCursorRef.current = page.nextCursor;
          setHasMoreStockMovements(page.hasMore);
          lazyLoadedRef.current.stockMovements = true;
        }
        return page.items;
      })
      .catch((err) => {
        notify('error', formatCloudError(err, 'Gagal memuat riwayat mutasi stok.'));
        return [];
      })
      .finally(() => {
        inFlightMovementsRef.current = null;
        setLoadingStockMovements(false);
      });
    inFlightMovementsRef.current = promise;
    return promise;
  }, [mode, user, effectiveTenantUid, cloudActiveId, cloudStockMovements, demoStore, notify]);

  const ensureClosingsLoaded = useCallback(async (): Promise<ClosingHistoryRecord[]> => {
    if (mode !== 'auth' || !user || !effectiveTenantUid || !cloudActiveId) {
      return demoStore.closingByCompany[demoStore.activeCompanyId] ?? [];
    }
    if (userRoleState !== 'owner') {
      return [];
    }
    if (lazyLoadedRef.current.companyId === cloudActiveId && lazyLoadedRef.current.closings) {
      return cloudClosingHistory;
    }
    if (inFlightClosingsRef.current) {
      return inFlightClosingsRef.current;
    }
    const targetCompanyId = cloudActiveId;
    setLoadingClosings(true);
    const promise = fsLoadClosings(effectiveTenantUid, targetCompanyId, null)
      .then((page) => {
        if (lazyLoadedRef.current.companyId === targetCompanyId) {
          setCloudClosingHistory((prev) => mergePaginatedById(page.items, prev));
          closingsCursorRef.current = page.nextCursor;
          setHasMoreClosings(page.hasMore);
          lazyLoadedRef.current.closings = true;
        }
        return page.items;
      })
      .catch((err) => {
        notify('error', formatCloudError(err, 'Gagal memuat riwayat tutup buku.'));
        return [];
      })
      .finally(() => {
        inFlightClosingsRef.current = null;
        setLoadingClosings(false);
      });
    inFlightClosingsRef.current = promise;
    return promise;
  }, [mode, user, effectiveTenantUid, userRoleState, cloudActiveId, cloudClosingHistory, demoStore, notify]);

  const ensureAllJournalsLoaded = useCallback(async () => {
    if (mode !== 'auth' || !user || !effectiveTenantUid || !cloudActiveId) return;
    if (lazyLoadedRef.current.companyId === cloudActiveId && lazyLoadedRef.current.allJournals) return;
    if (!journalsCursorRef.current) {
      lazyLoadedRef.current.allJournals = true;
      return;
    }
    if (inFlightAllJournalsRef.current) {
      return inFlightAllJournalsRef.current;
    }
    const targetCompanyId = cloudActiveId;
    setLoadingMoreJournals(true);
    const promise = (async () => {
      try {
        let cursor: FirestoreCursor = journalsCursorRef.current;
        let hasMore = true;
        let pages = 0;
        const collected: JournalEntry[] = [];
        while (cursor && hasMore && pages < 20) {
          const page = await fsLoadMoreJournals(effectiveTenantUid, targetCompanyId, cursor);
          if (lazyLoadedRef.current.companyId !== targetCompanyId) return;
          collected.push(...page.items);
          cursor = page.nextCursor;
          hasMore = page.hasMore;
          pages += 1;
        }
        if (lazyLoadedRef.current.companyId === targetCompanyId) {
          if (collected.length > 0) {
            setCloudJournals((prev) => {
              const merged = mergePaginatedById(prev, collected);
              journalsRef.current = merged;
              return merged;
            });
          }
          journalsCursorRef.current = cursor;
          setHasMoreJournals(hasMore);
          if (!hasMore) lazyLoadedRef.current.allJournals = true;
        }
      } catch (err) {
        notify('error', formatCloudError(err, 'Gagal memuat seluruh jurnal tahun berjalan.'));
      } finally {
        inFlightAllJournalsRef.current = null;
        setLoadingMoreJournals(false);
      }
    })();
    inFlightAllJournalsRef.current = promise;
    return promise;
  }, [mode, user, effectiveTenantUid, cloudActiveId, notify]);

  const ensureAllActiveBatchesLoaded = useCallback(async (): Promise<InventoryBatch[]> => {
    if (mode !== 'auth' || !user || !effectiveTenantUid || !cloudActiveId) return cloudBatches;
    if (lazyLoadedRef.current.companyId === cloudActiveId && lazyLoadedRef.current.allBatches) {
      return cloudBatches;
    }
    if (!batchesCursorRef.current) {
      lazyLoadedRef.current.allBatches = true;
      return cloudBatches;
    }
    if (inFlightAllBatchesRef.current) {
      return inFlightAllBatchesRef.current;
    }
    const targetCompanyId = cloudActiveId;
    const promise = (async () => {
      try {
        let cursor: FirestoreCursor = batchesCursorRef.current;
        let hasMore = true;
        let pages = 0;
        const collected: InventoryBatch[] = [];
        while (cursor && hasMore && pages < 10) {
          const page = await fsLoadMoreBatches(effectiveTenantUid, targetCompanyId, cursor);
          if (lazyLoadedRef.current.companyId !== targetCompanyId) return cloudBatches;
          collected.push(...page.items);
          cursor = page.nextCursor;
          hasMore = page.hasMore;
          pages += 1;
        }
        const merged = mergePaginatedById(cloudBatches, collected);
        if (lazyLoadedRef.current.companyId === targetCompanyId) {
          if (collected.length > 0) {
            setCloudBatches(merged);
          }
          batchesCursorRef.current = cursor;
          setHasMoreBatches(hasMore);
          if (!hasMore) lazyLoadedRef.current.allBatches = true;
        }
        return merged;
      } catch (err) {
        notify('error', formatCloudError(err, 'Gagal memuat layer batch FIFO berikutnya.'));
        return cloudBatches;
      } finally {
        inFlightAllBatchesRef.current = null;
      }
    })();
    inFlightAllBatchesRef.current = promise;
    return promise;
  }, [mode, user, effectiveTenantUid, cloudActiveId, cloudBatches, notify]);

  const loadMoreItems = useCallback(async () => {
    if (mode !== 'auth' || !user || !effectiveTenantUid || !cloudActiveId || !itemsCursorRef.current || loadingMoreItems) {
      return;
    }
    setLoadingMoreItems(true);
    try {
      const page = await fsLoadMoreItems(effectiveTenantUid, cloudActiveId, itemsCursorRef.current);
      itemsCursorRef.current = page.nextCursor;
      setHasMoreItems(page.hasMore);
      setCloudItems((prev) => mergePaginatedById(prev, page.items));
    } catch (err) {
      notify('error', formatCloudError(err, 'Gagal memuat daftar SKU berikutnya.'));
    } finally {
      setLoadingMoreItems(false);
    }
  }, [mode, user, effectiveTenantUid, cloudActiveId, loadingMoreItems, notify]);

  const loadMoreJournals = useCallback(async () => {
    if (mode !== 'auth' || !user || !effectiveTenantUid || !cloudActiveId || !journalsCursorRef.current || loadingMoreJournals) {
      return;
    }
    setLoadingMoreJournals(true);
    try {
      const page = await fsLoadMoreJournals(effectiveTenantUid, cloudActiveId, journalsCursorRef.current);
      journalsCursorRef.current = page.nextCursor;
      setHasMoreJournals(page.hasMore);
      if (!page.hasMore) lazyLoadedRef.current.allJournals = true;
      setCloudJournals((prev) => mergePaginatedById(prev, page.items));
    } catch (err) {
      notify('error', formatCloudError(err, 'Gagal memuat halaman jurnal berikutnya.'));
    } finally {
      setLoadingMoreJournals(false);
    }
  }, [mode, user, effectiveTenantUid, cloudActiveId, loadingMoreJournals, notify]);

  const loadMoreStockMovements = useCallback(async () => {
    if (
      mode !== 'auth' ||
      !user ||
      !effectiveTenantUid ||
      !cloudActiveId ||
      !stockMovementsCursorRef.current ||
      loadingMoreStockMovements
    ) {
      return;
    }
    setLoadingMoreStockMovements(true);
    try {
      const page = await fsLoadMoreStockMovements(
        effectiveTenantUid,
        cloudActiveId,
        stockMovementsCursorRef.current,
      );
      stockMovementsCursorRef.current = page.nextCursor;
      setHasMoreStockMovements(page.hasMore);
      setCloudStockMovements((prev) => mergePaginatedById(prev, page.items));
    } catch (err) {
      notify('error', formatCloudError(err, 'Gagal memuat riwayat mutasi stok berikutnya.'));
    } finally {
      setLoadingMoreStockMovements(false);
    }
  }, [mode, user, effectiveTenantUid, cloudActiveId, loadingMoreStockMovements, notify]);

  const ensureAllStockMovementsLoaded = useCallback(async () => {
    if (mode !== 'auth' || !user || !effectiveTenantUid || !cloudActiveId) return;
    if (!stockMovementsCursorRef.current) return;
    const targetCompanyId = cloudActiveId;
    setLoadingMoreStockMovements(true);
    try {
      let cursor: FirestoreCursor = stockMovementsCursorRef.current;
      let hasMore = true;
      let pages = 0;
      const collected: StockMovementRecord[] = [];
      while (cursor && hasMore && pages < 20) {
        const page = await fsLoadMoreStockMovements(effectiveTenantUid, targetCompanyId, cursor);
        if (lazyLoadedRef.current.companyId !== targetCompanyId) return;
        collected.push(...page.items);
        cursor = page.nextCursor;
        hasMore = page.hasMore;
        pages += 1;
      }
      if (lazyLoadedRef.current.companyId === targetCompanyId) {
        if (collected.length > 0) {
          setCloudStockMovements((prev) => mergePaginatedById(prev, collected));
        }
        stockMovementsCursorRef.current = cursor;
        setHasMoreStockMovements(hasMore);
      }
    } catch (err) {
      notify('error', formatCloudError(err, 'Gagal memuat seluruh riwayat mutasi stok.'));
    } finally {
      setLoadingMoreStockMovements(false);
    }
  }, [mode, user, effectiveTenantUid, cloudActiveId, notify]);

  const queryJournalsPage = useCallback(
    async (options: {
      referenceType?: JournalEntry['referenceType'] | 'ALL';
      startDate?: string;
      endDate?: string;
      cursor?: FirestoreCursor;
      pageSize?: number;
    }) => {
      if (mode !== 'auth' || !user || !effectiveTenantUid || !cloudActiveId) {
        return { items: [], nextCursor: null, hasMore: false };
      }
      return fsQueryJournalsPage(effectiveTenantUid, cloudActiveId, options);
    },
    [mode, user, effectiveTenantUid, cloudActiveId],
  );

  const queryStockMovementsPage = useCallback(
    async (options: {
      itemId?: string;
      direction?: 'ALL' | StockMovementDirection;
      startDate?: string;
      endDate?: string;
      cursor?: FirestoreCursor;
      pageSize?: number;
    }) => {
      if (mode !== 'auth' || !user || !effectiveTenantUid || !cloudActiveId) {
        return { items: [], nextCursor: null, hasMore: false };
      }
      return fsQueryStockMovementsPage(effectiveTenantUid, cloudActiveId, options);
    },
    [mode, user, effectiveTenantUid, cloudActiveId],
  );

  const loadMoreClosings = useCallback(async () => {
    if (
      mode !== 'auth' ||
      !user ||
      !effectiveTenantUid ||
      !cloudActiveId ||
      !closingsCursorRef.current ||
      loadingMoreClosings
    ) {
      return;
    }
    setLoadingMoreClosings(true);
    try {
      const page = await fsLoadClosings(effectiveTenantUid, cloudActiveId, closingsCursorRef.current);
      closingsCursorRef.current = page.nextCursor;
      setHasMoreClosings(page.hasMore);
      setCloudClosingHistory((prev) => mergePaginatedById(prev, page.items));
    } catch (err) {
      notify('error', formatCloudError(err, 'Gagal memuat riwayat tutup buku berikutnya.'));
    } finally {
      setLoadingMoreClosings(false);
    }
  }, [mode, user, effectiveTenantUid, cloudActiveId, loadingMoreClosings, notify]);

  const bootstrapAuthUser = useCallback(async () => {
    if (!user || needsEmailVerification(user)) return;
    setLoading(true);
    setError(null);
    try {
      if (ensuredProfileUidRef.current !== user.uid) {
        await ensureUserProfileDoc(user);
        ensuredProfileUidRef.current = user.uid;
      }

      const resolved = await fsResolveUserMembership(user);
      if (resolved.kind === 'DISABLED') {
        setDisabledMembership(resolved.membership);
        setTenantOwnerUid(resolved.membership.tenantOwnerUid);
        setUserRoleState(resolved.membership.role);
        setCloudCompanies([]);
        setCloudActiveId('');
        return;
      }

      if (resolved.kind === 'MEMBER') {
        setDisabledMembership(null);
        setTenantOwnerUid(resolved.tenantOwnerUid);
        setUserRoleState(resolved.role);
        setCloudCompanies([resolved.company]);
        setCloudActiveId(resolved.company.id);
        setActiveNavState((curr) =>
          hasPermission(resolved.role, curr, 'view') ? curr : getDefaultNavForRole(resolved.role),
        );
        return;
      }

      setDisabledMembership(null);
      setTenantOwnerUid(user.uid);
      setUserRoleState('owner');
      const list = await fsListCompanies(user.uid);
      setCloudCompanies(list);
      setCloudActiveId((prev) =>
        list.length > 0 ? list.find((c) => c.id === prev)?.id ?? list[0].id : '',
      );
      if (list.length > 0) {
        void fsLazyEnsureOwnerMembership(user, list[0]).catch(() => undefined);
      }
    } catch (err) {
      setError(formatCloudError(err, 'Gagal menghubungkan ke Firebase Firestore.'));
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (user && !requiresEmailVerification) {
      void bootstrapAuthUser();
    } else if (!user) {
      ensuredProfileUidRef.current = null;
      itemsCursorRef.current = null;
      batchesCursorRef.current = null;
      journalsCursorRef.current = null;
      stockMovementsCursorRef.current = null;
      closingsCursorRef.current = null;
      setHasMoreItems(false);
      setHasMoreBatches(false);
      setHasMoreJournals(false);
      setHasMoreStockMovements(false);
      setHasMoreClosings(false);
    }
  }, [user, requiresEmailVerification, emailVerifiedTick, bootstrapAuthUser]);

  useEffect(() => {
    if (user && !requiresEmailVerification && effectiveTenantUid && cloudActiveId) {
      void loadCloudWorkspace(cloudActiveId);
    }
  }, [user, requiresEmailVerification, effectiveTenantUid, cloudActiveId, loadCloudWorkspace]);

  // Lazy-load secondary subcollections and complete paginated datasets only when the active section needs them
  useEffect(() => {
    if (mode !== 'auth' || !user || !effectiveTenantUid || !cloudActiveId || loading) return;
    if (activeNav === 'inventory') {
      void ensureStockMovementsLoaded();
      if (hasMoreBatches) void ensureAllActiveBatchesLoaded();
    } else if (activeNav === 'sales' && hasMoreBatches) {
      void ensureAllActiveBatchesLoaded();
    } else if (activeNav === 'settings' && (userRole === 'owner' || userRole === 'akuntan')) {
      void ensureOwnersLoaded();
    } else if (activeNav === 'team' && userRole === 'owner') {
      void ensureMembersLoaded();
    } else if (activeNav === 'equity' && userRole === 'owner') {
      void ensureOwnersLoaded();
      void ensureClosingsLoaded();
      if (hasMoreJournals) void ensureAllJournalsLoaded();
    } else if (
      (activeNav === 'reports' || activeNav === 'tax' || activeNav === 'payables_receivables') &&
      hasMoreJournals
    ) {
      void ensureAllJournalsLoaded();
    }
    if (activeNav === 'reports') {
      if (userRole === 'owner' || userRole === 'akuntan') {
        void ensureOwnersLoaded();
      }
      if (hasMoreBatches) {
        void ensureAllActiveBatchesLoaded();
      }
    }
  }, [
    mode,
    user,
    effectiveTenantUid,
    userRole,
    cloudActiveId,
    loading,
    activeNav,
    hasMoreBatches,
    hasMoreJournals,
    ensureStockMovementsLoaded,
    ensureOwnersLoaded,
    ensureMembersLoaded,
    ensureClosingsLoaded,
    ensureAllJournalsLoaded,
    ensureAllActiveBatchesLoaded,
  ]);

  const companies = mode === 'demo' ? demoStore.companies : cloudCompanies;
  const activeCompanyId = mode === 'demo' ? demoStore.activeCompanyId : cloudActiveId;
  activeCompanyIdRef.current = activeCompanyId;
  const activeCompany = useMemo(
    () => companies.find((c) => c.id === activeCompanyId) ?? companies[0] ?? null,
    [companies, activeCompanyId],
  );

  const subscription = useSubscription(
    mode === 'auth' ? effectiveTenantUid : undefined,
    activeCompany?.id,
    {
      isDemo: mode === 'demo',
      fallbackSubscription: activeCompany?.subscription,
    },
  );

  const backfilledSubCompanyIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (
      mode !== 'auth' ||
      !user ||
      requiresEmailVerification ||
      userRole !== 'owner' ||
      !effectiveTenantUid ||
      !activeCompany?.id ||
      !subscription.missingField
    ) {
      return;
    }
    const targetCompanyId = activeCompany.id;
    if (backfilledSubCompanyIdsRef.current.has(targetCompanyId)) return;
    backfilledSubCompanyIdsRef.current.add(targetCompanyId);

    void fsBackfillLegacyTrialSubscription(effectiveTenantUid, targetCompanyId)
      .then((nextSub) => {
        setCloudCompanies((prev) =>
          prev.map((c) => (c.id === targetCompanyId ? { ...c, subscription: nextSub } : c)),
        );
      })
      .catch((err) => {
        console.warn('Gagal melakukan inisialisasi trial langganan legacy:', err);
        // Allow retry later if transient error occurred
        backfilledSubCompanyIdsRef.current.delete(targetCompanyId);
      });
  }, [
    mode,
    user,
    requiresEmailVerification,
    userRole,
    effectiveTenantUid,
    activeCompany?.id,
    subscription.missingField,
  ]);

  const members = useMemo(() => {
    if (mode === 'demo' && activeCompany) {
      return demoStore.membersByCompany?.[activeCompany.id] ?? buildDemoSeedMembers(activeCompany.id);
    }
    return cloudMembers;
  }, [mode, activeCompany, demoStore.membersByCompany, cloudMembers]);

  const accounts = useMemo(() => {
    const raw =
      mode === 'demo' && activeCompany
        ? demoStore.accountsByCompany[activeCompany.id] ?? []
        : cloudAccounts;
    if (!activeCompany || raw.length === 0) return raw;
    return ensureTemplateAccounts(raw, activeCompany.entityType, activeCompany.id);
  }, [mode, activeCompany, demoStore.accountsByCompany, cloudAccounts]);

  const owners = useMemo(
    () =>
      mode === 'demo' && activeCompany
        ? demoStore.ownersByCompany[activeCompany.id] ?? []
        : cloudOwners,
    [mode, activeCompany, demoStore.ownersByCompany, cloudOwners],
  );

  const items = useMemo(
    () =>
      mode === 'demo' && activeCompany
        ? demoStore.itemsByCompany[activeCompany.id] ?? []
        : cloudItems,
    [mode, activeCompany, demoStore.itemsByCompany, cloudItems],
  );

  const batches = useMemo(
    () =>
      mode === 'demo' && activeCompany
        ? demoStore.batchesByCompany[activeCompany.id] ?? []
        : cloudBatches,
    [mode, activeCompany, demoStore.batchesByCompany, cloudBatches],
  );

  const stockMovements = useMemo(
    () =>
      mode === 'demo' && activeCompany
        ? demoStore.stockMovementsByCompany?.[activeCompany.id] ?? []
        : cloudStockMovements,
    [mode, activeCompany, demoStore.stockMovementsByCompany, cloudStockMovements],
  );

  const stockSummaries = useMemo(
    () => computeStockSummaryAndAlerts(items, batches),
    [items, batches],
  );

  const lowStockCount = useMemo(
    () => countLowStockAlerts(stockSummaries),
    [stockSummaries],
  );

  const journals = useMemo(
    () =>
      mode === 'demo' && activeCompany
        ? demoStore.journalsByCompany[activeCompany.id] ?? []
        : cloudJournals,
    [mode, activeCompany, demoStore.journalsByCompany, cloudJournals],
  );
  const journalsRef = useRef<JournalEntry[]>(journals);
  journalsRef.current = journals;

  const fixedAssets = useMemo(
    () =>
      mode === 'demo' && activeCompany
        ? demoStore.fixedAssetsByCompany?.[activeCompany.id] ?? []
        : cloudFixedAssets,
    [mode, activeCompany, demoStore.fixedAssetsByCompany, cloudFixedAssets],
  );

  const fixedAssetSnapshots = useMemo(
    () => fixedAssets.map((a) => computeFixedAssetSnapshot(a)),
    [fixedAssets],
  );

  const equityRatioMode = resolveEquityRatioMode(activeCompany?.equityRatioMode);

  const capitalSummary = useMemo(
    () => summarizeCapitalContributionsByOwner(journals, owners),
    [journals, owners],
  );

  const effectiveOwners = useMemo(
    () => computeEffectiveOwners(owners, equityRatioMode, capitalSummary.byOwnerId),
    [owners, equityRatioMode, capitalSummary.byOwnerId],
  );

  const closingHistory = useMemo(
    () =>
      (mode === 'demo' && activeCompany
        ? demoStore.closingByCompany[activeCompany.id] ?? []
        : cloudClosingHistory
      ).map((r) => normalizeClosingRecord(r)),
    [mode, activeCompany, demoStore.closingByCompany, cloudClosingHistory],
  );

  const lockedPeriods = useMemo(
    () =>
      sortLockedPeriods(
        mode === 'demo' && activeCompany
          ? demoStore.lockedPeriodsByCompany?.[activeCompany.id] ?? []
          : cloudLockedPeriods,
      ),
    [mode, activeCompany, demoStore.lockedPeriodsByCompany, cloudLockedPeriods],
  );

  const lockedPeriodsRef = useRef<LockedPeriodRecord[]>(lockedPeriods);
  lockedPeriodsRef.current = lockedPeriods;

  const findLockedPeriod = useCallback(
    (dateStr: string): LockedPeriodRecord | null =>
      findLockedPeriodForDate(dateStr, lockedPeriodsRef.current),
    [],
  );

  const assertPeriodUnlocked = useCallback((dateStr: string) => {
    const locked = findLockedPeriodForDate(dateStr, lockedPeriodsRef.current);
    if (locked) {
      throw new Error(getPeriodLockErrorMessage(locked));
    }
  }, []);

  // Auto-sync fiscal year to latest transaction year (or current year) when switching companies or loading data
  useEffect(() => {
    const cid = activeCompany?.id ?? '';
    if (prevFiscalCompanyIdRef.current !== cid) {
      prevFiscalCompanyIdRef.current = cid;
      manualFiscalYearCompanyRef.current = null;
    }
    if (manualFiscalYearCompanyRef.current !== cid) {
      setFiscalYearState(resolveDefaultFiscalYear(journals));
    }
  }, [activeCompany?.id, journals]);

  const availableFiscalYears = useMemo(
    () => getAvailableFiscalYears(journals, closingHistory),
    [journals, closingHistory],
  );

  const payablesReport = useMemo(
    () => buildSubLedgerReport(journals, 'PAYABLE'),
    [journals],
  );

  const receivablesReport = useMemo(
    () => buildSubLedgerReport(journals, 'RECEIVABLE'),
    [journals],
  );

  const effectiveStandard: AccountingStandard =
    standardOverride ?? activeCompany?.accountingStandard ?? 'SAK_EP';
  const effectiveTaxRegime: TaxRegime =
    taxRegimeOverride ?? activeCompany?.taxRegime ?? 'PPH_BADAN_UMUM';

  const incomeStatement = useMemo(() => {
    if (!activeCompany || accounts.length === 0) return null;
    return generateIncomeStatement(
      accounts,
      journals,
      effectiveStandard,
      `${fiscalYear}-01-01`,
      `${fiscalYear}-12-31`,
    );
  }, [activeCompany, accounts, journals, effectiveStandard, fiscalYear]);

  const balanceSheet = useMemo(() => {
    if (!activeCompany || accounts.length === 0) return null;
    return generateBalanceSheet(
      accounts,
      journals,
      effectiveStandard,
      `${fiscalYear}-01-01`,
      `${fiscalYear}-12-31`,
    );
  }, [activeCompany, accounts, journals, effectiveStandard, fiscalYear]);

  const fiscalReconciliation = useMemo(() => {
    if (!activeCompany || accounts.length === 0) return null;
    const activity = buildAccountActivityMap(
      accounts,
      journals,
      `${fiscalYear}-01-01`,
      `${fiscalYear}-12-31`,
    );
    const taxAccounts = accounts
      .filter((a) => a.category === 'REVENUE' || a.category === 'COGS' || a.category === 'EXPENSE')
      .map((a) => ({
        code: a.code,
        name: a.name,
        category: a.category,
        commercialAmount: round2(activity.get(a.code) ?? 0),
        fiscalRuleCode: a.fiscalRuleCode,
      }));
    return runVTaxFiscalReconciliation({
      fiscalYear,
      accounts: taxAccounts,
      taxRegime: effectiveTaxRegime,
      foreignTaxCreditPph24: pph24Credit,
      installmentPph25Paid: pph25Paid,
    });
  }, [activeCompany, accounts, journals, fiscalYear, effectiveTaxRegime, pph24Credit, pph25Paid]);

  const inventoryValueFifo = useMemo(
    () => roundRupiah(batches.reduce((s, b) => s + b.qtyRemaining * b.unitCost, 0)),
    [batches],
  );

  const enterDemoMode = useCallback(() => {
    setDemoActive(true);
    setDemoPreviewRoleState('owner');
    setWorkspaceEntered(true);
    localStorage.setItem('ventureledger_mode', 'demo');
    setActiveNavState('dashboard');
  }, []);

  const returnToLanding = useCallback(() => {
    setWorkspaceEntered(false);
  }, []);

  const openAuthModal = useCallback((tab: 'login' | 'register' = 'login') => {
    setAuthModalDefaultTab(tab);
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModalOpen(false);
  }, []);

  const handleSignIn = useCallback(async () => {
    if (user || auth.currentUser) {
      setDemoActive(false);
      setWorkspaceEntered(true);
      setAuthModalOpen(false);
      setActiveNavState(getDefaultNavForRole(userRoleState));
      return;
    }
    try {
      await signInWithGoogle();
      setDemoActive(false);
      localStorage.setItem('ventureledger_mode', 'auth');
      setWorkspaceEntered(true);
      setAuthModalOpen(false);
      setActiveNavState('dashboard');
      notify('success', 'Berhasil masuk ke VentureLedger ERP.');
    } catch (err) {
      const msg = mapFirebaseAuthError(err);
      notify('error', msg);
    }
  }, [user, userRoleState, notify]);

  const handleEmailSignIn = useCallback(
    async (email: string, password: string) => {
      try {
        const cred = await signInWithEmail({ email, password });
        setDemoActive(false);
        localStorage.setItem('ventureledger_mode', 'auth');
        setWorkspaceEntered(true);
        setAuthModalOpen(false);
        if (needsEmailVerification(cred.user)) {
          notify(
            'info',
            'Email Anda belum terverifikasi. Periksa kotak masuk atau folder Spam untuk email dari VentureLedger ERP.',
          );
        } else {
          await cred.user.getIdToken(true).catch(() => undefined);
          notify('success', 'Berhasil masuk ke VentureLedger ERP.');
        }
      } catch (err) {
        throw new Error(mapFirebaseAuthError(err));
      }
    },
    [notify],
  );

  const handleEmailRegister = useCallback(
    async (displayName: string, email: string, password: string) => {
      try {
        await registerWithEmailPassword({ displayName, email, password });
        setDemoActive(false);
        localStorage.setItem('ventureledger_mode', 'auth');
        setWorkspaceEntered(true);
        setAuthModalOpen(false);
        notify(
          'success',
          'Akun VentureLedger ERP berhasil dibuat! Periksa kotak masuk atau folder Spam untuk email dari VentureLedger ERP.',
        );
      } catch (err) {
        throw new Error(mapFirebaseAuthError(err));
      }
    },
    [notify],
  );

  const handlePasswordReset = useCallback(async (email: string) => {
    try {
      await sendResetPassword(email);
    } catch (err) {
      throw new Error(mapFirebaseAuthError(err));
    }
  }, []);

  const handleReloadVerification = useCallback(async (): Promise<boolean> => {
    try {
      const verified = await reloadCurrentUser();
      setEmailVerifiedTick((n) => n + 1);
      const updated = auth.currentUser;
      if (updated) {
        setUser(updated);
      }
      if (verified && (!updated || !needsEmailVerification(updated))) {
        notify('success', 'Email berhasil diverifikasi! Membuka ruang kerja VentureLedger ERP...');
        return true;
      }
      notify(
        'info',
        'Email Anda belum terverifikasi. Periksa kotak masuk atau folder Spam untuk email dari VentureLedger ERP.',
      );
      return false;
    } catch (err) {
      notify('error', mapFirebaseAuthError(err));
      return false;
    }
  }, [notify]);

  const handleResendVerification = useCallback(async () => {
    try {
      await resendVerificationEmail();
      notify(
        'success',
        'Email verifikasi baru telah dikirim. Periksa kotak masuk atau folder Spam untuk email dari VentureLedger ERP.',
      );
    } catch (err) {
      throw new Error(mapFirebaseAuthError(err));
    }
  }, [notify]);

  const handleSignOut = useCallback(async () => {
    if (user) {
      await logOut();
      setCloudCompanies([]);
      setCloudActiveId('');
      setCloudAccounts([]);
      setCloudOwners([]);
      setCloudItems([]);
      setCloudBatches([]);
      setCloudStockMovements([]);
      setCloudJournals([]);
      setCloudFixedAssets([]);
      setCloudClosingHistory([]);
      setCloudMembers([]);
    }
    setTenantOwnerUid('');
    setUserRoleState('owner');
    setDemoPreviewRoleState('owner');
    setDisabledMembership(null);
    setDemoActive(false);
    setWorkspaceEntered(false);
    localStorage.removeItem('ventureledger_mode');
    setStandardOverrideState(null);
    setTaxRegimeOverrideState(null);
    notify('info', 'Anda telah keluar dari ruang kerja.');
  }, [user, notify]);

  const switchCompany = useCallback(
    (companyId: string) => {
      setStandardOverrideState(null);
      setTaxRegimeOverrideState(null);
      if (mode === 'demo') {
        setDemoStore((prev) => ({ ...prev, activeCompanyId: companyId }));
      } else {
        setCloudActiveId(companyId);
      }
    },
    [mode],
  );

  const refreshWorkspace = useCallback(async () => {
    if (mode === 'auth' && activeCompany) {
      await loadCloudWorkspace(activeCompany.id);
    }
  }, [mode, activeCompany, loadCloudWorkspace]);

  const resetDemoData = useCallback(() => {
    const seed = createDemoWorkspace();
    const fresh: DemoStoreShape = {
      activeCompanyId: seed.company.id,
      companies: [seed.company],
      accountsByCompany: { [seed.company.id]: seed.accounts },
      ownersByCompany: { [seed.company.id]: seed.owners },
      itemsByCompany: { [seed.company.id]: seed.items },
      batchesByCompany: { [seed.company.id]: seed.batches },
      journalsByCompany: { [seed.company.id]: seed.journals },
      closingByCompany: { [seed.company.id]: seed.closingHistory },
      stockMovementsByCompany: { [seed.company.id]: seed.stockMovements },
      fixedAssetsByCompany: { [seed.company.id]: seed.fixedAssets },
      membersByCompany: { [seed.company.id]: buildDemoSeedMembers(seed.company.id) },
      lockedPeriodsByCompany: { [seed.company.id]: [] },
    };
    manualFiscalYearCompanyRef.current = null;
    setDemoStore(fresh);
    setDemoPreviewRoleState('owner');
    setPph24Credit(0);
    setPph25Paid(0);
    setStandardOverrideState(null);
    setTaxRegimeOverrideState(null);
    setFiscalYearState(resolveDefaultFiscalYear(seed.journals));
    notify('info', 'Data simulasi demo dikembalikan ke kondisi awal.');
  }, [notify]);

  const openPaywall = useCallback(
    (featureLabel?: string) => {
      if (mode === 'auth' && userRole !== 'owner') {
        notify('info', 'Kelola langganan Paket Pro hanya tersedia untuk Owner perusahaan.');
        return;
      }
      setPaywallFeature(featureLabel ?? null);
      setPaywallOpen(true);
    },
    [mode, userRole, notify],
  );

  const closePaywall = useCallback(() => {
    setPaywallOpen(false);
    setPaywallFeature(null);
  }, []);

  const openMidtransFlowDoc = useCallback(() => {
    setMidtransFlowDocOpen(true);
  }, []);

  const closeMidtransFlowDoc = useCallback(() => {
    setMidtransFlowDocOpen(false);
  }, []);

  const guardProAction = useCallback(
    (featureLabel: string): boolean => {
      if (mode !== 'auth') return true;
      if (subscription.isProActive) return true;
      if (userRole !== 'owner') {
        notify(
          'error',
          'Masa aktif Paket Pro entitas berakhir. Hubungi Owner perusahaan untuk memperpanjang langganan.',
        );
        return false;
      }
      openPaywall(featureLabel);
      return false;
    },
    [mode, subscription.isProActive, userRole, notify, openPaywall],
  );

  const [pendingProOrderId, setPendingProOrderId] = useState<string | null>(null);
  const [checkingPendingOrder, setCheckingPendingOrder] = useState(false);
  const checkingOrderIdsRef = useRef<Set<string>>(new Set());

  const savePendingOrderLocal = useCallback((uid: string, companyId: string, orderId: string) => {
    try {
      localStorage.setItem(buildPendingOrderStorageKey(uid, companyId), orderId);
    } catch {
      // ignore storage errors
    }
    setPendingProOrderId(orderId);
  }, []);

  const readPendingOrderLocal = useCallback((uid: string, companyId: string): string | null => {
    try {
      const val = localStorage.getItem(buildPendingOrderStorageKey(uid, companyId));
      return val && isValidMidtransOrderId(val) ? val : null;
    } catch {
      return null;
    }
  }, []);

  const clearPendingOrderLocal = useCallback((uid: string, companyId: string, orderId?: string) => {
    try {
      const key = buildPendingOrderStorageKey(uid, companyId);
      const current = localStorage.getItem(key);
      if (!orderId || current === orderId) {
        localStorage.removeItem(key);
      }
    } catch {
      // ignore storage errors
    }
    setPendingProOrderId((prev) => (!orderId || prev === orderId ? null : prev));
  }, []);

  const verifyProPaymentWithDetail = useCallback(
    async (
      orderId: string,
      simulatedMethod?: string,
      options?: { silent?: boolean },
    ): Promise<'PAID' | 'ALREADY_PAID' | 'PENDING' | 'FAILED'> => {
      if (!activeCompany) return 'PENDING';

      if (mode !== 'auth' || !user) {
        const nextExpiry = computeExtendedExpiresAt(activeCompany.subscription?.expiresAt);
        const simSub: CompanyProfile['subscription'] = {
          plan: 'PRO',
          status: 'ACTIVE',
          expiresAt: nextExpiry.toISOString(),
          lastOrderId: orderId,
        };
        setDemoStore((prev) => ({
          ...prev,
          companies: prev.companies.map((c) =>
            c.id === activeCompany.id ? { ...c, subscription: simSub } : c,
          ),
        }));
        if (!options?.silent) {
          notify(
            'success',
            `Simulasi Pembayaran (${orderId}) berhasil Lunas (Settlement)!`,
          );
        }
        return 'PAID';
      }

      const idToken = await user.getIdToken();
      const res = await fetch('/api/v1/billing/verify-transaction', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          orderId,
          companyId: activeCompany.id,
          simulatedMethod,
          currentExpiresAtIso: activeCompany.subscription?.expiresAt,
          lastActivatedOrderId: activeCompany.subscription?.lastOrderId,
        }),
      });
      const rawVerify = await res.text();
      let json: {
        processed?: boolean;
        alreadyPaid?: boolean;
        transactionStatus?: string;
        pendingOrderStatus?: 'PAID' | 'PENDING' | 'FAILED';
        grossAmount?: number;
        subscription?: CompanyProfile['subscription'] | null;
        error?: string;
      } = {};
      try {
        json = rawVerify ? (JSON.parse(rawVerify) as typeof json) : {};
      } catch {
        throw new Error(
          `Server API mengembalikan respons tidak valid (HTTP ${res.status}). Pastikan endpoint /api dan Environment Variables server aktif.`,
        );
      }
      if (!res.ok) {
        throw new Error(json.error || 'Gagal memverifikasi pembayaran Midtrans.');
      }

      if (json.alreadyPaid) {
        clearPendingOrderLocal(user.uid, activeCompany.id, orderId);
        return 'ALREADY_PAID';
      }

      if (json.processed && json.subscription) {
        const activation = await fsActivateProSubscriptionIdempotent(
          effectiveTenantUid,
          activeCompany.id,
          {
            orderId,
            transactionStatus: json.transactionStatus || 'settlement',
            amount: json.grossAmount ?? PRO_MONTHLY_PRICE_IDR,
          },
        );
        if (activation.subscription) {
          setCloudCompanies((prev) =>
            prev.map((c) =>
              c.id === activeCompany.id ? { ...c, subscription: activation.subscription } : c,
            ),
          );
        }
        clearPendingOrderLocal(user.uid, activeCompany.id, orderId);
        if (activation.activated) {
          notify('success', 'Paket Pro berhasil diaktifkan (+30 hari)! Semua fitur penuh telah dibuka.');
          return 'PAID';
        }
        return 'ALREADY_PAID';
      }

      if (json.pendingOrderStatus === 'FAILED') {
        void fsMarkBillingOrderFailed(
          effectiveTenantUid,
          activeCompany.id,
          orderId,
          json.transactionStatus || 'failed',
        );
        clearPendingOrderLocal(user.uid, activeCompany.id, orderId);
        if (!options?.silent) {
          notify('info', `Order ${orderId} berakhir/dibatalkan (${json.transactionStatus}).`);
        }
        return 'FAILED';
      }

      return 'PENDING';
    },
    [activeCompany, mode, user, effectiveTenantUid, notify, clearPendingOrderLocal],
  );

  const verifyProPayment = useCallback(
    async (
      orderId: string,
      simulatedMethod?: string,
      options?: { silent?: boolean },
    ): Promise<boolean> => {
      const outcome = await verifyProPaymentWithDetail(orderId, simulatedMethod, options);
      return outcome === 'PAID' || outcome === 'ALREADY_PAID';
    },
    [verifyProPaymentWithDetail],
  );

  const checkPendingProOrder = useCallback(
    async (options?: { silent?: boolean }): Promise<{
      orderId: string | null;
      status: 'NONE' | 'PAID' | 'ALREADY_PAID' | 'PENDING' | 'FAILED' | 'ERROR';
    }> => {
      if (mode !== 'auth' || !user || !activeCompany || userRole !== 'owner') {
        return { orderId: null, status: 'NONE' };
      }

      let orderId = readPendingOrderLocal(user.uid, activeCompany.id);
      if (!orderId) {
        orderId = await fsLoadLatestPendingBillingOrder(effectiveTenantUid, activeCompany.id);
        if (orderId) {
          savePendingOrderLocal(user.uid, activeCompany.id, orderId);
        }
      } else {
        setPendingProOrderId(orderId);
      }

      if (!orderId) {
        setPendingProOrderId(null);
        return { orderId: null, status: 'NONE' };
      }

      if (activeCompany.subscription?.lastOrderId === orderId) {
        clearPendingOrderLocal(user.uid, activeCompany.id, orderId);
        return { orderId, status: 'ALREADY_PAID' };
      }

      if (checkingOrderIdsRef.current.has(orderId)) {
        return { orderId, status: 'PENDING' };
      }

      checkingOrderIdsRef.current.add(orderId);
      setCheckingPendingOrder(true);
      try {
        const outcome = await verifyProPaymentWithDetail(orderId, undefined, options);
        return { orderId, status: outcome };
      } catch (err) {
        if (!options?.silent) {
          notify(
            'error',
            err instanceof Error ? err.message : 'Gagal memeriksa status pembayaran tertunda.',
          );
        }
        return { orderId, status: 'ERROR' };
      } finally {
        checkingOrderIdsRef.current.delete(orderId);
        setCheckingPendingOrder(false);
      }
    },
    [
      mode,
      user,
      activeCompany,
      userRole,
      effectiveTenantUid,
      readPendingOrderLocal,
      savePendingOrderLocal,
      clearPendingOrderLocal,
      verifyProPaymentWithDetail,
      notify,
    ],
  );

  // Auto-check pending Midtrans order on login or app reload for the active company
  const autoCheckedKeyRef = useRef<string>('');
  useEffect(() => {
    if (mode !== 'auth' || !user || !activeCompany || userRole !== 'owner') {
      setPendingProOrderId(null);
      autoCheckedKeyRef.current = '';
      return;
    }
    const key = `${user.uid}:${activeCompany.id}`;
    if (autoCheckedKeyRef.current === key) return;
    autoCheckedKeyRef.current = key;
    void checkPendingProOrder({ silent: true });
  }, [mode, user, activeCompany, userRole, checkPendingProOrder]);

  const startProCheckout = useCallback(async (): Promise<{
    orderId: string;
    status: 'PAID' | 'PENDING' | 'CLOSED' | 'SIMULATOR';
    simulationOrder?: PreCommercialMidtransOrder;
  }> => {
    if (!activeCompany) {
      throw new Error('Pilih entitas usaha terlebih dahulu.');
    }

    if (mode !== 'auth' || !user) {
      const simOrder = buildPreCommercialMidtransOrder({
        companyId: activeCompany.id,
        companyName: activeCompany.name,
        customerEmail: 'pt.ventuream@gmail.com',
        customerName: 'Direktur / Pemilik UMKM',
      });
      return {
        orderId: simOrder.orderId,
        status: 'SIMULATOR',
        simulationOrder: simOrder,
      };
    }

    const idToken = await user.getIdToken();
    const res = await fetch('/api/v1/billing/create-transaction', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        companyId: activeCompany.id,
        companyName: activeCompany.name,
      }),
    });
    const rawCreate = await res.text();
    let data: {
      mode?: 'MIDTRANS_SANDBOX' | 'MIDTRANS_PRODUCTION';
      orderId?: string;
      snapToken?: string;
      clientKey?: string;
      snapJsUrl?: string;
      error?: string;
    } = {};
    try {
      data = rawCreate ? (JSON.parse(rawCreate) as typeof data) : {};
    } catch {
      throw new Error(
        `Server API mengembalikan respons tidak valid (HTTP ${res.status}). Pastikan fungsi /api di server hosting (Vercel / AI Studio) berjalan normal.`,
      );
    }
    if (!res.ok || !data.orderId) {
      throw new Error(data.error || 'Gagal membuat transaksi Midtrans.');
    }

    if (
      (data.mode === 'MIDTRANS_SANDBOX' || data.mode === 'MIDTRANS_PRODUCTION') &&
      data.snapToken &&
      data.clientKey &&
      data.snapJsUrl
    ) {
      const orderId = data.orderId;
      savePendingOrderLocal(user.uid, activeCompany.id, orderId);
      void fsRecordPendingBillingOrder(effectiveTenantUid, activeCompany.id, orderId);

      await loadMidtransSnapScript(data.snapJsUrl, data.clientKey);

      return new Promise((resolve, reject) => {
        window.snap!.pay(data.snapToken!, {
          onSuccess: () => {
            void verifyProPayment(orderId)
              .then((paid) => resolve({ orderId, status: paid ? 'PAID' : 'PENDING' }))
              .catch((err) => reject(err));
          },
          onPending: () => {
            notify('info', 'Pembayaran menunggu penyelesaian. Status akan dicek otomatis.');
            resolve({ orderId, status: 'PENDING' });
          },
          onError: (snapErr) => {
            clearPendingOrderLocal(user.uid, activeCompany.id, orderId);
            void fsMarkBillingOrderFailed(effectiveTenantUid, activeCompany.id, orderId, 'error');
            reject(new Error(snapErr?.status_message || 'Pembayaran Midtrans gagal diproses.'));
          },
          onClose: () => {
            resolve({ orderId, status: 'CLOSED' });
          },
        });
      });
    }

    throw new Error('Respons transaksi Midtrans Snap tidak lengkap dari server.');
  }, [
    activeCompany,
    mode,
    user,
    effectiveTenantUid,
    verifyProPayment,
    savePendingOrderLocal,
    clearPendingOrderLocal,
    notify,
  ]);

  const setStandardOverride = useCallback(
    (std: AccountingStandard) => {
      setStandardOverrideState(std);
      if (activeCompany) {
        if (mode === 'demo') {
          setDemoStore((prev) => ({
            ...prev,
            companies: prev.companies.map((c) =>
              c.id === activeCompany.id ? { ...c, accountingStandard: std } : c,
            ),
          }));
        } else if (user && userRole === 'owner' && subscription.isProActive) {
          void fsUpdateCompany(effectiveTenantUid, activeCompany.id, { accountingStandard: std })
            .then(() => {
              setCloudCompanies((prev) =>
                prev.map((c) => (c.id === activeCompany.id ? { ...c, accountingStandard: std } : c)),
              );
            })
            .catch((err) => {
              notify('error', formatCloudError(err, 'Gagal menyimpan standar akuntansi.'));
            });
        }
      }
    },
    [activeCompany, mode, user, userRole, effectiveTenantUid, subscription.isProActive, notify],
  );

  const setTaxRegimeOverride = useCallback(
    (regime: TaxRegime) => {
      setTaxRegimeOverrideState(regime);
      if (activeCompany) {
        if (mode === 'demo') {
          setDemoStore((prev) => ({
            ...prev,
            companies: prev.companies.map((c) =>
              c.id === activeCompany.id ? { ...c, taxRegime: regime } : c,
            ),
          }));
        } else if (user && userRole === 'owner' && subscription.isProActive) {
          void fsUpdateCompany(effectiveTenantUid, activeCompany.id, { taxRegime: regime })
            .then(() => {
              setCloudCompanies((prev) =>
                prev.map((c) => (c.id === activeCompany.id ? { ...c, taxRegime: regime } : c)),
              );
            })
            .catch((err) => {
              notify('error', formatCloudError(err, 'Gagal menyimpan rezim pajak.'));
            });
        }
      }
    },
    [activeCompany, mode, user, userRole, effectiveTenantUid, subscription.isProActive, notify],
  );

  const currentActor: AuditActor | undefined = useMemo(() => {
    if (mode === 'auth' && user) {
      return {
        uid: user.uid,
        email: user.email || undefined,
        displayName: user.displayName || undefined,
        role: userRole,
      };
    }
    if (mode === 'demo') {
      return {
        uid: 'demo-user',
        email:
          demoPreviewRole === 'kasir'
            ? 'kasir@nusautility.co.id'
            : demoPreviewRole === 'akuntan'
            ? 'akuntan@nusautility.co.id'
            : 'owner@nusautility.co.id',
        displayName:
          demoPreviewRole === 'kasir'
            ? 'Rizky Pratama (Kasir)'
            : demoPreviewRole === 'akuntan'
            ? 'Siti Rahayu (Akuntan)'
            : 'Budi Santoso (Owner)',
        role: demoPreviewRole,
      };
    }
    return undefined;
  }, [mode, user, userRole, demoPreviewRole]);

  const inviteMember = useCallback(
    async (payload: { displayName: string; email: string; role: 'akuntan' | 'kasir' }): Promise<TenantMember> => {
      if (!activeCompany) throw new Error('Pilih entitas usaha terlebih dahulu.');
      if (userRole !== 'owner') {
        throw new Error('Hanya Owner perusahaan yang dapat mengundang anggota tim.');
      }
      const quota = canAddActiveMember(members, {
        isProActive: subscription.isProActive,
        isTrial: subscription.isTrial,
      });
      if (!quota.allowed) {
        throw new Error(quota.reason || 'Kuota anggota tim untuk paket saat ini sudah penuh.');
      }

      if (mode === 'demo') {
        const emailLower = payload.email.trim().toLowerCase();
        if (members.some((m) => m.email.toLowerCase() === emailLower)) {
          throw new Error(`Email ${emailLower} sudah ada di daftar tim.`);
        }
        const newMem: TenantMember = {
          id: `demo-mem-${Date.now()}`,
          companyId: activeCompany.id,
          tenantOwnerUid: 'demo-owner',
          uid: null,
          email: emailLower,
          displayName: payload.displayName.trim(),
          role: payload.role,
          status: 'invited',
          invitedBy: 'demo-owner',
          invitedAt: new Date().toISOString(),
          joinedAt: null,
        };
        setDemoStore((prev) => ({
          ...prev,
          membersByCompany: {
            ...(prev.membersByCompany ?? {}),
            [activeCompany.id]: [...members, newMem],
          },
        }));
        notify('success', `Undangan peran ${payload.role === 'akuntan' ? 'Akuntan' : 'Kasir'} dikirim ke ${emailLower}.`);
        return newMem;
      }

      if (!user) throw new Error('Silakan masuk terlebih dahulu.');
      try {
        const created = await fsInviteCompanyMember(user, activeCompany, payload);
        setCloudMembers((prev) => [...prev, created]);
        notify('success', `Undangan berhasil dibuat untuk ${created.email}. Minta anggota masuk dengan email tersebut.`);
        return created;
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal mengundang anggota tim.'));
      }
    },
    [activeCompany, userRole, members, subscription.isProActive, subscription.isTrial, mode, user, notify],
  );

  const updateMemberRole = useCallback(
    async (member: TenantMember, nextRole: 'akuntan' | 'kasir') => {
      if (!activeCompany || userRole !== 'owner') {
        throw new Error('Hanya Owner perusahaan yang dapat mengubah peran anggota.');
      }
      const guard = canModifyTargetMember(user?.uid || 'demo-owner', member, 'change_role');
      if (!guard.allowed) throw new Error(guard.reason);

      if (mode === 'demo') {
        setDemoStore((prev) => ({
          ...prev,
          membersByCompany: {
            ...(prev.membersByCompany ?? {}),
            [activeCompany.id]: members.map((m) =>
              m.id === member.id ? { ...m, role: nextRole } : m,
            ),
          },
        }));
        notify('success', `Peran ${member.displayName} diperbarui menjadi ${nextRole === 'akuntan' ? 'Akuntan' : 'Kasir'}.`);
        return;
      }
      if (!user) throw new Error('Silakan masuk terlebih dahulu.');
      try {
        await fsUpdateCompanyMemberRole(effectiveTenantUid, activeCompany.id, member, nextRole);
        setCloudMembers((prev) =>
          prev.map((m) => (m.id === member.id ? { ...m, role: nextRole } : m)),
        );
        notify('success', `Peran ${member.displayName} berhasil diperbarui.`);
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal mengubah peran anggota.'));
      }
    },
    [activeCompany, userRole, user, effectiveTenantUid, mode, members, notify],
  );

  const toggleMemberStatus = useCallback(
    async (member: TenantMember) => {
      if (!activeCompany || userRole !== 'owner') {
        throw new Error('Hanya Owner perusahaan yang dapat mengubah status anggota.');
      }
      const guard = canModifyTargetMember(user?.uid || 'demo-owner', member, 'toggle_status');
      if (!guard.allowed) throw new Error(guard.reason);
      const nextStatus: 'active' | 'disabled' = member.status === 'disabled' ? 'active' : 'disabled';
      if (nextStatus === 'active') {
        const quota = canAddActiveMember(members, {
          isProActive: subscription.isProActive,
          isTrial: subscription.isTrial,
        });
        if (!quota.allowed) {
          throw new Error(quota.reason || 'Kuota anggota aktif penuh.');
        }
      }

      if (mode === 'demo') {
        setDemoStore((prev) => ({
          ...prev,
          membersByCompany: {
            ...(prev.membersByCompany ?? {}),
            [activeCompany.id]: members.map((m) =>
              m.id === member.id ? { ...m, status: nextStatus } : m,
            ),
          },
        }));
        notify('success', `Status ${member.displayName} diubah menjadi ${nextStatus === 'active' ? 'Aktif' : 'Nonaktif'}.`);
        return;
      }
      if (!user) throw new Error('Silakan masuk terlebih dahulu.');
      try {
        await fsToggleCompanyMemberStatus(effectiveTenantUid, activeCompany.id, member, nextStatus);
        setCloudMembers((prev) =>
          prev.map((m) => (m.id === member.id ? { ...m, status: nextStatus } : m)),
        );
        notify('success', `Akses ${member.displayName} telah ${nextStatus === 'active' ? 'diaktifkan kembali' : 'dinonaktifkan'}.`);
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal mengubah status anggota.'));
      }
    },
    [activeCompany, userRole, user, effectiveTenantUid, mode, members, subscription.isProActive, subscription.isTrial, notify],
  );

  const removeMember = useCallback(
    async (member: TenantMember) => {
      if (!activeCompany || userRole !== 'owner') {
        throw new Error('Hanya Owner perusahaan yang dapat menghapus anggota tim.');
      }
      const guard = canModifyTargetMember(user?.uid || 'demo-owner', member, 'remove');
      if (!guard.allowed) throw new Error(guard.reason);

      if (mode === 'demo') {
        setDemoStore((prev) => ({
          ...prev,
          membersByCompany: {
            ...(prev.membersByCompany ?? {}),
            [activeCompany.id]: members.filter((m) => m.id !== member.id),
          },
        }));
        notify('info', `${member.displayName} dihapus dari tim.`);
        return;
      }
      if (!user) throw new Error('Silakan masuk terlebih dahulu.');
      try {
        await fsRemoveCompanyMember(effectiveTenantUid, activeCompany.id, member);
        setCloudMembers((prev) => prev.filter((m) => m.id !== member.id));
        notify('info', `${member.displayName} dihapus dari daftar anggota.`);
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal menghapus anggota tim.'));
      }
    },
    [activeCompany, userRole, user, effectiveTenantUid, mode, members, notify],
  );

  const createCompany = useCallback(
    async (payload: SetupCompanyPayload) => {
      if (mode === 'auth' && userRole !== 'owner') {
        throw new Error('Hanya Owner perusahaan yang dapat mendaftarkan entitas baru.');
      }
      if (mode === 'demo') {
        const companyId = `demo-co-${Date.now()}`;
        const newCo: CompanyProfile = {
          id: companyId,
          name: payload.name.trim(),
          entityType: payload.entityType,
          accountingStandard: payload.accountingStandard,
          inventoryMethod: 'FIFO',
          taxRegime: payload.taxRegime,
          npwp: payload.npwp ?? '',
          nitku: payload.nitku ?? '',
          address: payload.address ?? '',
          phone: payload.phone ?? '',
          email: payload.email ?? '',
          bankName: payload.bankName ?? '',
          bankAccountNo: payload.bankAccountNo ?? '',
          bankAccountHolder: payload.bankAccountHolder ?? '',
          invoiceFooter: payload.invoiceFooter ?? '',
          fiscalYearStartMonth: 1,
        };
        const coa = buildCoaTemplate(payload.entityType).map((tpl, i) => ({
          id: `${companyId}-acc-${i}`,
          companyId,
          ...tpl,
        }));
        const newOwners: CompanyOwner[] = payload.owners.map((o, i) => ({
          id: `${companyId}-own-${i}`,
          companyId,
          ...o,
        }));
        const newJournals: JournalEntry[] = [];
        const totalOpen = round2((payload.openingCash || 0) + (payload.openingBank || 0));
        if (totalOpen > 0) {
          const lines = [];
          if (payload.openingCash > 0) {
            lines.push({ id: `${companyId}-l1`, accountCode: '1101', accountName: 'Kas Operasional', debit: payload.openingCash, credit: 0 });
          }
          if (payload.openingBank > 0) {
            lines.push({ id: `${companyId}-l2`, accountCode: '1102', accountName: 'Bank Operasional', debit: payload.openingBank, credit: 0 });
          }
          lines.push({ id: `${companyId}-l3`, accountCode: '3101', accountName: coa.find((a) => a.code === '3101')?.name ?? 'Modal Disetor', debit: 0, credit: totalOpen });
          newJournals.push({
            id: `${companyId}-jrn-open`,
            companyId,
            entryDate: new Date().toISOString().slice(0, 10),
            referenceType: 'OPENING',
            referenceNo: `OPN-${fiscalYear}-001`,
            description: 'Saldo awal kas & bank operasional',
            lines,
          });
        }
        const newItems: InventoryItem[] = [];

        setDemoStore((prev) => ({
          activeCompanyId: companyId,
          companies: [...prev.companies, newCo],
          accountsByCompany: { ...prev.accountsByCompany, [companyId]: coa },
          ownersByCompany: { ...prev.ownersByCompany, [companyId]: newOwners },
          itemsByCompany: { ...prev.itemsByCompany, [companyId]: newItems },
          batchesByCompany: { ...prev.batchesByCompany, [companyId]: [] },
          journalsByCompany: { ...prev.journalsByCompany, [companyId]: newJournals },
          closingByCompany: { ...prev.closingByCompany, [companyId]: [] },
          stockMovementsByCompany: { ...(prev.stockMovementsByCompany ?? {}), [companyId]: [] },
          membersByCompany: { ...(prev.membersByCompany ?? {}), [companyId]: buildDemoSeedMembers(companyId) },
        }));
        notify('success', `Entitas "${newCo.name}" berhasil didaftarkan.`);
        return;
      }

      if (!user) throw new Error('Silakan masuk terlebih dahulu.');
      try {
        const created = await fsSetupCompany(user.uid, {
          ...payload,
          creatorInfo: {
            email: user.email || undefined,
            displayName: user.displayName || undefined,
          },
        });
        setCloudCompanies((prev) => [...prev, created]);
        setCloudActiveId(created.id);
        notify('success', `Entitas "${created.name}" tersimpan di Firebase Firestore.`);
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal membuat entitas baru.'));
      }
    },
    [mode, userRole, user, fiscalYear, notify],
  );

  const updateCompany = useCallback(
    async (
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
    ) => {
      if (!activeCompany) return;
      if (userRole !== 'owner') {
        throw new Error('Hanya Owner perusahaan yang dapat mengubah pengaturan entitas.');
      }
      if (!guardProAction('Ubah Profil Badan Usaha')) {
        throw new Error('Masa aktif Paket Pro berakhir. Silakan aktifkan Paket Pro untuk melanjutkan.');
      }
      if (mode === 'demo') {
        setDemoStore((prev) => ({
          ...prev,
          companies: prev.companies.map((c) =>
            c.id === activeCompany.id ? { ...c, ...patch } : c,
          ),
        }));
        if (patch.accountingStandard) setStandardOverrideState(patch.accountingStandard);
        if (patch.taxRegime) setTaxRegimeOverrideState(patch.taxRegime);
        notify('success', 'Profil & pengaturan entitas berhasil diperbarui.');
        return;
      }
      if (!user) throw new Error('Silakan masuk terlebih dahulu.');
      try {
        await fsUpdateCompany(effectiveTenantUid, activeCompany.id, patch);
        setCloudCompanies((prev) =>
          prev.map((c) => (c.id === activeCompany.id ? { ...c, ...patch } : c)),
        );
        if (patch.accountingStandard) setStandardOverrideState(patch.accountingStandard);
        if (patch.taxRegime) setTaxRegimeOverrideState(patch.taxRegime);
        notify('success', 'Pengaturan entitas tersimpan di Firebase Firestore.');
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal memperbarui entitas.'));
      }
    },
    [activeCompany, userRole, mode, user, effectiveTenantUid, guardProAction, notify],
  );

  const saveOwners = useCallback(
    async (newOwners: OwnerDraftInput[]) => {
      if (!activeCompany) return;
      if (userRole !== 'owner') {
        throw new Error('Hanya Owner perusahaan yang dapat mengubah komposisi pemilik.');
      }
      if (!guardProAction('Ubah Komposisi Pemilik / Sekutu')) {
        throw new Error('Masa aktif Paket Pro berakhir. Silakan aktifkan Paket Pro untuk melanjutkan.');
      }
      if (newOwners.length === 0) {
        throw new Error('Minimal wajib terdapat 1 pemilik / sekutu.');
      }
      const activeRatioMode = resolveEquityRatioMode(activeCompany.equityRatioMode);
      const skipPctValidation = activeRatioMode === 'AUTO_FROM_CAPITAL';
      const totalPct = round2(newOwners.reduce((s, o) => s + o.profitSharePercentage, 0));
      if (!skipPctValidation && Math.abs(totalPct - 100) > 0.05) {
        throw new Error(`Total porsi bagi hasil pemilik harus 100% (saat ini ${totalPct}%).`);
      }
      if (mode === 'demo') {
        const mapped = newOwners.map((o, idx) => ({
          id: o.id || `demo-owner-${Date.now()}-${idx}`,
          companyId: activeCompany.id,
          ownerName: o.ownerName,
          ownerTaxType: o.ownerTaxType,
          npwpOrNik: o.npwpOrNik,
          role: o.role,
          profitSharePercentage: o.profitSharePercentage,
          capitalContribution: o.capitalContribution,
        }));
        setDemoStore((prev) => ({
          ...prev,
          ownersByCompany: { ...prev.ownersByCompany, [activeCompany.id]: mapped },
        }));
        notify('success', 'Komposisi pemilik / sekutu berhasil disimpan.');
        return;
      }
      if (!user) throw new Error('Silakan masuk terlebih dahulu.');
      try {
        const currentOwners =
          lazyLoadedRef.current.companyId === activeCompany.id && lazyLoadedRef.current.owners
            ? owners
            : await ensureOwnersLoaded();
        const syncedOwners = await fsReplaceOwners(
          effectiveTenantUid,
          activeCompany.id,
          currentOwners,
          newOwners,
          { skipPctValidation },
        );
        setCloudOwners(syncedOwners);
        lazyLoadedRef.current.owners = true;
        notify('success', 'Komposisi pemilik / sekutu tersimpan di Firebase Firestore.');
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal menyimpan pemilik.'));
      }
    },
    [activeCompany, userRole, mode, user, effectiveTenantUid, owners, ensureOwnersLoaded, guardProAction, notify],
  );

  const addInventoryItem = useCallback(
    async (payload: CreateItemPayload) => {
      if (!activeCompany) return;
      if (!hasPermission(userRole, 'inventory', 'create')) {
        throw new Error('Peran Anda tidak memiliki izin untuk menambah SKU.');
      }
      if (!guardProAction('Tambah Master SKU Barang')) {
        throw new Error('Masa aktif Paket Pro berakhir. Silakan aktifkan Paket Pro untuk melanjutkan.');
      }
      const reorderPoint = round2(Math.max(0, Number(payload.reorderPoint ?? 0)));
      if (mode === 'demo') {
        const sku = payload.sku.trim().toUpperCase();
        if (items.some((i) => i.sku === sku)) {
          throw new Error(`SKU ${sku} sudah terdaftar.`);
        }
        const newItem: InventoryItem = {
          id: `demo-item-${Date.now()}`,
          companyId: activeCompany.id,
          sku,
          name: payload.name.trim(),
          unit: payload.unit.trim() || 'Pcs',
          defaultSellingPrice: payload.defaultSellingPrice,
          reorderPoint,
          isActive: payload.isActive !== false,
        };
        setDemoStore((prev) => ({
          ...prev,
          itemsByCompany: {
            ...prev.itemsByCompany,
            [activeCompany.id]: [...(prev.itemsByCompany[activeCompany.id] ?? []), newItem],
          },
        }));
        notify('success', `SKU ${sku} — ${newItem.name} ditambahkan.`);
        return;
      }
      if (!user) throw new Error('Silakan masuk terlebih dahulu.');
      try {
        const createdItem = await fsAddInventoryItem(effectiveTenantUid, activeCompany.id, items, {
          ...payload,
          reorderPoint,
        });
        setCloudItems((prev) =>
          [...prev, createdItem].sort((a, b) => a.sku.localeCompare(b.sku)),
        );
        notify('success', `SKU ${createdItem.sku} ditambahkan.`);
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal menambahkan SKU.'));
      }
    },
    [activeCompany, userRole, mode, user, effectiveTenantUid, items, guardProAction, notify],
  );

  const updateInventoryItem = useCallback(
    async (
      itemId: string,
      patch: Partial<Pick<InventoryItem, 'name' | 'unit' | 'defaultSellingPrice' | 'reorderPoint' | 'isActive'>>,
    ) => {
      if (!activeCompany) return;
      if (!hasPermission(userRole, 'inventory', 'edit_min_stock')) {
        throw new Error('Peran Anda tidak memiliki izin untuk mengubah pengaturan stok barang.');
      }
      if (!guardProAction('Ubah Pengaturan Stok Minimum')) {
        throw new Error('Masa aktif Paket Pro berakhir. Silakan aktifkan Paket Pro untuk melanjutkan.');
      }
      if (mode === 'demo') {
        setDemoStore((prev) => ({
          ...prev,
          itemsByCompany: {
            ...prev.itemsByCompany,
            [activeCompany.id]: (prev.itemsByCompany[activeCompany.id] ?? []).map((i) =>
              i.id === itemId ? { ...i, ...patch } : i,
            ),
          },
        }));
        notify('success', 'Pengaturan stok minimum barang diperbarui.');
        return;
      }
      if (!user) throw new Error('Silakan masuk terlebih dahulu.');
      try {
        await fsUpdateInventoryItem(effectiveTenantUid, activeCompany.id, itemId, patch);
        setCloudItems((prev) =>
          prev.map((item) => (item.id === itemId ? { ...item, ...patch } : item)),
        );
        notify('success', 'Pengaturan stok minimum barang tersimpan.');
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal memperbarui barang.'));
      }
    },
    [activeCompany, userRole, mode, user, effectiveTenantUid, guardProAction, notify],
  );

  const deleteInventoryItem = useCallback(
    async (itemId: string) => {
      if (!activeCompany) return;
      if (!hasPermission(userRole, 'inventory', 'delete')) {
        throw new Error('Peran Anda tidak memiliki izin untuk menghapus SKU.');
      }
      if (!guardProAction('Hapus Master SKU Barang')) {
        throw new Error('Masa aktif Paket Pro berakhir. Silakan aktifkan Paket Pro untuk melanjutkan.');
      }
      const target = items.find((i) => i.id === itemId);
      const check = canDeleteInventoryItem(itemId, batches, stockMovements);
      if (!check.canDelete) {
        throw new Error(check.reason ?? 'SKU memiliki riwayat transaksi sehingga tidak dapat dihapus.');
      }
      if (mode === 'demo') {
        setDemoStore((prev) => ({
          ...prev,
          itemsByCompany: {
            ...prev.itemsByCompany,
            [activeCompany.id]: (prev.itemsByCompany[activeCompany.id] ?? []).filter(
              (i) => i.id !== itemId,
            ),
          },
        }));
        notify('success', `SKU ${target?.sku ?? ''} berhasil dihapus.`);
        return;
      }
      if (!user) throw new Error('Silakan masuk terlebih dahulu.');
      try {
        await fsDeleteInventoryItem(effectiveTenantUid, activeCompany.id, itemId);
        setCloudItems((prev) => prev.filter((item) => item.id !== itemId));
        notify('success', `SKU ${target?.sku ?? ''} berhasil dihapus dari Firebase Firestore.`);
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal menghapus SKU.'));
      }
    },
    [activeCompany, userRole, mode, user, effectiveTenantUid, items, batches, stockMovements, guardProAction, notify],
  );

  const submitStockMovement = useCallback(
    async (payload: CreateStockMovementPayload) => {
      if (!activeCompany) return;
      const requiredAction = payload.direction === 'IN' ? 'stock_in' : 'stock_out';
      if (!hasPermission(userRole, 'inventory', requiredAction)) {
        throw new Error(
          payload.direction === 'IN'
            ? 'Kasir hanya dapat mencatat Barang Keluar. Hubungi Akuntan atau Owner untuk Barang Masuk.'
            : 'Peran Anda tidak memiliki izin mencatat mutasi stok.',
        );
      }
      if (!guardProAction('Catat Mutasi Stok Barang')) {
        throw new Error('Masa aktif Paket Pro berakhir. Silakan aktifkan Paket Pro untuk melanjutkan.');
      }
      assertPeriodUnlocked(payload.movementDate);
      if (mode === 'demo') {
        const item = items.find((i) => i.id === payload.itemId);
        if (!item) throw new Error('SKU barang tidak ditemukan.');
        if (payload.qty <= 0) throw new Error('Kuantitas wajib lebih besar dari 0.');

        const workingBatches = batches.map((b) => ({ ...b }));
        const beforeQty = round2(
          workingBatches.filter((b) => b.itemId === item.id).reduce((s, b) => s + b.qtyRemaining, 0),
        );
        let unitCost = round2(payload.unitCost ?? 0);
        let totalValue = 0;
        let balanceAfter = beforeQty;
        let newJournal: JournalEntry | null = null;
        const shouldPost = payload.postJournal !== false;

        if (payload.direction === 'IN') {
          if (unitCost <= 0) throw new Error('Harga pokok satuan barang masuk wajib lebih besar dari 0.');
          totalValue = round2(payload.qty * unitCost);
          workingBatches.push({
            id: `demo-batch-${Date.now()}`,
            companyId: activeCompany.id,
            itemId: item.id,
            batchCode: `BCH-${item.sku.slice(-3)}-${Date.now().toString().slice(-4)}`,
            receivedDate: payload.movementDate,
            qtyReceived: payload.qty,
            qtyRemaining: payload.qty,
            unitCost,
            referenceNo: payload.referenceNo,
          });
          balanceAfter = round2(beforeQty + payload.qty);
          if (shouldPost) {
            const rawLines = buildStockInJournalLines(totalValue, payload.reason, payload.paymentMethod ?? 'BANK');
            newJournal = {
              id: `demo-jrn-${Date.now()}`,
              companyId: activeCompany.id,
              entryDate: payload.movementDate,
              referenceType: payload.reason === 'PURCHASE' ? 'PURCHASE' : 'MANUAL',
              referenceNo: payload.referenceNo,
              description: payload.notes?.trim() || `Barang masuk (${payload.reason}) — ${item.name} (${payload.qty} ${item.unit})`,
              lines: rawLines.map((l, idx) => ({ id: `dl-${Date.now()}-${idx}`, ...l })),
              counterpartyName: payload.counterpartyName?.trim() || undefined,
              dueDate: payload.dueDate?.trim() || undefined,
              createdByUid: currentActor?.uid,
              createdByEmail: currentActor?.email,
              createdByName: currentActor?.displayName,
              createdByRole: currentActor?.role,
            };
          }
        } else {
          const itemBatches = workingBatches.filter((b) => b.itemId === item.id);
          const fifo = computeFifoConsumption(itemBatches, payload.qty);
          for (const upd of fifo.updatedBatches) {
            const target = workingBatches.find((b) => b.id === upd.id);
            if (target) target.qtyRemaining = upd.qtyRemaining;
          }
          totalValue = round2(fifo.totalCogs);
          unitCost = payload.qty > 0 ? round2(totalValue / payload.qty) : 0;
          balanceAfter = round2(Math.max(0, beforeQty - payload.qty));
          if (shouldPost && totalValue > 0) {
            const rawLines = buildStockOutJournalLines(totalValue, payload.reason, payload.paymentMethod ?? 'CREDIT');
            newJournal = {
              id: `demo-jrn-${Date.now()}`,
              companyId: activeCompany.id,
              entryDate: payload.movementDate,
              referenceType: 'MANUAL',
              referenceNo: payload.referenceNo,
              description: payload.notes?.trim() || `Barang keluar (${payload.reason}) — ${item.name} (${payload.qty} ${item.unit})`,
              lines: rawLines.map((l, idx) => ({ id: `dl-${Date.now()}-${idx}`, ...l })),
              createdByUid: currentActor?.uid,
              createdByEmail: currentActor?.email,
              createdByName: currentActor?.displayName,
              createdByRole: currentActor?.role,
            };
          }
        }

        const movement: StockMovementRecord = {
          id: `demo-mov-${Date.now()}`,
          companyId: activeCompany.id,
          itemId: item.id,
          sku: item.sku,
          itemName: item.name,
          unit: item.unit,
          movementDate: payload.movementDate,
          direction: payload.direction,
          reason: payload.reason,
          referenceNo: payload.referenceNo,
          qty: round2(payload.qty),
          unitCost,
          totalValue,
          balanceAfter,
          notes: payload.notes?.trim() || '',
          journalEntryId: newJournal?.id ?? null,
          createdAt: new Date().toISOString(),
        };

        setDemoStore((prev) => ({
          ...prev,
          batchesByCompany: { ...prev.batchesByCompany, [activeCompany.id]: workingBatches },
          journalsByCompany: {
            ...prev.journalsByCompany,
            [activeCompany.id]: newJournal
              ? [newJournal, ...(prev.journalsByCompany[activeCompany.id] ?? [])]
              : prev.journalsByCompany[activeCompany.id] ?? [],
          },
          stockMovementsByCompany: {
            ...(prev.stockMovementsByCompany ?? {}),
            [activeCompany.id]: [movement, ...(prev.stockMovementsByCompany?.[activeCompany.id] ?? [])],
          },
        }));

        autoSyncFiscalYearForDate(payload.movementDate);
        notify(
          'success',
          `${payload.direction === 'IN' ? 'Barang masuk' : 'Barang keluar'} ${payload.referenceNo} (${payload.qty} ${item.unit} ${item.sku}) tercatat${newJournal ? ' & jurnal diposting.' : '.'}`,
        );
        return;
      }

      if (!user) throw new Error('Silakan masuk terlebih dahulu.');
      try {
        const activeBatches = hasMoreBatches
          ? await ensureAllActiveBatchesLoaded()
          : batches;
        const res = await fsRecordStockMovement(
          effectiveTenantUid,
          activeCompany.id,
          items,
          activeBatches,
          payload,
          currentActor,
        );
        if (res.newBatch) {
          setCloudBatches((prev) => [...prev, res.newBatch!]);
        } else if (res.updatedBatches.length > 0) {
          const updMap = new Map(res.updatedBatches.map((u) => [u.id, u.qtyRemaining]));
          setCloudBatches((prev) =>
            prev
              .map((b) => (updMap.has(b.id) ? { ...b, qtyRemaining: updMap.get(b.id)! } : b))
              .filter((b) => b.qtyRemaining > 0),
          );
        }
        if (res.newJournal) {
          setCloudJournals((prev) =>
            [res.newJournal!, ...prev].sort((a, b) => b.entryDate.localeCompare(a.entryDate)),
          );
        }
        setCloudStockMovements((prev) => [res.newMovement, ...prev]);
        autoSyncFiscalYearForDate(payload.movementDate);
        notify(
          'success',
          `${payload.direction === 'IN' ? 'Barang masuk' : 'Barang keluar'} ${payload.referenceNo} tersimpan ke Firebase Firestore.`,
        );
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal mencatat mutasi stok.'));
      }
    },
    [
      activeCompany,
      userRole,
      mode,
      user,
      effectiveTenantUid,
      currentActor,
      items,
      batches,
      hasMoreBatches,
      ensureAllActiveBatchesLoaded,
      autoSyncFiscalYearForDate,
      guardProAction,
      notify,
    ],
  );

  const submitStockOpname = useCallback(
    async (payload: CreateStockOpnamePayload) => {
      if (!activeCompany) return;
      if (!hasPermission(userRole, 'inventory', 'opname')) {
        throw new Error('Peran Anda tidak memiliki izin melakukan Stok Opname.');
      }
      if (!guardProAction('Catat Stok Opname & Penyesuaian FIFO')) {
        throw new Error('Masa aktif Paket Pro berakhir. Silakan aktifkan Paket Pro untuk melanjutkan.');
      }
      assertPeriodUnlocked(payload.opnameDate);
      if (mode === 'demo') {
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

        const refNo =
          payload.referenceNo?.trim() ||
          `OPN-${payload.opnameDate.replace(/-/g, '')}-${Date.now().toString().slice(-4)}`;
        const workingBatches = batches.map((b) => ({ ...b }));
        if (plan.direction === 'IN') {
          workingBatches.push({
            id: `demo-batch-${Date.now()}`,
            companyId: activeCompany.id,
            itemId: item.id,
            batchCode: `OPN-${item.sku.slice(-3)}-${Date.now().toString().slice(-4)}`,
            receivedDate: payload.opnameDate,
            qtyReceived: round2(plan.varianceQty),
            qtyRemaining: round2(plan.varianceQty),
            unitCost: plan.unitCost,
            referenceNo: refNo,
          });
        } else {
          for (const upd of plan.updatedBatches) {
            const target = workingBatches.find((b) => b.id === upd.id);
            if (target) target.qtyRemaining = upd.qtyRemaining;
          }
        }
        const reasonLabel = STOCK_OPNAME_REASON_LABELS[payload.opnameReason];
        const noteText = payload.notes?.trim() || '';
        const hasDemoJournal = plan.journalLines.length >= 2;
        const newJournal: JournalEntry | null = hasDemoJournal
          ? {
              id: `demo-jrn-${Date.now()}`,
              companyId: activeCompany.id,
              entryDate: payload.opnameDate,
              referenceType: 'OPNAME',
              referenceNo: refNo,
              description: `Stok Opname (${reasonLabel}) — ${item.sku} ${item.name}: Sistem ${plan.systemQty} → Fisik ${plan.physicalQty} ${item.unit} (${plan.varianceQty > 0 ? '+' : ''}${plan.varianceQty})${noteText ? ` · ${noteText}` : ''}`,
              lines: plan.journalLines.map((l, idx) => ({ id: `dl-${Date.now()}-${idx}`, ...l })),
              createdByUid: currentActor?.uid,
              createdByEmail: currentActor?.email,
              createdByName: currentActor?.displayName,
              createdByRole: currentActor?.role,
              createdAt: new Date().toISOString(),
            }
          : null;
        const newMovement: StockMovementRecord = {
          id: `demo-mov-${Date.now()}`,
          companyId: activeCompany.id,
          itemId: item.id,
          sku: item.sku,
          itemName: item.name,
          unit: item.unit,
          movementDate: payload.opnameDate,
          direction: plan.direction,
          reason: plan.movementReason,
          referenceNo: refNo,
          qty: round2(Math.abs(plan.varianceQty)),
          unitCost: plan.unitCost,
          totalValue: plan.totalValue,
          balanceAfter: plan.balanceAfter,
          notes: `${reasonLabel}${noteText ? ` — ${noteText}` : ''}`,
          journalEntryId: newJournal?.id ?? '',
          createdByUid: currentActor?.uid,
          createdByEmail: currentActor?.email,
          createdByName: currentActor?.displayName,
          createdByRole: currentActor?.role,
          createdAt: new Date().toISOString(),
        };
        setDemoStore((prev) => ({
          ...prev,
          batchesByCompany: { ...prev.batchesByCompany, [activeCompany.id]: workingBatches },
          journalsByCompany: newJournal
            ? {
                ...prev.journalsByCompany,
                [activeCompany.id]: [newJournal, ...(prev.journalsByCompany[activeCompany.id] ?? [])],
              }
            : prev.journalsByCompany,
          stockMovementsByCompany: {
            ...(prev.stockMovementsByCompany ?? {}),
            [activeCompany.id]: [newMovement, ...(prev.stockMovementsByCompany?.[activeCompany.id] ?? [])],
          },
        }));
        autoSyncFiscalYearForDate(payload.opnameDate);
        notify(
          'success',
          newJournal
            ? `Stok Opname ${refNo} (${plan.varianceQty > 0 ? '+' : ''}${plan.varianceQty} ${item.unit} ${item.sku}) tercatat & jurnal otomatis diposting.`
            : `Stok Opname ${refNo} (${plan.varianceQty > 0 ? '+' : ''}${plan.varianceQty} ${item.unit} ${item.sku}) tercatat tanpa jurnal (nilai Rp 0).`,
        );
        return;
      }

      if (!user) throw new Error('Silakan masuk terlebih dahulu.');
      try {
        const activeBatches = hasMoreBatches ? await ensureAllActiveBatchesLoaded() : batches;
        const res = await fsRecordStockOpname(
          effectiveTenantUid,
          activeCompany.id,
          items,
          activeBatches,
          payload,
          currentActor,
        );
        if (res.newBatch) {
          setCloudBatches((prev) => [...prev, res.newBatch!]);
        } else if (res.updatedBatches.length > 0) {
          const updMap = new Map(res.updatedBatches.map((u) => [u.id, u.qtyRemaining]));
          setCloudBatches((prev) =>
            prev
              .map((b) => (updMap.has(b.id) ? { ...b, qtyRemaining: updMap.get(b.id)! } : b))
              .filter((b) => b.qtyRemaining > 0),
          );
        }
        if (res.newJournal) {
          setCloudJournals((prev) =>
            [res.newJournal!, ...prev].sort((a, b) => b.entryDate.localeCompare(a.entryDate)),
          );
        }
        setCloudStockMovements((prev) => [res.newMovement, ...prev]);
        autoSyncFiscalYearForDate(payload.opnameDate);
        notify(
          'success',
          res.newJournal
            ? `Stok Opname ${res.newJournal.referenceNo} berhasil disimpan ke Firestore & jurnal diposting.`
            : `Stok Opname ${res.newMovement.referenceNo} berhasil disimpan ke Firestore (tanpa jurnal karena nilai Rp 0).`,
        );
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal mencatat Stok Opname.'));
      }
    },
    [
      activeCompany,
      userRole,
      mode,
      user,
      effectiveTenantUid,
      currentActor,
      items,
      batches,
      hasMoreBatches,
      ensureAllActiveBatchesLoaded,
      autoSyncFiscalYearForDate,
      guardProAction,
      notify,
    ],
  );

  const submitSalesReturn = useCallback(
    async (payload: CreateSalesReturnPayload) => {
      if (!activeCompany) return;
      if (!hasPermission(userRole, 'sales', 'return')) {
        throw new Error('Peran Anda tidak memiliki izin mencatat Retur Penjualan.');
      }
      if (!guardProAction('Catat Retur Penjualan')) {
        throw new Error('Masa aktif Paket Pro berakhir. Silakan aktifkan Paket Pro untuk melanjutkan.');
      }
      assertPeriodUnlocked(payload.returnDate);
      const validLines = payload.lines.filter((l) => l.qty > 0);
      if (validLines.length === 0) {
        throw new Error('Masukkan minimal 1 item dengan kuantitas retur > 0.');
      }

      if (mode === 'demo') {
        const refNo =
          payload.referenceNo?.trim() ||
          `RJL-${payload.returnDate.replace(/-/g, '')}-${Date.now().toString().slice(-4)}`;
        const workingBatches = batches.map((b) => ({ ...b }));
        const newMovements: StockMovementRecord[] = [];
        const journalId = `demo-jrn-${Date.now()}`;
        const nowIso = new Date().toISOString();
        let totalRev = 0;
        let totalCogs = 0;
        const parts: string[] = [];

        for (let idx = 0; idx < validLines.length; idx++) {
          const line = validLines[idx];
          const item = items.find((i) => i.id === line.itemId || i.sku.toUpperCase() === line.sku.toUpperCase());
          if (!item) throw new Error(`SKU ${line.sku} tidak ditemukan.`);
          const qtyRounded = round2(line.qty);
          const revPart = round2(qtyRounded * line.unitPrice);
          const cogsUnit = line.unitCogs > 0 ? round2(line.unitCogs) : 0;
          const cogsPart = round2(qtyRounded * cogsUnit);
          totalRev = round2(totalRev + revPart);
          totalCogs = round2(totalCogs + cogsPart);
          parts.push(`${item.sku} (${qtyRounded} ${item.unit})`);

          const currentStock = round2(
            workingBatches.filter((b) => b.itemId === item.id).reduce((s, b) => s + b.qtyRemaining, 0),
          );
          if (cogsUnit > 0) {
            workingBatches.push({
              id: `demo-batch-${Date.now()}-${idx}`,
              companyId: activeCompany.id,
              itemId: item.id,
              batchCode: `RJL-${item.sku.slice(-3)}-${Date.now().toString().slice(-4)}`,
              receivedDate: payload.returnDate,
              qtyReceived: qtyRounded,
              qtyRemaining: qtyRounded,
              unitCost: cogsUnit,
              referenceNo: refNo,
            });
          }
          newMovements.push({
            id: `demo-mov-${Date.now()}-${idx}`,
            companyId: activeCompany.id,
            itemId: item.id,
            sku: item.sku,
            itemName: item.name,
            unit: item.unit,
            movementDate: payload.returnDate,
            direction: 'IN',
            reason: 'RETURN_IN',
            referenceNo: refNo,
            qty: qtyRounded,
            unitCost: cogsUnit,
            totalValue: cogsPart,
            balanceAfter: round2(currentStock + qtyRounded),
            notes: `Retur faktur ${payload.sourceJournal.referenceNo}${payload.notes?.trim() ? ` — ${payload.notes.trim()}` : ''}`,
            journalEntryId: journalId,
            sourceJournalId: payload.sourceJournal.id,
            createdByUid: currentActor?.uid,
            createdByEmail: currentActor?.email,
            createdByName: currentActor?.displayName,
            createdByRole: currentActor?.role,
            createdAt: nowIso,
          });
        }

        const rawLines = buildSalesReturnJournalLines(totalRev, totalCogs, payload.paymentMethod);
        const newJournal: JournalEntry = {
          id: journalId,
          companyId: activeCompany.id,
          entryDate: payload.returnDate,
          referenceType: 'SALES_RETURN',
          referenceNo: refNo,
          description: `Retur penjualan atas faktur ${payload.sourceJournal.referenceNo} — ${parts.join(', ')}${payload.notes?.trim() ? ` · ${payload.notes.trim()}` : ''}`,
          lines: rawLines.map((l, idx) => ({ id: `dl-${Date.now()}-${idx}`, ...l })),
          counterpartyName: payload.sourceJournal.counterpartyName,
          settlementTargetId:
            payload.paymentMethod === 'CREDIT' ? payload.sourceJournal.id : undefined,
          createdByUid: currentActor?.uid,
          createdByEmail: currentActor?.email,
          createdByName: currentActor?.displayName,
          createdByRole: currentActor?.role,
          createdAt: nowIso,
        };

        setDemoStore((prev) => ({
          ...prev,
          batchesByCompany: { ...prev.batchesByCompany, [activeCompany.id]: workingBatches },
          journalsByCompany: {
            ...prev.journalsByCompany,
            [activeCompany.id]: [newJournal, ...(prev.journalsByCompany[activeCompany.id] ?? [])],
          },
          stockMovementsByCompany: {
            ...(prev.stockMovementsByCompany ?? {}),
            [activeCompany.id]: [
              ...newMovements,
              ...(prev.stockMovementsByCompany?.[activeCompany.id] ?? []),
            ],
          },
        }));
        autoSyncFiscalYearForDate(payload.returnDate);
        notify('success', `Retur penjualan ${refNo} tercatat. Stok FIFO & jurnal balik otomatis diposting.`);
        return;
      }

      if (!user) throw new Error('Silakan masuk terlebih dahulu.');
      try {
        const activeBatches = hasMoreBatches ? await ensureAllActiveBatchesLoaded() : batches;
        const res = await fsRecordSalesReturn(
          effectiveTenantUid,
          activeCompany.id,
          items,
          activeBatches,
          payload,
          currentActor,
        );
        if (res.newBatches.length > 0) {
          setCloudBatches((prev) => [...prev, ...res.newBatches]);
        }
        setCloudJournals((prev) =>
          [res.newJournal, ...prev].sort((a, b) => b.entryDate.localeCompare(a.entryDate)),
        );
        setCloudStockMovements((prev) => [...res.newMovements, ...prev]);
        autoSyncFiscalYearForDate(payload.returnDate);
        notify('success', `Retur penjualan ${res.newJournal.referenceNo} berhasil disimpan ke Firestore.`);
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal mencatat retur penjualan.'));
      }
    },
    [
      activeCompany,
      userRole,
      mode,
      user,
      effectiveTenantUid,
      currentActor,
      items,
      batches,
      hasMoreBatches,
      ensureAllActiveBatchesLoaded,
      autoSyncFiscalYearForDate,
      guardProAction,
      notify,
    ],
  );

  const submitPurchaseReturn = useCallback(
    async (payload: CreatePurchaseReturnPayload) => {
      if (!activeCompany) return;
      if (!hasPermission(userRole, 'purchases', 'return')) {
        throw new Error('Peran Anda tidak memiliki izin mencatat Retur Pembelian.');
      }
      if (!guardProAction('Catat Retur Pembelian')) {
        throw new Error('Masa aktif Paket Pro berakhir. Silakan aktifkan Paket Pro untuk melanjutkan.');
      }
      assertPeriodUnlocked(payload.returnDate);
      const { batch } = payload;
      const qtyRounded = round2(payload.qty);
      if (qtyRounded <= 0) throw new Error('Kuantitas retur pembelian wajib lebih besar dari 0.');
      if (qtyRounded > batch.qtyRemaining + 0.0001) {
        throw new Error(`Qty retur (${qtyRounded}) melebihi sisa stok layer (${batch.qtyRemaining}).`);
      }
      const sourcePurchaseJournal =
        journals.find(
          (j) =>
            j.referenceType === 'PURCHASE' &&
            j.referenceNo.toUpperCase() === batch.referenceNo.toUpperCase(),
        ) ?? null;

      if (mode === 'demo') {
        const item = items.find((i) => i.id === batch.itemId);
        if (!item) throw new Error('SKU barang tidak ditemukan.');
        const refNo =
          payload.referenceNo?.trim() ||
          `RBL-${payload.returnDate.replace(/-/g, '')}-${Date.now().toString().slice(-4)}`;
        const nextQtyRemaining = round2(Math.max(0, batch.qtyRemaining - qtyRounded));
        const totalCost = round2(qtyRounded * batch.unitCost);
        const beforeStock = round2(
          batches.filter((b) => b.itemId === item.id).reduce((s, b) => s + b.qtyRemaining, 0),
        );
        const workingBatches = batches.map((b) =>
          b.id === batch.id ? { ...b, qtyRemaining: nextQtyRemaining } : b,
        );
        const rawLines = buildPurchaseReturnJournalLines(totalCost, payload.paymentMethod);
        const journalId = `demo-jrn-${Date.now()}`;
        const nowIso = new Date().toISOString();
        const newJournal: JournalEntry = {
          id: journalId,
          companyId: activeCompany.id,
          entryDate: payload.returnDate,
          referenceType: 'PURCHASE_RETURN',
          referenceNo: refNo,
          description: `Retur pembelian batch ${batch.batchCode} (${batch.referenceNo}) — ${item.sku} ${qtyRounded} ${item.unit}${payload.notes?.trim() ? ` · ${payload.notes.trim()}` : ''}`,
          lines: rawLines.map((l, idx) => ({ id: `dl-${Date.now()}-${idx}`, ...l })),
          counterpartyName: sourcePurchaseJournal?.counterpartyName,
          settlementTargetId:
            payload.paymentMethod === 'CREDIT' && sourcePurchaseJournal
              ? sourcePurchaseJournal.id
              : undefined,
          createdByUid: currentActor?.uid,
          createdByEmail: currentActor?.email,
          createdByName: currentActor?.displayName,
          createdByRole: currentActor?.role,
          createdAt: nowIso,
        };
        const newMovement: StockMovementRecord = {
          id: `demo-mov-${Date.now()}`,
          companyId: activeCompany.id,
          itemId: item.id,
          sku: item.sku,
          itemName: item.name,
          unit: item.unit,
          movementDate: payload.returnDate,
          direction: 'OUT',
          reason: 'RETURN_OUT',
          referenceNo: refNo,
          qty: qtyRounded,
          unitCost: round2(batch.unitCost),
          totalValue: totalCost,
          balanceAfter: round2(Math.max(0, beforeStock - qtyRounded)),
          notes: `Retur pembelian ${batch.batchCode}${payload.notes?.trim() ? ` — ${payload.notes.trim()}` : ''}`,
          journalEntryId: journalId,
          sourceBatchId: batch.id,
          sourceJournalId: sourcePurchaseJournal?.id ?? null,
          createdByUid: currentActor?.uid,
          createdByEmail: currentActor?.email,
          createdByName: currentActor?.displayName,
          createdByRole: currentActor?.role,
          createdAt: nowIso,
        };
        setDemoStore((prev) => ({
          ...prev,
          batchesByCompany: { ...prev.batchesByCompany, [activeCompany.id]: workingBatches },
          journalsByCompany: {
            ...prev.journalsByCompany,
            [activeCompany.id]: [newJournal, ...(prev.journalsByCompany[activeCompany.id] ?? [])],
          },
          stockMovementsByCompany: {
            ...(prev.stockMovementsByCompany ?? {}),
            [activeCompany.id]: [newMovement, ...(prev.stockMovementsByCompany?.[activeCompany.id] ?? [])],
          },
        }));
        autoSyncFiscalYearForDate(payload.returnDate);
        notify('success', `Retur pembelian ${refNo} tercatat. Layer FIFO & jurnal balik otomatis diposting.`);
        return;
      }

      if (!user) throw new Error('Silakan masuk terlebih dahulu.');
      try {
        const activeBatches = hasMoreBatches ? await ensureAllActiveBatchesLoaded() : batches;
        const res = await fsRecordPurchaseReturn(
          effectiveTenantUid,
          activeCompany.id,
          items,
          activeBatches,
          { ...payload, sourcePurchaseJournal },
          currentActor,
        );
        setCloudBatches((prev) =>
          prev
            .map((b) => (b.id === res.updatedBatch.id ? { ...b, qtyRemaining: res.updatedBatch.qtyRemaining } : b))
            .filter((b) => b.qtyRemaining > 0),
        );
        setCloudJournals((prev) =>
          [res.newJournal, ...prev].sort((a, b) => b.entryDate.localeCompare(a.entryDate)),
        );
        setCloudStockMovements((prev) => [res.newMovement, ...prev]);
        autoSyncFiscalYearForDate(payload.returnDate);
        notify('success', `Retur pembelian ${res.newJournal.referenceNo} berhasil disimpan ke Firestore.`);
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal mencatat retur pembelian.'));
      }
    },
    [
      activeCompany,
      userRole,
      mode,
      user,
      effectiveTenantUid,
      currentActor,
      items,
      batches,
      journals,
      hasMoreBatches,
      ensureAllActiveBatchesLoaded,
      autoSyncFiscalYearForDate,
      guardProAction,
      notify,
    ],
  );

  const submitPurchase = useCallback(
    async (payload: CreatePurchasePayload) => {
      if (!activeCompany) return;
      if (!hasPermission(userRole, 'purchases', 'create')) {
        throw new Error('Peran Anda tidak memiliki izin mencatat pembelian stok.');
      }
      if (!guardProAction('Catat Pembelian Stok FIFO')) {
        throw new Error('Masa aktif Paket Pro berakhir. Silakan aktifkan Paket Pro untuk melanjutkan.');
      }
      assertPeriodUnlocked(payload.entryDate);
      if (mode === 'demo') {
        const item = items.find((i) => i.id === payload.itemId);
        if (!item) throw new Error('Barang tidak ditemukan.');
        const beforeQty = round2(
          batches.filter((b) => b.itemId === item.id).reduce((s, b) => s + b.qtyRemaining, 0),
        );
        const totalCost = round2(payload.qty * payload.unitCost);
        const batch: InventoryBatch = {
          id: `demo-batch-${Date.now()}`,
          companyId: activeCompany.id,
          itemId: item.id,
          batchCode: `BCH-${item.sku.slice(-3)}-${Date.now().toString().slice(-4)}`,
          receivedDate: payload.entryDate,
          qtyReceived: payload.qty,
          qtyRemaining: payload.qty,
          unitCost: payload.unitCost,
          referenceNo: payload.referenceNo,
        };
        const counterpartyName = payload.counterpartyName?.trim() || undefined;
        const dueDate = payload.dueDate?.trim() || undefined;
        const rawLines = buildPurchaseJournalLines(totalCost, payload.paymentMethod);
        const entry: JournalEntry = {
          id: `demo-jrn-${Date.now()}`,
          companyId: activeCompany.id,
          entryDate: payload.entryDate,
          referenceType: 'PURCHASE',
          referenceNo: payload.referenceNo,
          description:
            payload.description?.trim() ||
            `Pembelian stok ${item.name} (${payload.qty} ${item.unit} @ Rp ${Math.round(payload.unitCost).toLocaleString('id-ID')})${counterpartyName ? ` — ${counterpartyName}` : ''}`,
          lines: rawLines.map((l, idx) => ({ id: `dl-${Date.now()}-${idx}`, ...l })),
          counterpartyName,
          dueDate,
          createdByUid: currentActor?.uid,
          createdByEmail: currentActor?.email,
          createdByName: currentActor?.displayName,
          createdByRole: currentActor?.role,
        };
        const movement: StockMovementRecord = {
          id: `demo-mov-${Date.now()}`,
          companyId: activeCompany.id,
          itemId: item.id,
          sku: item.sku,
          itemName: item.name,
          unit: item.unit,
          movementDate: payload.entryDate,
          direction: 'IN',
          reason: 'PURCHASE',
          referenceNo: payload.referenceNo,
          qty: round2(payload.qty),
          unitCost: round2(payload.unitCost),
          totalValue: totalCost,
          balanceAfter: round2(beforeQty + payload.qty),
          notes: payload.description?.trim() || `Pembelian stok ${item.name}`,
          journalEntryId: entry.id,
          createdAt: new Date().toISOString(),
        };
        setDemoStore((prev) => ({
          ...prev,
          batchesByCompany: {
            ...prev.batchesByCompany,
            [activeCompany.id]: [...(prev.batchesByCompany[activeCompany.id] ?? []), batch],
          },
          journalsByCompany: {
            ...prev.journalsByCompany,
            [activeCompany.id]: [entry, ...(prev.journalsByCompany[activeCompany.id] ?? [])],
          },
          stockMovementsByCompany: {
            ...(prev.stockMovementsByCompany ?? {}),
            [activeCompany.id]: [movement, ...(prev.stockMovementsByCompany?.[activeCompany.id] ?? [])],
          },
        }));
        autoSyncFiscalYearForDate(payload.entryDate);
        notify('success', `Pembelian ${payload.referenceNo} berhasil diposting. Layer FIFO & jurnal diperbarui.`);
        return;
      }

      if (!user) throw new Error('Silakan masuk terlebih dahulu.');
      try {
        const activeBatches = hasMoreBatches
          ? await ensureAllActiveBatchesLoaded()
          : batches;
        const res = await fsRecordPurchase(
          effectiveTenantUid,
          activeCompany.id,
          items,
          activeBatches,
          payload,
          currentActor,
        );
        setCloudBatches((prev) => [...prev, res.newBatch]);
        setCloudJournals((prev) =>
          [res.newJournal, ...prev].sort((a, b) => b.entryDate.localeCompare(a.entryDate)),
        );
        setCloudStockMovements((prev) => [res.newMovement, ...prev]);
        autoSyncFiscalYearForDate(payload.entryDate);
        notify('success', `Pembelian ${payload.referenceNo} & jurnal FIFO berhasil diposting.`);
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal mencatat pembelian.'));
      }
    },
    [
      activeCompany,
      userRole,
      mode,
      user,
      effectiveTenantUid,
      currentActor,
      items,
      batches,
      hasMoreBatches,
      ensureAllActiveBatchesLoaded,
      autoSyncFiscalYearForDate,
      guardProAction,
      notify,
    ],
  );

  const submitSale = useCallback(
    async (payload: CreateSalePayload): Promise<JournalEntry | null> => {
      if (!activeCompany) return null;
      if (!hasPermission(userRole, 'sales', 'create')) {
        throw new Error('Akuntan memiliki akses lihat saja (read-only) pada modul Penjualan POS.');
      }
      if (!guardProAction('Terbitkan Faktur Penjualan POS')) {
        throw new Error('Masa aktif Paket Pro berakhir. Silakan aktifkan Paket Pro untuk melanjutkan.');
      }
      assertPeriodUnlocked(payload.entryDate);
      if (mode === 'demo') {
        let totalRev = 0;
        let totalCogs = 0;
        const workingBatches = batches.map((b) => ({ ...b }));
        const names: string[] = [];
        const lineItems: JournalSaleLineItem[] = [];
        const newMovements: StockMovementRecord[] = [];
        const jrnId = `demo-jrn-${Date.now()}`;

        for (const reqItem of payload.items) {
          const item = items.find((i) => i.sku.toUpperCase() === reqItem.sku.toUpperCase());
          if (!item) throw new Error(`SKU ${reqItem.sku} tidak ditemukan.`);
          const itemBatches = workingBatches.filter((b) => b.itemId === item.id);
          const beforeQty = round2(itemBatches.reduce((s, b) => s + b.qtyRemaining, 0));
          const fifo = computeFifoConsumption(itemBatches, reqItem.qty);
          for (const upd of fifo.updatedBatches) {
            const target = workingBatches.find((b) => b.id === upd.id);
            if (target) target.qtyRemaining = upd.qtyRemaining;
          }
          totalRev += round2(reqItem.qty * reqItem.unitPrice);
          totalCogs += fifo.totalCogs;
          names.push(`${item.name} (${reqItem.qty} ${item.unit})`);
          lineItems.push({
            sku: item.sku,
            itemName: item.name,
            qty: round2(reqItem.qty),
            unit: item.unit,
            unitPrice: round2(Math.max(0, reqItem.unitPrice)),
          });
          newMovements.push({
            id: `demo-mov-${Date.now()}-${item.sku}`,
            companyId: activeCompany.id,
            itemId: item.id,
            sku: item.sku,
            itemName: item.name,
            unit: item.unit,
            movementDate: payload.entryDate,
            direction: 'OUT',
            reason: 'SALE',
            referenceNo: payload.invoiceNo,
            qty: round2(reqItem.qty),
            unitCost: reqItem.qty > 0 ? round2(fifo.totalCogs / reqItem.qty) : 0,
            totalValue: round2(fifo.totalCogs),
            balanceAfter: round2(Math.max(0, beforeQty - reqItem.qty)),
            notes: payload.description?.trim() || 'Penjualan stok (POS / Faktur)',
            journalEntryId: jrnId,
            createdAt: new Date().toISOString(),
          });
        }

        const counterpartyName = payload.counterpartyName?.trim() || undefined;
        const counterpartyPhone = payload.counterpartyPhone?.trim() || undefined;
        const dueDate = payload.dueDate?.trim() || undefined;
        const cashReceived =
          payload.paymentMethod === 'CASH' &&
          typeof payload.cashReceived === 'number' &&
          Number.isFinite(payload.cashReceived) &&
          payload.cashReceived > 0
            ? round2(payload.cashReceived)
            : undefined;
        const changeAmount =
          cashReceived !== undefined ? round2(Math.max(0, cashReceived - totalRev)) : undefined;

        const rawLines = buildSaleJournalLines(totalRev, totalCogs, payload.paymentMethod);
        const entry: JournalEntry = {
          id: jrnId,
          companyId: activeCompany.id,
          entryDate: payload.entryDate,
          referenceType: 'SALE',
          referenceNo: payload.invoiceNo,
          description:
            payload.description?.trim() ||
            `Penjualan stok ${names.join(', ')}${counterpartyName ? ` — ${counterpartyName}` : ''}`,
          lines: rawLines.map((l, idx) => ({ id: `dl-${Date.now()}-${idx}`, ...l })),
          lineItems,
          counterpartyName,
          counterpartyPhone,
          dueDate,
          cashReceived,
          changeAmount,
          createdByUid: currentActor?.uid,
          createdByEmail: currentActor?.email,
          createdByName: currentActor?.displayName,
          createdByRole: currentActor?.role,
          createdAt: new Date().toISOString(),
        };
        setDemoStore((prev) => ({
          ...prev,
          batchesByCompany: { ...prev.batchesByCompany, [activeCompany.id]: workingBatches },
          journalsByCompany: {
            ...prev.journalsByCompany,
            [activeCompany.id]: [entry, ...(prev.journalsByCompany[activeCompany.id] ?? [])],
          },
          stockMovementsByCompany: {
            ...(prev.stockMovementsByCompany ?? {}),
            [activeCompany.id]: [...newMovements, ...(prev.stockMovementsByCompany?.[activeCompany.id] ?? [])],
          },
        }));
        autoSyncFiscalYearForDate(payload.entryDate);
        notify(
          'success',
          `Penjualan ${payload.invoiceNo} diposting. 4 baris jurnal & HPP FIFO Rp ${Math.round(totalCogs).toLocaleString('id-ID')} otomatis tercatat.`,
        );
        return entry;
      }

      if (!user) throw new Error('Silakan masuk terlebih dahulu.');
      try {
        const activeBatches = hasMoreBatches
          ? await ensureAllActiveBatchesLoaded()
          : batches;
        const res = await fsRecordSale(
          effectiveTenantUid,
          activeCompany.id,
          items,
          activeBatches,
          payload,
          currentActor,
        );
        const updMap = new Map(res.updatedBatches.map((u) => [u.id, u.qtyRemaining]));
        setCloudBatches((prev) =>
          prev
            .map((b) => (updMap.has(b.id) ? { ...b, qtyRemaining: updMap.get(b.id)! } : b))
            .filter((b) => b.qtyRemaining > 0),
        );
        setCloudJournals((prev) =>
          [res.newJournal, ...prev].sort((a, b) => b.entryDate.localeCompare(a.entryDate)),
        );
        setCloudStockMovements((prev) => [...res.newMovements, ...prev]);
        autoSyncFiscalYearForDate(payload.entryDate);
        notify(
          'success',
          `Penjualan ${payload.invoiceNo} diposting. 4 baris jurnal & HPP FIFO Rp ${Math.round(res.totalCogs).toLocaleString('id-ID')} otomatis tercatat.`,
        );
        return res.newJournal;
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal mencatat penjualan.'));
      }
    },
    [
      activeCompany,
      userRole,
      mode,
      user,
      effectiveTenantUid,
      currentActor,
      batches,
      items,
      hasMoreBatches,
      ensureAllActiveBatchesLoaded,
      autoSyncFiscalYearForDate,
      guardProAction,
      notify,
    ],
  );

  const submitExpense = useCallback(
    async (payload: CreateExpensePayload) => {
      if (!activeCompany) return;
      if (!hasPermission(userRole, 'expenses', 'create')) {
        throw new Error('Peran Anda tidak memiliki izin mencatat beban / pendapatan lainnya.');
      }
      if (!guardProAction('Catat Biaya & Pendapatan Lainnya')) {
        throw new Error('Masa aktif Paket Pro berakhir. Silakan aktifkan Paket Pro untuk melanjutkan.');
      }
      assertPeriodUnlocked(payload.entryDate);
      if (mode === 'demo') {
        const target = accounts.find((a) => a.code === payload.accountCode);
        if (!target) throw new Error(`Kode akun ${payload.accountCode} tidak ditemukan.`);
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
        const entry: JournalEntry = {
          id: `demo-jrn-${Date.now()}`,
          companyId: activeCompany.id,
          entryDate: payload.entryDate,
          referenceType: isRev ? 'OTHER_INCOME' : 'EXPENSE',
          referenceNo: payload.referenceNo,
          description: payload.description,
          lines: rawLines.map((l, idx) => ({ id: `dl-${Date.now()}-${idx}`, ...l })),
          createdByUid: currentActor?.uid,
          createdByEmail: currentActor?.email,
          createdByName: currentActor?.displayName,
          createdByRole: currentActor?.role,
        };
        setDemoStore((prev) => ({
          ...prev,
          journalsByCompany: {
            ...prev.journalsByCompany,
            [activeCompany.id]: [entry, ...(prev.journalsByCompany[activeCompany.id] ?? [])],
          },
        }));
        autoSyncFiscalYearForDate(payload.entryDate);
        notify('success', `Jurnal ${payload.referenceNo} berhasil diposting dengan tag pajak otomatis.`);
        return;
      }

      if (!user) throw new Error('Silakan masuk terlebih dahulu.');
      try {
        const newJournal = await fsRecordExpense(
          effectiveTenantUid,
          activeCompany.id,
          accounts,
          payload,
          currentActor,
        );
        setCloudJournals((prev) =>
          [newJournal, ...prev].sort((a, b) => b.entryDate.localeCompare(a.entryDate)),
        );
        autoSyncFiscalYearForDate(payload.entryDate);
        notify('success', `Transaksi ${payload.referenceNo} berhasil diposting ke Buku Besar.`);
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal mencatat transaksi.'));
      }
    },
    [activeCompany, userRole, mode, user, effectiveTenantUid, currentActor, accounts, autoSyncFiscalYearForDate, guardProAction, notify],
  );

  const submitCapitalContribution = useCallback(
    async (payload: CreateCapitalContributionPayload) => {
      if (!activeCompany) return;
      if (userRole !== 'owner') {
        throw new Error('Hanya Owner perusahaan yang dapat mencatat setoran modal pemilik.');
      }
      if (!guardProAction('Catat Saldo Awal & Setoran Modal')) {
        throw new Error('Masa aktif Paket Pro berakhir. Silakan aktifkan Paket Pro untuk melanjutkan.');
      }
      assertPeriodUnlocked(payload.entryDate);
      const matchedOwner = payload.ownerId
        ? owners.find((o) => o.id === payload.ownerId)
        : undefined;
      const capitalOwnerId = matchedOwner?.id || payload.ownerId || undefined;
      const capitalOwnerName = matchedOwner?.ownerName || payload.ownerName || undefined;

      if (mode === 'demo') {
        const capitalAccountName =
          accounts.find((a) => a.code === '3101')?.name ?? 'Modal Disetor Pemegang Saham';
        const rawLines = buildCapitalContributionJournalLines({
          cashAmount: payload.cashAmount,
          bankAmount: payload.bankAmount,
          capitalAccountName,
        });
        const entry: JournalEntry = {
          id: `demo-jrn-${Date.now()}`,
          companyId: activeCompany.id,
          entryDate: payload.entryDate,
          referenceType: payload.referenceType,
          referenceNo: payload.referenceNo,
          description: payload.description,
          lines: rawLines.map((l, idx) => ({ id: `dl-${Date.now()}-${idx}`, ...l })),
          capitalOwnerId,
          capitalOwnerName,
          createdByUid: currentActor?.uid,
          createdByEmail: currentActor?.email,
          createdByName: currentActor?.displayName,
          createdByRole: currentActor?.role,
        };
        setDemoStore((prev) => ({
          ...prev,
          journalsByCompany: {
            ...prev.journalsByCompany,
            [activeCompany.id]: [entry, ...(prev.journalsByCompany[activeCompany.id] ?? [])],
          },
        }));
        autoSyncFiscalYearForDate(payload.entryDate);
        notify(
          'success',
          `${payload.referenceType === 'OPENING' ? 'Saldo awal' : 'Tambahan modal disetor'} ${payload.referenceNo} berhasil diposting ke Buku Besar.`,
        );
        return;
      }

      if (!user) throw new Error('Silakan masuk terlebih dahulu.');
      try {
        const newJournal = await fsRecordCapitalContribution(
          effectiveTenantUid,
          activeCompany.id,
          accounts,
          {
            ...payload,
            ownerId: capitalOwnerId,
            ownerName: capitalOwnerName,
          },
          currentActor,
        );
        setCloudJournals((prev) => {
          const next = [newJournal, ...prev].sort((a, b) => b.entryDate.localeCompare(a.entryDate));
          journalsRef.current = next;
          return next;
        });
        autoSyncFiscalYearForDate(payload.entryDate);
        notify(
          'success',
          `${payload.referenceType === 'OPENING' ? 'Saldo awal' : 'Tambahan modal disetor'} ${payload.referenceNo} berhasil diposting ke Buku Besar.`,
        );
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal mencatat setoran modal.'));
      }
    },
    [activeCompany, userRole, mode, user, effectiveTenantUid, currentActor, accounts, owners, autoSyncFiscalYearForDate, guardProAction, notify],
  );

  const submitSubLedgerSettlement = useCallback(
    async (payload: CreateSubLedgerSettlementPayload) => {
      if (!activeCompany) return;
      const permAction = payload.type === 'PAYABLE' ? 'settle_payable' : 'settle_receivable';
      if (!hasPermission(userRole, 'payables_receivables', permAction)) {
        throw new Error(
          payload.type === 'PAYABLE'
            ? 'Kasir hanya dapat mengelola Piutang Pelanggan (1201), bukan Utang Supplier.'
            : 'Peran Anda tidak memiliki izin mencatat pelunasan.',
        );
      }
      const actionLabel =
        payload.type === 'PAYABLE' ? 'Catat Pembayaran Utang' : 'Terima Pembayaran Piutang';
      if (!guardProAction(actionLabel)) {
        throw new Error('Masa aktif Paket Pro berakhir. Silakan aktifkan Paket Pro untuk melanjutkan.');
      }
      assertPeriodUnlocked(payload.entryDate);

      if (mode === 'demo') {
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

        const counterpartyName = payload.counterpartyName?.trim() || undefined;
        const settlementTargetId = payload.targetJournalId?.trim() || undefined;
        const defaultDesc =
          payload.type === 'PAYABLE'
            ? `Pembayaran utang usaha ${payload.targetReferenceNo || ''} ${counterpartyName ? `ke ${counterpartyName}` : ''}`.trim()
            : `Penerimaan pelunasan piutang ${payload.targetReferenceNo || ''} ${counterpartyName ? `dari ${counterpartyName}` : ''}`.trim();

        const entry: JournalEntry = {
          id: `demo-jrn-${Date.now()}`,
          companyId: activeCompany.id,
          entryDate: payload.entryDate,
          referenceType: payload.type === 'PAYABLE' ? 'AP_PAYMENT' : 'AR_PAYMENT',
          referenceNo: payload.referenceNo.trim(),
          description: payload.description?.trim() || defaultDesc,
          lines: rawLines.map((l, idx) => ({ id: `dl-${Date.now()}-${idx}`, ...l })),
          counterpartyName,
          settlementTargetId,
          createdByUid: currentActor?.uid,
          createdByEmail: currentActor?.email,
          createdByName: currentActor?.displayName,
          createdByRole: currentActor?.role,
        };

        setDemoStore((prev) => ({
          ...prev,
          journalsByCompany: {
            ...prev.journalsByCompany,
            [activeCompany.id]: [entry, ...(prev.journalsByCompany[activeCompany.id] ?? [])],
          },
        }));
        autoSyncFiscalYearForDate(payload.entryDate);
        notify(
          'success',
          `${payload.type === 'PAYABLE' ? 'Pembayaran utang' : 'Penerimaan piutang'} ${payload.referenceNo} berhasil diposting ke Jurnal Umum & Buku Besar.`,
        );
        return;
      }

      if (!user) throw new Error('Silakan masuk terlebih dahulu.');
      try {
        const newJournal = await fsRecordSubLedgerSettlement(
          effectiveTenantUid,
          activeCompany.id,
          accounts,
          payload,
          currentActor,
        );
        setCloudJournals((prev) => {
          const next = [newJournal, ...prev].sort((a, b) => b.entryDate.localeCompare(a.entryDate));
          journalsRef.current = next;
          return next;
        });
        autoSyncFiscalYearForDate(payload.entryDate);
        notify(
          'success',
          `${payload.type === 'PAYABLE' ? 'Pembayaran utang' : 'Penerimaan piutang'} ${payload.referenceNo} berhasil diposting ke Firebase Firestore.`,
        );
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal mencatat pelunasan utang / piutang.'));
      }
    },
    [activeCompany, userRole, mode, user, effectiveTenantUid, currentActor, accounts, autoSyncFiscalYearForDate, guardProAction, notify],
  );

  const updateReceivablePhone = useCallback(
    async (journalId: string, phone: string): Promise<string> => {
      if (!activeCompany) return '';
      const cleaned = phone.trim();
      if (mode === 'demo') {
        setDemoStore((prev) => ({
          ...prev,
          journalsByCompany: {
            ...prev.journalsByCompany,
            [activeCompany.id]: (prev.journalsByCompany[activeCompany.id] ?? []).map((j) =>
              j.id === journalId ? { ...j, counterpartyPhone: cleaned || undefined } : j,
            ),
          },
        }));
        notify('success', 'Nomor WhatsApp pelanggan disimpan.');
        return cleaned;
      }
      if (!user) throw new Error('Silakan masuk terlebih dahulu.');
      try {
        const saved = await fsUpdateJournalCounterpartyPhone(
          effectiveTenantUid,
          activeCompany.id,
          journalId,
          cleaned,
        );
        setCloudJournals((prev) =>
          prev.map((j) => (j.id === journalId ? { ...j, counterpartyPhone: saved || undefined } : j)),
        );
        notify('success', 'Nomor WhatsApp pelanggan tersimpan.');
        return saved;
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal menyimpan nomor WhatsApp pelanggan.'));
      }
    },
    [activeCompany, mode, user, effectiveTenantUid, notify],
  );

  const submitProfitClosing = useCallback(
    async (params: {
      retainedEarningsPct: number;
      reinvestDividendInId: boolean;
      disburseImmediately?: boolean;
      paymentMethod?: ClosingSettlementMethod;
      paidDate?: string;
    }): Promise<ClosingHistoryRecord | null> => {
      if (!activeCompany || !fiscalReconciliation) return null;
      if (userRole !== 'owner') {
        throw new Error('Hanya Owner perusahaan yang dapat mengeksekusi tutup buku & dividen.');
      }
      if (!guardProAction('Tutup Buku & Distribusi Dividen V-Equity')) {
        throw new Error('Masa aktif Paket Pro berakhir. Silakan aktifkan Paket Pro untuk melanjutkan.');
      }
      assertPeriodUnlocked(`${fiscalYear}-12-31`);
      if (mode === 'demo') {
        const dist = computeVEquityDistribution({
          entityType: activeCompany.entityType,
          fiscalYear,
          netProfitAfterTax: fiscalReconciliation.netProfitAfterTaxForDividend,
          retainedEarningsPct: params.retainedEarningsPct,
          reinvestDividendInId: params.reinvestDividendInId,
          owners: effectiveOwners,
        });
        const nowSuffix = Date.now().toString().slice(-4);
        const refNo = `CLS-${fiscalYear}-${nowSuffix}`;
        const closingDate = `${fiscalYear}-12-31`;
        const corporateTaxPayable = roundRupiah(Math.max(0, fiscalReconciliation.taxPayable));
        const pph29Underpayment = roundRupiah(Math.max(0, fiscalReconciliation.pph29Underpayment));
        const totalTaxObligation = roundRupiah(dist.totalPphWithheld + pph29Underpayment);

        const shouldPayNow = Boolean(params.disburseImmediately && dist.totalNetDistributed > 0);
        const payMethod: ClosingSettlementMethod = params.paymentMethod ?? 'BANK';
        const paidDate = shouldPayNow
          ? params.paidDate || new Date().toISOString().slice(0, 10)
          : '';
        const payRefNo = shouldPayNow ? `DIV-${fiscalYear}-${nowSuffix}` : '';

        const lines = [];
        if (dist.distributableProfit > 0) {
          lines.push({
            id: `dl-${Date.now()}-1`,
            accountCode: '3401',
            accountName: accounts.find((a) => a.code === '3401')?.name ?? 'Dividen / Bagi Hasil',
            debit: dist.distributableProfit,
            credit: 0,
          });
          if (dist.totalNetDistributed > 0) {
            lines.push({
              id: `dl-${Date.now()}-2`,
              accountCode: '2205',
              accountName: 'Utang Dividen / Bagi Hasil',
              debit: 0,
              credit: dist.totalNetDistributed,
            });
          }
          if (dist.totalPphWithheld > 0) {
            lines.push({
              id: `dl-${Date.now()}-3`,
              accountCode: '2202',
              accountName: 'Utang PPh',
              debit: 0,
              credit: dist.totalPphWithheld,
            });
          }
        }

        const newJournals: JournalEntry[] = [];
        if (lines.length >= 2) {
          assertBalancedJournal(lines);
          newJournals.push({
            id: `demo-cls-${Date.now()}`,
            companyId: activeCompany.id,
            entryDate: closingDate,
            referenceType: 'CLOSING',
            referenceNo: refNo,
            description: `Tutup buku & distribusi dividen Tahun Pajak ${fiscalYear} (Laba Ditahan ${params.retainedEarningsPct}%)`,
            lines,
          });
        }
        if (shouldPayNow) {
          const payoutLines = buildClosingDividendPayoutJournalLines(dist.totalNetDistributed, payMethod);
          newJournals.unshift({
            id: `demo-div-${Date.now() + 1}`,
            companyId: activeCompany.id,
            entryDate: paidDate,
            referenceType: 'CLOSING',
            referenceNo: payRefNo,
            description: `Pencairan dividen / bagi hasil neto Tahun Pajak ${fiscalYear} (${refNo})`,
            lines: payoutLines.map((l, idx) => ({ id: `dlp-${Date.now()}-${idx}`, ...l })),
          });
        }

        const nowIso = new Date().toISOString();
        const record = normalizeClosingRecord({
          id: `demo-hist-${Date.now()}`,
          companyId: activeCompany.id,
          fiscalYear,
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
          dividendPayoutStatus:
            dist.totalNetDistributed <= 0 ? 'NIHIL' : shouldPayNow ? 'DIBAYAR' : 'TERUTANG',
          dividendPaidDate: paidDate,
          dividendPaymentMethod: shouldPayNow ? payMethod : '',
          dividendSettlementRefNo: payRefNo,
          taxPaymentStatus: totalTaxObligation <= 0 ? 'NIHIL' : 'TERUTANG',
          taxPaidDate: '',
          taxPaymentMethod: '',
          taxNtpn: '',
          taxSettlementRefNo: '',
          createdAt: nowIso,
          updatedAt: nowIso,
        });

        setDemoStore((prev) => ({
          ...prev,
          journalsByCompany: {
            ...prev.journalsByCompany,
            [activeCompany.id]: [
              ...newJournals,
              ...(prev.journalsByCompany[activeCompany.id] ?? []),
            ],
          },
          closingByCompany: {
            ...prev.closingByCompany,
            [activeCompany.id]: [record, ...(prev.closingByCompany[activeCompany.id] ?? [])],
          },
        }));
        notify(
          'success',
          shouldPayNow
            ? `Tutup buku ${fiscalYear} & pencairan dividen (${payRefNo}) selesai diposting.`
            : `Tutup buku ${fiscalYear} selesai. Jurnal distribusi ${refNo} telah diposting.`,
        );
        return record;
      }

      if (!user) throw new Error('Silakan masuk dengan Google terlebih dahulu.');
      try {
        if (hasMoreJournals) {
          await ensureAllJournalsLoaded();
        }
        const currentOwners =
          lazyLoadedRef.current.companyId === activeCompany.id && lazyLoadedRef.current.owners
            ? owners
            : await ensureOwnersLoaded();
        const freshSummary = summarizeCapitalContributionsByOwner(journalsRef.current, currentOwners);
        const resolvedEffectiveOwners = computeEffectiveOwners(
          currentOwners,
          activeCompany.equityRatioMode,
          freshSummary.byOwnerId,
        );
        const res = await fsExecuteProfitClosing(
          user.uid,
          activeCompany,
          accounts,
          resolvedEffectiveOwners,
          {
            fiscalYear,
            netProfitAfterTax: fiscalReconciliation.netProfitAfterTaxForDividend,
            retainedEarningsPct: params.retainedEarningsPct,
            reinvestDividendInId: params.reinvestDividendInId,
            corporateTaxPayable: fiscalReconciliation.taxPayable,
            pph29Underpayment: fiscalReconciliation.pph29Underpayment,
            disburseImmediately: params.disburseImmediately,
            paymentMethod: params.paymentMethod,
            paidDate: params.paidDate,
          },
        );
        if (res.newJournals.length > 0) {
          setCloudJournals((prev) => {
            const next = [...res.newJournals, ...prev];
            journalsRef.current = next;
            return next;
          });
        }
        setCloudClosingHistory((prev) => [res.record, ...prev]);
        notify(
          'success',
          `Tutup buku ${fiscalYear} berhasil. Jurnal ${res.record.journalReferenceNo} diposting.`,
        );
        return res.record;
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal menjalankan tutup buku.'));
      }
    },
    [
      activeCompany,
      fiscalReconciliation,
      mode,
      user,
      fiscalYear,
      owners,
      effectiveOwners,
      accounts,
      hasMoreJournals,
      ensureAllJournalsLoaded,
      ensureOwnersLoaded,
      guardProAction,
      notify,
    ],
  );

  const settleClosingDividend = useCallback(
    async (
      recordId: string,
      params: { paidDate: string; paymentMethod: ClosingSettlementMethod },
    ) => {
      if (!activeCompany) return;
      if (userRole !== 'owner') {
        throw new Error('Hanya Owner perusahaan yang dapat mencairkan dividen.');
      }
      if (!guardProAction('Catat Pencairan Dividen V-Equity')) {
        throw new Error('Masa aktif Paket Pro berakhir. Silakan aktifkan Paket Pro untuk melanjutkan.');
      }
      assertPeriodUnlocked(params.paidDate);
      const target = closingHistory.find((r) => r.id === recordId);
      if (!target) throw new Error('Data riwayat tutup buku tidak ditemukan.');
      const norm = normalizeClosingRecord(target);
      if (norm.totalNetDistributed <= 0) {
        throw new Error('Tidak ada saldo dividen neto yang perlu dicairkan.');
      }

      if (mode === 'demo') {
        const settleRef = `DIV-${norm.fiscalYear}-${Date.now().toString().slice(-4)}`;
        const payoutLines = buildClosingDividendPayoutJournalLines(
          norm.totalNetDistributed,
          params.paymentMethod,
        );
        const payoutJournal: JournalEntry = {
          id: `demo-div-${Date.now()}`,
          companyId: activeCompany.id,
          entryDate: params.paidDate,
          referenceType: 'CLOSING',
          referenceNo: settleRef,
          description: `Pencairan dividen / bagi hasil neto Tahun Pajak ${norm.fiscalYear} (${norm.journalReferenceNo})`,
          lines: payoutLines.map((l, idx) => ({ id: `dlp-${Date.now()}-${idx}`, ...l })),
        };
        const updatedRecord = normalizeClosingRecord({
          ...norm,
          dividendPayoutStatus: 'DIBAYAR',
          dividendPaidDate: params.paidDate,
          dividendPaymentMethod: params.paymentMethod,
          dividendSettlementRefNo: settleRef,
          updatedAt: new Date().toISOString(),
        });
        setDemoStore((prev) => ({
          ...prev,
          journalsByCompany: {
            ...prev.journalsByCompany,
            [activeCompany.id]: [payoutJournal, ...(prev.journalsByCompany[activeCompany.id] ?? [])],
          },
          closingByCompany: {
            ...prev.closingByCompany,
            [activeCompany.id]: (prev.closingByCompany[activeCompany.id] ?? []).map((r) =>
              r.id === recordId ? updatedRecord : r,
            ),
          },
        }));
        notify('success', `Pencairan dividen ${settleRef} berhasil dicatat.`);
        return;
      }

      if (!user) throw new Error('Silakan masuk terlebih dahulu.');
      try {
        const res = await fsSettleClosingDividend(effectiveTenantUid, activeCompany.id, norm, params);
        const updatedRecord = normalizeClosingRecord({
          ...norm,
          dividendPayoutStatus: 'DIBAYAR',
          dividendPaidDate: params.paidDate,
          dividendPaymentMethod: params.paymentMethod,
          dividendSettlementRefNo: res.settlementRefNo,
          updatedAt: new Date().toISOString(),
        });
        setCloudJournals((prev) => [res.newJournal, ...prev]);
        setCloudClosingHistory((prev) =>
          prev.map((r) => (r.id === recordId ? updatedRecord : r)),
        );
        notify('success', `Pencairan dividen ${res.settlementRefNo} tersimpan di Firebase Firestore.`);
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal mencatat pencairan dividen.'));
      }
    },
    [activeCompany, userRole, closingHistory, mode, user, effectiveTenantUid, guardProAction, notify],
  );

  const settleClosingTax = useCallback(
    async (
      recordId: string,
      params: { paidDate: string; paymentMethod: ClosingSettlementMethod; taxNtpn?: string },
    ) => {
      if (!activeCompany) return;
      if (userRole !== 'owner') {
        throw new Error('Hanya Owner perusahaan yang dapat mencatat setoran pajak dividen.');
      }
      if (!guardProAction('Catat Setoran Pajak Dividen & PPh Terutang')) {
        throw new Error('Masa aktif Paket Pro berakhir. Silakan aktifkan Paket Pro untuk melanjutkan.');
      }
      assertPeriodUnlocked(params.paidDate);
      const target = closingHistory.find((r) => r.id === recordId);
      if (!target) throw new Error('Data riwayat tutup buku tidak ditemukan.');
      const norm = normalizeClosingRecord(target);
      if (norm.totalTaxObligation <= 0) {
        throw new Error('Tidak ada nominal pajak terutang yang perlu disetor.');
      }

      if (mode === 'demo') {
        const settleRef = `SSP-${norm.fiscalYear}-${Date.now().toString().slice(-4)}`;
        const ntpn = (params.taxNtpn ?? '').trim();
        const taxLines = buildClosingTaxSettlementJournalLines(
          norm.totalPphWithheld,
          norm.pph29Underpayment,
          params.paymentMethod,
        );
        const taxJournal: JournalEntry = {
          id: `demo-tax-${Date.now()}`,
          companyId: activeCompany.id,
          entryDate: params.paidDate,
          referenceType: 'CLOSING',
          referenceNo: settleRef,
          description: `Setoran PPh dividen & PPh terutang Tahun Pajak ${norm.fiscalYear}${ntpn ? ` (NTPN: ${ntpn})` : ''}`,
          lines: taxLines.map((l, idx) => ({ id: `dlt-${Date.now()}-${idx}`, ...l })),
        };
        const updatedRecord = normalizeClosingRecord({
          ...norm,
          taxPaymentStatus: 'DISETOR',
          taxPaidDate: params.paidDate,
          taxPaymentMethod: params.paymentMethod,
          taxNtpn: ntpn,
          taxSettlementRefNo: settleRef,
          updatedAt: new Date().toISOString(),
        });
        setDemoStore((prev) => ({
          ...prev,
          journalsByCompany: {
            ...prev.journalsByCompany,
            [activeCompany.id]: [taxJournal, ...(prev.journalsByCompany[activeCompany.id] ?? [])],
          },
          closingByCompany: {
            ...prev.closingByCompany,
            [activeCompany.id]: (prev.closingByCompany[activeCompany.id] ?? []).map((r) =>
              r.id === recordId ? updatedRecord : r,
            ),
          },
        }));
        notify('success', `Setoran pajak ${settleRef} berhasil dicatat.`);
        return;
      }

      if (!user) throw new Error('Silakan masuk terlebih dahulu.');
      try {
        const res = await fsSettleClosingTax(effectiveTenantUid, activeCompany.id, norm, params);
        const updatedRecord = normalizeClosingRecord({
          ...norm,
          taxPaymentStatus: 'DISETOR',
          taxPaidDate: params.paidDate,
          taxPaymentMethod: params.paymentMethod,
          taxNtpn: (params.taxNtpn ?? '').trim(),
          taxSettlementRefNo: res.settlementRefNo,
          updatedAt: new Date().toISOString(),
        });
        setCloudJournals((prev) => [res.newJournal, ...prev]);
        setCloudClosingHistory((prev) =>
          prev.map((r) => (r.id === recordId ? updatedRecord : r)),
        );
        notify('success', `Setoran pajak ${res.settlementRefNo} tersimpan di Firebase Firestore.`);
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal mencatat setoran pajak.'));
      }
    },
    [activeCompany, userRole, closingHistory, mode, user, effectiveTenantUid, guardProAction, notify],
  );

  const exportCoretaxCsv = useCallback(() => {
    if (!fiscalReconciliation || !activeCompany) return;
    if (!guardProAction('Ekspor CSV Kertas Kerja Coretax DJP')) return;
    const csv = buildCoretaxCsv(fiscalReconciliation, activeCompany.name);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Kertas_Kerja_Coretax_${activeCompany.name.replace(/[^a-zA-Z0-9]/g, '_')}_${fiscalYear}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    notify('success', 'Kertas Kerja Rekonsiliasi Fiskal (CSV/Excel) berhasil diunduh.');
  }, [fiscalReconciliation, activeCompany, fiscalYear, guardProAction, notify]);

  const downloadXmlFile = useCallback((xmlContent: string, fileName: string) => {
    const blob = new Blob([xmlContent], { type: 'application/xml;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, []);

  const exportCoretaxSptXml = useCallback((): string | null => {
    if (!fiscalReconciliation || !activeCompany) return null;
    if (!guardProAction('Ekspor XML SPT Rekonsiliasi Coretax DJP')) return null;
    const xml = buildCoretaxSptWorksheetXml({
      company: activeCompany,
      reconciliation: fiscalReconciliation,
    });
    const safeName = activeCompany.name.replace(/[^a-zA-Z0-9]/g, '_');
    const fileName = `Coretax_SPT_Rekonsiliasi_${safeName}_${fiscalYear}.xml`;
    downloadXmlFile(xml, fileName);
    notify('success', `XML SPT Rekonsiliasi Coretax (${fileName}) berhasil diunduh.`);
    return fileName;
  }, [fiscalReconciliation, activeCompany, fiscalYear, guardProAction, downloadXmlFile, notify]);

  const exportCoretaxFakturXml = useCallback(
    (vatMode: CoretaxVatCalculationMode = 'DPP_NILAI_LAIN_12'): CoretaxTaxInvoiceBulkResult | null => {
      if (!activeCompany) return null;
      if (!guardProAction('Ekspor XML e-Faktur TaxInvoiceBulk Coretax DJP')) return null;
      const result = buildCoretaxTaxInvoiceBulkXml({
        company: activeCompany,
        journals,
        fiscalYear,
        vatMode,
      });
      if (result.invoiceCount === 0) {
        notify('info', `Belum ada jurnal penjualan (SALE) pada tahun pajak ${fiscalYear} untuk diekspor ke XML e-Faktur.`);
        return result;
      }
      const safeName = activeCompany.name.replace(/[^a-zA-Z0-9]/g, '_');
      const fileName = `Coretax_TaxInvoiceBulk_${safeName}_${fiscalYear}.xml`;
      downloadXmlFile(result.xml, fileName);
      notify('success', `XML e-Faktur Coretax (${result.invoiceCount} faktur keluaran) berhasil diunduh.`);
      return result;
    },
    [activeCompany, journals, fiscalYear, guardProAction, downloadXmlFile, notify],
  );

  const exportCoretaxDividendXml = useCallback(
    (record: ClosingHistoryRecord): CoretaxDividendEbupotResult | null => {
      if (!activeCompany) return null;
      if (!guardProAction('Ekspor XML e-Bupot Dividen Coretax DJP')) return null;
      const result = buildCoretaxDividendEbupotXml({
        company: activeCompany,
        record,
        owners,
      });
      const safeName = activeCompany.name.replace(/[^a-zA-Z0-9]/g, '_');
      const fileName = `Coretax_Ebupot_Dividen_28-419-01_${safeName}_${record.fiscalYear}.xml`;
      downloadXmlFile(result.xml, fileName);
      notify('success', `XML e-Bupot Dividen Coretax (${result.recordCount} penerima) berhasil diunduh.`);
      return result;
    },
    [activeCompany, owners, guardProAction, downloadXmlFile, notify],
  );

  const exportStockMutationsCsv = useCallback(
    (filters: {
      startDate: string;
      endDate: string;
      itemId?: string | 'ALL';
      direction?: 'ALL' | StockMovementDirection;
    }) => {
      if (!activeCompany) return;
      if (!guardProAction('Ekspor CSV Laporan Mutasi Stok')) return;
      const report = computeDailyStockMutationReport(items, batches, stockMovements, filters);
      const csv = buildStockMutationCsv(report, activeCompany.name);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Mutasi_Stok_${activeCompany.name.replace(/[^a-zA-Z0-9]/g, '_')}_${filters.startDate}_${filters.endDate}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      notify('success', 'Laporan Mutasi Stok Harian (CSV) berhasil diunduh.');
    },
    [activeCompany, items, batches, stockMovements, guardProAction, notify],
  );

  const lockPeriod = useCallback(
    async (params: {
      scope: PeriodLockScope;
      year: number;
      month?: number;
      reason?: string;
    }): Promise<LockedPeriodRecord | null> => {
      if (!activeCompany) return null;
      if (!hasPermission(userRole, 'reports', 'lock_period')) {
        throw new Error('Hanya Owner atau Akuntan yang dapat mengunci periode pembukuan.');
      }
      if (!guardProAction('Kunci Periode / Tutup Buku')) {
        throw new Error('Masa aktif Paket Pro berakhir. Silakan aktifkan Paket Pro untuk melanjutkan.');
      }
      const safeMonth = params.scope === 'YEAR' ? 0 : Number(params.month ?? 1);
      const validationError = validateLockedPeriodInput(params.scope, params.year, safeMonth);
      if (validationError) throw new Error(validationError);

      const periodId = buildLockedPeriodId(params.scope, params.year, safeMonth);
      if (lockedPeriodsRef.current.some((p) => p.id === periodId)) {
        throw new Error(`Periode ${formatLockedPeriodLabel(params.scope, params.year, safeMonth)} sudah berstatus terkunci.`);
      }

      if (mode === 'demo') {
        const record: LockedPeriodRecord = {
          id: periodId,
          companyId: activeCompany.id,
          scope: params.scope,
          year: Math.trunc(params.year),
          month: Math.trunc(safeMonth),
          label: formatLockedPeriodLabel(params.scope, params.year, safeMonth),
          reason: params.reason?.trim() || undefined,
          lockedByUid: `demo-${userRole}`,
          lockedByName: userRole === 'owner' ? 'Budi Santoso (Owner)' : 'Siti Rahayu (Akuntan)',
          lockedByRole: userRole,
          lockedAt: new Date().toISOString(),
        };
        setDemoStore((prev) => ({
          ...prev,
          lockedPeriodsByCompany: {
            ...(prev.lockedPeriodsByCompany ?? {}),
            [activeCompany.id]: sortLockedPeriods([
              record,
              ...(prev.lockedPeriodsByCompany?.[activeCompany.id] ?? []),
            ]),
          },
        }));
        notify('success', `Periode ${record.label} berhasil dikunci.`);
        return record;
      }

      if (!user || !effectiveTenantUid) return null;
      const saved = await fsLockPeriod(
        effectiveTenantUid,
        activeCompany.id,
        {
          scope: params.scope,
          year: params.year,
          month: safeMonth,
          reason: params.reason,
        },
        {
          uid: user.uid,
          email: user.email ?? undefined,
          displayName: user.displayName ?? undefined,
          role: userRole,
        },
      );
      setCloudLockedPeriods((prev) =>
        sortLockedPeriods([saved, ...prev.filter((p) => p.id !== saved.id)]),
      );
      notify('success', `Periode ${saved.label} berhasil dikunci.`);
      return saved;
    },
    [activeCompany, userRole, guardProAction, mode, user, effectiveTenantUid, notify],
  );

  const unlockPeriod = useCallback(
    async (periodId: string): Promise<void> => {
      if (!activeCompany) return;
      if (!hasPermission(userRole, 'reports', 'unlock_period')) {
        throw new Error('Hanya Owner yang dapat membuka kembali kunci periode.');
      }
      if (!guardProAction('Buka Kunci Periode')) {
        throw new Error('Masa aktif Paket Pro berakhir. Silakan aktifkan Paket Pro untuk melanjutkan.');
      }
      const target = lockedPeriodsRef.current.find((p) => p.id === periodId);
      if (mode === 'demo') {
        setDemoStore((prev) => ({
          ...prev,
          lockedPeriodsByCompany: {
            ...(prev.lockedPeriodsByCompany ?? {}),
            [activeCompany.id]: (prev.lockedPeriodsByCompany?.[activeCompany.id] ?? []).filter(
              (p) => p.id !== periodId,
            ),
          },
        }));
        notify('success', `Kunci periode ${target?.label ?? periodId} dibuka kembali.`);
        return;
      }

      if (!user || !effectiveTenantUid) return;
      await fsUnlockPeriod(effectiveTenantUid, activeCompany.id, periodId);
      setCloudLockedPeriods((prev) => prev.filter((p) => p.id !== periodId));
      notify('success', `Kunci periode ${target?.label ?? periodId} dibuka kembali.`);
    },
    [activeCompany, userRole, guardProAction, mode, user, effectiveTenantUid, notify],
  );

  const exportTenantBackup = useCallback(
    async (format: 'json' | 'xlsx' | 'csv'): Promise<string | null> => {
      if (!activeCompany) return null;
      if (!hasPermission(userRole, 'settings', 'backup')) {
        notify('error', 'Hanya Owner perusahaan yang dapat mengunduh backup data tenant.');
        return null;
      }

      const exportedAt = new Date();
      let payloadData: {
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
      };

      if (mode === 'auth' && user && effectiveTenantUid) {
        payloadData = await fsFetchFullTenantBackupData(effectiveTenantUid, activeCompany.id);
      } else {
        payloadData = {
          company: activeCompany,
          accounts,
          owners,
          items,
          batches,
          stockMovements,
          fixedAssets,
          journals,
          closings: closingHistory,
          lockedPeriods,
        };
      }

      const payload = buildTenantBackupPayload({
        ...payloadData,
        exportedBy: user?.email ?? (mode === 'demo' ? 'owner@nusautility.co.id' : undefined),
        exportedAt,
      });

      let filename = '';
      if (format === 'json') {
        filename = downloadTenantBackupJson(payload, exportedAt);
      } else if (format === 'csv') {
        filename = downloadTenantBackupCsv(payload, exportedAt);
      } else {
        filename = await downloadTenantBackupXlsx(payload, exportedAt);
      }

      notify('success', `Backup data (${filename}) berhasil diunduh.`);
      return filename;
    },
    [
      activeCompany,
      userRole,
      mode,
      user,
      effectiveTenantUid,
      accounts,
      owners,
      items,
      batches,
      stockMovements,
      fixedAssets,
      journals,
      closingHistory,
      lockedPeriods,
      notify,
    ],
  );

  const addFixedAsset = useCallback(
    async (payload: FixedAssetCreateInput): Promise<FixedAssetRecord | null> => {
      if (!activeCompany) return null;
      if (!hasPermission(userRole, 'fixed_assets', 'create')) {
        throw new Error('Hanya Owner atau Akuntan yang dapat mencatat aset tetap baru.');
      }
      if (!guardProAction('Catat Aset Tetap')) {
        throw new Error('Masa aktif Paket Pro berakhir. Silakan aktifkan Paket Pro untuk melanjutkan.');
      }
      const errMsg = validateFixedAssetInput(payload);
      if (errMsg) throw new Error(errMsg);
      assertPeriodUnlocked(payload.acquisitionDate);

      if (mode === 'demo') {
        const assetId = `demo-ast-${Date.now()}`;
        const acquisitionCost = roundRupiah(payload.acquisitionCost);
        const residualValue = roundRupiah(payload.residualValue ?? 0);
        const usefulLifeMonths = Math.trunc(Number(payload.usefulLifeMonths));
        const refNo = `AST-${payload.acquisitionDate.replace(/-/g, '')}-${assetId.slice(-4).toUpperCase()}`;
        const rawLines = buildFixedAssetAcquisitionJournalLines({
          assetName: payload.assetName.trim(),
          acquisitionCost,
          purchaseSource: payload.purchaseSource,
          postOpeningJournal: payload.postOpeningJournal,
          accounts,
        });

        let newJournal: JournalEntry | null = null;
        if (rawLines.length >= 2) {
          assertBalancedJournal(rawLines);
          const jrnId = `demo-jrn-${Date.now()}`;
          const jrnLines: JournalLine[] = rawLines.map((l, idx) => ({
            id: `${jrnId}-l${idx + 1}`,
            ...l,
          }));
          newJournal = {
            id: jrnId,
            companyId: activeCompany.id,
            entryDate: payload.acquisitionDate,
            referenceType: 'FIXED_ASSET',
            referenceNo: refNo,
            description: `Perolehan aset tetap: ${payload.assetName.trim()}`,
            lines: jrnLines,
            counterpartyName:
              payload.purchaseSource === 'PAYABLE'
                ? payload.counterpartyName?.trim() || 'Vendor Aset Tetap'
                : undefined,
            dueDate: payload.purchaseSource === 'PAYABLE' ? payload.dueDate?.trim() || undefined : undefined,
            createdByUid: currentActor?.uid,
            createdByEmail: currentActor?.email,
            createdByName: currentActor?.displayName,
            createdByRole: currentActor?.role,
            createdAt: new Date().toISOString(),
          };
        }

        const fixedAsset: FixedAssetRecord = {
          id: assetId,
          companyId: activeCompany.id,
          assetName: payload.assetName.trim(),
          category: payload.category,
          acquisitionDate: payload.acquisitionDate,
          acquisitionCost,
          residualValue,
          usefulLifeMonths,
          depreciationMethod: 'STRAIGHT_LINE',
          purchaseSource: payload.purchaseSource,
          counterpartyName:
            payload.purchaseSource === 'PAYABLE'
              ? payload.counterpartyName?.trim() || 'Vendor Aset Tetap'
              : undefined,
          dueDate: payload.purchaseSource === 'PAYABLE' ? payload.dueDate?.trim() || undefined : undefined,
          notes: payload.notes?.trim() || undefined,
          accumulatedDepreciation: 0,
          lastDepreciatedPeriod: null,
          depreciatedPeriods: [],
          acquisitionJournalId: newJournal?.id ?? null,
          acquisitionReferenceNo: newJournal ? refNo : undefined,
          createdByUid: currentActor?.uid,
          createdByEmail: currentActor?.email,
          createdByName: currentActor?.displayName,
          createdByRole: currentActor?.role,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };

        setDemoStore((prev) => ({
          ...prev,
          fixedAssetsByCompany: {
            ...(prev.fixedAssetsByCompany ?? {}),
            [activeCompany.id]: [fixedAsset, ...(prev.fixedAssetsByCompany?.[activeCompany.id] ?? [])],
          },
          journalsByCompany: newJournal
            ? {
                ...prev.journalsByCompany,
                [activeCompany.id]: [newJournal, ...(prev.journalsByCompany[activeCompany.id] ?? [])],
              }
            : prev.journalsByCompany,
        }));
        autoSyncFiscalYearForDate(payload.acquisitionDate);
        notify(
          'success',
          newJournal
            ? `Aset "${fixedAsset.assetName}" dicatat & dijurnal otomatis (${newJournal.referenceNo}).`
            : `Aset saldo awal "${fixedAsset.assetName}" berhasil dicatat.`,
        );
        return fixedAsset;
      }

      if (!user || !effectiveTenantUid) return null;
      const result = await fsCreateFixedAsset(
        effectiveTenantUid,
        activeCompany.id,
        payload,
        accounts,
        currentActor,
      );
      setCloudFixedAssets((prev) => [result.fixedAsset, ...prev]);
      if (result.newJournal) {
        setCloudJournals((prev) => [result.newJournal!, ...prev]);
      }
      autoSyncFiscalYearForDate(payload.acquisitionDate);
      notify(
        'success',
        result.newJournal
          ? `Aset "${result.fixedAsset.assetName}" dicatat & dijurnal otomatis (${result.newJournal.referenceNo}).`
          : `Aset saldo awal "${result.fixedAsset.assetName}" berhasil dicatat.`,
      );
      return result.fixedAsset;
    },
    [
      activeCompany,
      userRole,
      guardProAction,
      assertPeriodUnlocked,
      mode,
      accounts,
      currentActor,
      autoSyncFiscalYearForDate,
      notify,
      user,
      effectiveTenantUid,
    ],
  );

  const runMonthlyDepreciation = useCallback(
    async (
      periodKey: string,
    ): Promise<{ totalDepreciation: number; count: number; referenceNo: string } | null> => {
      if (!activeCompany) return null;
      if (!hasPermission(userRole, 'fixed_assets', 'create')) {
        throw new Error('Hanya Owner atau Akuntan yang dapat menjalankan penyusutan bulanan.');
      }
      if (!guardProAction('Posting Penyusutan Bulanan')) {
        throw new Error('Masa aktif Paket Pro berakhir. Silakan aktifkan Paket Pro untuk melanjutkan.');
      }
      const postingDate = getDepreciationPostingDate(periodKey);
      assertPeriodUnlocked(postingDate);

      if (mode === 'demo') {
        const plan = computeMonthlyDepreciationPlan({
          assets: fixedAssets,
          journals: journalsRef.current,
          periodKey,
          accounts,
        });
        if (plan.alreadyPosted) {
          throw new Error(
            plan.duplicateReason ||
              `Penyusutan periode ${formatMonthPeriodLabelId(periodKey)} sudah pernah dijalankan.`,
          );
        }
        if (plan.eligibleItems.length === 0 || plan.totalDepreciation <= 0) {
          throw new Error(
            `Tidak ada aset tetap yang memenuhi syarat penyusutan pada periode ${formatMonthPeriodLabelId(periodKey)}.`,
          );
        }
        assertBalancedJournal(plan.journalLines);
        const jrnId = `demo-dep-${periodKey.replace('-', '')}`;
        const jrnLines: JournalLine[] = plan.journalLines.map((l, idx) => ({
          id: `${jrnId}-l${idx + 1}`,
          ...l,
        }));
        const newJournal: JournalEntry = {
          id: jrnId,
          companyId: activeCompany.id,
          entryDate: plan.postingDate,
          referenceType: 'DEPRECIATION',
          referenceNo: plan.referenceNo,
          description: `Penyusutan aset tetap bulanan (${formatMonthPeriodLabelId(periodKey)}) — ${plan.eligibleItems.length} aset`,
          lines: jrnLines,
          createdByUid: currentActor?.uid,
          createdByEmail: currentActor?.email,
          createdByName: currentActor?.displayName,
          createdByRole: currentActor?.role,
          createdAt: new Date().toISOString(),
        };

        const planByAssetId = new Map(plan.eligibleItems.map((i) => [i.assetId, i]));
        setDemoStore((prev) => ({
          ...prev,
          fixedAssetsByCompany: {
            ...(prev.fixedAssetsByCompany ?? {}),
            [activeCompany.id]: (prev.fixedAssetsByCompany?.[activeCompany.id] ?? []).map((asset) => {
              const upd = planByAssetId.get(asset.id);
              if (!upd) return asset;
              return {
                ...asset,
                accumulatedDepreciation: upd.newAccumulated,
                lastDepreciatedPeriod: periodKey,
                depreciatedPeriods: upd.nextDepreciatedPeriods,
                updatedAt: new Date().toISOString(),
              };
            }),
          },
          journalsByCompany: {
            ...prev.journalsByCompany,
            [activeCompany.id]: [newJournal, ...(prev.journalsByCompany[activeCompany.id] ?? [])],
          },
        }));
        autoSyncFiscalYearForDate(plan.postingDate);
        notify(
          'success',
          `Penyusutan ${formatMonthPeriodLabelId(periodKey)} (${plan.eligibleItems.length} aset) diposting ke Jurnal ${plan.referenceNo}.`,
        );
        return {
          totalDepreciation: plan.totalDepreciation,
          count: plan.eligibleItems.length,
          referenceNo: plan.referenceNo,
        };
      }

      if (!user || !effectiveTenantUid) return null;
      const result = await fsRunMonthlyDepreciation(
        effectiveTenantUid,
        activeCompany.id,
        {
          periodKey,
          assets: fixedAssets,
          journals: journalsRef.current,
          accounts,
        },
        currentActor,
      );
      const updById = new Map(result.updatedAssets.map((u) => [u.id, u]));
      setCloudFixedAssets((prev) =>
        prev.map((asset) => {
          const upd = updById.get(asset.id);
          if (!upd) return asset;
          return {
            ...asset,
            accumulatedDepreciation: upd.accumulatedDepreciation,
            lastDepreciatedPeriod: upd.lastDepreciatedPeriod,
            depreciatedPeriods: upd.depreciatedPeriods,
            updatedAt: new Date().toISOString(),
          };
        }),
      );
      setCloudJournals((prev) => [result.newJournal, ...prev]);
      autoSyncFiscalYearForDate(result.newJournal.entryDate);
      notify(
        'success',
        `Penyusutan ${formatMonthPeriodLabelId(periodKey)} (${result.updatedAssets.length} aset) diposting ke Jurnal ${result.newJournal.referenceNo}.`,
      );
      return {
        totalDepreciation: result.totalDepreciation,
        count: result.updatedAssets.length,
        referenceNo: result.newJournal.referenceNo,
      };
    },
    [
      activeCompany,
      userRole,
      guardProAction,
      assertPeriodUnlocked,
      mode,
      fixedAssets,
      accounts,
      currentActor,
      autoSyncFiscalYearForDate,
      notify,
      user,
      effectiveTenantUid,
    ],
  );

  const value: ErpContextValue = {
    mode,
    authReady,
    user,
    tenantOwnerUid: effectiveTenantUid,
    userRole,
    isCompanyOwner,
    demoPreviewRole,
    setDemoPreviewRole,
    disabledMembership,
    can,
    loading,
    error,
    activeNav,
    setActiveNav,
    fiscalYear,
    setFiscalYear,
    availableFiscalYears,
    standardOverride: effectiveStandard,
    setStandardOverride,
    taxRegimeOverride: effectiveTaxRegime,
    setTaxRegimeOverride,
    pph24Credit,
    setPph24Credit,
    pph25Paid,
    setPph25Paid,
    companies,
    activeCompany,
    switchCompany,
    accounts,
    owners,
    effectiveOwners,
    equityRatioMode,
    capitalSummary,
    items,
    batches,
    stockMovements,
    stockSummaries,
    lowStockCount,
    journals,
    fixedAssets,
    fixedAssetSnapshots,
    closingHistory,
    lockedPeriods,
    findLockedPeriod,
    lockPeriod,
    unlockPeriod,
    exportTenantBackup,
    hasMoreItems: mode === 'auth' ? hasMoreItems : false,
    loadingMoreItems,
    loadMoreItems,
    hasMoreJournals: mode === 'auth' ? hasMoreJournals : false,
    loadingMoreJournals,
    loadMoreJournals,
    hasMoreStockMovements: mode === 'auth' ? hasMoreStockMovements : false,
    loadingMoreStockMovements,
    loadMoreStockMovements,
    hasMoreClosings: mode === 'auth' ? hasMoreClosings : false,
    loadingMoreClosings,
    loadMoreClosings,
    loadingOwners: mode === 'auth' ? loadingOwners : false,
    loadingStockMovements: mode === 'auth' ? loadingStockMovements : false,
    loadingClosings: mode === 'auth' ? loadingClosings : false,
    ensureStockMovementsLoaded,
    ensureAllJournalsLoaded,
    ensureAllStockMovementsLoaded,
    queryJournalsPage,
    queryStockMovementsPage,
    incomeStatement,
    balanceSheet,
    fiscalReconciliation,
    payablesReport,
    receivablesReport,
    inventoryValueFifo,
    toasts,
    dismissToast,
    notify,
    enterDemoMode,
    returnToLanding,
    authModalOpen,
    authModalDefaultTab,
    openAuthModal,
    closeAuthModal,
    handleSignIn,
    handleEmailSignIn,
    handleEmailRegister,
    handlePasswordReset,
    handleReloadVerification,
    handleResendVerification,
    handleSignOut,
    refreshWorkspace,
    resetDemoData,
    members,
    loadingMembers: mode === 'auth' ? loadingMembers : false,
    ensureMembersLoaded,
    inviteMember,
    updateMemberRole,
    toggleMemberStatus,
    removeMember,
    createCompany,
    updateCompany,
    saveOwners,
    addInventoryItem,
    updateInventoryItem,
    deleteInventoryItem,
    submitStockMovement,
    submitStockOpname,
    submitPurchase,
    submitPurchaseReturn,
    submitSale,
    submitSalesReturn,
    submitExpense,
    submitCapitalContribution,
    addFixedAsset,
    runMonthlyDepreciation,
    submitSubLedgerSettlement,
    updateReceivablePhone,
    submitProfitClosing,
    settleClosingDividend,
    settleClosingTax,
    exportCoretaxCsv,
    exportCoretaxSptXml,
    exportCoretaxFakturXml,
    exportCoretaxDividendXml,
    exportStockMutationsCsv,
    subscription,
    paywallOpen,
    paywallFeature,
    openPaywall,
    closePaywall,
    midtransFlowDocOpen,
    openMidtransFlowDoc,
    closeMidtransFlowDoc,
    guardProAction,
    pendingProOrderId,
    checkingPendingOrder,
    checkPendingProOrder,
    startProCheckout,
    verifyProPayment,
  };

  return <ErpContext.Provider value={value}>{children}</ErpContext.Provider>;
};

export function useErp(): ErpContextValue {
  const ctx = useContext(ErpContext);
  if (!ctx) throw new Error('useErp must be used within ErpProvider');
  return ctx;
}
