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

export interface CompanyProfile {
  id: string;
  name: string;
  entityType: EntityType;
  accountingStandard: AccountingStandard;
  inventoryMethod: 'FIFO';
  taxRegime: TaxRegime;
  npwp: string;
  address: string;
  fiscalYearStartMonth: number;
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

export interface JournalEntry {
  id: string;
  companyId: string;
  entryDate: string;
  referenceType: 'OPENING' | 'PURCHASE' | 'SALE' | 'EXPENSE' | 'OTHER_INCOME' | 'CLOSING' | 'MANUAL';
  referenceNo: string;
  description: string;
  lines: JournalLine[];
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
  journalReferenceNo: string;
  allocations: OwnerDividendResult[];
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
  createdAt?: string;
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

