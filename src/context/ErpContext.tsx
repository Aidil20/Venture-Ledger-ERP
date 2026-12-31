import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth, logOut, signInWithGoogle } from '../lib/firebase';
import { useSubscription, type SubscriptionHookState } from '../hooks/useSubscription';
import { loadMidtransSnapScript } from '../lib/snap-loader';
import { computeExtendedExpiresAt } from '../shared/subscription';
import {
  type FirestoreCursor,
  ensureUserProfileDoc,
  fsAddInventoryItem,
  fsExecuteProfitClosing,
  fsListCompanies,
  fsLoadClosings,
  fsLoadCompanyWorkspace,
  fsLoadMoreBatches,
  fsLoadMoreItems,
  fsLoadMoreJournals,
  fsLoadMoreStockMovements,
  fsLoadOwners,
  fsLoadStockMovements,
  fsQueryJournalsPage,
  fsQueryStockMovementsPage,
  fsRecordCapitalContribution,
  fsRecordExpense,
  fsRecordPurchase,
  fsRecordSale,
  fsRecordStockMovement,
  fsReplaceOwners,
  fsSettleClosingDividend,
  fsSettleClosingTax,
  fsSetupCompany,
  fsUpdateCompany,
  fsUpdateInventoryItem,
} from '../lib/firestore-service';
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
  buildPreCommercialMidtransOrder,
  buildPurchaseJournalLines,
  buildSaleJournalLines,
  buildStockInJournalLines,
  buildStockMutationCsv,
  buildStockOutJournalLines,
  computeDailyStockMutationReport,
  computeEffectiveOwners,
  computeFifoConsumption,
  computeStockSummaryAndAlerts,
  computeVEquityDistribution,
  createDemoWorkspace,
  generateBalanceSheet,
  generateIncomeStatement,
  getSettlementAccount,
  mergePaginatedById,
  normalizeClosingRecord,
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
  IncomeStatementReport,
  InventoryBatch,
  InventoryItem,
  ItemStockSummary,
  JournalEntry,
  OwnerTaxType,
  PaymentMethod,
  StockMovementDirection,
  StockMovementReason,
  StockMovementRecord,
  TaxRegime,
} from '../shared/erp-types';

export type NavSection =
  | 'dashboard'
  | 'inventory'
  | 'sales'
  | 'purchases'
  | 'expenses'
  | 'journals'
  | 'reports'
  | 'tax'
  | 'equity'
  | 'settings';

export interface SetupCompanyPayload {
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
}

export interface CreateSalePayload {
  invoiceNo: string;
  entryDate: string;
  paymentMethod: PaymentMethod;
  description?: string;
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
  reorderPoint: number;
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
  };
}

function formatCloudError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  if (raw.includes('Quota exceeded')) {
    return 'Kuota akses database Firebase Firestore sedang penuh. Silakan coba beberapa saat lagi.';
  }
  try {
    const parsed = JSON.parse(raw) as {
      error?: string;
      operationType?: string;
      path?: string | null;
      authInfo?: { emailVerified?: boolean | null };
    };
    if (parsed && typeof parsed.error === 'string') {
      if (parsed.error.toLowerCase().includes('permission')) {
        return `Akses ke Firebase Firestore ditolak (${parsed.operationType ?? 'akses'}${parsed.path ? ` pada ${parsed.path}` : ''}). Silakan muat ulang halaman atau login ulang dengan Google lalu coba lagi.`;
      }
      return parsed.error;
    }
  } catch {
    // not JSON-serialized FirestoreErrorInfo
  }
  return raw || fallback;
}

interface ErpContextValue {
  mode: 'landing' | 'demo' | 'auth';
  authReady: boolean;
  user: User | null;
  loading: boolean;
  error: string | null;
  activeNav: NavSection;
  setActiveNav: (nav: NavSection) => void;
  fiscalYear: number;
  setFiscalYear: (year: number) => void;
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
  closingHistory: ClosingHistoryRecord[];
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
  inventoryValueFifo: number;

  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
  notify: (type: ToastMessage['type'], text: string) => void;

  enterDemoMode: () => void;
  returnToLanding: () => void;
  handleSignIn: () => Promise<void>;
  handleSignOut: () => Promise<void>;
  refreshWorkspace: () => Promise<void>;
  resetDemoData: () => void;

  createCompany: (payload: SetupCompanyPayload) => Promise<void>;
  updateCompany: (patch: Partial<Pick<CompanyProfile, 'name' | 'entityType' | 'accountingStandard' | 'taxRegime' | 'npwp' | 'nitku' | 'address' | 'equityRatioMode'>>) => Promise<void>;
  saveOwners: (owners: OwnerDraftInput[]) => Promise<void>;
  addInventoryItem: (payload: CreateItemPayload) => Promise<void>;
  updateInventoryItem: (itemId: string, patch: Partial<Pick<InventoryItem, 'name' | 'unit' | 'defaultSellingPrice' | 'reorderPoint'>>) => Promise<void>;
  submitStockMovement: (payload: CreateStockMovementPayload) => Promise<void>;
  submitPurchase: (payload: CreatePurchasePayload) => Promise<void>;
  submitSale: (payload: CreateSalePayload) => Promise<void>;
  submitExpense: (payload: CreateExpensePayload) => Promise<void>;
  submitCapitalContribution: (payload: CreateCapitalContributionPayload) => Promise<void>;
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
  startProCheckout: () => Promise<{
    orderId: string;
    status: 'PAID' | 'PENDING' | 'CLOSED' | 'SIMULATOR';
    simulationOrder?: PreCommercialMidtransOrder;
  }>;
  verifyProPayment: (orderId: string, simulatedMethod?: string) => Promise<boolean>;
}

const ErpContext = createContext<ErpContextValue | null>(null);

export const ErpProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [workspaceEntered, setWorkspaceEntered] = useState<boolean>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('autostart') === '1';
  });
  const [demoActive, setDemoActive] = useState<boolean>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('autostart') === '1';
  });

  const [demoStore, setDemoStore] = useState<DemoStoreShape>(() => loadDemoStore());
  const [cloudCompanies, setCloudCompanies] = useState<CompanyProfile[]>([]);
  const [cloudActiveId, setCloudActiveId] = useState<string>('');
  const [cloudAccounts, setCloudAccounts] = useState<ChartOfAccount[]>([]);
  const [cloudOwners, setCloudOwners] = useState<CompanyOwner[]>([]);
  const [cloudItems, setCloudItems] = useState<InventoryItem[]>([]);
  const [cloudBatches, setCloudBatches] = useState<InventoryBatch[]>([]);
  const [cloudStockMovements, setCloudStockMovements] = useState<StockMovementRecord[]>([]);
  const [cloudJournals, setCloudJournals] = useState<JournalEntry[]>([]);
  const [cloudClosingHistory, setCloudClosingHistory] = useState<ClosingHistoryRecord[]>([]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeNav, setActiveNav] = useState<NavSection>('dashboard');
  const [fiscalYear, setFiscalYear] = useState(2026);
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
  }>({
    companyId: '',
    owners: false,
    stockMovements: false,
    closings: false,
    allJournals: false,
    allBatches: false,
  });

  const inFlightOwnersRef = useRef<Promise<CompanyOwner[]> | null>(null);
  const inFlightMovementsRef = useRef<Promise<StockMovementRecord[]> | null>(null);
  const inFlightClosingsRef = useRef<Promise<ClosingHistoryRecord[]> | null>(null);
  const inFlightAllJournalsRef = useRef<Promise<void> | null>(null);
  const inFlightAllBatchesRef = useRef<Promise<InventoryBatch[]> | null>(null);

  const mode: 'landing' | 'demo' | 'auth' = !workspaceEntered
    ? 'landing'
    : user
    ? 'auth'
    : demoActive
    ? 'demo'
    : 'landing';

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
        localStorage.setItem('ventureledger_mode', 'auth');
      }
    });
    return unsub;
  }, []);

  const loadCloudWorkspace = useCallback(
    async (companyId: string) => {
      if (!user) return;
      setLoading(true);
      setError(null);
      setCloudOwners([]);
      setCloudStockMovements([]);
      setCloudClosingHistory([]);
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
      };
      inFlightOwnersRef.current = null;
      inFlightMovementsRef.current = null;
      inFlightClosingsRef.current = null;
      inFlightAllJournalsRef.current = null;
      inFlightAllBatchesRef.current = null;

      try {
        const existingCompany = cloudCompaniesRef.current.find((c) => c.id === companyId);
        const ws = await fsLoadCompanyWorkspace(user.uid, companyId, { existingCompany });
        setCloudAccounts(ws.accounts);
        setCloudItems(ws.items);
        setCloudBatches(ws.batches);
        setCloudJournals(ws.journals);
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
    [user],
  );

  const ensureOwnersLoaded = useCallback(async (): Promise<CompanyOwner[]> => {
    if (mode !== 'auth' || !user || !cloudActiveId) {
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
    const promise = fsLoadOwners(user.uid, targetCompanyId)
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
  }, [mode, user, cloudActiveId, cloudOwners, demoStore, notify]);

  const ensureStockMovementsLoaded = useCallback(async (): Promise<StockMovementRecord[]> => {
    if (mode !== 'auth' || !user || !cloudActiveId) {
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
    const promise = fsLoadStockMovements(user.uid, targetCompanyId, null)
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
  }, [mode, user, cloudActiveId, cloudStockMovements, demoStore, notify]);

  const ensureClosingsLoaded = useCallback(async (): Promise<ClosingHistoryRecord[]> => {
    if (mode !== 'auth' || !user || !cloudActiveId) {
      return demoStore.closingByCompany[demoStore.activeCompanyId] ?? [];
    }
    if (lazyLoadedRef.current.companyId === cloudActiveId && lazyLoadedRef.current.closings) {
      return cloudClosingHistory;
    }
    if (inFlightClosingsRef.current) {
      return inFlightClosingsRef.current;
    }
    const targetCompanyId = cloudActiveId;
    setLoadingClosings(true);
    const promise = fsLoadClosings(user.uid, targetCompanyId, null)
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
  }, [mode, user, cloudActiveId, cloudClosingHistory, demoStore, notify]);

  const ensureAllJournalsLoaded = useCallback(async () => {
    if (mode !== 'auth' || !user || !cloudActiveId) return;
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
          const page = await fsLoadMoreJournals(user.uid, targetCompanyId, cursor);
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
  }, [mode, user, cloudActiveId, notify]);

  const ensureAllActiveBatchesLoaded = useCallback(async (): Promise<InventoryBatch[]> => {
    if (mode !== 'auth' || !user || !cloudActiveId) return cloudBatches;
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
          const page = await fsLoadMoreBatches(user.uid, targetCompanyId, cursor);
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
  }, [mode, user, cloudActiveId, cloudBatches, notify]);

  const loadMoreItems = useCallback(async () => {
    if (mode !== 'auth' || !user || !cloudActiveId || !itemsCursorRef.current || loadingMoreItems) {
      return;
    }
    setLoadingMoreItems(true);
    try {
      const page = await fsLoadMoreItems(user.uid, cloudActiveId, itemsCursorRef.current);
      itemsCursorRef.current = page.nextCursor;
      setHasMoreItems(page.hasMore);
      setCloudItems((prev) => mergePaginatedById(prev, page.items));
    } catch (err) {
      notify('error', formatCloudError(err, 'Gagal memuat daftar SKU berikutnya.'));
    } finally {
      setLoadingMoreItems(false);
    }
  }, [mode, user, cloudActiveId, loadingMoreItems, notify]);

  const loadMoreJournals = useCallback(async () => {
    if (mode !== 'auth' || !user || !cloudActiveId || !journalsCursorRef.current || loadingMoreJournals) {
      return;
    }
    setLoadingMoreJournals(true);
    try {
      const page = await fsLoadMoreJournals(user.uid, cloudActiveId, journalsCursorRef.current);
      journalsCursorRef.current = page.nextCursor;
      setHasMoreJournals(page.hasMore);
      if (!page.hasMore) lazyLoadedRef.current.allJournals = true;
      setCloudJournals((prev) => mergePaginatedById(prev, page.items));
    } catch (err) {
      notify('error', formatCloudError(err, 'Gagal memuat halaman jurnal berikutnya.'));
    } finally {
      setLoadingMoreJournals(false);
    }
  }, [mode, user, cloudActiveId, loadingMoreJournals, notify]);

  const loadMoreStockMovements = useCallback(async () => {
    if (
      mode !== 'auth' ||
      !user ||
      !cloudActiveId ||
      !stockMovementsCursorRef.current ||
      loadingMoreStockMovements
    ) {
      return;
    }
    setLoadingMoreStockMovements(true);
    try {
      const page = await fsLoadMoreStockMovements(
        user.uid,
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
  }, [mode, user, cloudActiveId, loadingMoreStockMovements, notify]);

  const ensureAllStockMovementsLoaded = useCallback(async () => {
    if (mode !== 'auth' || !user || !cloudActiveId) return;
    if (!stockMovementsCursorRef.current) return;
    const targetCompanyId = cloudActiveId;
    setLoadingMoreStockMovements(true);
    try {
      let cursor: FirestoreCursor = stockMovementsCursorRef.current;
      let hasMore = true;
      let pages = 0;
      const collected: StockMovementRecord[] = [];
      while (cursor && hasMore && pages < 20) {
        const page = await fsLoadMoreStockMovements(user.uid, targetCompanyId, cursor);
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
  }, [mode, user, cloudActiveId, notify]);

  const queryJournalsPage = useCallback(
    async (options: {
      referenceType?: JournalEntry['referenceType'] | 'ALL';
      startDate?: string;
      endDate?: string;
      cursor?: FirestoreCursor;
      pageSize?: number;
    }) => {
      if (mode !== 'auth' || !user || !cloudActiveId) {
        return { items: [], nextCursor: null, hasMore: false };
      }
      return fsQueryJournalsPage(user.uid, cloudActiveId, options);
    },
    [mode, user, cloudActiveId],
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
      if (mode !== 'auth' || !user || !cloudActiveId) {
        return { items: [], nextCursor: null, hasMore: false };
      }
      return fsQueryStockMovementsPage(user.uid, cloudActiveId, options);
    },
    [mode, user, cloudActiveId],
  );

  const loadMoreClosings = useCallback(async () => {
    if (
      mode !== 'auth' ||
      !user ||
      !cloudActiveId ||
      !closingsCursorRef.current ||
      loadingMoreClosings
    ) {
      return;
    }
    setLoadingMoreClosings(true);
    try {
      const page = await fsLoadClosings(user.uid, cloudActiveId, closingsCursorRef.current);
      closingsCursorRef.current = page.nextCursor;
      setHasMoreClosings(page.hasMore);
      setCloudClosingHistory((prev) => mergePaginatedById(prev, page.items));
    } catch (err) {
      notify('error', formatCloudError(err, 'Gagal memuat riwayat tutup buku berikutnya.'));
    } finally {
      setLoadingMoreClosings(false);
    }
  }, [mode, user, cloudActiveId, loadingMoreClosings, notify]);

  const bootstrapAuthUser = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      if (ensuredProfileUidRef.current !== user.uid) {
        await ensureUserProfileDoc(user);
        ensuredProfileUidRef.current = user.uid;
      }
      const list = await fsListCompanies(user.uid);
      setCloudCompanies(list);
      setCloudActiveId((prev) =>
        list.length > 0 ? list.find((c) => c.id === prev)?.id ?? list[0].id : '',
      );
    } catch (err) {
      setError(formatCloudError(err, 'Gagal menghubungkan ke Firebase Firestore.'));
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      void bootstrapAuthUser();
    } else {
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
  }, [user, bootstrapAuthUser]);

  useEffect(() => {
    if (user && cloudActiveId) {
      void loadCloudWorkspace(cloudActiveId);
    }
  }, [user, cloudActiveId, loadCloudWorkspace]);

  // Lazy-load secondary subcollections and complete paginated datasets only when the active section needs them
  useEffect(() => {
    if (mode !== 'auth' || !user || !cloudActiveId || loading) return;
    if (activeNav === 'inventory') {
      void ensureStockMovementsLoaded();
      if (hasMoreBatches) void ensureAllActiveBatchesLoaded();
    } else if (activeNav === 'sales' && hasMoreBatches) {
      void ensureAllActiveBatchesLoaded();
    } else if (activeNav === 'settings') {
      void ensureOwnersLoaded();
    } else if (activeNav === 'equity') {
      void ensureOwnersLoaded();
      void ensureClosingsLoaded();
      if (hasMoreJournals) void ensureAllJournalsLoaded();
    } else if ((activeNav === 'reports' || activeNav === 'tax') && hasMoreJournals) {
      void ensureAllJournalsLoaded();
    }
  }, [
    mode,
    user,
    cloudActiveId,
    loading,
    activeNav,
    hasMoreBatches,
    hasMoreJournals,
    ensureStockMovementsLoaded,
    ensureOwnersLoaded,
    ensureClosingsLoaded,
    ensureAllJournalsLoaded,
    ensureAllActiveBatchesLoaded,
  ]);

  const companies = mode === 'demo' ? demoStore.companies : cloudCompanies;
  const activeCompanyId = mode === 'demo' ? demoStore.activeCompanyId : cloudActiveId;
  const activeCompany = useMemo(
    () => companies.find((c) => c.id === activeCompanyId) ?? companies[0] ?? null,
    [companies, activeCompanyId],
  );

  const subscription = useSubscription(user?.uid, activeCompany?.id, {
    isDemo: mode === 'demo',
    fallbackSubscription: activeCompany?.subscription,
  });

  const accounts = useMemo(
    () =>
      mode === 'demo' && activeCompany
        ? demoStore.accountsByCompany[activeCompany.id] ?? []
        : cloudAccounts,
    [mode, activeCompany, demoStore.accountsByCompany, cloudAccounts],
  );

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
    () => stockSummaries.filter((s) => s.status !== 'SAFE').length,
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
    setWorkspaceEntered(true);
    localStorage.setItem('ventureledger_mode', 'demo');
    setActiveNav('dashboard');
  }, []);

  const returnToLanding = useCallback(() => {
    setWorkspaceEntered(false);
  }, []);

  const handleSignIn = useCallback(async () => {
    if (user || auth.currentUser) {
      setDemoActive(false);
      setWorkspaceEntered(true);
      setActiveNav('dashboard');
      return;
    }
    try {
      await signInWithGoogle();
      setDemoActive(false);
      setWorkspaceEntered(true);
      setActiveNav('dashboard');
      notify('success', 'Berhasil masuk ke akun Google Anda.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal masuk dengan Google.';
      notify('error', msg);
    }
  }, [user, notify]);

  const handleSignOut = useCallback(async () => {
    if (user) {
      await logOut();
      setCloudCompanies([]);
      setCloudActiveId('');
    }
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
    };
    setDemoStore(fresh);
    setPph24Credit(0);
    setPph25Paid(0);
    setStandardOverrideState(null);
    setTaxRegimeOverrideState(null);
    notify('info', 'Data simulasi demo dikembalikan ke kondisi awal.');
  }, [notify]);

  const openPaywall = useCallback((featureLabel?: string) => {
    setPaywallFeature(featureLabel ?? null);
    setPaywallOpen(true);
  }, []);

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
      openPaywall(featureLabel);
      return false;
    },
    [mode, subscription.isProActive, openPaywall],
  );

  const verifyProPayment = useCallback(
    async (orderId: string, simulatedMethod?: string): Promise<boolean> => {
      if (!activeCompany) return false;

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
        notify(
          'success',
          `Simulasi Pembayaran Pra-Komersial (${orderId}) berhasil Lunas (Settlement)!`,
        );
        return true;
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
          simulatedMethod,
          currentExpiresAtIso: activeCompany.subscription?.expiresAt,
        }),
      });
      const rawVerify = await res.text();
      let json: {
        processed?: boolean;
        alreadyPaid?: boolean;
        preCommercialSimulated?: boolean;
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
      if (json.processed || json.alreadyPaid) {
        if (json.subscription) {
          setCloudCompanies((prev) =>
            prev.map((c) =>
              c.id === activeCompany.id ? { ...c, subscription: json.subscription ?? undefined } : c,
            ),
          );
        }
        notify(
          'success',
          json.preCommercialSimulated
            ? `Uji Pembayaran Pra-Komersial (${orderId}) berstatus Settlement! Status pratinjau Paket Pro +30 hari aktif.`
            : 'Paket Pro berhasil diaktifkan (+30 hari)! Semua fitur penuh telah dibuka.',
        );
        return true;
      }
      return false;
    },
    [activeCompany, mode, user, notify],
  );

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
      mode?: 'MIDTRANS_SANDBOX' | 'MIDTRANS_PRODUCTION' | 'PRE_COMMERCIAL_SIMULATION';
      orderId?: string;
      snapToken?: string;
      clientKey?: string;
      snapJsUrl?: string;
      amount?: number;
      companyName?: string;
      customerEmail?: string;
      customerName?: string;
      createdAtIso?: string;
      vaNumberByChannel?: PreCommercialMidtransOrder['vaNumberByChannel'];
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
      await loadMidtransSnapScript(data.snapJsUrl, data.clientKey);
      const orderId = data.orderId;

      return new Promise((resolve, reject) => {
        window.snap!.pay(data.snapToken!, {
          onSuccess: () => {
            void verifyProPayment(orderId)
              .then((paid) => resolve({ orderId, status: paid ? 'PAID' : 'PENDING' }))
              .catch((err) => reject(err));
          },
          onPending: () => {
            notify('info', 'Pembayaran menunggu penyelesaian. Klik Verifikasi setelah transfer selesai.');
            resolve({ orderId, status: 'PENDING' });
          },
          onError: (snapErr) => {
            reject(new Error(snapErr?.status_message || 'Pembayaran Midtrans gagal diproses.'));
          },
          onClose: () => {
            resolve({ orderId, status: 'CLOSED' });
          },
        });
      });
    }

    const simulationOrder: PreCommercialMidtransOrder = {
      orderId: data.orderId,
      companyId: activeCompany.id,
      companyName: data.companyName || activeCompany.name,
      customerEmail: data.customerEmail || user.email || 'merchant@ventuream.id',
      customerName: data.customerName || user.displayName || 'Pengguna VentureLedger',
      itemName: 'VentureLedger ERP Paket Pro (30 Hari)',
      grossAmount: data.amount ?? 150_000,
      createdAtIso: data.createdAtIso ?? new Date().toISOString(),
      vaNumberByChannel:
        data.vaNumberByChannel ??
        buildPreCommercialMidtransOrder({
          companyId: activeCompany.id,
          companyName: activeCompany.name,
          customerEmail: user.email || 'merchant@ventuream.id',
          customerName: user.displayName || 'Pengguna VentureLedger',
        }).vaNumberByChannel,
    };

    return {
      orderId: simulationOrder.orderId,
      status: 'SIMULATOR',
      simulationOrder,
    };
  }, [activeCompany, mode, user, verifyProPayment, notify]);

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
        } else if (user && subscription.isProActive) {
          void fsUpdateCompany(user.uid, activeCompany.id, { accountingStandard: std })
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
    [activeCompany, mode, user, subscription.isProActive, notify],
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
        } else if (user && subscription.isProActive) {
          void fsUpdateCompany(user.uid, activeCompany.id, { taxRegime: regime })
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
    [activeCompany, mode, user, subscription.isProActive, notify],
  );

  const createCompany = useCallback(
    async (payload: SetupCompanyPayload) => {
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
        const newItems: InventoryItem[] = payload.seedSampleItems
          ? [
              { id: `${companyId}-i1`, companyId, sku: 'SKU-001', name: 'Produk Unggulan Utama', unit: 'Pcs', defaultSellingPrice: 140000, reorderPoint: 20 },
              { id: `${companyId}-i2`, companyId, sku: 'SKU-002', name: 'Paket Bundling Grosir', unit: 'Box', defaultSellingPrice: 320000, reorderPoint: 10 },
            ]
          : [];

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
        }));
        notify('success', `Entitas "${newCo.name}" berhasil didaftarkan.`);
        return;
      }

      if (!user) throw new Error('Silakan masuk dengan Google terlebih dahulu.');
      try {
        const created = await fsSetupCompany(user.uid, payload);
        setCloudCompanies((prev) => [...prev, created]);
        setCloudActiveId(created.id);
        notify('success', `Entitas "${created.name}" tersimpan di Firebase Firestore.`);
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal membuat entitas baru.'));
      }
    },
    [mode, user, fiscalYear, notify],
  );

  const updateCompany = useCallback(
    async (patch: Partial<Pick<CompanyProfile, 'name' | 'entityType' | 'accountingStandard' | 'taxRegime' | 'npwp' | 'nitku' | 'address'>>) => {
      if (!activeCompany) return;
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
      if (!user) throw new Error('Silakan masuk dengan Google terlebih dahulu.');
      try {
        await fsUpdateCompany(user.uid, activeCompany.id, patch);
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
    [activeCompany, mode, user, guardProAction, notify],
  );

  const saveOwners = useCallback(
    async (newOwners: OwnerDraftInput[]) => {
      if (!activeCompany) return;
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
      if (!user) throw new Error('Silakan masuk dengan Google terlebih dahulu.');
      try {
        const currentOwners =
          lazyLoadedRef.current.companyId === activeCompany.id && lazyLoadedRef.current.owners
            ? owners
            : await ensureOwnersLoaded();
        const syncedOwners = await fsReplaceOwners(
          user.uid,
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
    [activeCompany, mode, user, owners, ensureOwnersLoaded, guardProAction, notify],
  );

  const addInventoryItem = useCallback(
    async (payload: CreateItemPayload) => {
      if (!activeCompany) return;
      if (!guardProAction('Tambah Master SKU Barang')) {
        throw new Error('Masa aktif Paket Pro berakhir. Silakan aktifkan Paket Pro untuk melanjutkan.');
      }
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
          reorderPoint: payload.reorderPoint,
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
      if (!user) throw new Error('Silakan masuk dengan Google terlebih dahulu.');
      try {
        const createdItem = await fsAddInventoryItem(user.uid, activeCompany.id, items, payload);
        setCloudItems((prev) =>
          [...prev, createdItem].sort((a, b) => a.sku.localeCompare(b.sku)),
        );
        notify('success', `SKU ${createdItem.sku} ditambahkan.`);
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal menambahkan SKU.'));
      }
    },
    [activeCompany, mode, user, items, guardProAction, notify],
  );

  const updateInventoryItem = useCallback(
    async (
      itemId: string,
      patch: Partial<Pick<InventoryItem, 'name' | 'unit' | 'defaultSellingPrice' | 'reorderPoint'>>,
    ) => {
      if (!activeCompany) return;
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
      if (!user) throw new Error('Silakan masuk dengan Google terlebih dahulu.');
      try {
        await fsUpdateInventoryItem(user.uid, activeCompany.id, itemId, patch);
        setCloudItems((prev) =>
          prev.map((item) => (item.id === itemId ? { ...item, ...patch } : item)),
        );
        notify('success', 'Pengaturan stok minimum barang tersimpan.');
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal memperbarui barang.'));
      }
    },
    [activeCompany, mode, user, guardProAction, notify],
  );

  const submitStockMovement = useCallback(
    async (payload: CreateStockMovementPayload) => {
      if (!activeCompany) return;
      if (!guardProAction('Catat Mutasi Stok Barang')) {
        throw new Error('Masa aktif Paket Pro berakhir. Silakan aktifkan Paket Pro untuk melanjutkan.');
      }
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

        notify(
          'success',
          `${payload.direction === 'IN' ? 'Barang masuk' : 'Barang keluar'} ${payload.referenceNo} (${payload.qty} ${item.unit} ${item.sku}) tercatat${newJournal ? ' & jurnal diposting.' : '.'}`,
        );
        return;
      }

      if (!user) throw new Error('Silakan masuk dengan Google terlebih dahulu.');
      try {
        const activeBatches = hasMoreBatches
          ? await ensureAllActiveBatchesLoaded()
          : batches;
        const res = await fsRecordStockMovement(
          user.uid,
          activeCompany.id,
          items,
          activeBatches,
          payload,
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
          setCloudJournals((prev) => [res.newJournal!, ...prev]);
        }
        setCloudStockMovements((prev) => [res.newMovement, ...prev]);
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
      mode,
      user,
      items,
      batches,
      hasMoreBatches,
      ensureAllActiveBatchesLoaded,
      guardProAction,
      notify,
    ],
  );

  const submitPurchase = useCallback(
    async (payload: CreatePurchasePayload) => {
      if (!activeCompany) return;
      if (!guardProAction('Catat Pembelian Stok FIFO')) {
        throw new Error('Masa aktif Paket Pro berakhir. Silakan aktifkan Paket Pro untuk melanjutkan.');
      }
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
        const rawLines = buildPurchaseJournalLines(totalCost, payload.paymentMethod);
        const entry: JournalEntry = {
          id: `demo-jrn-${Date.now()}`,
          companyId: activeCompany.id,
          entryDate: payload.entryDate,
          referenceType: 'PURCHASE',
          referenceNo: payload.referenceNo,
          description:
            payload.description?.trim() ||
            `Pembelian stok ${item.name} (${payload.qty} ${item.unit} @ Rp ${Math.round(payload.unitCost).toLocaleString('id-ID')})`,
          lines: rawLines.map((l, idx) => ({ id: `dl-${Date.now()}-${idx}`, ...l })),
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
        notify('success', `Pembelian ${payload.referenceNo} berhasil diposting. Layer FIFO & jurnal diperbarui.`);
        return;
      }

      if (!user) throw new Error('Silakan masuk dengan Google terlebih dahulu.');
      try {
        const activeBatches = hasMoreBatches
          ? await ensureAllActiveBatchesLoaded()
          : batches;
        const res = await fsRecordPurchase(
          user.uid,
          activeCompany.id,
          items,
          activeBatches,
          payload,
        );
        setCloudBatches((prev) => [...prev, res.newBatch]);
        setCloudJournals((prev) => [res.newJournal, ...prev]);
        setCloudStockMovements((prev) => [res.newMovement, ...prev]);
        notify('success', `Pembelian ${payload.referenceNo} & jurnal FIFO berhasil diposting.`);
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal mencatat pembelian.'));
      }
    },
    [
      activeCompany,
      mode,
      user,
      items,
      batches,
      hasMoreBatches,
      ensureAllActiveBatchesLoaded,
      guardProAction,
      notify,
    ],
  );

  const submitSale = useCallback(
    async (payload: CreateSalePayload) => {
      if (!activeCompany) return;
      if (!guardProAction('Terbitkan Faktur Penjualan POS')) {
        throw new Error('Masa aktif Paket Pro berakhir. Silakan aktifkan Paket Pro untuk melanjutkan.');
      }
      if (mode === 'demo') {
        let totalRev = 0;
        let totalCogs = 0;
        const workingBatches = batches.map((b) => ({ ...b }));
        const names: string[] = [];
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

        const rawLines = buildSaleJournalLines(totalRev, totalCogs, payload.paymentMethod);
        const entry: JournalEntry = {
          id: jrnId,
          companyId: activeCompany.id,
          entryDate: payload.entryDate,
          referenceType: 'SALE',
          referenceNo: payload.invoiceNo,
          description: payload.description?.trim() || `Penjualan stok ${names.join(', ')}`,
          lines: rawLines.map((l, idx) => ({ id: `dl-${Date.now()}-${idx}`, ...l })),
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
        notify(
          'success',
          `Penjualan ${payload.invoiceNo} diposting. 4 baris jurnal & HPP FIFO Rp ${Math.round(totalCogs).toLocaleString('id-ID')} otomatis tercatat.`,
        );
        return;
      }

      if (!user) throw new Error('Silakan masuk dengan Google terlebih dahulu.');
      try {
        const activeBatches = hasMoreBatches
          ? await ensureAllActiveBatchesLoaded()
          : batches;
        const res = await fsRecordSale(user.uid, activeCompany.id, items, activeBatches, payload);
        const updMap = new Map(res.updatedBatches.map((u) => [u.id, u.qtyRemaining]));
        setCloudBatches((prev) =>
          prev
            .map((b) => (updMap.has(b.id) ? { ...b, qtyRemaining: updMap.get(b.id)! } : b))
            .filter((b) => b.qtyRemaining > 0),
        );
        setCloudJournals((prev) => [res.newJournal, ...prev]);
        setCloudStockMovements((prev) => [...res.newMovements, ...prev]);
        notify(
          'success',
          `Penjualan ${payload.invoiceNo} diposting. 4 baris jurnal & HPP FIFO Rp ${Math.round(res.totalCogs).toLocaleString('id-ID')} otomatis tercatat.`,
        );
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal mencatat penjualan.'));
      }
    },
    [
      activeCompany,
      mode,
      user,
      batches,
      items,
      hasMoreBatches,
      ensureAllActiveBatchesLoaded,
      guardProAction,
      notify,
    ],
  );

  const submitExpense = useCallback(
    async (payload: CreateExpensePayload) => {
      if (!activeCompany) return;
      if (!guardProAction('Catat Biaya & Pendapatan Lainnya')) {
        throw new Error('Masa aktif Paket Pro berakhir. Silakan aktifkan Paket Pro untuk melanjutkan.');
      }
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
        };
        setDemoStore((prev) => ({
          ...prev,
          journalsByCompany: {
            ...prev.journalsByCompany,
            [activeCompany.id]: [entry, ...(prev.journalsByCompany[activeCompany.id] ?? [])],
          },
        }));
        notify('success', `Jurnal ${payload.referenceNo} berhasil diposting dengan tag pajak otomatis.`);
        return;
      }

      if (!user) throw new Error('Silakan masuk dengan Google terlebih dahulu.');
      try {
        const newJournal = await fsRecordExpense(user.uid, activeCompany.id, accounts, payload);
        setCloudJournals((prev) => [newJournal, ...prev]);
        notify('success', `Transaksi ${payload.referenceNo} berhasil diposting ke Buku Besar.`);
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal mencatat transaksi.'));
      }
    },
    [activeCompany, mode, user, accounts, guardProAction, notify],
  );

  const submitCapitalContribution = useCallback(
    async (payload: CreateCapitalContributionPayload) => {
      if (!activeCompany) return;
      if (!guardProAction('Catat Saldo Awal & Setoran Modal')) {
        throw new Error('Masa aktif Paket Pro berakhir. Silakan aktifkan Paket Pro untuk melanjutkan.');
      }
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
        };
        setDemoStore((prev) => ({
          ...prev,
          journalsByCompany: {
            ...prev.journalsByCompany,
            [activeCompany.id]: [entry, ...(prev.journalsByCompany[activeCompany.id] ?? [])],
          },
        }));
        notify(
          'success',
          `${payload.referenceType === 'OPENING' ? 'Saldo awal' : 'Tambahan modal disetor'} ${payload.referenceNo} berhasil diposting ke Buku Besar.`,
        );
        return;
      }

      if (!user) throw new Error('Silakan masuk dengan Google terlebih dahulu.');
      try {
        const newJournal = await fsRecordCapitalContribution(
          user.uid,
          activeCompany.id,
          accounts,
          {
            ...payload,
            ownerId: capitalOwnerId,
            ownerName: capitalOwnerName,
          },
        );
        setCloudJournals((prev) => {
          const next = [newJournal, ...prev];
          journalsRef.current = next;
          return next;
        });
        notify(
          'success',
          `${payload.referenceType === 'OPENING' ? 'Saldo awal' : 'Tambahan modal disetor'} ${payload.referenceNo} berhasil diposting ke Buku Besar.`,
        );
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal mencatat setoran modal.'));
      }
    },
    [activeCompany, mode, user, accounts, owners, guardProAction, notify],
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
      if (!guardProAction('Tutup Buku & Distribusi Dividen V-Equity')) {
        throw new Error('Masa aktif Paket Pro berakhir. Silakan aktifkan Paket Pro untuk melanjutkan.');
      }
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
      if (!guardProAction('Catat Pencairan Dividen V-Equity')) {
        throw new Error('Masa aktif Paket Pro berakhir. Silakan aktifkan Paket Pro untuk melanjutkan.');
      }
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

      if (!user) throw new Error('Silakan masuk dengan Google terlebih dahulu.');
      try {
        const res = await fsSettleClosingDividend(user.uid, activeCompany.id, norm, params);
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
    [activeCompany, closingHistory, mode, user, guardProAction, notify],
  );

  const settleClosingTax = useCallback(
    async (
      recordId: string,
      params: { paidDate: string; paymentMethod: ClosingSettlementMethod; taxNtpn?: string },
    ) => {
      if (!activeCompany) return;
      if (!guardProAction('Catat Setoran Pajak Dividen & PPh Terutang')) {
        throw new Error('Masa aktif Paket Pro berakhir. Silakan aktifkan Paket Pro untuk melanjutkan.');
      }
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

      if (!user) throw new Error('Silakan masuk dengan Google terlebih dahulu.');
      try {
        const res = await fsSettleClosingTax(user.uid, activeCompany.id, norm, params);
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
    [activeCompany, closingHistory, mode, user, guardProAction, notify],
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

  const value: ErpContextValue = {
    mode,
    authReady,
    user,
    loading,
    error,
    activeNav,
    setActiveNav,
    fiscalYear,
    setFiscalYear,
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
    closingHistory,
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
    inventoryValueFifo,
    toasts,
    dismissToast,
    notify,
    enterDemoMode,
    returnToLanding,
    handleSignIn,
    handleSignOut,
    refreshWorkspace,
    resetDemoData,
    createCompany,
    updateCompany,
    saveOwners,
    addInventoryItem,
    updateInventoryItem,
    submitStockMovement,
    submitPurchase,
    submitSale,
    submitExpense,
    submitCapitalContribution,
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
