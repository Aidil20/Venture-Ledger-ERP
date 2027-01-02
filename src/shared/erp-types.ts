export type EntityType = 'PT_UMUM' | 'PT_PERORANGAN' | 'CV' | 'FIRMA';
export type AccountingStandard = 'SAK_EMKM' | 'SAK_EP';
export type TaxRegime = 'UMKM_FINAL_05' | 'PPH_BADAN_UMUM';
export type AccountCategory = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'COGS' | 'EXPENSE';
export type NormalBalance = 'DEBIT' | 'CREDIT';
export type AdjustmentType = 'NONE' | 'POSITIVE' | 'NEGATIVE' | 'PROPORTIONAL';
export type OwnerTaxType = 'WP_OP' | 'WP_BADAN';
export type PaymentMethod = 'CASH' | 'BANK' | 'CREDIT';

export interface FiscalRuleDef {
  ruleCode: string;
  adjustmentType: AdjustmentType;
  legalCitation: string;
  description: string;
}

export interface CoaTemplateItem {
  code: string;
  name: string;
  category: AccountCategory;
  normalBalance: NormalBalance;
  fiscalRuleCode: string;
}

export type SubscriptionPlan = 'PRO';
export type SubscriptionStatus = 'TRIAL' | 'ACTIVE' | 'EXPIRED';
export type EquityRatioMode = 'AUTO_FROM_CAPITAL' | 'CUSTOM_PERCENT';

export interface CompanySubscription {
  plan: SubscriptionPlan;
  status: SubscriptionStatus;
  expiresAt: string; // ISO-8601 timestamp
  lastOrderId: string;
}

export interface CompanyProfile {
  id: string;
  name: string;
  entityType: EntityType;
  accountingStandard: AccountingStandard;
  inventoryMethod: 'FIFO';
  taxRegime: TaxRegime;
  npwp: string;
  nitku?: string;
  address: string;
  phone?: string;
  email?: string;
  bankName?: string;
  bankAccountNo?: string;
  bankAccountHolder?: string;
  invoiceFooter?: string;
  businessSector?: string;
  calkAdditionalNotes?: string;
  calkSignCity?: string;
  calkSignName?: string;
  calkSignRole?: string;
  fiscalYearStartMonth: number;
  equityRatioMode?: EquityRatioMode;
  subscription?: CompanySubscription;
  createdAt?: string;
}

export interface ChartOfAccount {
  id: string;
  companyId: string;
  code: string;
  name: string;
  category: AccountCategory;
  normalBalance: NormalBalance;
  fiscalRuleCode: string;
}

export interface CompanyOwner {
  id: string;
  companyId: string;
  ownerName: string;
  ownerTaxType: OwnerTaxType;
  npwpOrNik?: string;
  role: string;
  profitSharePercentage: number;
  capitalContribution: number;
}

export interface InventoryItem {
  id: string;
  companyId: string;
  sku: string;
  name: string;
  unit: string;
  defaultSellingPrice: number;
  reorderPoint: number;
  isActive?: boolean;
}

export interface InventoryBatch {
  id: string;
  companyId: string;
  itemId: string;
  batchCode: string;
  receivedDate: string;
  qtyReceived: number;
  qtyRemaining: number;
  unitCost: number;
  referenceNo: string;
}

export interface JournalLine {
  id: string;
  accountCode: string;
  accountName: string;
  debit: number;
  credit: number;
}

export interface JournalSaleLineItem {
  sku: string;
  itemName: string;
  qty: number;
  unit: string;
  unitPrice: number;
}

export interface JournalEntry {
  id: string;
  companyId: string;
  entryDate: string;
  referenceType:
    | 'OPENING'
    | 'PURCHASE'
    | 'SALE'
    | 'EXPENSE'
    | 'OTHER_INCOME'
    | 'CLOSING'
    | 'MANUAL'
    | 'AP_PAYMENT'
    | 'AR_PAYMENT'
    | 'OPNAME'
    | 'SALES_RETURN'
    | 'PURCHASE_RETURN'
    | 'FIXED_ASSET'
    | 'DEPRECIATION';
  referenceNo: string;
  description: string;
  lines: JournalLine[];
  lineItems?: JournalSaleLineItem[];
  capitalOwnerId?: string;
  capitalOwnerName?: string;
  counterpartyName?: string;
  counterpartyPhone?: string;
  dueDate?: string;
  settlementTargetId?: string;
  cashReceived?: number;
  changeAmount?: number;
  createdByUid?: string;
  createdByEmail?: string;
  createdByName?: string;
  createdByRole?: 'owner' | 'akuntan' | 'kasir';
  createdAt?: string;
}

export interface FifoLayerAllocation {
  batchId: string;
  batchCode: string;
  receivedDate: string;
  qtyUsed: number;
  unitCost: number;
  subtotalCost: number;
}

export interface FifoConsumptionResult {
  totalQtyUsed: number;
  totalCogs: number;
  allocations: FifoLayerAllocation[];
  updatedBatches: Array<{ id: string; qtyRemaining: number }>;
}

export interface FinancialReportLine {
  reportCode: string;
  lineItem: string;
  category: AccountCategory;
  amount: number;
  fiscalRuleCode?: string;
}

export interface IncomeStatementReport {
  standard: AccountingStandard;
  startDate: string;
  endDate: string;
  lines: FinancialReportLine[];
  totalRevenue: number;
  totalCogs: number;
  grossProfit: number;
  totalOperatingExpense: number;
  totalTaxExpense: number;
  netProfitBeforeTax: number;
  netProfitAfterTax: number;
}

export interface BalanceSheetReport {
  standard: AccountingStandard;
  asOfDate: string;
  assets: FinancialReportLine[];
  liabilities: FinancialReportLine[];
  equity: FinancialReportLine[];
  totalAssets: number;
  totalLiabilities: number;
  totalEquity: number;
  totalLiabilitiesAndEquity: number;
  isBalanced: boolean;
  difference: number;
}

export type CashFlowActivityCategory = 'OPERATING' | 'INVESTING' | 'FINANCING';

export interface CashFlowStatementLine {
  reportCode: string;
  lineItem: string;
  activity: CashFlowActivityCategory;
  direction: 'INFLOW' | 'OUTFLOW';
  amount: number;
}

export interface CashEquivalentAccountBalance {
  code: string;
  name: string;
  openingBalance: number;
  netChange: number;
  endingBalance: number;
}

export interface CashFlowStatementReport {
  standard: AccountingStandard;
  startDate: string;
  endDate: string;
  operatingLines: CashFlowStatementLine[];
  investingLines: CashFlowStatementLine[];
  financingLines: CashFlowStatementLine[];
  netOperatingCash: number;
  netInvestingCash: number;
  netFinancingCash: number;
  netCashChange: number;
  openingCashAndEquivalents: number;
  endingCashAndEquivalents: number;
  cashEquivalentsBreakdown: CashEquivalentAccountBalance[];
  balanceSheetCashAndEquivalents: number;
  isReconciled: boolean;
  difference: number;
}

export interface TaxWorksheetRow {
  code: string;
  accountName: string;
  category: AccountCategory;
  commercial: number;
  positiveCorrection: number;
  negativeCorrection: number;
  fiscal: number;
  adjustmentType: AdjustmentType;
  legalCitation: string;
}

export interface FiscalReconciliationResult {
  engine: string;
  fiscalYear: number;
  taxRegime: TaxRegime;
  grossTurnover: number;
  commercialNetProfit: number;
  fiscalNetProfit: number;
  totalPositiveCorrection: number;
  totalNegativeCorrection: number;
  taxPayable: number;
  foreignTaxCreditPph24: number;
  installmentPph25Paid: number;
  pph29Underpayment: number;
  netProfitAfterTaxForDividend: number;
  appliedRule: string;
  appliedLegalBasis: string[];
  worksheet: TaxWorksheetRow[];
}

export interface OwnerDividendResult {
  ownerId: string;
  ownerName: string;
  role: string;
  ownerTaxType: OwnerTaxType;
  profitSharePercentage: number;
  grossDividend: number;
  pphFinal10: number;
  netReceived: number;
  taxTreatmentNote: string;
}

export interface EquityDistributionResult {
  entityType: EntityType;
  fiscalYear: number;
  netProfitAfterTax: number;
  retainedEarningsPct: number;
  retainedEarningsAmount: number;
  distributableProfit: number;
  reinvestDividendInId: boolean;
  totalPphWithheld: number;
  totalNetDistributed: number;
  allocations: OwnerDividendResult[];
}

export type ClosingDividendStatus = 'TERUTANG' | 'DIBAYAR' | 'NIHIL';
export type ClosingTaxStatus = 'TERUTANG' | 'DISETOR' | 'NIHIL';
export type ClosingSettlementMethod = 'BANK' | 'CASH';

export interface ClosingHistoryRecord {
  id: string;
  companyId: string;
  fiscalYear: number;
  closingDate: string;
  netProfitAfterTax: number;
  retainedEarningsPct: number;
  retainedEarningsAmount: number;
  distributableProfit: number;
  reinvestDividendInId: boolean;
  totalPphWithheld: number;
  totalNetDistributed?: number;
  corporateTaxPayable?: number;
  pph29Underpayment?: number;
  journalReferenceNo: string;
  allocations: OwnerDividendResult[];
  // Dividend & Tax Tracking Fields
  dividendPayoutStatus?: ClosingDividendStatus;
  dividendPaidDate?: string;
  dividendPaymentMethod?: ClosingSettlementMethod | '';
  dividendSettlementRefNo?: string;
  taxPaymentStatus?: ClosingTaxStatus;
  taxPaidDate?: string;
  taxPaymentMethod?: ClosingSettlementMethod | '';
  taxNtpn?: string;
  taxSettlementRefNo?: string;
  createdAt?: string;
  updatedAt?: string;
}

export type StockMovementDirection = 'IN' | 'OUT';

export type StockMovementReason =
  | 'PURCHASE'
  | 'SALE'
  | 'INTERNAL_USAGE'
  | 'DAMAGED'
  | 'RETURN_IN'
  | 'RETURN_OUT'
  | 'PRODUCTION_IN'
  | 'ADJUSTMENT_IN'
  | 'ADJUSTMENT_OUT';

export type StockAlertStatus = 'OUT_OF_STOCK' | 'LOW_STOCK' | 'SAFE';

export interface StockMovementRecord {
  id: string;
  companyId: string;
  itemId: string;
  sku: string;
  itemName: string;
  unit: string;
  movementDate: string; // YYYY-MM-DD
  direction: StockMovementDirection;
  reason: StockMovementReason;
  referenceNo: string;
  qty: number;
  unitCost: number;
  totalValue: number;
  balanceAfter: number;
  notes: string;
  journalEntryId?: string | null;
  sourceJournalId?: string | null;
  sourceBatchId?: string | null;
  createdByUid?: string;
  createdByEmail?: string;
  createdByName?: string;
  createdByRole?: 'owner' | 'akuntan' | 'kasir';
  createdAt?: string;
}

export type StockOpnameReason =
  | 'DAMAGED'
  | 'LOST_VARIANCE'
  | 'EXPIRED'
  | 'SURPLUS_CORRECTION';

export interface StockOpnamePlan {
  item: InventoryItem;
  systemQty: number;
  physicalQty: number;
  varianceQty: number; // physical - system
  direction: StockMovementDirection | null;
  movementReason: StockMovementReason | null;
  unitCost: number;
  totalValue: number;
  balanceAfter: number;
  allocations: FifoLayerAllocation[];
  updatedBatches: Array<{ id: string; qtyRemaining: number }>;
  journalLines: Omit<JournalLine, 'id'>[];
  noChange: boolean;
  error: string | null;
}

export interface SaleReturnableLine {
  itemId: string;
  sku: string;
  itemName: string;
  unit: string;
  soldQty: number;
  returnedQty: number;
  remainingQty: number;
  unitPrice: number;
  unitCogs: number;
}

export interface ItemStockSummary {
  item: InventoryItem;
  currentStock: number;
  fifoValue: number;
  avgUnitCost: number;
  activeBatchCount: number;
  status: StockAlertStatus;
  shortageQty: number;
}

export interface DailyStockMutationRow {
  date: string;
  itemId: string;
  sku: string;
  itemName: string;
  unit: string;
  openingStock: number;
  qtyIn: number;
  qtyOut: number;
  closingStock: number;
  valueIn: number;
  valueOut: number;
  txCount: number;
}

export interface DailyStockMutationReport {
  startDate: string;
  endDate: string;
  itemId: string | 'ALL';
  direction: 'ALL' | StockMovementDirection;
  totalQtyIn: number;
  totalQtyOut: number;
  totalValueIn: number;
  totalValueOut: number;
  totalTransactions: number;
  rows: DailyStockMutationRow[];
  movements: StockMovementRecord[];
}

export type CashAccountFilter = 'ALL' | '1101' | '1102';

export interface MonthlyCashFlowPoint {
  monthIndex: number; // 1..12
  monthKey: string; // YYYY-MM
  monthLabel: string; // Jan..Des
  monthFullName: string; // Januari..Desember
  inflow: number;
  outflow: number;
  netCashFlow: number;
  endingBalance: number;
  txCount: number;
}

export interface MonthlyCashFlowSummary {
  fiscalYear: number;
  accountFilter: CashAccountFilter;
  openingBalance: number;
  totalInflow: number;
  totalOutflow: number;
  netCashFlow: number;
  endingBalance: number;
  points: MonthlyCashFlowPoint[];
}

export type ReportPeriodType = 'MONTHLY' | 'QUARTERLY' | 'ANNUAL';

export interface ResolvedReportPeriod {
  periodType: ReportPeriodType;
  fiscalYear: number;
  month: number;
  quarter: 1 | 2 | 3 | 4;
  startDate: string;
  endDate: string;
  label: string;
  periodSlug: string;
}

export type RatioHealthStatus = 'HEALTHY' | 'WATCH' | 'RISK' | 'NO_DATA';

export interface FinancialRatiosSummary {
  standard: AccountingStandard;
  asOfDate: string;
  startDate: string;
  // Underlying components
  cashAndBank: number;
  receivables: number;
  inventory: number;
  currentAssets: number;
  currentLiabilities: number;
  netWorkingCapital: number;
  totalAssets: number;
  totalEquity: number;
  totalRevenue: number;
  grossProfit: number;
  netProfitBeforeTax: number;
  netProfitAfterTax: number;
  // Liquidity Ratios
  currentRatio: number | null; // Aset Lancar / Liabilitas Jp. Pendek (x)
  quickRatio: number | null; // (Aset Lancar - Persediaan) / Liabilitas Jp. Pendek (x)
  cashRatio: number | null; // (Kas + Bank) / Liabilitas Jp. Pendek (x)
  liquidityStatus: RatioHealthStatus;
  liquidityLabel: string;
  // Profitability Ratios (%)
  grossProfitMargin: number | null;
  operatingMargin: number | null;
  netProfitMargin: number | null;
  returnOnAssets: number | null;
  returnOnEquity: number | null;
  profitabilityStatus: RatioHealthStatus;
  profitabilityLabel: string;
}

export type CoretaxVatCalculationMode = 'DPP_NILAI_LAIN_12' | 'STANDARD_11' | 'EXCLUDE_PPN';

export interface CoretaxTinNormalization {
  tin16: string;
  rawDigits: string;
  isValid: boolean;
  wasLegacy15Converted: boolean;
  formattedNote: string;
}

export interface CoretaxNitkuDerivation {
  nitku22: string;
  isDefaultHq: boolean;
  isValid: boolean;
}

export interface CoretaxTaxInvoiceBulkResult {
  xml: string;
  tin16: string;
  nitku22: string;
  invoiceCount: number;
  totalDpp: number;
  totalVat: number;
}

export interface CoretaxDividendEbupotResult {
  xml: string;
  tin16: string;
  nitku22: string;
  recordCount: number;
  taxedCount: number;
  totalGross: number;
  totalTax: number;
}

export type SubLedgerType = 'PAYABLE' | 'RECEIVABLE';
export type InvoiceSettlementStatus = 'UNPAID' | 'PARTIAL' | 'PAID';

export interface SubLedgerPaymentRecord {
  journalId: string;
  entryDate: string;
  referenceNo: string;
  description: string;
  amount: number;
  paymentAccountCode: string;
  paymentAccountName: string;
  isAutoMatched: boolean;
}

export interface SubLedgerItem {
  journalId: string;
  type: SubLedgerType;
  accountCode: '2101' | '1201';
  entryDate: string;
  dueDate: string;
  referenceNo: string;
  referenceType: JournalEntry['referenceType'];
  counterpartyName: string;
  counterpartyPhone?: string;
  description: string;
  originalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  status: InvoiceSettlementStatus;
  daysUntilDue: number | null;
  isOverdue: boolean;
  isDueWithin7Days: boolean;
  payments: SubLedgerPaymentRecord[];
}

export interface SubLedgerReport {
  type: SubLedgerType;
  accountCode: '2101' | '1201';
  referenceDate: string;
  items: SubLedgerItem[];
  totalOriginal: number;
  totalPaid: number;
  totalRemaining: number;
  glBalance: number;
  isReconciled: boolean;
  difference: number;
  openCount: number;
  overdueCount: number;
  dueSoonCount: number;
  dueAlertCount: number;
}
export type PeriodLockScope = 'MONTH' | 'YEAR';

export interface LockedPeriodRecord {
  id: string; // 'Y-2026' or 'M-2027-01'
  companyId: string;
  scope: PeriodLockScope;
  year: number;
  month: number; // 0 for YEAR, 1..12 for MONTH
  label: string;
  reason?: string;
  lockedByUid: string;
  lockedByName?: string;
  lockedByRole?: 'owner' | 'akuntan' | 'kasir';
  lockedAt?: string;
}

export type FixedAssetCategory = 'PERALATAN' | 'KENDARAAN' | 'MESIN' | 'BANGUNAN';
export type FixedAssetDepreciationMethod = 'STRAIGHT_LINE';
export type FixedAssetPurchaseSource = 'BANK' | 'CASH' | 'PAYABLE' | 'OPENING';

export interface FixedAssetRecord {
  id: string;
  companyId: string;
  assetName: string;
  category: FixedAssetCategory;
  acquisitionDate: string; // YYYY-MM-DD
  acquisitionCost: number;
  residualValue: number;
  usefulLifeMonths: number;
  depreciationMethod: FixedAssetDepreciationMethod;
  purchaseSource: FixedAssetPurchaseSource;
  counterpartyName?: string;
  dueDate?: string;
  notes?: string;
  accumulatedDepreciation: number;
  lastDepreciatedPeriod?: string | null; // YYYY-MM
  depreciatedPeriods: string[];
  acquisitionJournalId?: string | null;
  acquisitionReferenceNo?: string;
  createdByUid?: string;
  createdByEmail?: string;
  createdByName?: string;
  createdByRole?: 'owner' | 'akuntan' | 'kasir';
  createdAt?: string;
  updatedAt?: string;
}

export interface FixedAssetSnapshot {
  asset: FixedAssetRecord;
  depreciableAmount: number;
  monthlyDepreciation: number;
  netBookValue: number;
  remainingDepreciable: number;
  depreciatedMonthsCount: number;
  remainingMonths: number;
  progressPct: number;
  isFullyDepreciated: boolean;
}

export interface TenantBackupPayload {
  schemaVersion: string;
  appName: string;
  exportedAt: string;
  exportedBy?: string;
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
  summary: {
    totalAccounts: number;
    totalOwners: number;
    totalItems: number;
    totalBatches: number;
    totalStockMovements: number;
    totalFixedAssets: number;
    totalJournals: number;
    totalSalesInvoices: number;
    totalPurchases: number;
    totalExpenses: number;
    totalPayableOpen: number;
    totalReceivableOpen: number;
    totalAssetsBalanceSheet: number;
    totalClosings: number;
    totalLockedPeriods: number;
  };
  derived: {
    sales: JournalEntry[];
    purchases: JournalEntry[];
    expensesAndOtherIncome: JournalEntry[];
    payables: SubLedgerReport;
    receivables: SubLedgerReport;
    assetsSnapshot: FinancialReportLine[];
  };
}
