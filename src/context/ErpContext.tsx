import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth, logOut, signInWithGoogle } from '../lib/firebase';
import {
  ensureUserProfileDoc,
  fsAddInventoryItem,
  fsExecuteProfitClosing,
  fsListCompanies,
  fsLoadCompanyWorkspace,
  fsRecordExpense,
  fsRecordPurchase,
  fsRecordSale,
  fsRecordStockMovement,
  fsReplaceOwners,
  fsSetupCompany,
  fsUpdateCompany,
  fsUpdateInventoryItem,
} from '../lib/firestore-service';
import {
  assertBalancedJournal,
  buildAccountActivityMap,
  buildCoaTemplate,
  buildCoretaxCsv,
  buildPurchaseJournalLines,
  buildSaleJournalLines,
  buildStockInJournalLines,
  buildStockMutationCsv,
  buildStockOutJournalLines,
  computeDailyStockMutationReport,
  computeFifoConsumption,
  computeStockSummaryAndAlerts,
  computeVEquityDistribution,
  createDemoWorkspace,
  generateBalanceSheet,
  generateIncomeStatement,
  getSettlementAccount,
  round2,
  roundRupiah,
  runVTaxFiscalReconciliation,
} from '../shared/erp-engine';
import type {
  AccountingStandard,
  BalanceSheetReport,
  ChartOfAccount,
  ClosingHistoryRecord,
  CompanyOwner,
  CompanyProfile,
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
  address?: string;
  openingCash: number;
  openingBank: number;
  seedSampleItems: boolean;
  owners: Array<{
    ownerName: string;
    ownerTaxType: OwnerTaxType;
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
  items: InventoryItem[];
  batches: InventoryBatch[];
  stockMovements: StockMovementRecord[];
  stockSummaries: ItemStockSummary[];
  lowStockCount: number;
  journals: JournalEntry[];
  closingHistory: ClosingHistoryRecord[];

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
  updateCompany: (patch: Partial<Pick<CompanyProfile, 'name' | 'entityType' | 'accountingStandard' | 'taxRegime' | 'npwp' | 'address'>>) => Promise<void>;
  saveOwners: (owners: Omit<CompanyOwner, 'id' | 'companyId'>[]) => Promise<void>;
  addInventoryItem: (payload: CreateItemPayload) => Promise<void>;
  updateInventoryItem: (itemId: string, patch: Partial<Pick<InventoryItem, 'name' | 'unit' | 'defaultSellingPrice' | 'reorderPoint'>>) => Promise<void>;
  submitStockMovement: (payload: CreateStockMovementPayload) => Promise<void>;
  submitPurchase: (payload: CreatePurchasePayload) => Promise<void>;
  submitSale: (payload: CreateSalePayload) => Promise<void>;
  submitExpense: (payload: CreateExpensePayload) => Promise<void>;
  submitProfitClosing: (params: {
    retainedEarningsPct: number;
    reinvestDividendInId: boolean;
  }) => Promise<void>;
  exportCoretaxCsv: () => void;
  exportStockMutationsCsv: (filters: {
    startDate: string;
    endDate: string;
    itemId?: string | 'ALL';
    direction?: 'ALL' | StockMovementDirection;
  }) => void;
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
      try {
        const ws = await fsLoadCompanyWorkspace(user.uid, companyId);
        setCloudAccounts(ws.accounts);
        setCloudOwners(ws.owners);
        setCloudItems(ws.items);
        setCloudBatches(ws.batches);
        setCloudStockMovements(ws.stockMovements);
        setCloudJournals(ws.journals);
        setCloudClosingHistory(ws.closingHistory);
        setCloudCompanies((prev) =>
          prev.map((c) => (c.id === companyId ? ws.company : c)),
        );
      } catch (err) {
        setError(formatCloudError(err, 'Gagal memuat data Firebase Firestore.'));
      } finally {
        setLoading(false);
      }
    },
    [user],
  );

  const bootstrapAuthUser = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      await ensureUserProfileDoc(user);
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
    }
  }, [user, bootstrapAuthUser]);

  useEffect(() => {
    if (user && cloudActiveId) {
      void loadCloudWorkspace(cloudActiveId);
    }
  }, [user, cloudActiveId, loadCloudWorkspace]);

  const companies = mode === 'demo' ? demoStore.companies : cloudCompanies;
  const activeCompanyId = mode === 'demo' ? demoStore.activeCompanyId : cloudActiveId;
  const activeCompany = useMemo(
    () => companies.find((c) => c.id === activeCompanyId) ?? companies[0] ?? null,
    [companies, activeCompanyId],
  );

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

  const closingHistory = useMemo(
    () =>
      mode === 'demo' && activeCompany
        ? demoStore.closingByCompany[activeCompany.id] ?? []
        : cloudClosingHistory,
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
        } else if (user) {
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
    [activeCompany, mode, user, notify],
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
        } else if (user) {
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
    [activeCompany, mode, user, notify],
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
    async (patch: Partial<Pick<CompanyProfile, 'name' | 'entityType' | 'accountingStandard' | 'taxRegime' | 'npwp' | 'address'>>) => {
      if (!activeCompany) return;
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
    [activeCompany, mode, user, notify],
  );

  const saveOwners = useCallback(
    async (newOwners: Omit<CompanyOwner, 'id' | 'companyId'>[]) => {
      if (!activeCompany) return;
      const totalPct = round2(newOwners.reduce((s, o) => s + o.profitSharePercentage, 0));
      if (Math.abs(totalPct - 100) > 0.05) {
        throw new Error(`Total porsi bagi hasil pemilik harus 100% (saat ini ${totalPct}%).`);
      }
      if (mode === 'demo') {
        const mapped = newOwners.map((o, idx) => ({
          id: `demo-owner-${Date.now()}-${idx}`,
          companyId: activeCompany.id,
          ...o,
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
        await fsReplaceOwners(user.uid, activeCompany.id, owners, newOwners);
        await loadCloudWorkspace(activeCompany.id);
        notify('success', 'Komposisi pemilik / sekutu tersimpan di Firebase Firestore.');
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal menyimpan pemilik.'));
      }
    },
    [activeCompany, mode, user, owners, loadCloudWorkspace, notify],
  );

  const addInventoryItem = useCallback(
    async (payload: CreateItemPayload) => {
      if (!activeCompany) return;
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
        await fsAddInventoryItem(user.uid, activeCompany.id, items, payload);
        await loadCloudWorkspace(activeCompany.id);
        notify('success', `SKU ${payload.sku.toUpperCase()} ditambahkan.`);
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal menambahkan SKU.'));
      }
    },
    [activeCompany, mode, user, items, loadCloudWorkspace, notify],
  );

  const updateInventoryItem = useCallback(
    async (
      itemId: string,
      patch: Partial<Pick<InventoryItem, 'name' | 'unit' | 'defaultSellingPrice' | 'reorderPoint'>>,
    ) => {
      if (!activeCompany) return;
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
        await loadCloudWorkspace(activeCompany.id);
        notify('success', 'Pengaturan stok minimum barang tersimpan.');
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal memperbarui barang.'));
      }
    },
    [activeCompany, mode, user, loadCloudWorkspace, notify],
  );

  const submitStockMovement = useCallback(
    async (payload: CreateStockMovementPayload) => {
      if (!activeCompany) return;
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
        await fsRecordStockMovement(user.uid, activeCompany.id, items, batches, payload);
        await loadCloudWorkspace(activeCompany.id);
        notify(
          'success',
          `${payload.direction === 'IN' ? 'Barang masuk' : 'Barang keluar'} ${payload.referenceNo} tersimpan ke Firebase Firestore.`,
        );
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal mencatat mutasi stok.'));
      }
    },
    [activeCompany, mode, user, items, batches, loadCloudWorkspace, notify],
  );

  const submitPurchase = useCallback(
    async (payload: CreatePurchasePayload) => {
      if (!activeCompany) return;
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
        await fsRecordPurchase(user.uid, activeCompany.id, items, batches, payload);
        await loadCloudWorkspace(activeCompany.id);
        notify('success', `Pembelian ${payload.referenceNo} & jurnal FIFO berhasil diposting.`);
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal mencatat pembelian.'));
      }
    },
    [activeCompany, mode, user, items, batches, loadCloudWorkspace, notify],
  );

  const submitSale = useCallback(
    async (payload: CreateSalePayload) => {
      if (!activeCompany) return;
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
        const totalCogs = await fsRecordSale(user.uid, activeCompany.id, items, batches, payload);
        await loadCloudWorkspace(activeCompany.id);
        notify(
          'success',
          `Penjualan ${payload.invoiceNo} diposting. 4 baris jurnal & HPP FIFO Rp ${Math.round(totalCogs).toLocaleString('id-ID')} otomatis tercatat.`,
        );
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal mencatat penjualan.'));
      }
    },
    [activeCompany, mode, user, batches, items, loadCloudWorkspace, notify],
  );

  const submitExpense = useCallback(
    async (payload: CreateExpensePayload) => {
      if (!activeCompany) return;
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
        await fsRecordExpense(user.uid, activeCompany.id, accounts, payload);
        await loadCloudWorkspace(activeCompany.id);
        notify('success', `Transaksi ${payload.referenceNo} berhasil diposting ke Buku Besar.`);
      } catch (err) {
        throw new Error(formatCloudError(err, 'Gagal mencatat transaksi.'));
      }
    },
    [activeCompany, mode, user, accounts, loadCloudWorkspace, notify],
  );

  const submitProfitClosing = useCallback(
    async (params: { retainedEarningsPct: number; reinvestDividendInId: boolean }) => {
      if (!activeCompany || !fiscalReconciliation) return;
      if (mode === 'demo') {
        const dist = computeVEquityDistribution({
          entityType: activeCompany.entityType,
          fiscalYear,
          netProfitAfterTax: fiscalReconciliation.netProfitAfterTaxForDividend,
          retainedEarningsPct: params.retainedEarningsPct,
          reinvestDividendInId: params.reinvestDividendInId,
          owners,
        });
        const refNo = `CLS-${fiscalYear}-${Date.now().toString().slice(-4)}`;
        const closingDate = `${fiscalYear}-12-31`;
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
        const entry: JournalEntry | null =
          lines.length >= 2
            ? {
                id: `demo-cls-${Date.now()}`,
                companyId: activeCompany.id,
                entryDate: closingDate,
                referenceType: 'CLOSING',
                referenceNo: refNo,
                description: `Tutup buku & distribusi dividen Tahun Pajak ${fiscalYear} (Laba Ditahan ${params.retainedEarningsPct}%)`,
                lines,
              }
            : null;
        const record: ClosingHistoryRecord = {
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
          journalReferenceNo: refNo,
          allocations: dist.allocations,
        };
        setDemoStore((prev) => ({
          ...prev,
          journalsByCompany: {
            ...prev.journalsByCompany,
            [activeCompany.id]: entry
              ? [entry, ...(prev.journalsByCompany[activeCompany.id] ?? [])]
              : prev.journalsByCompany[activeCompany.id] ?? [],
          },
          closingByCompany: {
            ...prev.closingByCompany,
            [activeCompany.id]: [record, ...(prev.closingByCompany[activeCompany.id] ?? [])],
          },
        }));
        notify('success', `Tutup buku ${fiscalYear} selesai. Jurnal distribusi ${refNo} telah diposting.`);
        return;
      }

      if (!user) throw new Error('Silakan masuk dengan Google terlebih dahulu.');
      try {
        const refNo = await fsExecuteProfitClosing(user.uid, activeCompany, accounts, owners, {
          fiscalYear,
          netProfitAfterTax: fiscalReconciliation.netProfitAfterTaxForDividend,
          retainedEarningsPct: params.retainedEarningsPct,
          reinvestDividendInId: params.reinvestDividendInId,
        });
        await loadCloudWorkspace(activeCompany.id);
        notify('success', `Tutup buku ${fiscalYear} berhasil. Jurnal ${refNo} diposting.`);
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
      accounts,
      loadCloudWorkspace,
      notify,
    ],
  );

  const exportCoretaxCsv = useCallback(() => {
    if (!fiscalReconciliation || !activeCompany) return;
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
  }, [fiscalReconciliation, activeCompany, fiscalYear, notify]);

  const exportStockMutationsCsv = useCallback(
    (filters: {
      startDate: string;
      endDate: string;
      itemId?: string | 'ALL';
      direction?: 'ALL' | StockMovementDirection;
    }) => {
      if (!activeCompany) return;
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
    [activeCompany, items, batches, stockMovements, notify],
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
    items,
    batches,
    stockMovements,
    stockSummaries,
    lowStockCount,
    journals,
    closingHistory,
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
    submitProfitClosing,
    exportCoretaxCsv,
    exportStockMutationsCsv,
  };

  return <ErpContext.Provider value={value}>{children}</ErpContext.Provider>;
};

export function useErp(): ErpContextValue {
  const ctx = useContext(ErpContext);
  if (!ctx) throw new Error('useErp must be used within ErpProvider');
  return ctx;
}
