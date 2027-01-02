import type {
  AccountCategory,
  AccountingStandard,
  BalanceSheetReport,
  CashAccountFilter,
  CashEquivalentAccountBalance,
  CashFlowActivityCategory,
  CashFlowStatementLine,
  CashFlowStatementReport,
  ChartOfAccount,
  ClosingDividendStatus,
  ClosingHistoryRecord,
  ClosingSettlementMethod,
  ClosingTaxStatus,
  CoaTemplateItem,
  CompanyOwner,
  CompanyProfile,
  CoretaxDividendEbupotResult,
  CoretaxNitkuDerivation,
  CoretaxTaxInvoiceBulkResult,
  CoretaxTinNormalization,
  CoretaxVatCalculationMode,
  DailyStockMutationReport,
  DailyStockMutationRow,
  EntityType,
  EquityDistributionResult,
  EquityRatioMode,
  FifoConsumptionResult,
  FinancialRatiosSummary,
  FinancialReportLine,
  FiscalReconciliationResult,
  FiscalRuleDef,
  FixedAssetRecord,
  IncomeStatementReport,
  InventoryBatch,
  InventoryItem,
  ItemStockSummary,
  JournalEntry,
  JournalLine,
  MonthlyCashFlowPoint,
  MonthlyCashFlowSummary,
  PaymentMethod,
  RatioHealthStatus,
  ReportPeriodType,
  ResolvedReportPeriod,
  SaleReturnableLine,
  StockAlertStatus,
  StockMovementDirection,
  StockMovementReason,
  StockMovementRecord,
  StockOpnamePlan,
  StockOpnameReason,
  SubLedgerItem,
  SubLedgerPaymentRecord,
  SubLedgerReport,
  SubLedgerType,
  TaxRegime,
  TaxWorksheetRow,
} from './erp-types.js';

/** Round half-up to 2 decimals, mirroring Python Decimal(..., ROUND_HALF_UP). */
export function round2(value: number): number {
  const factor = 100;
  const scaled = value * factor;
  const epsilon = scaled >= 0 ? 1e-9 : -1e-9;
  return Math.sign(scaled) * Math.floor(Math.abs(scaled) + 0.5 + Math.abs(epsilon)) / factor;
}

/** Round to whole Rupiah (half-up) for clean display and tax figures. */
export function roundRupiah(value: number): number {
  return Math.round(value + (value >= 0 ? 1e-9 : -1e-9));
}

export const UMKM_TURNOVER_THRESHOLD = 4_800_000_000;

export const FISCAL_RULES: FiscalRuleDef[] = [
  {
    ruleCode: 'NON_TAX_BS',
    adjustmentType: 'NONE',
    legalCitation: 'Pasal 10 UU PPh',
    description: 'Akun Neraca (Aset, Liabilitas, Ekuitas) — tidak masuk perhitungan Laba Rugi fiskal.',
  },
  {
    ruleCode: 'REVENUE_NON_FINAL',
    adjustmentType: 'NONE',
    legalCitation: 'Pasal 4 ayat (1) UU PPh / PP 55/2022',
    description: 'Penghasilan usaha utama — objek PPh Umum (Pasal 31E/17) atau PPh Final UMKM 0,5%.',
  },
  {
    ruleCode: 'INCOME_FINAL_INTEREST',
    adjustmentType: 'NEGATIVE',
    legalCitation: 'Pasal 4 ayat (2) huruf a UU PPh',
    description: 'Pendapatan bunga deposito / jasa giro bank telah dipotong PPh Final 20% — koreksi negatif.',
  },
  {
    ruleCode: 'INCOME_NON_OBJECT_DIVIDEND',
    adjustmentType: 'NEGATIVE',
    legalCitation: 'Pasal 4 ayat (3) huruf f UU PPh',
    description: 'Dividen saham dalam negeri (WP Badan) bukan objek PPh — koreksi negatif penuh.',
  },
  {
    ruleCode: 'DEDUCTIBLE_COGS',
    adjustmentType: 'NONE',
    legalCitation: 'Pasal 6 ayat (1) huruf a UU PPh',
    description: 'Harga Pokok Penjualan metode FIFO — biaya yang dapat dikurangkan penuh.',
  },
  {
    ruleCode: 'DEDUCTIBLE_OPEX',
    adjustmentType: 'PROPORTIONAL',
    legalCitation: 'Pasal 6 ayat (1) UU PPh',
    description: 'Beban operasional usaha — dikurangkan secara proporsional bila terdapat penghasilan final.',
  },
  {
    ruleCode: 'DEPRECIATION_FISCAL',
    adjustmentType: 'NONE',
    legalCitation: 'Pasal 11 UU PPh (Kelompok 1–4)',
    description: 'Penyusutan aset tetap sesuai tarif fiskal UU PPh.',
  },
  {
    ruleCode: 'NON_DEDUCTIBLE_PENALTY',
    adjustmentType: 'POSITIVE',
    legalCitation: 'Pasal 9 ayat (1) huruf k UU PPh',
    description: 'Sanksi administrasi, denda, dan bunga pajak — tidak boleh dikurangkan (koreksi positif).',
  },
  {
    ruleCode: 'NON_DEDUCTIBLE_BENEFIT',
    adjustmentType: 'POSITIVE',
    legalCitation: 'Pasal 9 ayat (1) huruf b & i UU PPh',
    description: 'Beban kepentingan pribadi pemilik atau kenikmatan non-deductible — koreksi positif.',
  },
  {
    ruleCode: 'NON_DEDUCTIBLE_TAX',
    adjustmentType: 'POSITIVE',
    legalCitation: 'Pasal 9 ayat (1) huruf h UU PPh',
    description: 'Beban Pajak Penghasilan (PPh Final / PPh Badan) — koreksi positif penuh.',
  },
];

export const FISCAL_RULES_MAP: Record<string, FiscalRuleDef> = Object.fromEntries(
  FISCAL_RULES.map((r) => [r.ruleCode, r]),
);

export function getEquityAccountName(entityType: EntityType): {
  capitalName: string;
  priveName: string;
  retainedName: string;
  dividendName: string;
} {
  switch (entityType) {
    case 'PT_UMUM':
      return {
        capitalName: 'Modal Disetor Pemegang Saham',
        priveName: 'Cadangan Wajib',
        retainedName: 'Saldo Laba Ditahan',
        dividendName: 'Dividen Saham',
      };
    case 'PT_PERORANGAN':
      return {
        capitalName: 'Modal Disetor Tunggal',
        priveName: 'Penarikan Pemilik Tunggal',
        retainedName: 'Saldo Laba Ditahan',
        dividendName: 'Dividen Pemilik Tunggal',
      };
    case 'CV':
      return {
        capitalName: 'Modal Sekutu Aktif & Pasif',
        priveName: 'Prive Sekutu',
        retainedName: 'Ikhtisar Saldo Laba CV',
        dividendName: 'Bagian Laba Sekutu CV',
      };
    case 'FIRMA':
      return {
        capitalName: 'Modal Sekutu Firma',
        priveName: 'Prive Sekutu Firma',
        retainedName: 'Ikhtisar Saldo Laba Firma',
        dividendName: 'Bagian Laba Sekutu Firma',
      };
  }
}

export function buildCoaTemplate(entityType: EntityType): CoaTemplateItem[] {
  const eq = getEquityAccountName(entityType);
  return [
    { code: '1101', name: 'Kas Operasional', category: 'ASSET', normalBalance: 'DEBIT', fiscalRuleCode: 'NON_TAX_BS' },
    { code: '1102', name: 'Bank Operasional', category: 'ASSET', normalBalance: 'DEBIT', fiscalRuleCode: 'NON_TAX_BS' },
    { code: '1201', name: 'Piutang Usaha', category: 'ASSET', normalBalance: 'DEBIT', fiscalRuleCode: 'NON_TAX_BS' },
    { code: '1301', name: 'Persediaan Barang Dagang (FIFO)', category: 'ASSET', normalBalance: 'DEBIT', fiscalRuleCode: 'NON_TAX_BS' },
    { code: '1401', name: 'PPN Masukan', category: 'ASSET', normalBalance: 'DEBIT', fiscalRuleCode: 'NON_TAX_BS' },
    { code: '1402', name: 'Kredit Pajak (PPh 22/23/24/25)', category: 'ASSET', normalBalance: 'DEBIT', fiscalRuleCode: 'NON_TAX_BS' },
    { code: '1501', name: 'Aset Tetap', category: 'ASSET', normalBalance: 'DEBIT', fiscalRuleCode: 'NON_TAX_BS' },
    { code: '1502', name: 'Akumulasi Penyusutan Aset Tetap', category: 'ASSET', normalBalance: 'DEBIT', fiscalRuleCode: 'NON_TAX_BS' },
    { code: '1601', name: 'Aset Tetap Lainnya', category: 'ASSET', normalBalance: 'DEBIT', fiscalRuleCode: 'NON_TAX_BS' },
    { code: '2101', name: 'Utang Usaha', category: 'LIABILITY', normalBalance: 'CREDIT', fiscalRuleCode: 'NON_TAX_BS' },
    { code: '2201', name: 'Utang PPN', category: 'LIABILITY', normalBalance: 'CREDIT', fiscalRuleCode: 'NON_TAX_BS' },
    { code: '2202', name: 'Utang PPh', category: 'LIABILITY', normalBalance: 'CREDIT', fiscalRuleCode: 'NON_TAX_BS' },
    { code: '2205', name: 'Utang Dividen / Bagi Hasil', category: 'LIABILITY', normalBalance: 'CREDIT', fiscalRuleCode: 'NON_TAX_BS' },
    { code: '3101', name: eq.capitalName, category: 'EQUITY', normalBalance: 'CREDIT', fiscalRuleCode: 'NON_TAX_BS' },
    { code: '3202', name: eq.priveName, category: 'EQUITY', normalBalance: 'CREDIT', fiscalRuleCode: 'NON_TAX_BS' },
    { code: '3301', name: eq.retainedName, category: 'EQUITY', normalBalance: 'CREDIT', fiscalRuleCode: 'NON_TAX_BS' },
    { code: '3401', name: eq.dividendName, category: 'EQUITY', normalBalance: 'CREDIT', fiscalRuleCode: 'NON_TAX_BS' },
    { code: '4101', name: 'Penjualan Barang Dagang', category: 'REVENUE', normalBalance: 'CREDIT', fiscalRuleCode: 'REVENUE_NON_FINAL' },
    { code: '4102', name: 'Retur & Potongan Penjualan', category: 'REVENUE', normalBalance: 'CREDIT', fiscalRuleCode: 'REVENUE_NON_FINAL' },
    { code: '4201', name: 'Pendapatan Bunga Deposito / Giro', category: 'REVENUE', normalBalance: 'CREDIT', fiscalRuleCode: 'INCOME_FINAL_INTEREST' },
    { code: '4202', name: 'Pendapatan Dividen Saham DN', category: 'REVENUE', normalBalance: 'CREDIT', fiscalRuleCode: 'INCOME_NON_OBJECT_DIVIDEND' },
    { code: '4203', name: 'Pendapatan / Koreksi Selisih Stok', category: 'REVENUE', normalBalance: 'CREDIT', fiscalRuleCode: 'REVENUE_NON_FINAL' },
    { code: '5101', name: 'Beban Pokok Penjualan (HPP FIFO)', category: 'COGS', normalBalance: 'DEBIT', fiscalRuleCode: 'DEDUCTIBLE_COGS' },
    { code: '6101', name: 'Beban Gaji & Tunjangan', category: 'EXPENSE', normalBalance: 'DEBIT', fiscalRuleCode: 'DEDUCTIBLE_OPEX' },
    { code: '6102', name: 'Beban Sewa Kantor & Gudang', category: 'EXPENSE', normalBalance: 'DEBIT', fiscalRuleCode: 'DEDUCTIBLE_OPEX' },
    { code: '6103', name: 'Beban Listrik, Internet & Pemasaran', category: 'EXPENSE', normalBalance: 'DEBIT', fiscalRuleCode: 'DEDUCTIBLE_OPEX' },
    { code: '6104', name: 'Beban Administrasi Bank & Umum', category: 'EXPENSE', normalBalance: 'DEBIT', fiscalRuleCode: 'DEDUCTIBLE_OPEX' },
    { code: '6105', name: 'Beban Penyusutan Aset Tetap', category: 'EXPENSE', normalBalance: 'DEBIT', fiscalRuleCode: 'DEPRECIATION_FISCAL' },
    { code: '6106', name: 'Beban Kenikmatan / Pribadi Pemilik', category: 'EXPENSE', normalBalance: 'DEBIT', fiscalRuleCode: 'NON_DEDUCTIBLE_BENEFIT' },
    { code: '6107', name: 'Beban Selisih & Kerusakan Persediaan', category: 'EXPENSE', normalBalance: 'DEBIT', fiscalRuleCode: 'DEDUCTIBLE_OPEX' },
    { code: '6108', name: 'Beban Sanksi & Denda Pajak', category: 'EXPENSE', normalBalance: 'DEBIT', fiscalRuleCode: 'NON_DEDUCTIBLE_PENALTY' },
    { code: '6201', name: 'Beban Pajak Penghasilan', category: 'EXPENSE', normalBalance: 'DEBIT', fiscalRuleCode: 'NON_DEDUCTIBLE_TAX' },
  ];
}

/**
 * Ensures older tenant COA lists include newly added standard template accounts
 * (e.g. 1401/1402, 4203, 6107, 6108) and standard Fixed Asset / Depreciation codes
 * (1501 Aset Tetap, 1502 Akumulasi Penyusutan, 6105 Beban Penyusutan)
 * so financial statements and tax reconciliations always stay accurate.
 */
export function ensureTemplateAccounts(
  accounts: ChartOfAccount[],
  entityType: EntityType,
  companyId: string,
): ChartOfAccount[] {
  const normalized = accounts.map((acc) => {
    if (acc.code === '1501' && acc.name === 'PPN Masukan') {
      return { ...acc, name: 'Aset Tetap', normalBalance: 'DEBIT' as const };
    }
    if (acc.code === '1502' && acc.name === 'Kredit Pajak (PPh 22/23/24/25)') {
      return { ...acc, name: 'Akumulasi Penyusutan Aset Tetap', normalBalance: 'DEBIT' as const };
    }
    if (acc.code === '6105' && acc.name === 'Beban Sanksi & Denda Pajak') {
      return {
        ...acc,
        name: 'Beban Penyusutan Aset Tetap',
        fiscalRuleCode: 'DEPRECIATION_FISCAL',
      };
    }
    return acc;
  });

  const existingCodes = new Set(normalized.map((a) => a.code));
  const missing = buildCoaTemplate(entityType)
    .filter((tpl) => !existingCodes.has(tpl.code))
    .map((tpl) => ({
      id: `tpl-${companyId}-${tpl.code}`,
      companyId,
      code: tpl.code,
      name: tpl.name,
      category: tpl.category,
      normalBalance: tpl.normalBalance,
      fiscalRuleCode: tpl.fiscalRuleCode,
    }));
  if (missing.length === 0) return normalized;
  return [...normalized, ...missing].sort((a, b) => a.code.localeCompare(b.code));
}

export function assertBalancedJournal(lines: Array<{ debit: number; credit: number }>): {
  totalDebit: number;
  totalCredit: number;
  isBalanced: boolean;
} {
  if (lines.length < 2) {
    throw new Error('Jurnal double-entry minimal harus memiliki 2 baris (debit dan kredit).');
  }
  let totalDebit = 0;
  let totalCredit = 0;
  for (const line of lines) {
    if (line.debit < 0 || line.credit < 0) {
      throw new Error('Nominal debit dan kredit tidak boleh negatif.');
    }
    if ((line.debit > 0 && line.credit > 0) || (line.debit === 0 && line.credit === 0)) {
      throw new Error('Setiap baris jurnal wajib mengisi salah satu sisi: debit ATAU kredit.');
    }
    totalDebit += line.debit;
    totalCredit += line.credit;
  }
  const roundedDebit = round2(totalDebit);
  const roundedCredit = round2(totalCredit);
  if (Math.abs(roundedDebit - roundedCredit) > 0.01) {
    throw new Error(
      `Jurnal tidak seimbang: Total Debit (${roundedDebit}) != Total Kredit (${roundedCredit}).`,
    );
  }
  return { totalDebit: roundedDebit, totalCredit: roundedCredit, isBalanced: true };
}

export function computeFifoConsumption(
  batches: InventoryBatch[],
  qtyToSell: number,
): FifoConsumptionResult {
  if (qtyToSell <= 0 || !Number.isFinite(qtyToSell)) {
    throw new Error('Kuantitas penjualan harus lebih besar dari 0.');
  }

  const ordered = [...batches]
    .filter((b) => b.qtyRemaining > 0)
    .sort((a, b) => {
      const dateCmp = a.receivedDate.localeCompare(b.receivedDate);
      if (dateCmp !== 0) return dateCmp;
      return a.batchCode.localeCompare(b.batchCode);
    });

  const available = round2(ordered.reduce((sum, b) => sum + b.qtyRemaining, 0));
  if (qtyToSell > available + 1e-6) {
    throw new Error(
      `Stok FIFO tidak mencukupi. Tersedia: ${available}, diminta: ${qtyToSell}.`,
    );
  }

  let remainingToAllocate = qtyToSell;
  let totalCogs = 0;
  const allocations: FifoConsumptionResult['allocations'] = [];
  const updatedBatches: FifoConsumptionResult['updatedBatches'] = [];

  for (const batch of ordered) {
    if (remainingToAllocate <= 1e-9) break;
    const takeQty = Math.min(batch.qtyRemaining, remainingToAllocate);
    const subtotalCost = round2(takeQty * batch.unitCost);
    allocations.push({
      batchId: batch.id,
      batchCode: batch.batchCode,
      receivedDate: batch.receivedDate,
      qtyUsed: round2(takeQty),
      unitCost: batch.unitCost,
      subtotalCost,
    });
    updatedBatches.push({
      id: batch.id,
      qtyRemaining: Math.min(batch.qtyRemaining, Math.max(0, round2(batch.qtyRemaining - takeQty))),
    });
    totalCogs += subtotalCost;
    remainingToAllocate = round2(remainingToAllocate - takeQty);
  }

  return {
    totalQtyUsed: round2(qtyToSell),
    totalCogs: round2(totalCogs),
    allocations,
    updatedBatches,
  };
}

export function getSettlementAccount(method: PaymentMethod, kind: 'SALE' | 'PURCHASE' | 'EXPENSE'): {
  code: string;
  name: string;
} {
  if (method === 'CASH') return { code: '1101', name: 'Kas Operasional' };
  if (method === 'BANK') return { code: '1102', name: 'Bank Operasional' };
  if (kind === 'SALE') return { code: '1201', name: 'Piutang Usaha' };
  return { code: '2101', name: 'Utang Usaha' };
}

export function buildPurchaseJournalLines(
  totalCost: number,
  paymentMethod: PaymentMethod,
): Omit<JournalLine, 'id'>[] {
  const amount = round2(totalCost);
  const settlement = getSettlementAccount(paymentMethod, 'PURCHASE');
  const lines = [
    { accountCode: '1301', accountName: 'Persediaan Barang Dagang (FIFO)', debit: amount, credit: 0 },
    { accountCode: settlement.code, accountName: settlement.name, debit: 0, credit: amount },
  ];
  assertBalancedJournal(lines);
  return lines;
}

export function buildSaleJournalLines(
  totalRevenue: number,
  totalCogs: number,
  paymentMethod: PaymentMethod,
): Omit<JournalLine, 'id'>[] {
  const revenue = round2(totalRevenue);
  const cogs = round2(totalCogs);
  const settlement = getSettlementAccount(paymentMethod, 'SALE');
  const lines: Omit<JournalLine, 'id'>[] = [
    { accountCode: settlement.code, accountName: settlement.name, debit: revenue, credit: 0 },
    { accountCode: '4101', accountName: 'Penjualan Barang Dagang', debit: 0, credit: revenue },
    { accountCode: '5101', accountName: 'Beban Pokok Penjualan (HPP FIFO)', debit: cogs, credit: 0 },
    { accountCode: '1301', accountName: 'Persediaan Barang Dagang (FIFO)', debit: 0, credit: cogs },
  ];
  assertBalancedJournal(lines);
  return lines;
}

export function buildAccountActivityMap(
  accounts: ChartOfAccount[],
  entries: JournalEntry[],
  startDate?: string,
  endDate?: string,
): Map<string, number> {
  const accountByCode = new Map(accounts.map((a) => [a.code, a]));
  const totals = new Map<string, number>();

  for (const entry of entries) {
    if (startDate && entry.entryDate < startDate) continue;
    if (endDate && entry.entryDate > endDate) continue;
    for (const line of entry.lines) {
      const acc = accountByCode.get(line.accountCode);
      if (!acc) continue;
      const delta =
        acc.normalBalance === 'DEBIT'
          ? line.debit - line.credit
          : line.credit - line.debit;
      totals.set(acc.code, round2((totals.get(acc.code) ?? 0) + delta));
    }
  }
  return totals;
}

export function generateIncomeStatement(
  accounts: ChartOfAccount[],
  entries: JournalEntry[],
  standard: AccountingStandard,
  startDate: string,
  endDate: string,
): IncomeStatementReport {
  const activity = buildAccountActivityMap(accounts, entries, startDate, endDate);
  const plAccounts = accounts.filter((a) =>
    a.category === 'REVENUE' || a.category === 'COGS' || a.category === 'EXPENSE',
  );

  const grouped = new Map<string, FinancialReportLine>();
  let totalRevenue = 0;
  let totalCogs = 0;
  let totalOperatingExpense = 0;
  let totalTaxExpense = 0;

  for (const acc of plAccounts) {
    const amount = round2(activity.get(acc.code) ?? 0);
    if (acc.category === 'REVENUE') totalRevenue += amount;
    if (acc.category === 'COGS') totalCogs += amount;
    if (acc.category === 'EXPENSE') {
      if (acc.code.startsWith('62')) totalTaxExpense += amount;
      else totalOperatingExpense += amount;
    }

    let reportCode = acc.code;
    let lineItem = acc.name;
    if (standard === 'SAK_EMKM') {
      if (acc.category === 'REVENUE') {
        reportCode = '4000';
        lineItem = 'Pendapatan Usaha';
      } else if (acc.category === 'COGS') {
        reportCode = '5000';
        lineItem = 'Beban Pokok Penjualan (HPP)';
      } else if (acc.code.startsWith('61')) {
        reportCode = '6100';
        lineItem = 'Beban Operasional';
      } else if (acc.code.startsWith('62')) {
        reportCode = '6200';
        lineItem = 'Beban Pajak Penghasilan';
      }
    }

    const key = `${reportCode}|${lineItem}|${acc.category}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.amount = round2(existing.amount + amount);
    } else {
      grouped.set(key, {
        reportCode,
        lineItem,
        category: acc.category,
        amount,
        fiscalRuleCode: standard === 'SAK_EP' ? acc.fiscalRuleCode : undefined,
      });
    }
  }

  const lines = Array.from(grouped.values())
    .filter((l) => Math.abs(l.amount) > 0.001 || standard === 'SAK_EMKM')
    .sort((a, b) => a.reportCode.localeCompare(b.reportCode));

  const grossProfit = round2(totalRevenue - totalCogs);
  const netProfitBeforeTax = round2(grossProfit - totalOperatingExpense);
  const netProfitAfterTax = round2(netProfitBeforeTax - totalTaxExpense);

  return {
    standard,
    startDate,
    endDate,
    lines,
    totalRevenue: round2(totalRevenue),
    totalCogs: round2(totalCogs),
    grossProfit,
    totalOperatingExpense: round2(totalOperatingExpense),
    totalTaxExpense: round2(totalTaxExpense),
    netProfitBeforeTax,
    netProfitAfterTax,
  };
}

export function generateBalanceSheet(
  accounts: ChartOfAccount[],
  entries: JournalEntry[],
  standard: AccountingStandard,
  fiscalYearStart: string,
  asOfDate: string,
): BalanceSheetReport {
  const balances = buildAccountActivityMap(accounts, entries, undefined, asOfDate);
  const priorEntries = entries.filter((e) => e.entryDate < fiscalYearStart);
  const priorPl =
    priorEntries.length > 0
      ? generateIncomeStatement(accounts, priorEntries, 'SAK_EP', '0000-01-01', fiscalYearStart)
      : null;
  const priorPeriodEarnings = priorPl ? round2(priorPl.netProfitAfterTax) : 0;
  const pl = generateIncomeStatement(accounts, entries, 'SAK_EP', fiscalYearStart, asOfDate);
  const currentYearEarnings = round2(pl.netProfitAfterTax);

  const grouped = new Map<string, FinancialReportLine>();
  const bsAccounts = accounts.filter(
    (a) => a.category === 'ASSET' || a.category === 'LIABILITY' || a.category === 'EQUITY',
  );

  const addLine = (
    code: string,
    name: string,
    category: AccountCategory,
    amount: number,
  ) => {
    let reportCode = code;
    let lineItem = name;
    if (standard === 'SAK_EMKM') {
      if (code.startsWith('11') || code.startsWith('12') || code.startsWith('13') || code.startsWith('14')) {
        reportCode = '1100';
        lineItem = 'Kas, Piutang & Persediaan Lancar';
      } else if (code.startsWith('15') || code.startsWith('16')) {
        reportCode = '1600';
        lineItem = 'Aset Tetap (Neto)';
      } else if (code.startsWith('21')) {
        reportCode = '2100';
        lineItem = 'Utang Usaha & Akrual';
      } else if (code.startsWith('22')) {
        reportCode = '2200';
        lineItem = 'Utang Pajak & Dividen';
      } else if (code.startsWith('31')) {
        reportCode = '3100';
        lineItem = 'Modal Disetor';
      } else if (['3201', '3202', '3301', '3401', '3990', '3999'].includes(code)) {
        reportCode = '3300';
        lineItem = 'Saldo Laba & Tahun Berjalan';
      }
    }

    const key = `${reportCode}|${lineItem}|${category}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.amount = round2(existing.amount + amount);
    } else {
      grouped.set(key, { reportCode, lineItem, category, amount: round2(amount) });
    }
  };

  for (const acc of bsAccounts) {
    const val = round2(balances.get(acc.code) ?? 0);
    if (Math.abs(val) > 0.001) {
      addLine(acc.code, acc.name, acc.category, val);
    }
  }

  if (Math.abs(priorPeriodEarnings) > 0.001) {
    const retainedAcc = accounts.find((a) => a.code === '3301');
    addLine(
      '3301',
      retainedAcc?.name ?? 'Laba Ditahan (Retained Earnings)',
      'EQUITY',
      priorPeriodEarnings,
    );
  }

  if (Math.abs(currentYearEarnings) > 0.001) {
    addLine('3990', 'Laba (Rugi) Tahun Berjalan', 'EQUITY', currentYearEarnings);
  }

  const allLines = Array.from(grouped.values()).sort((a, b) =>
    a.reportCode.localeCompare(b.reportCode),
  );
  const assets = allLines.filter((l) => l.category === 'ASSET');
  const liabilities = allLines.filter((l) => l.category === 'LIABILITY');
  const equity = allLines.filter((l) => l.category === 'EQUITY');

  const totalAssets = round2(assets.reduce((s, l) => s + l.amount, 0));
  const totalLiabilities = round2(liabilities.reduce((s, l) => s + l.amount, 0));
  const totalEquity = round2(equity.reduce((s, l) => s + l.amount, 0));
  const totalLiabilitiesAndEquity = round2(totalLiabilities + totalEquity);
  const difference = round2(totalAssets - totalLiabilitiesAndEquity);

  return {
    standard,
    asOfDate,
    assets,
    liabilities,
    equity,
    totalAssets,
    totalLiabilities,
    totalEquity,
    totalLiabilitiesAndEquity,
    isBalanced: Math.abs(difference) < 1,
    difference,
  };
}

const CASH_EQUIVALENT_CODES = ['1101', '1102'] as const;
const CASH_EQUIVALENT_SET = new Set<string>(CASH_EQUIVALENT_CODES);

function classifyCashFlowActivity(
  accountCode: string,
  referenceType: JournalEntry['referenceType'],
): CashFlowActivityCategory {
  if (accountCode.startsWith('15') || accountCode.startsWith('16') || accountCode === '4202') {
    return 'INVESTING';
  }
  if (
    accountCode.startsWith('31') ||
    accountCode.startsWith('32') ||
    accountCode.startsWith('33') ||
    accountCode.startsWith('34') ||
    accountCode === '2205'
  ) {
    return 'FINANCING';
  }
  if (referenceType === 'CLOSING' && !accountCode.startsWith('2202') && !accountCode.startsWith('62')) {
    return 'FINANCING';
  }
  return 'OPERATING';
}

function formatCashFlowLineMeta(
  accountCode: string,
  accountName: string,
  activity: CashFlowActivityCategory,
  direction: 'INFLOW' | 'OUTFLOW',
  standard: AccountingStandard,
): { reportCode: string; lineItem: string } {
  if (standard === 'SAK_EMKM') {
    if (activity === 'OPERATING') {
      if (direction === 'INFLOW') {
        return { reportCode: 'AK-OP-01', lineItem: 'Penerimaan Kas dari Pelanggan & Operasi' };
      }
      if (accountCode.startsWith('13') || accountCode.startsWith('21') || accountCode.startsWith('51')) {
        return { reportCode: 'AK-OP-02', lineItem: 'Pembayaran Kas kepada Pemasok Persediaan' };
      }
      if (accountCode.startsWith('62') || accountCode === '2201' || accountCode === '2202' || accountCode.startsWith('14')) {
        return { reportCode: 'AK-OP-04', lineItem: 'Pembayaran Pajak Penghasilan & PPN' };
      }
      return { reportCode: 'AK-OP-03', lineItem: 'Pembayaran Kas untuk Beban Usaha & Gaji' };
    }
    if (activity === 'INVESTING') {
      return direction === 'INFLOW'
        ? { reportCode: 'AK-INV-01', lineItem: 'Penerimaan Kas dari Aktivitas Investasi' }
        : { reportCode: 'AK-INV-02', lineItem: 'Pengeluaran Kas untuk Aset Tetap & Investasi' };
    }
    return direction === 'INFLOW'
      ? { reportCode: 'AK-FIN-01', lineItem: 'Penerimaan Kas dari Modal & Pendanaan' }
      : { reportCode: 'AK-FIN-02', lineItem: 'Pembayaran Dividen / Prive & Pendanaan' };
  }

  // SAK_EP (Rinci) — preserve COA code and descriptive cash flow label
  if (accountCode === '4101') {
    return { reportCode: accountCode, lineItem: 'Penerimaan Kas dari Penjualan Barang Dagang' };
  }
  if (accountCode === '1201') {
    return {
      reportCode: accountCode,
      lineItem: direction === 'INFLOW' ? 'Penerimaan Pelunasan Piutang Usaha' : 'Uang Muka / Penyesuaian Piutang Usaha',
    };
  }
  if (accountCode === '1301') {
    return {
      reportCode: accountCode,
      lineItem: direction === 'OUTFLOW' ? 'Pembayaran Kas untuk Pembelian Persediaan' : 'Pengembalian Kas dari Retur Pembelian',
    };
  }
  if (accountCode === '2101') {
    return {
      reportCode: accountCode,
      lineItem: direction === 'OUTFLOW' ? 'Pembayaran Utang Usaha kepada Pemasok' : 'Penerimaan Kas Terkait Utang Usaha',
    };
  }
  if (accountCode === '4102') {
    return { reportCode: accountCode, lineItem: 'Pengembalian Dana Retur Penjualan' };
  }
  if (accountCode === '4201') {
    return { reportCode: accountCode, lineItem: 'Penerimaan Bunga Deposito / Jasa Giro Bank' };
  }
  if (accountCode === '4202') {
    return { reportCode: accountCode, lineItem: 'Penerimaan Dividen Investasi Saham DN' };
  }
  if (accountCode === '1301' && direction === 'INFLOW') {
    return { reportCode: accountCode, lineItem: 'Pengembalian Dana Retur Pembelian' };
  }
  if (accountCode.startsWith('15') || accountCode.startsWith('16')) {
    return {
      reportCode: accountCode,
      lineItem: direction === 'OUTFLOW' ? `Perolehan ${accountName}` : `Pelepasan ${accountName}`,
    };
  }
  if (accountCode.startsWith('31')) {
    return {
      reportCode: accountCode,
      lineItem: direction === 'INFLOW' ? `Setoran ${accountName}` : `Penarikan ${accountName}`,
    };
  }
  if (accountCode === '2205' || accountCode.startsWith('34') || accountCode.startsWith('32')) {
    return {
      reportCode: accountCode,
      lineItem: direction === 'OUTFLOW' ? `Pembayaran ${accountName}` : `Penerimaan Terkait ${accountName}`,
    };
  }
  if (accountCode.startsWith('6')) {
    return {
      reportCode: accountCode,
      lineItem: direction === 'OUTFLOW' ? `Pembayaran ${accountName}` : `Pengembalian ${accountName}`,
    };
  }
  return {
    reportCode: accountCode,
    lineItem: direction === 'INFLOW' ? `Penerimaan Kas — ${accountName}` : `Pengeluaran Kas — ${accountName}`,
  };
}

export function generateCashFlowStatement(
  accounts: ChartOfAccount[],
  entries: JournalEntry[],
  standard: AccountingStandard,
  startDate: string,
  endDate: string,
): CashFlowStatementReport {
  const accountByCode = new Map(accounts.map((a) => [a.code, a]));

  const cashAccountState = new Map<string, { code: string; name: string; opening: number; periodNet: number }>();
  for (const code of CASH_EQUIVALENT_CODES) {
    const acc = accountByCode.get(code);
    cashAccountState.set(code, {
      code,
      name: acc?.name ?? (code === '1101' ? 'Kas Operasional' : 'Bank Operasional'),
      opening: 0,
      periodNet: 0,
    });
  }

  const groupedLines = new Map<string, CashFlowStatementLine>();

  const pushFlowAmount = (
    accountCode: string,
    accountName: string,
    referenceType: JournalEntry['referenceType'],
    signedCashDelta: number,
  ) => {
    if (Math.abs(signedCashDelta) < 0.001) return;
    const direction: 'INFLOW' | 'OUTFLOW' = signedCashDelta >= 0 ? 'INFLOW' : 'OUTFLOW';
    const activity = classifyCashFlowActivity(accountCode, referenceType);
    const { reportCode, lineItem } = formatCashFlowLineMeta(
      accountCode,
      accountName,
      activity,
      direction,
      standard,
    );
    const key = `${activity}|${direction}|${reportCode}|${lineItem}`;
    const existing = groupedLines.get(key);
    const absAmount = Math.abs(signedCashDelta);
    if (existing) {
      existing.amount = round2(existing.amount + absAmount);
    } else {
      groupedLines.set(key, {
        reportCode,
        lineItem,
        activity,
        direction,
        amount: round2(absAmount),
      });
    }
  };

  for (const entry of entries) {
    if (entry.entryDate > endDate) continue;

    const cashLines = entry.lines.filter((l) => CASH_EQUIVALENT_SET.has(l.accountCode));
    if (cashLines.length === 0) continue;

    // Entries prior to startDate OR explicit OPENING entries within the period seed opening cash & equivalents
    const isOpeningSeed =
      entry.entryDate < startDate ||
      (entry.entryDate >= startDate && entry.entryDate <= endDate && entry.referenceType === 'OPENING');

    if (isOpeningSeed) {
      for (const line of cashLines) {
        const state = cashAccountState.get(line.accountCode);
        if (state) {
          state.opening = round2(state.opening + line.debit - line.credit);
        }
      }
      continue;
    }

    // Track per-account period net change (including internal 1101 <-> 1102 transfers)
    let netCashDelta = 0;
    for (const line of cashLines) {
      const delta = round2(line.debit - line.credit);
      netCashDelta = round2(netCashDelta + delta);
      const state = cashAccountState.get(line.accountCode);
      if (state) {
        state.periodNet = round2(state.periodNet + delta);
      }
    }

    // Internal transfer between Kas (1101) and Bank (1102): net change to total Kas & Setara Kas is 0
    if (Math.abs(netCashDelta) < 0.001) {
      continue;
    }

    const nonCashLines = entry.lines.filter((l) => !CASH_EQUIVALENT_SET.has(l.accountCode));
    if (nonCashLines.length === 0) {
      continue;
    }

    // Special exact attribution for mixed-settlement SALE / PURCHASE journals
    if (entry.referenceType === 'SALE' && netCashDelta > 0) {
      const revenueLines = nonCashLines.filter((l) => {
        const acc = accountByCode.get(l.accountCode);
        return (acc?.category === 'REVENUE' || l.accountCode.startsWith('4')) && l.credit > l.debit;
      });
      if (revenueLines.length > 0) {
        const totalRevCredit = revenueLines.reduce((s, l) => s + (l.credit - l.debit), 0);
        let allocated = 0;
        revenueLines.forEach((l, idx) => {
          const share =
            idx === revenueLines.length - 1
              ? round2(netCashDelta - allocated)
              : round2((netCashDelta * (l.credit - l.debit)) / totalRevCredit);
          allocated = round2(allocated + share);
          pushFlowAmount(l.accountCode, l.accountName, entry.referenceType, share);
        });
        continue;
      }
    }

    if (entry.referenceType === 'PURCHASE' && netCashDelta < 0) {
      const inventoryLines = nonCashLines.filter(
        (l) => (l.accountCode === '1301' || l.accountCode.startsWith('13')) && l.debit > l.credit,
      );
      if (inventoryLines.length > 0) {
        const totalInvDebit = inventoryLines.reduce((s, l) => s + (l.debit - l.credit), 0);
        let allocated = 0;
        inventoryLines.forEach((l, idx) => {
          const share =
            idx === inventoryLines.length - 1
              ? round2(netCashDelta - allocated)
              : round2((netCashDelta * (l.debit - l.credit)) / totalInvDebit);
          allocated = round2(allocated + share);
          pushFlowAmount(l.accountCode, l.accountName, entry.referenceType, share);
        });
        continue;
      }
    }

    // General double-entry attribution: match counterparty lines whose cash-effect sign agrees with netCashDelta
    const sameSignLines = nonCashLines
      .map((l) => ({
        line: l,
        cpCashEffect: round2(l.credit - l.debit),
      }))
      .filter((item) =>
        netCashDelta > 0 ? item.cpCashEffect > 0.001 : item.cpCashEffect < -0.001,
      );

    if (sameSignLines.length > 0) {
      const totalSameSign = sameSignLines.reduce((s, item) => s + item.cpCashEffect, 0);
      let allocated = 0;
      sameSignLines.forEach((item, idx) => {
        const share =
          idx === sameSignLines.length - 1
            ? round2(netCashDelta - allocated)
            : round2((netCashDelta * item.cpCashEffect) / totalSameSign);
        allocated = round2(allocated + share);
        pushFlowAmount(item.line.accountCode, item.line.accountName, entry.referenceType, share);
      });
    } else {
      const primary = nonCashLines[0];
      pushFlowAmount(primary.accountCode, primary.accountName, entry.referenceType, netCashDelta);
    }
  }

  const allLines = Array.from(groupedLines.values())
    .filter((l) => Math.abs(l.amount) > 0.001)
    .sort((a, b) => {
      if (a.direction !== b.direction) return a.direction === 'INFLOW' ? -1 : 1;
      return a.reportCode.localeCompare(b.reportCode);
    });

  const operatingLines = allLines
    .filter((l) => l.activity === 'OPERATING')
    .map((l) => ({ ...l, amount: roundRupiah(l.amount) }));
  const investingLines = allLines
    .filter((l) => l.activity === 'INVESTING')
    .map((l) => ({ ...l, amount: roundRupiah(l.amount) }));
  const financingLines = allLines
    .filter((l) => l.activity === 'FINANCING')
    .map((l) => ({ ...l, amount: roundRupiah(l.amount) }));

  const sumNet = (lines: CashFlowStatementLine[]) =>
    roundRupiah(
      lines.reduce((s, l) => s + (l.direction === 'INFLOW' ? l.amount : -l.amount), 0),
    );

  const netOperatingCash = sumNet(operatingLines);
  const netInvestingCash = sumNet(investingLines);
  const netFinancingCash = sumNet(financingLines);
  const netCashChange = roundRupiah(netOperatingCash + netInvestingCash + netFinancingCash);

  const cashEquivalentsBreakdown: CashEquivalentAccountBalance[] = CASH_EQUIVALENT_CODES.map((code) => {
    const state = cashAccountState.get(code)!;
    const openingBalance = roundRupiah(state.opening);
    const netChange = roundRupiah(state.periodNet);
    return {
      code: state.code,
      name: state.name,
      openingBalance,
      netChange,
      endingBalance: roundRupiah(openingBalance + netChange),
    };
  });

  const openingCashAndEquivalents = roundRupiah(
    cashEquivalentsBreakdown.reduce((s, item) => s + item.openingBalance, 0),
  );
  const endingCashAndEquivalents = roundRupiah(openingCashAndEquivalents + netCashChange);

  const bsMap = buildAccountActivityMap(accounts, entries, undefined, endDate);
  const balanceSheetCashAndEquivalents = roundRupiah(
    CASH_EQUIVALENT_CODES.reduce((s, code) => s + (bsMap.get(code) ?? 0), 0),
  );
  const difference = roundRupiah(endingCashAndEquivalents - balanceSheetCashAndEquivalents);

  return {
    standard,
    startDate,
    endDate,
    operatingLines,
    investingLines,
    financingLines,
    netOperatingCash,
    netInvestingCash,
    netFinancingCash,
    netCashChange,
    openingCashAndEquivalents,
    endingCashAndEquivalents,
    cashEquivalentsBreakdown,
    balanceSheetCashAndEquivalents,
    isReconciled: Math.abs(difference) < 1,
    difference,
  };
}

export interface VTaxAccountInput {
  code: string;
  name: string;
  category: AccountCategory;
  commercialAmount: number;
  fiscalRuleCode: string;
}

/**
 * Direct TypeScript port of VTaxAutoFiscalEngine from the Master Blueprint (Pages 8–9).
 * Uses HALF_UP rounding matching Python's Decimal(..., ROUND_HALF_UP).
 */
export function runVTaxFiscalReconciliation(params: {
  fiscalYear: number;
  accounts: VTaxAccountInput[];
  taxRegime: TaxRegime;
  foreignTaxCreditPph24?: number;
  installmentPph25Paid?: number;
}): FiscalReconciliationResult {
  const {
    fiscalYear,
    accounts,
    taxRegime,
    foreignTaxCreditPph24 = 0,
    installmentPph25Paid = 0,
  } = params;

  const activeAccounts = accounts.filter(
    (a) =>
      (a.category === 'REVENUE' || a.category === 'COGS' || a.category === 'EXPENSE') &&
      Math.abs(a.commercialAmount) > 0.001,
  );

  const totalRev = activeAccounts
    .filter((a) => a.category === 'REVENUE')
    .reduce((sum, a) => sum + a.commercialAmount, 0);

  const nonFinalRev = activeAccounts
    .filter((a) => {
      const rule = FISCAL_RULES_MAP[a.fiscalRuleCode];
      return a.category === 'REVENUE' && (!rule || rule.adjustmentType === 'NONE');
    })
    .reduce((sum, a) => sum + a.commercialAmount, 0);

  const grossTurnover = round2(Math.max(0, nonFinalRev));
  const nonFinalRatio = totalRev > 0 ? nonFinalRev / totalRev : 1;

  let commercialNetProfit = 0;
  let fiscalNetProfit = 0;
  let totalPositiveCorrection = 0;
  let totalNegativeCorrection = 0;
  const worksheet: TaxWorksheetRow[] = [];
  const citationSet = new Set<string>();

  for (const acc of activeAccounts) {
    const rule = FISCAL_RULES_MAP[acc.fiscalRuleCode] ?? FISCAL_RULES_MAP.DEDUCTIBLE_OPEX;
    const commVal = round2(acc.commercialAmount);
    let posCorr = 0;
    let negCorr = 0;
    let fiscalVal = commVal;

    if (acc.category === 'REVENUE') {
      commercialNetProfit += commVal;
      if (rule.adjustmentType === 'NEGATIVE') {
        negCorr = commVal;
      }
      fiscalVal = round2(commVal - negCorr);
      fiscalNetProfit += fiscalVal;
    } else {
      commercialNetProfit -= commVal;
      if (rule.adjustmentType === 'POSITIVE') {
        posCorr = commVal;
      } else if (rule.adjustmentType === 'PROPORTIONAL') {
        const deductible = round2(commVal * nonFinalRatio);
        posCorr = round2(commVal - deductible);
      }
      fiscalVal = round2(commVal - posCorr);
      fiscalNetProfit -= fiscalVal;
    }

    totalPositiveCorrection += posCorr;
    totalNegativeCorrection += negCorr;
    citationSet.add(rule.legalCitation);

    worksheet.push({
      code: acc.code,
      accountName: acc.name,
      category: acc.category,
      commercial: acc.category === 'REVENUE' ? commVal : -commVal,
      positiveCorrection: round2(posCorr),
      negativeCorrection: round2(negCorr),
      fiscal: acc.category === 'REVENUE' ? fiscalVal : -fiscalVal,
      adjustmentType: rule.adjustmentType,
      legalCitation: rule.legalCitation,
    });
  }

  let taxPayable = 0;
  let appliedRule = '';

  if (taxRegime === 'UMKM_FINAL_05') {
    taxPayable = roundRupiah(grossTurnover * 0.005);
    appliedRule = 'PP 55/2022 (PPh Final UMKM 0,5% dari Peredaran Bruto)';
    citationSet.add('PP 55/2022 — Tarif Final UMKM 0,5%');
  } else {
    if (fiscalNetProfit <= 0) {
      taxPayable = 0;
      appliedRule = 'Rugi Fiskal — Nihil PPh Badan Terutang';
    } else if (grossTurnover <= UMKM_TURNOVER_THRESHOLD) {
      taxPayable = roundRupiah(fiscalNetProfit * 0.11);
      appliedRule = 'Pasal 31E UU PPh (Fasilitas Pengurangan Tarif 50% -> Efektif 11%)';
      citationSet.add('Pasal 31E UU PPh — Fasilitas Tarif Efektif 11%');
    } else {
      const fasilitasPart = (UMKM_TURNOVER_THRESHOLD / grossTurnover) * fiscalNetProfit;
      const nonFasilitasPart = fiscalNetProfit - fasilitasPart;
      taxPayable = roundRupiah(fasilitasPart * 0.11 + nonFasilitasPart * 0.22);
      appliedRule = 'Pasal 17 & Pasal 31E UU PPh (Tarif Proporsional 11% & 22%)';
      citationSet.add('Pasal 17 & 31E UU PPh — Tarif Proporsional 11% / 22%');
    }
  }

  const pph29Underpayment = roundRupiah(
    Math.max(0, taxPayable - foreignTaxCreditPph24 - installmentPph25Paid),
  );
  const netProfitAfterTaxForDividend = roundRupiah(commercialNetProfit - taxPayable);

  return {
    engine: 'V-Tax Auto-Fiscal Engine by VentureAM Group',
    fiscalYear,
    taxRegime,
    grossTurnover,
    commercialNetProfit: roundRupiah(commercialNetProfit),
    fiscalNetProfit: roundRupiah(fiscalNetProfit),
    totalPositiveCorrection: roundRupiah(totalPositiveCorrection),
    totalNegativeCorrection: roundRupiah(totalNegativeCorrection),
    taxPayable,
    foreignTaxCreditPph24: roundRupiah(foreignTaxCreditPph24),
    installmentPph25Paid: roundRupiah(installmentPph25Paid),
    pph29Underpayment,
    netProfitAfterTaxForDividend,
    appliedRule,
    appliedLegalBasis: Array.from(citationSet),
    worksheet,
  };
}

export function computeVEquityDistribution(params: {
  entityType: EntityType;
  fiscalYear: number;
  netProfitAfterTax: number;
  retainedEarningsPct: number;
  reinvestDividendInId: boolean;
  owners: CompanyOwner[];
}): EquityDistributionResult {
  const {
    entityType,
    fiscalYear,
    netProfitAfterTax,
    retainedEarningsPct,
    reinvestDividendInId,
    owners,
  } = params;

  if (retainedEarningsPct < 0 || retainedEarningsPct > 100) {
    throw new Error('Persentase Laba Ditahan harus di antara 0% sampai 100%.');
  }
  const totalPct = round2(owners.reduce((s, o) => s + o.profitSharePercentage, 0));
  if (owners.length === 0 || Math.abs(totalPct - 100) > 0.05) {
    throw new Error(`Total porsi bagi hasil pemilik harus 100% (saat ini ${totalPct}%).`);
  }

  const baseProfit = Math.max(0, roundRupiah(netProfitAfterTax));
  const retainedEarningsAmount = roundRupiah((baseProfit * retainedEarningsPct) / 100);
  const distributableProfit = Math.max(0, baseProfit - retainedEarningsAmount);

  let totalPphWithheld = 0;
  let totalNetDistributed = 0;

  const allocations = owners.map((owner) => {
    const grossDividend = roundRupiah((distributableProfit * owner.profitSharePercentage) / 100);
    let pphFinal10 = 0;
    let taxTreatmentNote = '';

    if (entityType === 'CV' || entityType === 'FIRMA') {
      pphFinal10 = 0;
      taxTreatmentNote = `Bukan Objek PPh (Bagian laba ${entityType === 'CV' ? 'CV' : 'Firma'})`;
    } else if (owner.ownerTaxType === 'WP_BADAN') {
      pphFinal10 = 0;
      taxTreatmentNote = 'PPh 0% (Dividen WP Badan DN — Pasal 4(3)f UU PPh)';
    } else if (reinvestDividendInId) {
      pphFinal10 = 0;
      taxTreatmentNote = 'PPh 0% (Reinvestasi UU HPP)';
    } else {
      pphFinal10 = roundRupiah(grossDividend * 0.1);
      taxTreatmentNote = 'PPh Final 10% (Pasal 17 ayat 2c UU PPh)';
    }

    const netReceived = grossDividend - pphFinal10;
    totalPphWithheld += pphFinal10;
    totalNetDistributed += netReceived;

    return {
      ownerId: owner.id,
      ownerName: owner.ownerName,
      role: owner.role,
      ownerTaxType: owner.ownerTaxType,
      profitSharePercentage: owner.profitSharePercentage,
      grossDividend,
      pphFinal10,
      netReceived,
      taxTreatmentNote,
    };
  });

  return {
    entityType,
    fiscalYear,
    netProfitAfterTax: baseProfit,
    retainedEarningsPct,
    retainedEarningsAmount,
    distributableProfit,
    reinvestDividendInId,
    totalPphWithheld,
    totalNetDistributed,
    allocations,
  };
}

export interface NormalizedClosingRecord extends ClosingHistoryRecord {
  totalNetDistributed: number;
  corporateTaxPayable: number;
  pph29Underpayment: number;
  totalTaxObligation: number;
  dividendPayoutStatus: ClosingDividendStatus;
  taxPaymentStatus: ClosingTaxStatus;
}

export function normalizeClosingRecord(record: ClosingHistoryRecord): NormalizedClosingRecord {
  const totalNetDistributed = roundRupiah(
    record.totalNetDistributed ?? Math.max(0, record.distributableProfit - record.totalPphWithheld),
  );
  const corporateTaxPayable = roundRupiah(record.corporateTaxPayable ?? 0);
  const pph29Underpayment = roundRupiah(record.pph29Underpayment ?? corporateTaxPayable);
  const totalTaxObligation = roundRupiah(record.totalPphWithheld + pph29Underpayment);

  const dividendPayoutStatus: ClosingDividendStatus =
    record.dividendPayoutStatus ?? (totalNetDistributed > 0 ? 'TERUTANG' : 'NIHIL');
  const taxPaymentStatus: ClosingTaxStatus =
    record.taxPaymentStatus ?? (totalTaxObligation > 0 ? 'TERUTANG' : 'NIHIL');

  return {
    ...record,
    totalNetDistributed,
    corporateTaxPayable,
    pph29Underpayment,
    totalTaxObligation,
    dividendPayoutStatus,
    taxPaymentStatus,
    dividendPaidDate: record.dividendPaidDate ?? '',
    dividendPaymentMethod: record.dividendPaymentMethod ?? '',
    dividendSettlementRefNo: record.dividendSettlementRefNo ?? '',
    taxPaidDate: record.taxPaidDate ?? '',
    taxPaymentMethod: record.taxPaymentMethod ?? '',
    taxNtpn: record.taxNtpn ?? '',
    taxSettlementRefNo: record.taxSettlementRefNo ?? '',
  };
}

export interface ClosingTrackingSummary {
  totalClosings: number;
  totalGrossDividend: number;
  totalNetPaid: number;
  totalNetPayable: number;
  totalTaxWithheld: number;
  totalTaxSettled: number;
  totalTaxPayable: number;
}

export function computeClosingTrackingSummary(
  records: ClosingHistoryRecord[],
): ClosingTrackingSummary {
  let totalGrossDividend = 0;
  let totalNetPaid = 0;
  let totalNetPayable = 0;
  let totalTaxWithheld = 0;
  let totalTaxSettled = 0;
  let totalTaxPayable = 0;

  for (const raw of records) {
    const rec = normalizeClosingRecord(raw);
    totalGrossDividend = roundRupiah(totalGrossDividend + rec.distributableProfit);
    if (rec.dividendPayoutStatus === 'DIBAYAR') {
      totalNetPaid = roundRupiah(totalNetPaid + rec.totalNetDistributed);
    } else if (rec.dividendPayoutStatus === 'TERUTANG') {
      totalNetPayable = roundRupiah(totalNetPayable + rec.totalNetDistributed);
    }

    totalTaxWithheld = roundRupiah(totalTaxWithheld + rec.totalPphWithheld);
    if (rec.taxPaymentStatus === 'DISETOR') {
      totalTaxSettled = roundRupiah(totalTaxSettled + rec.totalTaxObligation);
    } else if (rec.taxPaymentStatus === 'TERUTANG') {
      totalTaxPayable = roundRupiah(totalTaxPayable + rec.totalTaxObligation);
    }
  }

  return {
    totalClosings: records.length,
    totalGrossDividend,
    totalNetPaid,
    totalNetPayable,
    totalTaxWithheld,
    totalTaxSettled,
    totalTaxPayable,
  };
}

export function buildClosingDividendPayoutJournalLines(
  netDividendAmount: number,
  paymentMethod: ClosingSettlementMethod,
): Omit<JournalLine, 'id'>[] {
  const amount = round2(netDividendAmount);
  if (amount <= 0) {
    throw new Error('Nominal pencairan dividen neto harus lebih besar dari 0.');
  }
  const settlement = getSettlementAccount(paymentMethod, 'EXPENSE');
  const lines = [
    {
      accountCode: '2205',
      accountName: 'Utang Dividen / Bagi Hasil',
      debit: amount,
      credit: 0,
    },
    {
      accountCode: settlement.code,
      accountName: settlement.name,
      debit: 0,
      credit: amount,
    },
  ];
  assertBalancedJournal(lines);
  return lines;
}

export function buildClosingTaxSettlementJournalLines(
  pphWithheldAmount: number,
  corporateTaxAmount: number,
  paymentMethod: ClosingSettlementMethod,
): Omit<JournalLine, 'id'>[] {
  const withheld = round2(Math.max(0, pphWithheldAmount));
  const corpTax = round2(Math.max(0, corporateTaxAmount));
  const totalOut = round2(withheld + corpTax);
  if (totalOut <= 0) {
    throw new Error('Tidak ada nominal pajak terutang untuk disetor.');
  }
  const settlement = getSettlementAccount(paymentMethod, 'EXPENSE');
  const lines: Omit<JournalLine, 'id'>[] = [];
  if (withheld > 0) {
    lines.push({
      accountCode: '2202',
      accountName: 'Utang PPh',
      debit: withheld,
      credit: 0,
    });
  }
  if (corpTax > 0) {
    lines.push({
      accountCode: '6201',
      accountName: 'Beban Pajak Penghasilan',
      debit: corpTax,
      credit: 0,
    });
  }
  lines.push({
    accountCode: settlement.code,
    accountName: settlement.name,
    debit: 0,
    credit: totalOut,
  });
  assertBalancedJournal(lines);
  return lines;
}

export function formatIDR(amount: number, showSign = false): string {
  const abs = Math.abs(Math.round(amount));
  const formatted = new Intl.NumberFormat('id-ID').format(abs);
  if (amount < 0) return `-Rp ${formatted}`;
  if (showSign && amount > 0) return `+Rp ${formatted}`;
  return `Rp ${formatted}`;
}

export function formatShortIDR(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  if (abs >= 1_000_000_000) return `${sign}Rp ${(abs / 1_000_000_000).toFixed(2).replace('.', ',')} M`;
  if (abs >= 1_000_000) return `${sign}Rp ${(abs / 1_000_000).toFixed(1).replace('.', ',')} Jt`;
  return formatIDR(amount);
}

export function formatCompactIDR(amount: number): string {
  if (Math.abs(amount) < 1) return '0';
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  if (abs >= 1_000_000_000) {
    const val = abs / 1_000_000_000;
    const str = Number.isInteger(val) ? String(val) : val.toFixed(1).replace('.', ',');
    return `${sign}${str} M`;
  }
  if (abs >= 1_000_000) {
    const val = abs / 1_000_000;
    const str = val < 10 && Math.abs(val - Math.round(val)) >= 0.05
      ? val.toFixed(1).replace('.', ',')
      : String(Math.round(val));
    return `${sign}${str} Jt`;
  }
  if (abs >= 1_000) {
    return `${sign}${Math.round(abs / 1_000)} Rb`;
  }
  return `${sign}${Math.round(abs)}`;
}

export const MONTH_SHORT_NAMES_ID = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
  'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
] as const;

export const MONTH_FULL_NAMES_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
] as const;

export function computeMonthlyCashFlowTrend(
  journals: JournalEntry[],
  fiscalYear: number,
  accountFilter: CashAccountFilter = 'ALL',
): MonthlyCashFlowSummary {
  const targetCodes = accountFilter === 'ALL' ? new Set(['1101', '1102']) : new Set([accountFilter]);
  const yearPrefix = String(fiscalYear);
  const yearStart = `${yearPrefix}-01-01`;
  const yearEnd = `${yearPrefix}-12-31`;

  let openingBalance = 0;
  const monthlyBuckets = Array.from({ length: 12 }, () => ({
    inflow: 0,
    outflow: 0,
    txCount: 0,
  }));

  for (const entry of journals) {
    const matchingLines = entry.lines.filter((l) => targetCodes.has(l.accountCode));
    if (matchingLines.length === 0) continue;

    // Prior-year activity or explicit OPENING entry for the active fiscal year seeds openingBalance
    if (entry.entryDate < yearStart || (entry.entryDate >= yearStart && entry.entryDate <= yearEnd && entry.referenceType === 'OPENING')) {
      for (const line of matchingLines) {
        openingBalance = round2(openingBalance + line.debit - line.credit);
      }
      continue;
    }

    if (entry.entryDate > yearEnd) continue;

    const monthPart = Number(entry.entryDate.slice(5, 7));
    if (!Number.isInteger(monthPart) || monthPart < 1 || monthPart > 12) continue;

    const bucket = monthlyBuckets[monthPart - 1];
    let hasCashMovement = false;
    for (const line of matchingLines) {
      if (line.debit > 0) {
        bucket.inflow = round2(bucket.inflow + line.debit);
        hasCashMovement = true;
      }
      if (line.credit > 0) {
        bucket.outflow = round2(bucket.outflow + line.credit);
        hasCashMovement = true;
      }
    }
    if (hasCashMovement) {
      bucket.txCount += 1;
    }
  }

  let runningBalance = roundRupiah(openingBalance);
  let totalInflow = 0;
  let totalOutflow = 0;

  const points: MonthlyCashFlowPoint[] = monthlyBuckets.map((b, idx) => {
    const monthIndex = idx + 1;
    const mm = String(monthIndex).padStart(2, '0');
    const inflow = roundRupiah(b.inflow);
    const outflow = roundRupiah(b.outflow);
    const netCashFlow = roundRupiah(inflow - outflow);
    runningBalance = roundRupiah(runningBalance + netCashFlow);
    totalInflow = roundRupiah(totalInflow + inflow);
    totalOutflow = roundRupiah(totalOutflow + outflow);

    return {
      monthIndex,
      monthKey: `${yearPrefix}-${mm}`,
      monthLabel: MONTH_SHORT_NAMES_ID[idx],
      monthFullName: MONTH_FULL_NAMES_ID[idx],
      inflow,
      outflow,
      netCashFlow,
      endingBalance: runningBalance,
      txCount: b.txCount,
    };
  });

  return {
    fiscalYear,
    accountFilter,
    openingBalance: roundRupiah(openingBalance),
    totalInflow,
    totalOutflow,
    netCashFlow: roundRupiah(totalInflow - totalOutflow),
    endingBalance: runningBalance,
    points,
  };
}

export function resolveReportPeriod(
  fiscalYear: number,
  periodType: ReportPeriodType,
  month = 1,
  quarter: 1 | 2 | 3 | 4 = 1,
): ResolvedReportPeriod {
  const safeMonth = Math.min(12, Math.max(1, Math.trunc(month)));
  const safeQuarter = Math.min(4, Math.max(1, Math.trunc(quarter))) as 1 | 2 | 3 | 4;

  if (periodType === 'MONTHLY') {
    const mm = String(safeMonth).padStart(2, '0');
    const lastDay = String(new Date(fiscalYear, safeMonth, 0).getDate()).padStart(2, '0');
    return {
      periodType,
      fiscalYear,
      month: safeMonth,
      quarter: safeQuarter,
      startDate: `${fiscalYear}-${mm}-01`,
      endDate: `${fiscalYear}-${mm}-${lastDay}`,
      label: `${MONTH_FULL_NAMES_ID[safeMonth - 1]} ${fiscalYear}`,
      periodSlug: `${fiscalYear}-${mm}`,
    };
  }

  if (periodType === 'QUARTERLY') {
    const startMonth = (safeQuarter - 1) * 3 + 1;
    const endMonth = startMonth + 2;
    const sm = String(startMonth).padStart(2, '0');
    const em = String(endMonth).padStart(2, '0');
    const lastDay = String(new Date(fiscalYear, endMonth, 0).getDate()).padStart(2, '0');
    return {
      periodType,
      fiscalYear,
      month: safeMonth,
      quarter: safeQuarter,
      startDate: `${fiscalYear}-${sm}-01`,
      endDate: `${fiscalYear}-${em}-${lastDay}`,
      label: `Kuartal ${safeQuarter} (${MONTH_SHORT_NAMES_ID[startMonth - 1]}-${MONTH_SHORT_NAMES_ID[endMonth - 1]}) ${fiscalYear}`,
      periodSlug: `${fiscalYear}-Q${safeQuarter}`,
    };
  }

  return {
    periodType: 'ANNUAL',
    fiscalYear,
    month: safeMonth,
    quarter: safeQuarter,
    startDate: `${fiscalYear}-01-01`,
    endDate: `${fiscalYear}-12-31`,
    label: `Tahun Buku ${fiscalYear}`,
    periodSlug: String(fiscalYear),
  };
}

export function formatRatioX(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return `${value.toFixed(2).replace('.', ',')}x`;
}

export function formatPercentID(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return `${value.toFixed(2).replace('.', ',')}%`;
}

export function computeFinancialRatios(params: {
  accounts: ChartOfAccount[];
  journals: JournalEntry[];
  standard: AccountingStandard;
  incomeStatement: IncomeStatementReport;
  balanceSheet: BalanceSheetReport;
}): FinancialRatiosSummary {
  const { accounts, journals, standard, incomeStatement, balanceSheet } = params;
  const balances = buildAccountActivityMap(accounts, journals, undefined, balanceSheet.asOfDate);

  let cashAndBank = 0;
  let receivables = 0;
  let inventory = 0;
  let currentAssets = 0;
  let currentLiabilities = 0;

  for (const acc of accounts) {
    const val = round2(balances.get(acc.code) ?? 0);
    if (acc.category === 'ASSET') {
      if (acc.code === '1101' || acc.code === '1102') {
        cashAndBank = round2(cashAndBank + val);
      } else if (acc.code.startsWith('12')) {
        receivables = round2(receivables + val);
      } else if (acc.code.startsWith('13')) {
        inventory = round2(inventory + val);
      }
      if (
        acc.code.startsWith('11') ||
        acc.code.startsWith('12') ||
        acc.code.startsWith('13') ||
        acc.code.startsWith('14')
      ) {
        currentAssets = round2(currentAssets + val);
      }
    } else if (acc.category === 'LIABILITY') {
      if (acc.code.startsWith('21') || acc.code.startsWith('22')) {
        currentLiabilities = round2(currentLiabilities + val);
      }
    }
  }

  const netWorkingCapital = roundRupiah(currentAssets - currentLiabilities);
  const totalAssets = round2(balanceSheet.totalAssets);
  const totalEquity = round2(balanceSheet.totalEquity);

  const hasShortTermDebt = currentLiabilities > 0.01;
  const currentRatio = hasShortTermDebt ? round2(currentAssets / currentLiabilities) : null;
  const quickRatio = hasShortTermDebt
    ? round2((currentAssets - inventory) / currentLiabilities)
    : null;
  const cashRatio = hasShortTermDebt ? round2(cashAndBank / currentLiabilities) : null;

  let liquidityStatus: RatioHealthStatus = 'NO_DATA';
  let liquidityLabel = 'Belum Ada Saldo';
  if (Math.abs(currentAssets) > 0.01 || hasShortTermDebt) {
    if (!hasShortTermDebt) {
      liquidityStatus = 'HEALTHY';
      liquidityLabel = 'Likuiditas Penuh (Tanpa Utang Jp. Pendek)';
    } else if (currentRatio !== null && currentRatio >= 1.5 && (standard === 'SAK_EMKM' || (quickRatio ?? 0) >= 1.0)) {
      liquidityStatus = 'HEALTHY';
      liquidityLabel = standard === 'SAK_EP' ? 'Sehat (Lancar >= 1,50x & Cepat >= 1,00x)' : 'Sehat (Rasio Lancar >= 1,50x)';
    } else if (currentRatio !== null && currentRatio >= 1.0) {
      liquidityStatus = 'WATCH';
      liquidityLabel = 'Cukup Ketat (Perlu Jaga Arus Kas)';
    } else {
      liquidityStatus = 'RISK';
      liquidityLabel = 'Waspada (Aset Lancar < Utang Jp. Pendek)';
    }
  }

  const rev = incomeStatement.totalRevenue;
  const hasRevenue = rev > 0.01;
  const grossProfitMargin = hasRevenue ? round2((incomeStatement.grossProfit / rev) * 100) : null;
  const operatingMargin = hasRevenue
    ? round2((incomeStatement.netProfitBeforeTax / rev) * 100)
    : null;
  const netProfitMargin = hasRevenue
    ? round2((incomeStatement.netProfitAfterTax / rev) * 100)
    : null;
  const returnOnAssets =
    totalAssets > 0.01 ? round2((incomeStatement.netProfitAfterTax / totalAssets) * 100) : null;
  const returnOnEquity =
    totalEquity > 0.01 ? round2((incomeStatement.netProfitAfterTax / totalEquity) * 100) : null;

  let profitabilityStatus: RatioHealthStatus = 'NO_DATA';
  let profitabilityLabel = 'Belum Ada Pendapatan';
  if (hasRevenue) {
    if ((netProfitMargin ?? 0) >= 10) {
      profitabilityStatus = 'HEALTHY';
      profitabilityLabel = 'Sehat (Margin Bersih >= 10%)';
    } else if ((netProfitMargin ?? 0) > 0) {
      profitabilityStatus = 'WATCH';
      profitabilityLabel = 'Positif Tipis (Margin 0%–9,9%)';
    } else {
      profitabilityStatus = 'RISK';
      profitabilityLabel = 'Rugi Periode Berjalan';
    }
  } else if (incomeStatement.netProfitAfterTax < -0.01) {
    profitabilityStatus = 'RISK';
    profitabilityLabel = 'Beban Periode Tanpa Pendapatan';
  }

  return {
    standard,
    asOfDate: balanceSheet.asOfDate,
    startDate: incomeStatement.startDate,
    cashAndBank: roundRupiah(cashAndBank),
    receivables: roundRupiah(receivables),
    inventory: roundRupiah(inventory),
    currentAssets: roundRupiah(currentAssets),
    currentLiabilities: roundRupiah(currentLiabilities),
    netWorkingCapital,
    totalAssets: roundRupiah(totalAssets),
    totalEquity: roundRupiah(totalEquity),
    totalRevenue: roundRupiah(rev),
    grossProfit: roundRupiah(incomeStatement.grossProfit),
    netProfitBeforeTax: roundRupiah(incomeStatement.netProfitBeforeTax),
    netProfitAfterTax: roundRupiah(incomeStatement.netProfitAfterTax),
    currentRatio,
    quickRatio,
    cashRatio,
    liquidityStatus,
    liquidityLabel,
    grossProfitMargin,
    operatingMargin,
    netProfitMargin,
    returnOnAssets,
    returnOnEquity,
    profitabilityStatus,
    profitabilityLabel,
  };
}

export function escapeCsvCell(value: string | number): string {
  const raw = String(value);
  // Mitigate CSV formula injection
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildCoretaxCsv(reconciliation: FiscalReconciliationResult, companyName: string): string {
  const lines: string[] = [];
  lines.push(['VentureLedger ERP by VentureAM Group — Kertas Kerja Rekonsiliasi Fiskal Coretax'].map(escapeCsvCell).join(','));
  lines.push(['Nama Entitas', companyName, 'Tahun Pajak', reconciliation.fiscalYear, 'Rezim Pajak', reconciliation.taxRegime].map(escapeCsvCell).join(','));
  lines.push('');
  lines.push(['Kode Akun', 'Nama Akun', 'Kategori', 'Komersial (Rp)', 'Koreksi Positif (Rp)', 'Koreksi Negatif (Rp)', 'Fiskal (Rp)', 'Dasar Pasal UU PPh'].map(escapeCsvCell).join(','));
  for (const row of reconciliation.worksheet) {
    lines.push([
      row.code,
      row.accountName,
      row.category,
      row.commercial,
      row.positiveCorrection,
      row.negativeCorrection,
      row.fiscal,
      row.legalCitation,
    ].map(escapeCsvCell).join(','));
  }
  lines.push('');
  lines.push(['Laba Bersih Komersial', reconciliation.commercialNetProfit].map(escapeCsvCell).join(','));
  lines.push(['Total Koreksi Positif', reconciliation.totalPositiveCorrection].map(escapeCsvCell).join(','));
  lines.push(['Total Koreksi Negatif', reconciliation.totalNegativeCorrection].map(escapeCsvCell).join(','));
  lines.push(['Penghasilan Neto Fiskal', reconciliation.fiscalNetProfit].map(escapeCsvCell).join(','));
  lines.push(['PPh Terutang', reconciliation.taxPayable].map(escapeCsvCell).join(','));
  lines.push(['Kredit Pajak PPh 24', reconciliation.foreignTaxCreditPph24].map(escapeCsvCell).join(','));
  lines.push(['Angsuran PPh 25', reconciliation.installmentPph25Paid].map(escapeCsvCell).join(','));
  lines.push(['PPh Pasal 29 Kurang Bayar', reconciliation.pph29Underpayment].map(escapeCsvCell).join(','));
  lines.push(['Dasar Aturan', reconciliation.appliedRule].map(escapeCsvCell).join(','));
  return '\uFEFF' + lines.join('\r\n');
}

export function escapeXml(value: string | number | null | undefined): string {
  const cleaned = String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  return cleaned
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function fmtXmlDecimal(value: number): string {
  const rounded = round2(Number.isFinite(value) ? value : 0);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
}

export function normalizeCoretaxTin16(raw?: string | null): CoretaxTinNormalization {
  const rawDigits = String(raw ?? '').replace(/\D/g, '');
  if (rawDigits.length === 16) {
    return {
      tin16: rawDigits,
      rawDigits,
      isValid: true,
      wasLegacy15Converted: false,
      formattedNote: 'NPWP 16-Digit / NIK Valid Coretax',
    };
  }
  if (rawDigits.length === 15) {
    return {
      tin16: `0${rawDigits}`,
      rawDigits,
      isValid: true,
      wasLegacy15Converted: true,
      formattedNote: 'NPWP 15-Digit dikonversi otomatis ke 16-Digit (awalan 0)',
    };
  }
  if (rawDigits.length === 22) {
    return {
      tin16: rawDigits.slice(0, 16),
      rawDigits,
      isValid: true,
      wasLegacy15Converted: false,
      formattedNote: '16-Digit TIN diambil dari 16 digit pertama NITKU',
    };
  }
  return {
    tin16: rawDigits.length > 0 ? rawDigits.padStart(16, '0').slice(0, 16) : '0000000000000000',
    rawDigits,
    isValid: false,
    wasLegacy15Converted: false,
    formattedNote:
      rawDigits.length === 0
        ? 'NPWP/NIK belum diisi (placeholder 0000000000000000)'
        : `Panjang digit tidak standar (${rawDigits.length} digit; wajib 15 atau 16 digit)`,
  };
}

export function deriveCoretaxNitku22(
  tin16: string,
  explicitNitku?: string | null,
): CoretaxNitkuDerivation {
  const cleanTin = tin16.replace(/\D/g, '').padStart(16, '0').slice(0, 16);
  const cleanExplicit = String(explicitNitku ?? '').replace(/\D/g, '');
  const hasRealTin = cleanTin !== '0000000000000000';

  if (cleanExplicit.length === 22) {
    return {
      nitku22: cleanExplicit,
      isDefaultHq: cleanExplicit.endsWith('000000'),
      isValid: true,
    };
  }
  if (cleanExplicit.length === 6) {
    return {
      nitku22: `${cleanTin}${cleanExplicit}`,
      isDefaultHq: cleanExplicit === '000000',
      isValid: hasRealTin,
    };
  }
  return {
    nitku22: `${cleanTin}000000`,
    isDefaultHq: true,
    isValid: hasRealTin && cleanExplicit.length === 0,
  };
}

export function buildCoretaxSptWorksheetXml(params: {
  company: CompanyProfile;
  reconciliation: FiscalReconciliationResult;
  explicitTin16?: string;
  explicitNitku22?: string;
}): string {
  const { company, reconciliation, explicitTin16, explicitNitku22 } = params;
  const tinNorm = normalizeCoretaxTin16(explicitTin16 || company.npwp);
  const nitkuNorm = deriveCoretaxNitku22(tinNorm.tin16, explicitNitku22 ?? company.nitku);

  const worksheetLinesXml = reconciliation.worksheet
    .map(
      (row) => `      <WorksheetLine>
        <AccountCode>${escapeXml(row.code)}</AccountCode>
        <AccountName>${escapeXml(row.accountName)}</AccountName>
        <Category>${escapeXml(row.category)}</Category>
        <CommercialAmount>${fmtXmlDecimal(row.commercial)}</CommercialAmount>
        <PositiveCorrection>${fmtXmlDecimal(row.positiveCorrection)}</PositiveCorrection>
        <NegativeCorrection>${fmtXmlDecimal(row.negativeCorrection)}</NegativeCorrection>
        <FiscalAmount>${fmtXmlDecimal(row.fiscal)}</FiscalAmount>
        <AdjustmentType>${escapeXml(row.adjustmentType)}</AdjustmentType>
        <LegalCitation>${escapeXml(row.legalCitation)}</LegalCitation>
      </WorksheetLine>`,
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<CoretaxSptSubmission schemaVersion="1.0" generator="VentureLedger ERP">
  <TaxpayerIdentity>
    <TIN>${escapeXml(tinNorm.tin16)}</TIN>
    <NITKU>${escapeXml(nitkuNorm.nitku22)}</NITKU>
    <Name>${escapeXml(company.name)}</Name>
    <EntityType>${escapeXml(company.entityType)}</EntityType>
    <TaxRegime>${escapeXml(reconciliation.taxRegime)}</TaxRegime>
    <FiscalYear>${reconciliation.fiscalYear}</FiscalYear>
  </TaxpayerIdentity>
  <FiscalReconciliation>
    <GrossTurnover>${fmtXmlDecimal(reconciliation.grossTurnover)}</GrossTurnover>
    <CommercialNetProfit>${fmtXmlDecimal(reconciliation.commercialNetProfit)}</CommercialNetProfit>
    <TotalPositiveCorrection>${fmtXmlDecimal(reconciliation.totalPositiveCorrection)}</TotalPositiveCorrection>
    <TotalNegativeCorrection>${fmtXmlDecimal(reconciliation.totalNegativeCorrection)}</TotalNegativeCorrection>
    <FiscalNetProfit>${fmtXmlDecimal(reconciliation.fiscalNetProfit)}</FiscalNetProfit>
    <AppliedRule>${escapeXml(reconciliation.appliedRule)}</AppliedRule>
    <WorksheetLines>
${worksheetLinesXml}
    </WorksheetLines>
  </FiscalReconciliation>
  <TaxComputation>
    <TaxPayable>${fmtXmlDecimal(reconciliation.taxPayable)}</TaxPayable>
    <Pph24Credit>${fmtXmlDecimal(reconciliation.foreignTaxCreditPph24)}</Pph24Credit>
    <Pph25Paid>${fmtXmlDecimal(reconciliation.installmentPph25Paid)}</Pph25Paid>
    <Pph29Underpayment>${fmtXmlDecimal(reconciliation.pph29Underpayment)}</Pph29Underpayment>
    <NetProfitAfterTax>${fmtXmlDecimal(reconciliation.netProfitAfterTaxForDividend)}</NetProfitAfterTax>
  </TaxComputation>
</CoretaxSptSubmission>`;
}

export function buildCoretaxTaxInvoiceBulkXml(params: {
  company: CompanyProfile;
  journals: JournalEntry[];
  fiscalYear: number;
  vatMode?: CoretaxVatCalculationMode;
  explicitTin16?: string;
  explicitNitku22?: string;
}): CoretaxTaxInvoiceBulkResult {
  const {
    company,
    journals,
    fiscalYear,
    vatMode = 'DPP_NILAI_LAIN_12',
    explicitTin16,
    explicitNitku22,
  } = params;

  const tinNorm = normalizeCoretaxTin16(explicitTin16 || company.npwp);
  const nitkuNorm = deriveCoretaxNitku22(tinNorm.tin16, explicitNitku22 ?? company.nitku);

  const saleJournals = journals
    .filter((j) => j.referenceType === 'SALE' && j.entryDate.startsWith(`${fiscalYear}-`))
    .sort((a, b) => {
      const dateCmp = a.entryDate.localeCompare(b.entryDate);
      return dateCmp !== 0 ? dateCmp : a.referenceNo.localeCompare(b.referenceNo);
    });

  let totalDpp = 0;
  let totalVat = 0;

  const invoicesXml = saleJournals
    .map((entry) => {
      const grossSales = round2(
        entry.lines
          .filter((l) => l.accountCode.startsWith('4'))
          .reduce((sum, l) => sum + Math.max(0, l.credit - l.debit), 0),
      );

      let trxCode = '04';
      let vatRate = 12;
      let otherTaxBase = grossSales;
      let vatAmount = 0;

      if (vatMode === 'DPP_NILAI_LAIN_12') {
        trxCode = '04';
        otherTaxBase = round2((grossSales * 11) / 12);
        vatRate = 12;
        vatAmount = round2(otherTaxBase * 0.12);
      } else if (vatMode === 'STANDARD_11') {
        trxCode = '01';
        otherTaxBase = grossSales;
        vatRate = 11;
        vatAmount = round2(grossSales * 0.11);
      } else {
        trxCode = '08';
        otherTaxBase = grossSales;
        vatRate = 0;
        vatAmount = 0;
      }

      totalDpp = round2(totalDpp + grossSales);
      totalVat = round2(totalVat + vatAmount);

      return `    <TaxInvoice>
      <TaxInvoiceDate>${escapeXml(entry.entryDate)}</TaxInvoiceDate>
      <TaxInvoiceOpt>Normal</TaxInvoiceOpt>
      <TrxCode>${trxCode}</TrxCode>
      <AddInfo></AddInfo>
      <CustomDoc></CustomDoc>
      <CustomDocMonthYear></CustomDocMonthYear>
      <RefDesc>${escapeXml(entry.referenceNo)}</RefDesc>
      <FacilityStamp></FacilityStamp>
      <SellerIDTKU>${escapeXml(nitkuNorm.nitku22)}</SellerIDTKU>
      <BuyerTin>0000000000000000</BuyerTin>
      <BuyerDocument>TIN</BuyerDocument>
      <BuyerCountry>IDN</BuyerCountry>
      <BuyerDocumentNumber>-</BuyerDocumentNumber>
      <BuyerName>${escapeXml(`Pelanggan (${entry.referenceNo})`)}</BuyerName>
      <BuyerAdress>-</BuyerAdress>
      <BuyerEmail></BuyerEmail>
      <BuyerIDTKU>000000</BuyerIDTKU>
      <ListOfGoodService>
        <GoodService>
          <Opt>A</Opt>
          <Code>000000</Code>
          <Name>${escapeXml(entry.description || `Penjualan ${entry.referenceNo}`)}</Name>
          <Unit>UM.0018</Unit>
          <Price>${fmtXmlDecimal(grossSales)}</Price>
          <Qty>1</Qty>
          <TotalDiscount>0</TotalDiscount>
          <TaxBase>${fmtXmlDecimal(grossSales)}</TaxBase>
          <OtherTaxBase>${fmtXmlDecimal(otherTaxBase)}</OtherTaxBase>
          <VATRate>${vatRate}</VATRate>
          <VAT>${fmtXmlDecimal(vatAmount)}</VAT>
          <STLGRate>0</STLGRate>
          <STLG>0</STLG>
        </GoodService>
      </ListOfGoodService>
    </TaxInvoice>`;
    })
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<TaxInvoiceBulk xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="TaxInvoice.xsd">
  <TIN>${escapeXml(tinNorm.tin16)}</TIN>
  <ListOfTaxInvoice>
${invoicesXml}
  </ListOfTaxInvoice>
</TaxInvoiceBulk>`;

  return {
    xml,
    tin16: tinNorm.tin16,
    nitku22: nitkuNorm.nitku22,
    invoiceCount: saleJournals.length,
    totalDpp,
    totalVat,
  };
}

export function buildCoretaxDividendEbupotXml(params: {
  company: CompanyProfile;
  record: ClosingHistoryRecord;
  owners: CompanyOwner[];
  explicitTin16?: string;
  explicitNitku22?: string;
}): CoretaxDividendEbupotResult {
  const { company, record, owners, explicitTin16, explicitNitku22 } = params;
  const norm = normalizeClosingRecord(record);
  const tinNorm = normalizeCoretaxTin16(explicitTin16 || company.npwp);
  const nitkuNorm = deriveCoretaxNitku22(tinNorm.tin16, explicitNitku22 ?? company.nitku);

  const periodMonth = Number(norm.closingDate.slice(5, 7)) || 12;
  let taxedCount = 0;
  let totalGross = 0;
  let totalTax = 0;

  const recordsXml = norm.allocations
    .map((alloc) => {
      const matchedOwner =
        owners.find((o) => o.id === alloc.ownerId) ??
        owners.find((o) => o.ownerName.toLowerCase() === alloc.ownerName.toLowerCase());
      const ownerTinNorm = normalizeCoretaxTin16(matchedOwner?.npwpOrNik);
      const ownerNitku = ownerTinNorm.isValid ? `${ownerTinNorm.tin16}000000` : '0000000000000000000000';

      const isPartnership = company.entityType === 'CV' || company.entityType === 'FIRMA';
      let taxObjectCode = '28-419-01';
      let kapKjs = '411128-100';
      let facilityCode = 'NONE';
      let taxRatePct = 10;

      if (isPartnership) {
        taxObjectCode = 'NON-OBJEK-BAGIAN-LABA';
        kapKjs = 'NON-OBJEK';
        facilityCode = 'PASAL_4_3_I_UU_PPH';
        taxRatePct = 0;
      } else if (alloc.ownerTaxType === 'WP_BADAN') {
        taxObjectCode = '28-419-01';
        kapKjs = '411128-100';
        facilityCode = 'PASAL_4_3_F_UU_PPH';
        taxRatePct = 0;
      } else if (alloc.pphFinal10 <= 0 && norm.reinvestDividendInId) {
        taxObjectCode = '28-419-01';
        kapKjs = '411128-100';
        facilityCode = 'REINVESTASI_UU_HPP';
        taxRatePct = 0;
      }

      if (alloc.pphFinal10 > 0) {
        taxedCount += 1;
      }
      totalGross = roundRupiah(totalGross + alloc.grossDividend);
      totalTax = roundRupiah(totalTax + alloc.pphFinal10);

      return `    <BupotDividend>
      <TaxPeriodMonth>${periodMonth}</TaxPeriodMonth>
      <TaxPeriodYear>${norm.fiscalYear}</TaxPeriodYear>
      <DocumentDate>${escapeXml(norm.closingDate)}</DocumentDate>
      <ReferenceDocNo>${escapeXml(norm.journalReferenceNo)}</ReferenceDocNo>
      <TaxObjectCode>${escapeXml(taxObjectCode)}</TaxObjectCode>
      <KapKjs>${escapeXml(kapKjs)}</KapKjs>
      <FacilityCode>${escapeXml(facilityCode)}</FacilityCode>
      <RecipientName>${escapeXml(alloc.ownerName)}</RecipientName>
      <RecipientTaxType>${escapeXml(alloc.ownerTaxType)}</RecipientTaxType>
      <RecipientTIN>${escapeXml(ownerTinNorm.tin16)}</RecipientTIN>
      <RecipientIDTKU>${escapeXml(ownerNitku)}</RecipientIDTKU>
      <GrossAmount>${fmtXmlDecimal(alloc.grossDividend)}</GrossAmount>
      <TaxRatePct>${taxRatePct}</TaxRatePct>
      <TaxWithheld>${fmtXmlDecimal(alloc.pphFinal10)}</TaxWithheld>
      <NetDistributed>${fmtXmlDecimal(alloc.netReceived)}</NetDistributed>
      <TaxPaymentStatus>${escapeXml(norm.taxPaymentStatus)}</TaxPaymentStatus>
      <TaxPaidDate>${escapeXml(norm.taxPaidDate || '')}</TaxPaidDate>
      <NTPN>${escapeXml(norm.taxNtpn || '')}</NTPN>
      <TaxTreatmentNote>${escapeXml(alloc.taxTreatmentNote)}</TaxTreatmentNote>
    </BupotDividend>`;
    })
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<EbupotUnifikasiBulk schemaVersion="1.0" generator="VentureLedger ERP">
  <TIN>${escapeXml(tinNorm.tin16)}</TIN>
  <NITKU>${escapeXml(nitkuNorm.nitku22)}</NITKU>
  <WithholdingAgentName>${escapeXml(company.name)}</WithholdingAgentName>
  <EntityType>${escapeXml(company.entityType)}</EntityType>
  <FiscalYear>${norm.fiscalYear}</FiscalYear>
  <ClosingReferenceNo>${escapeXml(norm.journalReferenceNo)}</ClosingReferenceNo>
  <ListOfBupotDividend>
${recordsXml}
  </ListOfBupotDividend>
</EbupotUnifikasiBulk>`;

  return {
    xml,
    tin16: tinNorm.tin16,
    nitku22: nitkuNorm.nitku22,
    recordCount: norm.allocations.length,
    taxedCount,
    totalGross,
    totalTax,
  };
}

export const STOCK_REASON_LABELS: Record<StockMovementReason, string> = {
  PURCHASE: 'Pembelian Stok',
  SALE: 'Penjualan (POS / Faktur)',
  RETURN_IN: 'Retur Pelanggan',
  PRODUCTION_IN: 'Hasil Produksi',
  ADJUSTMENT_IN: 'Penyesuaian Masuk',
  INTERNAL_USAGE: 'Pemakaian Internal',
  DAMAGED: 'Barang Rusak / Kedaluwarsa',
  RETURN_OUT: 'Retur Pembelian',
  ADJUSTMENT_OUT: 'Penyesuaian Keluar',
};

export function buildStockInJournalLines(
  totalCost: number,
  reason: StockMovementReason,
  paymentMethod: PaymentMethod = 'BANK',
): Omit<JournalLine, 'id'>[] {
  const amount = round2(totalCost);
  if (reason === 'PURCHASE') {
    return buildPurchaseJournalLines(amount, paymentMethod);
  }
  const lines = [
    { accountCode: '1301', accountName: 'Persediaan Barang Dagang (FIFO)', debit: amount, credit: 0 },
    { accountCode: '5101', accountName: 'Beban Pokok Penjualan (HPP FIFO)', debit: 0, credit: amount },
  ];
  assertBalancedJournal(lines);
  return lines;
}

export function buildStockOutJournalLines(
  totalCogs: number,
  reason: StockMovementReason,
  paymentMethod: PaymentMethod = 'CREDIT',
): Omit<JournalLine, 'id'>[] {
  const amount = round2(totalCogs);
  let debitAccount = { code: '5101', name: 'Beban Pokok Penjualan (HPP FIFO)' };
  if (reason === 'INTERNAL_USAGE') {
    debitAccount = { code: '6103', name: 'Beban Listrik, Internet & Pemasaran' };
  } else if (reason === 'RETURN_OUT') {
    const settlement = getSettlementAccount(paymentMethod, 'PURCHASE');
    debitAccount = settlement;
  }
  const lines = [
    { accountCode: debitAccount.code, accountName: debitAccount.name, debit: amount, credit: 0 },
    { accountCode: '1301', accountName: 'Persediaan Barang Dagang (FIFO)', debit: 0, credit: amount },
  ];
  assertBalancedJournal(lines);
  return lines;
}

export function computeStockSummaryAndAlerts(
  items: InventoryItem[],
  batches: InventoryBatch[],
): ItemStockSummary[] {
  const batchesByItem = new Map<string, InventoryBatch[]>();
  for (const b of batches) {
    const list = batchesByItem.get(b.itemId) ?? [];
    list.push(b);
    batchesByItem.set(b.itemId, list);
  }

  const summaries: ItemStockSummary[] = items.map((item) => {
    const itemBatches = batchesByItem.get(item.id) ?? [];
    const activeBatches = itemBatches.filter((b) => b.qtyRemaining > 0);
    const currentStock = round2(itemBatches.reduce((s, b) => s + b.qtyRemaining, 0));
    const fifoValue = roundRupiah(
      itemBatches.reduce((s, b) => s + b.qtyRemaining * b.unitCost, 0),
    );
    const avgUnitCost = currentStock > 0 ? round2(fifoValue / currentStock) : 0;
    const minStock = Number(item.reorderPoint ?? 0);
    const isItemActive = item.isActive !== false;

    let status: StockAlertStatus = 'SAFE';
    if (isItemActive && Number.isFinite(minStock) && minStock > 0) {
      if (currentStock <= 0) {
        status = 'OUT_OF_STOCK';
      } else if (currentStock <= minStock) {
        status = 'LOW_STOCK';
      }
    }
    const shortageQty = status === 'SAFE' ? 0 : round2(Math.max(0, minStock - currentStock));

    return {
      item,
      currentStock,
      fifoValue,
      avgUnitCost,
      activeBatchCount: activeBatches.length,
      status,
      shortageQty,
    };
  });

  const severityOrder: Record<StockAlertStatus, number> = {
    OUT_OF_STOCK: 0,
    LOW_STOCK: 1,
    SAFE: 2,
  };

  return summaries.sort((a, b) => {
    const sev = severityOrder[a.status] - severityOrder[b.status];
    if (sev !== 0) return sev;
    return a.item.sku.localeCompare(b.item.sku);
  });
}

export function countLowStockAlerts(summaries: ItemStockSummary[]): number {
  return summaries.filter(
    (s) =>
      s.item.isActive !== false &&
      Number(s.item.reorderPoint) > 0 &&
      s.currentStock <= Number(s.item.reorderPoint),
  ).length;
}

export function canDeleteInventoryItem(
  itemId: string,
  batches: InventoryBatch[],
  movements: StockMovementRecord[],
): { canDelete: boolean; reason?: string } {
  const hasBatches = batches.some((b) => b.itemId === itemId);
  const hasMovements = movements.some((m) => m.itemId === itemId);
  if (hasBatches || hasMovements) {
    return {
      canDelete: false,
      reason: 'SKU sudah memiliki riwayat mutasi atau layer FIFO. Ubah batas stok minimum ke 0 jika tidak ingin memicu peringatan.',
    };
  }
  return { canDelete: true };
}

export function computeDailyStockMutationReport(
  items: InventoryItem[],
  batches: InventoryBatch[],
  movements: StockMovementRecord[],
  filters: {
    startDate: string;
    endDate: string;
    itemId?: string | 'ALL';
    direction?: 'ALL' | StockMovementDirection;
  },
): DailyStockMutationReport {
  const itemIdFilter = filters.itemId && filters.itemId !== 'ALL' ? filters.itemId : 'ALL';
  const dirFilter = filters.direction && filters.direction !== 'ALL' ? filters.direction : 'ALL';

  const currentStockByItem = new Map<string, number>();
  for (const item of items) currentStockByItem.set(item.id, 0);
  for (const b of batches) {
    currentStockByItem.set(b.itemId, round2((currentStockByItem.get(b.itemId) ?? 0) + b.qtyRemaining));
  }

  const targetItems =
    itemIdFilter === 'ALL' ? items : items.filter((i) => i.id === itemIdFilter);
  const targetItemIds = new Set(targetItems.map((i) => i.id));
  const itemMap = new Map(items.map((i) => [i.id, i]));

  // Compute opening stock on startDate by rolling back all movements >= startDate from currentStock
  const netSinceStartByItem = new Map<string, number>();
  for (const m of movements) {
    if (!targetItemIds.has(m.itemId)) continue;
    if (m.movementDate >= filters.startDate) {
      const delta = m.direction === 'IN' ? m.qty : -m.qty;
      netSinceStartByItem.set(m.itemId, round2((netSinceStartByItem.get(m.itemId) ?? 0) + delta));
    }
  }

  const runningBalance = new Map<string, number>();
  for (const item of targetItems) {
    const cur = currentStockByItem.get(item.id) ?? 0;
    const netSinceStart = netSinceStartByItem.get(item.id) ?? 0;
    runningBalance.set(item.id, round2(Math.max(0, cur - netSinceStart)));
  }

  // Group all in-range movements by date + itemId in chronological order for accurate daily roll-forward
  const inRangeAll = movements
    .filter(
      (m) =>
        targetItemIds.has(m.itemId) &&
        m.movementDate >= filters.startDate &&
        m.movementDate <= filters.endDate,
    )
    .sort((a, b) => {
      const d = a.movementDate.localeCompare(b.movementDate);
      if (d !== 0) return d;
      return (a.createdAt ?? a.id).localeCompare(b.createdAt ?? b.id);
    });

  const bucketMap = new Map<
    string,
    { date: string; itemId: string; qtyIn: number; qtyOut: number; valueIn: number; valueOut: number; txCount: number }
  >();
  for (const m of inRangeAll) {
    const key = `${m.movementDate}__${m.itemId}`;
    const existing = bucketMap.get(key) ?? {
      date: m.movementDate,
      itemId: m.itemId,
      qtyIn: 0,
      qtyOut: 0,
      valueIn: 0,
      valueOut: 0,
      txCount: 0,
    };
    if (m.direction === 'IN') {
      existing.qtyIn = round2(existing.qtyIn + m.qty);
      existing.valueIn = round2(existing.valueIn + m.totalValue);
    } else {
      existing.qtyOut = round2(existing.qtyOut + m.qty);
      existing.valueOut = round2(existing.valueOut + m.totalValue);
    }
    existing.txCount += 1;
    bucketMap.set(key, existing);
  }

  const orderedBuckets = Array.from(bucketMap.values()).sort((a, b) => {
    const d = a.date.localeCompare(b.date);
    if (d !== 0) return d;
    const skuA = itemMap.get(a.itemId)?.sku ?? '';
    const skuB = itemMap.get(b.itemId)?.sku ?? '';
    return skuA.localeCompare(skuB);
  });

  const dailyRowsAll: DailyStockMutationRow[] = orderedBuckets.map((b) => {
    const item = itemMap.get(b.itemId)!;
    const openingStock = runningBalance.get(b.itemId) ?? 0;
    const closingStock = round2(openingStock + b.qtyIn - b.qtyOut);
    runningBalance.set(b.itemId, closingStock);
    return {
      date: b.date,
      itemId: b.itemId,
      sku: item.sku,
      itemName: item.name,
      unit: item.unit,
      openingStock,
      qtyIn: b.qtyIn,
      qtyOut: b.qtyOut,
      closingStock,
      valueIn: roundRupiah(b.valueIn),
      valueOut: roundRupiah(b.valueOut),
      txCount: b.txCount,
    };
  });

  const rows = dailyRowsAll
    .filter((r) => {
      if (dirFilter === 'IN') return r.qtyIn > 0;
      if (dirFilter === 'OUT') return r.qtyOut > 0;
      return true;
    })
    .reverse(); // Newest date first in table

  const filteredMovements = inRangeAll
    .filter((m) => (dirFilter === 'ALL' ? true : m.direction === dirFilter))
    .reverse();

  const totalQtyIn = round2(filteredMovements.filter((m) => m.direction === 'IN').reduce((s, m) => s + m.qty, 0));
  const totalQtyOut = round2(filteredMovements.filter((m) => m.direction === 'OUT').reduce((s, m) => s + m.qty, 0));
  const totalValueIn = roundRupiah(
    filteredMovements.filter((m) => m.direction === 'IN').reduce((s, m) => s + m.totalValue, 0),
  );
  const totalValueOut = roundRupiah(
    filteredMovements.filter((m) => m.direction === 'OUT').reduce((s, m) => s + m.totalValue, 0),
  );

  return {
    startDate: filters.startDate,
    endDate: filters.endDate,
    itemId: itemIdFilter,
    direction: dirFilter,
    totalQtyIn,
    totalQtyOut,
    totalValueIn,
    totalValueOut,
    totalTransactions: filteredMovements.length,
    rows,
    movements: filteredMovements,
  };
}

export function buildStockMutationCsv(report: DailyStockMutationReport, companyName: string): string {
  const lines: string[] = [];
  lines.push(['VentureLedger ERP by VentureAM Group — Laporan Mutasi Stok Harian'].map(escapeCsvCell).join(','));
  lines.push(['Nama Entitas', companyName, 'Periode', `${report.startDate} s.d. ${report.endDate}`].map(escapeCsvCell).join(','));
  lines.push('');
  lines.push(['RINGKASAN MUTASI HARIAN'].map(escapeCsvCell).join(','));
  lines.push(
    ['Tanggal', 'SKU', 'Nama Barang', 'Satuan', 'Stok Awal', 'Masuk (+)', 'Keluar (-)', 'Stok Akhir', 'Nilai Masuk (Rp)', 'Nilai Keluar (Rp)', 'Jumlah Transaksi']
      .map(escapeCsvCell)
      .join(','),
  );
  for (const r of report.rows) {
    lines.push(
      [r.date, r.sku, r.itemName, r.unit, r.openingStock, r.qtyIn, r.qtyOut, r.closingStock, r.valueIn, r.valueOut, r.txCount]
        .map(escapeCsvCell)
        .join(','),
    );
  }
  lines.push('');
  lines.push(['RINCIAN TRANSAKSI MUTASI STOK'].map(escapeCsvCell).join(','));
  lines.push(
    ['Tanggal', 'No. Referensi', 'SKU', 'Nama Barang', 'Arah', 'Keterangan / Jenis', 'Qty', 'Satuan', 'Harga Pokok / Unit (Rp)', 'Total Nilai (Rp)', 'Saldo Akhir', 'Catatan']
      .map(escapeCsvCell)
      .join(','),
  );
  for (const m of report.movements) {
    lines.push(
      [
        m.movementDate,
        m.referenceNo,
        m.sku,
        m.itemName,
        m.direction === 'IN' ? 'MASUK' : 'KELUAR',
        STOCK_REASON_LABELS[m.reason] ?? m.reason,
        m.qty,
        m.unit,
        m.unitCost,
        m.totalValue,
        m.balanceAfter,
        m.notes,
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }
  return '\uFEFF' + lines.join('\r\n');
}

export interface DemoWorkspaceState {
  company: CompanyProfile;
  accounts: ChartOfAccount[];
  owners: CompanyOwner[];
  items: InventoryItem[];
  batches: InventoryBatch[];
  journals: JournalEntry[];
  closingHistory: ClosingHistoryRecord[];
  stockMovements: StockMovementRecord[];
  fixedAssets: FixedAssetRecord[];
}

export function createDemoWorkspace(): DemoWorkspaceState {
  const companyId = 'demo-ventuream-nusantara';
  const company: CompanyProfile = {
    id: companyId,
    name: 'PT Kopi Nusantara Mandiri',
    entityType: 'PT_UMUM',
    accountingStandard: 'SAK_EP',
    inventoryMethod: 'FIFO',
    taxRegime: 'PPH_BADAN_UMUM',
    npwp: '09.452.810.3-014.000',
    address: 'Jl. Kemang Raya No. 42, Jakarta Selatan',
    fiscalYearStartMonth: 1,
  };

  const accounts: ChartOfAccount[] = buildCoaTemplate(company.entityType).map((tpl, idx) => ({
    id: `demo-acc-${idx + 1}`,
    companyId,
    ...tpl,
  }));

  const owners: CompanyOwner[] = [
    {
      id: 'demo-owner-1',
      companyId,
      ownerName: 'Rendra Pratama',
      ownerTaxType: 'WP_OP',
      role: 'Direktur Utama',
      profitSharePercentage: 60,
      capitalContribution: 480_000_000,
    },
    {
      id: 'demo-owner-2',
      companyId,
      ownerName: 'Nadia Kartika',
      ownerTaxType: 'WP_OP',
      role: 'Komisaris / Investor',
      profitSharePercentage: 40,
      capitalContribution: 320_000_000,
    },
  ];

  const items: InventoryItem[] = [
    {
      id: 'demo-item-1',
      companyId,
      sku: 'SKU-001',
      name: 'Kopi Arabika Gayo 1Kg',
      unit: 'Kg',
      defaultSellingPrice: 140_000,
      reorderPoint: 150,
    },
    {
      id: 'demo-item-2',
      companyId,
      sku: 'SKU-002',
      name: 'Kopi Robusta Temanggung 1Kg',
      unit: 'Kg',
      defaultSellingPrice: 95_000,
      reorderPoint: 200,
    },
    {
      id: 'demo-item-3',
      companyId,
      sku: 'SKU-003',
      name: 'Kemasan Valve Premium (Box 500pcs)',
      unit: 'Box',
      defaultSellingPrice: 620_000,
      reorderPoint: 60,
    },
  ];

  const batches: InventoryBatch[] = [
    {
      id: 'demo-batch-1',
      companyId,
      itemId: 'demo-item-1',
      batchCode: 'BCH-GYO-2601',
      receivedDate: '2026-01-12',
      qtyReceived: 1_200,
      qtyRemaining: 740,
      unitCost: 88_000,
      referenceNo: 'PO-2026-001',
    },
    {
      id: 'demo-batch-2',
      companyId,
      itemId: 'demo-item-1',
      batchCode: 'BCH-GYO-2604',
      receivedDate: '2026-04-08',
      qtyReceived: 900,
      qtyRemaining: 900,
      unitCost: 92_000,
      referenceNo: 'PO-2026-014',
    },
    {
      id: 'demo-batch-3',
      companyId,
      itemId: 'demo-item-2',
      batchCode: 'BCH-RBT-2602',
      receivedDate: '2026-02-05',
      qtyReceived: 1_500,
      qtyRemaining: 820,
      unitCost: 58_000,
      referenceNo: 'PO-2026-005',
    },
    {
      id: 'demo-batch-4',
      companyId,
      itemId: 'demo-item-3',
      batchCode: 'BCH-KMS-2603',
      receivedDate: '2026-03-19',
      qtyReceived: 120,
      qtyRemaining: 50,
      unitCost: 400_000,
      referenceNo: 'PO-2026-009',
    },
  ];

  const journals: JournalEntry[] = [
    {
      id: 'demo-jrn-1',
      companyId,
      entryDate: '2026-01-02',
      referenceType: 'OPENING',
      referenceNo: 'OPN-2026-001',
      description: 'Setoran modal awal & aset operasional — Rendra Pratama',
      capitalOwnerId: 'demo-owner-1',
      capitalOwnerName: 'Rendra Pratama',
      lines: [
        { id: 'dl-1', accountCode: '1102', accountName: 'Bank Operasional', debit: 400_000_000, credit: 0 },
        { id: 'dl-3', accountCode: '1501', accountName: 'Aset Tetap', debit: 80_000_000, credit: 0 },
        { id: 'dl-4', accountCode: '3101', accountName: 'Modal Disetor Pemegang Saham', debit: 0, credit: 480_000_000 },
      ],
    },
    {
      id: 'demo-jrn-1b',
      companyId,
      entryDate: '2026-01-02',
      referenceType: 'OPENING',
      referenceNo: 'OPN-2026-002',
      description: 'Setoran modal awal kas & bank — Nadia Kartika',
      capitalOwnerId: 'demo-owner-2',
      capitalOwnerName: 'Nadia Kartika',
      lines: [
        { id: 'dl-1b', accountCode: '1102', accountName: 'Bank Operasional', debit: 280_000_000, credit: 0 },
        { id: 'dl-2', accountCode: '1101', accountName: 'Kas Operasional', debit: 40_000_000, credit: 0 },
        { id: 'dl-4b', accountCode: '3101', accountName: 'Modal Disetor Pemegang Saham', debit: 0, credit: 320_000_000 },
      ],
    },
    {
      id: 'demo-jrn-2',
      companyId,
      entryDate: '2026-01-12',
      referenceType: 'PURCHASE',
      referenceNo: 'PO-2026-001',
      description: 'Pembelian batch awal Kopi Arabika Gayo, Robusta & Kemasan',
      counterpartyName: 'PT Roastery Gayo Sejahtera',
      dueDate: '2026-02-11',
      lines: [
        { id: 'dl-5', accountCode: '1301', accountName: 'Persediaan Barang Dagang (FIFO)', debit: 435_480_000, credit: 0 },
        { id: 'dl-6', accountCode: '1102', accountName: 'Bank Operasional', debit: 0, credit: 365_480_000 },
        { id: 'dl-7', accountCode: '2101', accountName: 'Utang Usaha', debit: 0, credit: 70_000_000 },
      ],
    },
    {
      id: 'demo-jrn-3',
      companyId,
      entryDate: '2026-02-20',
      referenceType: 'SALE',
      referenceNo: 'INV-2026-018',
      description: 'Penjualan grosir Kopi Arabika Gayo & Robusta ke jaringan kedai Jakarta',
      counterpartyName: 'Jaringan Kedai Kopi Jakarta',
      lines: [
        { id: 'dl-8', accountCode: '1102', accountName: 'Bank Operasional', debit: 460_000_000, credit: 0 },
        { id: 'dl-9', accountCode: '4101', accountName: 'Penjualan Barang Dagang', debit: 0, credit: 460_000_000 },
        { id: 'dl-10', accountCode: '5101', accountName: 'Beban Pokok Penjualan (HPP FIFO)', debit: 256_000_000, credit: 0 },
        { id: 'dl-11', accountCode: '1301', accountName: 'Persediaan Barang Dagang (FIFO)', debit: 0, credit: 256_000_000 },
      ],
    },
    {
      id: 'demo-jrn-4',
      companyId,
      entryDate: '2026-03-14',
      referenceType: 'PURCHASE',
      referenceNo: 'PO-2026-014',
      description: 'Restok layer ke-2 Kopi Arabika Gayo 900 Kg @ Rp 92.000',
      counterpartyName: 'Koperasi Tani Arabika Aceh',
      dueDate: '2026-04-13',
      lines: [
        { id: 'dl-12', accountCode: '1301', accountName: 'Persediaan Barang Dagang (FIFO)', debit: 250_000_000, credit: 0 },
        { id: 'dl-13', accountCode: '1102', accountName: 'Bank Operasional', debit: 0, credit: 200_000_000 },
        { id: 'dl-14', accountCode: '2101', accountName: 'Utang Usaha', debit: 0, credit: 50_000_000 },
      ],
    },
    {
      id: 'demo-jrn-5',
      companyId,
      entryDate: '2026-06-25',
      referenceType: 'SALE',
      referenceNo: 'INV-2026-074',
      description: 'Penjualan B2B Horeca Q2 & Kemasan Valve Premium',
      counterpartyName: 'Hotel & Cafe Nusantara Group',
      dueDate: '2026-07-25',
      lines: [
        { id: 'dl-15', accountCode: '1102', accountName: 'Bank Operasional', debit: 340_000_000, credit: 0 },
        { id: 'dl-16', accountCode: '1201', accountName: 'Piutang Usaha', debit: 50_000_000, credit: 0 },
        { id: 'dl-17', accountCode: '4101', accountName: 'Penjualan Barang Dagang', debit: 0, credit: 390_000_000 },
        { id: 'dl-18', accountCode: '5101', accountName: 'Beban Pokok Penjualan (HPP FIFO)', debit: 214_000_000, credit: 0 },
        { id: 'dl-19', accountCode: '1301', accountName: 'Persediaan Barang Dagang (FIFO)', debit: 0, credit: 214_000_000 },
      ],
    },
    {
      id: 'demo-jrn-6',
      companyId,
      entryDate: '2026-08-30',
      referenceType: 'EXPENSE',
      referenceNo: 'EXP-2026-041',
      description: 'Beban gaji tim, sewa roastery, listrik, internet & promosi digital',
      lines: [
        { id: 'dl-20', accountCode: '6101', accountName: 'Beban Gaji & Tunjangan', debit: 96_000_000, credit: 0 },
        { id: 'dl-21', accountCode: '6102', accountName: 'Beban Sewa Kantor & Gudang', debit: 36_000_000, credit: 0 },
        { id: 'dl-22', accountCode: '6103', accountName: 'Beban Listrik, Internet & Pemasaran', debit: 15_000_000, credit: 0 },
        { id: 'dl-23', accountCode: '1102', accountName: 'Bank Operasional', debit: 0, credit: 147_000_000 },
      ],
    },
    {
      id: 'demo-jrn-7',
      companyId,
      entryDate: '2026-09-10',
      referenceType: 'OTHER_INCOME',
      referenceNo: 'INC-2026-003',
      description: 'Penerimaan dividen saham dalam negeri dari penyertaan PT Mitra Distribusi',
      lines: [
        { id: 'dl-24', accountCode: '1102', accountName: 'Bank Operasional', debit: 10_000_000, credit: 0 },
        { id: 'dl-25', accountCode: '4202', accountName: 'Pendapatan Dividen Saham DN', debit: 0, credit: 10_000_000 },
      ],
    },
    {
      id: 'demo-jrn-8',
      companyId,
      entryDate: '2026-10-05',
      referenceType: 'EXPENSE',
      referenceNo: 'EXP-2026-052',
      description: 'Denda keterlambatan pelaporan SPT Masa (koreksi fiskal positif)',
      lines: [
        { id: 'dl-26', accountCode: '6108', accountName: 'Beban Sanksi & Denda Pajak', debit: 3_000_000, credit: 0 },
        { id: 'dl-27', accountCode: '1101', accountName: 'Kas Operasional', debit: 0, credit: 3_000_000 },
      ],
    },
  ];

  // Inventory batch value check:
  // 740*88,000 + 900*92,000 + 820*58,000 + 50*400,000 = 215,480,000
  // Journal 1301: 435,480,000 + 250,000,000 - 256,000,000 - 214,000,000 = 215,480,000 (exact match)
  // Opening capital 800,000,000 = 480,000,000 (Rendra, 60%) + 320,000,000 (Nadia, 40%)

  const stockMovements: StockMovementRecord[] = [
    {
      id: 'demo-mov-7',
      companyId,
      itemId: 'demo-item-3',
      sku: 'SKU-003',
      itemName: 'Kemasan Valve Premium (Box 500pcs)',
      unit: 'Box',
      movementDate: '2026-06-25',
      direction: 'OUT',
      reason: 'SALE',
      referenceNo: 'INV-2026-074',
      qty: 70,
      unitCost: 400_000,
      totalValue: 28_000_000,
      balanceAfter: 50,
      notes: 'Penjualan B2B Horeca Q2',
      journalEntryId: 'demo-jrn-5',
      createdAt: '2026-06-25T10:30:00.000Z',
    },
    {
      id: 'demo-mov-6',
      companyId,
      itemId: 'demo-item-2',
      sku: 'SKU-002',
      itemName: 'Kopi Robusta Temanggung 1Kg',
      unit: 'Kg',
      movementDate: '2026-06-25',
      direction: 'OUT',
      reason: 'SALE',
      referenceNo: 'INV-2026-074',
      qty: 380,
      unitCost: 58_000,
      totalValue: 22_040_000,
      balanceAfter: 820,
      notes: 'Penjualan B2B Horeca Q2',
      journalEntryId: 'demo-jrn-5',
      createdAt: '2026-06-25T10:15:00.000Z',
    },
    {
      id: 'demo-mov-5',
      companyId,
      itemId: 'demo-item-1',
      sku: 'SKU-001',
      itemName: 'Kopi Arabika Gayo 1Kg',
      unit: 'Kg',
      movementDate: '2026-04-08',
      direction: 'IN',
      reason: 'PURCHASE',
      referenceNo: 'PO-2026-014',
      qty: 900,
      unitCost: 92_000,
      totalValue: 82_800_000,
      balanceAfter: 1_640,
      notes: 'Restok layer ke-2 Arabika Gayo',
      journalEntryId: 'demo-jrn-4',
      createdAt: '2026-04-08T09:00:00.000Z',
    },
    {
      id: 'demo-mov-4',
      companyId,
      itemId: 'demo-item-3',
      sku: 'SKU-003',
      itemName: 'Kemasan Valve Premium (Box 500pcs)',
      unit: 'Box',
      movementDate: '2026-03-19',
      direction: 'IN',
      reason: 'PURCHASE',
      referenceNo: 'PO-2026-009',
      qty: 120,
      unitCost: 400_000,
      totalValue: 48_000_000,
      balanceAfter: 120,
      notes: 'Pembelian kemasan valve dari pemasok',
      journalEntryId: 'demo-jrn-2',
      createdAt: '2026-03-19T08:45:00.000Z',
    },
    {
      id: 'demo-mov-3',
      companyId,
      itemId: 'demo-item-2',
      sku: 'SKU-002',
      itemName: 'Kopi Robusta Temanggung 1Kg',
      unit: 'Kg',
      movementDate: '2026-02-20',
      direction: 'OUT',
      reason: 'SALE',
      referenceNo: 'INV-2026-018',
      qty: 300,
      unitCost: 58_000,
      totalValue: 17_400_000,
      balanceAfter: 1_200,
      notes: 'Penjualan grosir jaringan kedai Jakarta',
      journalEntryId: 'demo-jrn-3',
      createdAt: '2026-02-20T14:20:00.000Z',
    },
    {
      id: 'demo-mov-2',
      companyId,
      itemId: 'demo-item-1',
      sku: 'SKU-001',
      itemName: 'Kopi Arabika Gayo 1Kg',
      unit: 'Kg',
      movementDate: '2026-02-20',
      direction: 'OUT',
      reason: 'SALE',
      referenceNo: 'INV-2026-018',
      qty: 460,
      unitCost: 88_000,
      totalValue: 40_480_000,
      balanceAfter: 740,
      notes: 'Penjualan grosir jaringan kedai Jakarta',
      journalEntryId: 'demo-jrn-3',
      createdAt: '2026-02-20T14:00:00.000Z',
    },
    {
      id: 'demo-mov-1b',
      companyId,
      itemId: 'demo-item-2',
      sku: 'SKU-002',
      itemName: 'Kopi Robusta Temanggung 1Kg',
      unit: 'Kg',
      movementDate: '2026-02-05',
      direction: 'IN',
      reason: 'PURCHASE',
      referenceNo: 'PO-2026-005',
      qty: 1_500,
      unitCost: 58_000,
      totalValue: 87_000_000,
      balanceAfter: 1_500,
      notes: 'Pembelian batch awal Kopi Robusta Temanggung',
      journalEntryId: 'demo-jrn-2',
      createdAt: '2026-02-05T09:10:00.000Z',
    },
    {
      id: 'demo-mov-1a',
      companyId,
      itemId: 'demo-item-1',
      sku: 'SKU-001',
      itemName: 'Kopi Arabika Gayo 1Kg',
      unit: 'Kg',
      movementDate: '2026-01-12',
      direction: 'IN',
      reason: 'PURCHASE',
      referenceNo: 'PO-2026-001',
      qty: 1_200,
      unitCost: 88_000,
      totalValue: 105_600_000,
      balanceAfter: 1_200,
      notes: 'Pembelian batch awal Kopi Arabika Gayo',
      journalEntryId: 'demo-jrn-2',
      createdAt: '2026-01-12T08:30:00.000Z',
    },
  ];

  const fixedAssets: FixedAssetRecord[] = [
    {
      id: 'demo-asset-1',
      companyId,
      assetName: 'Mesin Roasting Kopi Probat 25Kg',
      category: 'MESIN',
      acquisitionDate: '2026-01-02',
      acquisitionCost: 80_000_000,
      residualValue: 8_000_000,
      usefulLifeMonths: 60,
      depreciationMethod: 'STRAIGHT_LINE',
      purchaseSource: 'OPENING',
      notes: 'Aset mesin roastery utama setoran awal entitas (umur ekonomis 5 tahun)',
      accumulatedDepreciation: 0,
      lastDepreciatedPeriod: null,
      depreciatedPeriods: [],
      acquisitionJournalId: 'demo-jrn-1',
      acquisitionReferenceNo: 'OPN-2026-001',
      createdAt: '2026-01-02T08:00:00.000Z',
    },
  ];

  return {
    company,
    accounts,
    owners,
    items,
    batches,
    journals: [...journals].reverse(),
    closingHistory: [],
    stockMovements,
    fixedAssets,
  };
}

export function mergePaginatedById<T extends { id: string }>(
  existing: T[],
  incoming: T[],
): T[] {
  if (incoming.length === 0) return existing;
  const seen = new Set(existing.map((item) => item.id));
  const merged = [...existing];
  for (const item of incoming) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}

export interface OwnerDraftInput {
  id?: string;
  ownerName: string;
  ownerTaxType: CompanyOwner['ownerTaxType'];
  npwpOrNik?: string;
  role: string;
  profitSharePercentage: number;
  capitalContribution: number;
}

export interface OwnerSyncPlan {
  creates: CompanyOwner[];
  updates: CompanyOwner[];
  deleteIds: string[];
  resultingOwners: CompanyOwner[];
}

export function computeOwnerSyncPlan(
  companyId: string,
  existingOwners: CompanyOwner[],
  incomingOwners: OwnerDraftInput[],
  generateId: () => string,
): OwnerSyncPlan {
  const existingById = new Map(existingOwners.map((o) => [o.id, o]));
  const matchedExistingIds = new Set<string>();
  const allowOrdinalFallback = incomingOwners.every((d) => !d.id);
  const creates: CompanyOwner[] = [];
  const updates: CompanyOwner[] = [];
  const resultingOwners: CompanyOwner[] = [];

  for (let i = 0; i < incomingOwners.length; i += 1) {
    const draft = incomingOwners[i];
    let targetExisting: CompanyOwner | undefined;
    if (draft.id && existingById.has(draft.id) && !matchedExistingIds.has(draft.id)) {
      targetExisting = existingById.get(draft.id);
    } else if (
      allowOrdinalFallback &&
      existingOwners[i] &&
      !matchedExistingIds.has(existingOwners[i].id)
    ) {
      // Preserve ID by ordinal slot only when caller omits id on all drafts
      targetExisting = existingOwners[i];
    }

    const normalized: CompanyOwner = {
      id: targetExisting ? targetExisting.id : generateId(),
      companyId,
      ownerName: String(draft.ownerName ?? '').trim().slice(0, 120),
      ownerTaxType: draft.ownerTaxType,
      npwpOrNik: String(draft.npwpOrNik ?? '').trim().slice(0, 40),
      role: String(draft.role || 'Pemilik').trim().slice(0, 80),
      profitSharePercentage: round2(draft.profitSharePercentage),
      capitalContribution: round2(Math.max(0, draft.capitalContribution)),
    };

    if (targetExisting) {
      matchedExistingIds.add(targetExisting.id);
      const changed =
        targetExisting.ownerName !== normalized.ownerName ||
        targetExisting.ownerTaxType !== normalized.ownerTaxType ||
        (targetExisting.npwpOrNik ?? '') !== (normalized.npwpOrNik ?? '') ||
        targetExisting.role !== normalized.role ||
        round2(targetExisting.profitSharePercentage) !== normalized.profitSharePercentage ||
        round2(targetExisting.capitalContribution) !== normalized.capitalContribution;
      if (changed) {
        updates.push(normalized);
      }
    } else {
      creates.push(normalized);
    }

    resultingOwners.push(normalized);
  }

  const deleteIds = existingOwners
    .filter((o) => !matchedExistingIds.has(o.id))
    .map((o) => o.id);

  return {
    creates,
    updates,
    deleteIds,
    resultingOwners,
  };
}

export function partitionBatchOps<T>(ops: T[], maxPerBatch = 15): T[][] {
  if (ops.length === 0) return [];
  const step = Math.max(1, Math.floor(maxPerBatch));
  const chunks: T[][] = [];
  for (let i = 0; i < ops.length; i += step) {
    chunks.push(ops.slice(i, i + step));
  }
  return chunks;
}

export type MidtransPreCommercialChannel = 'QRIS' | 'BCA_VA' | 'MANDIRI_VA' | 'GOPAY' | 'CREDIT_CARD';

export interface PreCommercialMidtransStepMeta {
  stepNumber: 1 | 2 | 3 | 4;
  title: string;
  actor: string;
  screenName: string;
  summary: string;
  expectedOutcome: string;
}

export const MIDTRANS_PRE_COMMERCIAL_STEPS: PreCommercialMidtransStepMeta[] = [
  {
    stepNumber: 1,
    title: 'Tahap 1 — Pemesanan Paket Pro & Review Tagihan',
    actor: 'Pengguna / Pimpinan Entitas UMKM',
    screenName: 'Modal Aktivasi Paket Pro (Profil & Entitas UMKM)',
    summary:
      'Pengguna meninjau status langganan entitas aktif, memilih aktivasi/perpanjangan Paket Pro Rp150.000 / 30 hari (sekali bayar tanpa auto-debit), serta menyetujui Syarat & Ketentuan dan Kebijakan Pengembalian Dana.',
    expectedOutcome:
      'Sistem menerbitkan Order ID unik (mis. PRECOM-/PRO-...) dan membuka antarmuka checkout Midtrans Snap.',
  },
  {
    stepNumber: 2,
    title: 'Tahap 2 — Pemilihan Metode Pembayaran di Midtrans Snap',
    actor: 'Pengguna melalui Midtrans Snap UI',
    screenName: 'Jendela Pembayaran Midtrans Snap (Pilih Kanal)',
    summary:
      'Pengguna memilih metode pembayaran yang tersedia pada Midtrans Snap: QRIS, Virtual Account BCA, Virtual Account Mandiri, GoPay, atau Kartu Kredit/Debit.',
    expectedOutcome:
      'Midtrans mengembalikan rincian kode pembayaran (QRIS dinamis atau nomor Virtual Account) beserta batas waktu transaksi.',
  },
  {
    stepNumber: 3,
    title: 'Tahap 3 — Instruksi & Penyelesaian Pembayaran',
    actor: 'Pengguna melalui Mobile Banking / e-Wallet',
    screenName: 'Halaman Kode Bayar / QRIS / Nomor Virtual Account',
    summary:
      'Pengguna memindai QRIS atau mentransfer nominal tepat Rp150.000 ke nomor Virtual Account tujuan sebelum kedaluwarsa, lalu menekan verifikasi atau menunggu callback.',
    expectedOutcome:
      'Gateway mencatat pembayaran masuk dan memperbarui status transaksi menjadi Settlement / Paid.',
  },
  {
    stepNumber: 4,
    title: 'Tahap 4 — Konfirmasi Lunas (Settlement) & Aktivasi Paket Pro',
    actor: 'Sistem VentureLedger ERP',
    screenName: 'Tanda Terima Lunas & Status Aktif +30 Hari',
    summary:
      'Setelah menerima status settlement tervalidasi (atau konfirmasi uji Pra-Komersial), sistem memperpanjang masa aktif entitas +30 hari dan membuka seluruh fitur pembukuan, SAK, Coretax XML, dan V-Equity.',
    expectedOutcome:
      'Status entitas berubah menjadi Paket Pro Aktif dengan nomor referensi Order ID tersimpan.',
  },
];

export interface PreCommercialMidtransOrder {
  orderId: string;
  companyId: string;
  companyName: string;
  customerEmail: string;
  customerName: string;
  itemName: string;
  grossAmount: number;
  createdAtIso: string;
  vaNumberByChannel: Record<MidtransPreCommercialChannel, string>;
}

export function buildMidtransOrderId(params: {
  companyId: string;
  isProduction?: boolean;
  now?: Date;
}): string {
  const now = params.now ?? new Date();
  const stamp = now.getTime().toString().slice(-8);
  const rand = Math.floor(1000 + Math.random() * 9000);
  const slug = params.companyId.replace(/[^a-zA-Z0-9]/g, '').slice(-6).toUpperCase() || 'UMKM';
  const prefix = params.isProduction ? 'VLD-PRO' : 'VLD-SBX';
  return `${prefix}-${slug}-${stamp}-${rand}`;
}

export function buildPreCommercialMidtransOrder(params: {
  companyId: string;
  companyName: string;
  customerEmail: string;
  customerName: string;
  grossAmount?: number;
  now?: Date;
}): PreCommercialMidtransOrder {
  const now = params.now ?? new Date();
  const stamp = now.getTime().toString().slice(-8);
  const rand = Math.floor(1000 + Math.random() * 9000);
  const slug = params.companyId.replace(/[^a-zA-Z0-9]/g, '').slice(-6).toUpperCase() || 'UMKM';
  const orderId = `PRECOM-${slug}-${stamp}-${rand}`;
  return {
    orderId,
    companyId: params.companyId,
    companyName: params.companyName.trim() || 'Entitas Usaha VentureLedger',
    customerEmail: params.customerEmail.trim() || 'merchant@ventuream.id',
    customerName: params.customerName.trim() || 'Pengguna VentureLedger ERP',
    itemName: 'VentureLedger ERP Paket Pro (30 Hari)',
    grossAmount: Math.max(1_000, Math.round(params.grossAmount ?? 150_000)),
    createdAtIso: now.toISOString(),
    vaNumberByChannel: {
      QRIS: `QRIS-MT-${stamp}${rand}`,
      BCA_VA: `39010851${stamp.slice(-6)}`,
      MANDIRI_VA: `70012000${stamp.slice(-8)}`,
      GOPAY: `GOPAY-${stamp}${rand}`,
      CREDIT_CARD: `4811-11XX-XXXX-1114`,
    },
  };
}

export interface PaginatedSlice<T> {
  pageItems: T[];
  safePage: number;
  totalPages: number;
  totalItems: number;
  startIndex: number;
  endIndex: number;
}

export function paginateItems<T>(
  items: readonly T[],
  requestedPage: number,
  pageSize: number,
): PaginatedSlice<T> {
  const safeSize = Math.max(1, Math.floor(Number.isFinite(pageSize) ? pageSize : 10));
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const rawPage = Math.floor(Number.isFinite(requestedPage) ? requestedPage : 1);
  const safePage = Math.min(totalPages, Math.max(1, rawPage));

  if (totalItems === 0) {
    return {
      pageItems: [],
      safePage: 1,
      totalPages: 1,
      totalItems: 0,
      startIndex: 0,
      endIndex: 0,
    };
  }

  const offset = (safePage - 1) * safeSize;
  const pageItems = items.slice(offset, offset + safeSize);
  return {
    pageItems,
    safePage,
    totalPages,
    totalItems,
    startIndex: offset + 1,
    endIndex: offset + pageItems.length,
  };
}

export function getVisiblePageNumbers(
  currentPage: number,
  totalPages: number,
): Array<number | 'ellipsis'> {
  if (totalPages <= 5) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages: Array<number | 'ellipsis'> = [1];
  const left = Math.max(2, currentPage - 1);
  const right = Math.min(totalPages - 1, currentPage + 1);

  if (left > 2) pages.push('ellipsis');
  for (let p = left; p <= right; p += 1) {
    pages.push(p);
  }
  if (right < totalPages - 1) pages.push('ellipsis');
  pages.push(totalPages);
  return pages;
}

export interface SalesInvoiceAuditRow {
  journal: JournalEntry;
  paymentMethod: PaymentMethod;
  revenue: number;
  cogs: number;
  grossProfit: number;
}

export interface SalesInvoiceAuditSummary {
  invoices: SalesInvoiceAuditRow[];
  totalCount: number;
  totalRevenue: number;
  totalCogs: number;
  totalGrossProfit: number;
}

export function detectSalePaymentMethod(journal: JournalEntry): PaymentMethod {
  if (journal.lines.some((l) => l.accountCode === '1201' && l.debit > 0)) {
    return 'CREDIT';
  }
  if (journal.lines.some((l) => l.accountCode === '1101' && l.debit > 0)) {
    return 'CASH';
  }
  return 'BANK';
}

export function filterAndSummarizeSalesInvoices(
  journals: readonly JournalEntry[],
  filters: {
    searchQuery?: string;
    paymentMethod?: 'ALL' | PaymentMethod;
    startDate?: string;
    endDate?: string;
  } = {},
): SalesInvoiceAuditSummary {
  const q = (filters.searchQuery ?? '').trim().toLowerCase();
  const paymentFilter = filters.paymentMethod ?? 'ALL';
  const startDate = filters.startDate && /^\d{4}-\d{2}-\d{2}$/.test(filters.startDate)
    ? filters.startDate
    : '';
  const endDate = filters.endDate && /^\d{4}-\d{2}-\d{2}$/.test(filters.endDate)
    ? filters.endDate
    : '';

  const rows: SalesInvoiceAuditRow[] = [];
  let totalRevenue = 0;
  let totalCogs = 0;

  for (const j of journals) {
    if (j.referenceType !== 'SALE') continue;
    if (startDate && j.entryDate < startDate) continue;
    if (endDate && j.entryDate > endDate) continue;

    const paymentMethod = detectSalePaymentMethod(j);
    if (paymentFilter !== 'ALL' && paymentMethod !== paymentFilter) continue;

    const revenue = round2(
      j.lines.filter((l) => l.accountCode === '4101').reduce((s, l) => s + l.credit, 0),
    );
    const cogs = round2(
      j.lines.filter((l) => l.accountCode === '5101').reduce((s, l) => s + l.debit, 0),
    );
    const grossProfit = round2(revenue - cogs);

    if (q) {
      const paymentLabel =
        paymentMethod === 'CREDIT'
          ? 'piutang kredit tempo'
          : paymentMethod === 'CASH'
          ? 'kas tunai'
          : 'transfer bank';
      const matches =
        j.referenceNo.toLowerCase().includes(q) ||
        j.description.toLowerCase().includes(q) ||
        (j.counterpartyName ?? '').toLowerCase().includes(q) ||
        j.entryDate.includes(q) ||
        paymentLabel.includes(q) ||
        String(Math.round(revenue)).includes(q);
      if (!matches) continue;
    }

    rows.push({
      journal: j,
      paymentMethod,
      revenue,
      cogs,
      grossProfit,
    });
    totalRevenue = round2(totalRevenue + revenue);
    totalCogs = round2(totalCogs + cogs);
  }

  rows.sort((a, b) => {
    const dCmp = b.journal.entryDate.localeCompare(a.journal.entryDate);
    return dCmp !== 0
      ? dCmp
      : (b.journal.createdAt ?? '').localeCompare(a.journal.createdAt ?? '');
  });

  return {
    invoices: rows,
    totalCount: rows.length,
    totalRevenue,
    totalCogs,
    totalGrossProfit: round2(totalRevenue - totalCogs),
  };
}

export function buildCapitalContributionJournalLines(params: {
  cashAmount: number;
  bankAmount: number;
  capitalAccountName?: string;
}): Array<{ accountCode: string; accountName: string; debit: number; credit: number }> {
  const cashAmount = round2(Math.max(0, Number(params.cashAmount) || 0));
  const bankAmount = round2(Math.max(0, Number(params.bankAmount) || 0));
  const totalCapital = round2(cashAmount + bankAmount);
  if (totalCapital <= 0) {
    throw new Error('Nominal setoran modal kas atau bank wajib lebih besar dari 0.');
  }

  const lines: Array<{ accountCode: string; accountName: string; debit: number; credit: number }> = [];
  if (cashAmount > 0) {
    lines.push({
      accountCode: '1101',
      accountName: 'Kas Operasional',
      debit: cashAmount,
      credit: 0,
    });
  }
  if (bankAmount > 0) {
    lines.push({
      accountCode: '1102',
      accountName: 'Bank Operasional',
      debit: bankAmount,
      credit: 0,
    });
  }
  lines.push({
    accountCode: '3101',
    accountName: params.capitalAccountName?.trim() || 'Modal Disetor Pemegang Saham',
    debit: 0,
    credit: totalCapital,
  });

  assertBalancedJournal(lines);
  return lines;
}

export const UNMAPPED_CAPITAL_OWNER_LABEL = 'Umum / Belum Dipetakan';

export interface CapitalContributionEntrySummary {
  journalId: string;
  entryDate: string;
  referenceType: JournalEntry['referenceType'];
  referenceNo: string;
  description: string;
  cashAmount: number;
  bankAmount: number;
  totalAmount: number;
  ownerId: string | null;
  ownerName: string;
  isMapped: boolean;
}

export interface CapitalContributionSummary {
  byOwnerId: Record<string, number>;
  totalMapped: number;
  totalUnmapped: number;
  totalAll: number;
  entries: CapitalContributionEntrySummary[];
}

export function resolveEquityRatioMode(mode?: EquityRatioMode | null): EquityRatioMode {
  return mode === 'CUSTOM_PERCENT' ? 'CUSTOM_PERCENT' : 'AUTO_FROM_CAPITAL';
}

export function summarizeCapitalContributionsByOwner(
  journals: JournalEntry[],
  owners: Array<{ id?: string; ownerName: string }>,
): CapitalContributionSummary {
  const ownerById = new Map<string, string>();
  const byOwnerId: Record<string, number> = {};
  for (const owner of owners) {
    if (owner.id) {
      ownerById.set(owner.id, owner.ownerName);
      byOwnerId[owner.id] = 0;
    }
  }

  let totalMapped = 0;
  let totalUnmapped = 0;
  const entries: CapitalContributionEntrySummary[] = [];

  for (const entry of journals) {
    let credit3101 = 0;
    let debit3101 = 0;
    let cashAmount = 0;
    let bankAmount = 0;

    for (const line of entry.lines) {
      if (line.accountCode === '3101') {
        credit3101 += Number(line.credit) || 0;
        debit3101 += Number(line.debit) || 0;
      } else if (line.accountCode === '1101') {
        cashAmount += Number(line.debit) || 0;
      } else if (line.accountCode === '1102') {
        bankAmount += Number(line.debit) || 0;
      }
    }

    const netCapital = round2(credit3101 - debit3101);
    if (netCapital <= 0) continue;

    const rawOwnerId = (entry.capitalOwnerId ?? '').trim();
    const matchedOwnerName = rawOwnerId ? ownerById.get(rawOwnerId) : undefined;
    const isMapped = Boolean(rawOwnerId && matchedOwnerName !== undefined);

    if (isMapped) {
      byOwnerId[rawOwnerId] = round2((byOwnerId[rawOwnerId] ?? 0) + netCapital);
      totalMapped = round2(totalMapped + netCapital);
    } else {
      totalUnmapped = round2(totalUnmapped + netCapital);
    }

    entries.push({
      journalId: entry.id,
      entryDate: entry.entryDate,
      referenceType: entry.referenceType,
      referenceNo: entry.referenceNo,
      description: entry.description,
      cashAmount: round2(cashAmount),
      bankAmount: round2(bankAmount),
      totalAmount: netCapital,
      ownerId: isMapped ? rawOwnerId : rawOwnerId || null,
      ownerName: isMapped
        ? matchedOwnerName || entry.capitalOwnerName?.trim() || UNMAPPED_CAPITAL_OWNER_LABEL
        : entry.capitalOwnerName?.trim() || UNMAPPED_CAPITAL_OWNER_LABEL,
      isMapped,
    });
  }

  entries.sort((a, b) => {
    const byDate = b.entryDate.localeCompare(a.entryDate);
    if (byDate !== 0) return byDate;
    return b.referenceNo.localeCompare(a.referenceNo);
  });

  return {
    byOwnerId,
    totalMapped,
    totalUnmapped,
    totalAll: round2(totalMapped + totalUnmapped),
    entries,
  };
}

export function computeAutoOwnershipPercentages(
  amounts: number[],
): { percentages: number[]; totalCapital: number } {
  const safeAmounts = amounts.map((val) => {
    const num = Number(val);
    return Number.isFinite(num) && num > 0 ? round2(num) : 0;
  });
  const totalCapital = round2(safeAmounts.reduce((sum, n) => sum + n, 0));

  if (totalCapital <= 0 || safeAmounts.length === 0) {
    return {
      percentages: safeAmounts.map(() => 0),
      totalCapital: 0,
    };
  }

  const percentages = safeAmounts.map((amt) => round2((amt / totalCapital) * 100));
  const lastNonZeroIdx = (() => {
    for (let i = safeAmounts.length - 1; i >= 0; i -= 1) {
      if (safeAmounts[i] > 0) return i;
    }
    return -1;
  })();

  if (lastNonZeroIdx >= 0) {
    const roundedSum = round2(percentages.reduce((sum, p) => sum + p, 0));
    const diff = round2(100 - roundedSum);
    if (Math.abs(diff) > 0 && Math.abs(diff) <= 0.1) {
      percentages[lastNonZeroIdx] = round2(Math.max(0, percentages[lastNonZeroIdx] + diff));
    }
  }

  return { percentages, totalCapital };
}

export function computeEffectiveOwners(
  owners: CompanyOwner[],
  equityRatioMode: EquityRatioMode | undefined,
  capitalByOwnerId: Record<string, number>,
): CompanyOwner[] {
  const mode = resolveEquityRatioMode(equityRatioMode);
  const mappedAmounts = owners.map((o) => round2(Math.max(0, Number(capitalByOwnerId[o.id]) || 0)));

  if (mode === 'CUSTOM_PERCENT') {
    return owners.map((o, idx) => ({
      ...o,
      capitalContribution: mappedAmounts[idx],
      profitSharePercentage: round2(Number(o.profitSharePercentage) || 0),
    }));
  }

  const { percentages } = computeAutoOwnershipPercentages(mappedAmounts);
  return owners.map((o, idx) => ({
    ...o,
    capitalContribution: mappedAmounts[idx],
    profitSharePercentage: percentages[idx] ?? 0,
  }));
}

export function resolveDefaultFiscalYear(
  journals: readonly Pick<JournalEntry, 'entryDate'>[],
  currentYear: number = new Date().getFullYear(),
): number {
  let maxYear = 0;
  for (const j of journals) {
    if (typeof j.entryDate === 'string' && /^\d{4}-/.test(j.entryDate)) {
      const y = Number(j.entryDate.slice(0, 4));
      if (Number.isInteger(y) && y >= 2000 && y <= 2100 && y > maxYear) {
        maxYear = y;
      }
    }
  }
  return maxYear > 0 ? maxYear : currentYear;
}

export function getAvailableFiscalYears(
  journals: readonly Pick<JournalEntry, 'entryDate'>[],
  closings: readonly Pick<ClosingHistoryRecord, 'fiscalYear'>[] = [],
  currentYear: number = new Date().getFullYear(),
): number[] {
  const years = new Set<number>([currentYear - 1, currentYear, currentYear + 1]);
  for (const j of journals) {
    if (typeof j.entryDate === 'string' && /^\d{4}-/.test(j.entryDate)) {
      const y = Number(j.entryDate.slice(0, 4));
      if (Number.isInteger(y) && y >= 2000 && y <= 2100) {
        years.add(y);
      }
    }
  }
  for (const c of closings) {
    const y = Number(c.fiscalYear);
    if (Number.isInteger(y) && y >= 2000 && y <= 2100) {
      years.add(y);
    }
  }
  return Array.from(years).sort((a, b) => a - b);
}

export function buildPayablesSettlementJournalLines(params: {
  amount: number;
  paymentMethod: 'CASH' | 'BANK';
  payableAccountName?: string;
  cashBankAccountName?: string;
}): Array<{ accountCode: string; accountName: string; debit: number; credit: number }> {
  const amount = round2(Number(params.amount) || 0);
  if (amount <= 0) {
    throw new Error('Nominal pembayaran utang harus lebih besar dari 0.');
  }
  const cashCode = params.paymentMethod === 'CASH' ? '1101' : '1102';
  const defaultCashName = params.paymentMethod === 'CASH' ? 'Kas Operasional' : 'Bank Operasional';
  const lines = [
    {
      accountCode: '2101',
      accountName: params.payableAccountName?.trim() || 'Utang Usaha',
      debit: amount,
      credit: 0,
    },
    {
      accountCode: cashCode,
      accountName: params.cashBankAccountName?.trim() || defaultCashName,
      debit: 0,
      credit: amount,
    },
  ];
  assertBalancedJournal(lines);
  return lines;
}

export function buildReceivablesSettlementJournalLines(params: {
  amount: number;
  paymentMethod: 'CASH' | 'BANK';
  receivableAccountName?: string;
  cashBankAccountName?: string;
}): Array<{ accountCode: string; accountName: string; debit: number; credit: number }> {
  const amount = round2(Number(params.amount) || 0);
  if (amount <= 0) {
    throw new Error('Nominal pelunasan piutang harus lebih besar dari 0.');
  }
  const cashCode = params.paymentMethod === 'CASH' ? '1101' : '1102';
  const defaultCashName = params.paymentMethod === 'CASH' ? 'Kas Operasional' : 'Bank Operasional';
  const lines = [
    {
      accountCode: cashCode,
      accountName: params.cashBankAccountName?.trim() || defaultCashName,
      debit: amount,
      credit: 0,
    },
    {
      accountCode: '1201',
      accountName: params.receivableAccountName?.trim() || 'Piutang Usaha',
      debit: 0,
      credit: amount,
    },
  ];
  assertBalancedJournal(lines);
  return lines;
}

function parseIsoDateUtcMs(dateStr: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function buildSubLedgerReport(
  journals: readonly JournalEntry[],
  type: SubLedgerType,
  referenceDate?: string,
): SubLedgerReport {
  const accountCode: '2101' | '1201' = type === 'PAYABLE' ? '2101' : '1201';
  const refDate =
    referenceDate && /^\d{4}-\d{2}-\d{2}$/.test(referenceDate)
      ? referenceDate
      : new Date().toISOString().slice(0, 10);
  const refUtcMs = parseIsoDateUtcMs(refDate);

  const chronological = [...journals].sort((a, b) => {
    const byDate = a.entryDate.localeCompare(b.entryDate);
    if (byDate !== 0) return byDate;
    const aIsSettlement =
      a.referenceType === 'AP_PAYMENT' ||
      a.referenceType === 'AR_PAYMENT' ||
      a.referenceType === 'PURCHASE_RETURN' ||
      a.referenceType === 'SALES_RETURN'
        ? 1
        : 0;
    const bIsSettlement =
      b.referenceType === 'AP_PAYMENT' ||
      b.referenceType === 'AR_PAYMENT' ||
      b.referenceType === 'PURCHASE_RETURN' ||
      b.referenceType === 'SALES_RETURN'
        ? 1
        : 0;
    if (aIsSettlement !== bIsSettlement) return aIsSettlement - bIsSettlement;
    const byCreated = (a.createdAt ?? '').localeCompare(b.createdAt ?? '');
    if (byCreated !== 0) return byCreated;
    return a.id.localeCompare(b.id);
  });

  const items: SubLedgerItem[] = [];
  const itemById = new Map<string, SubLedgerItem>();
  let glBalance = 0;

  const applyPaymentToItem = (
    target: SubLedgerItem,
    entry: JournalEntry,
    payAmount: number,
    isAutoMatched: boolean,
  ) => {
    const cashLine = entry.lines.find((l) => CASH_EQUIVALENT_SET.has(l.accountCode));
    const paymentRecord: SubLedgerPaymentRecord = {
      journalId: entry.id,
      entryDate: entry.entryDate,
      referenceNo: entry.referenceNo,
      description: entry.description,
      amount: round2(payAmount),
      paymentAccountCode: cashLine?.accountCode ?? '',
      paymentAccountName: cashLine?.accountName ?? 'Penyesuaian Jurnal',
      isAutoMatched,
    };
    target.payments.push(paymentRecord);
    target.paidAmount = round2(target.paidAmount + payAmount);
    target.remainingAmount = round2(Math.max(0, target.originalAmount - target.paidAmount));
  };

  for (const entry of chronological) {
    let debit = 0;
    let credit = 0;
    for (const line of entry.lines) {
      if (line.accountCode === accountCode) {
        debit += Number(line.debit) || 0;
        credit += Number(line.credit) || 0;
      }
    }
    const delta = round2(type === 'PAYABLE' ? credit - debit : debit - credit);
    if (Math.abs(delta) < 0.005) continue;

    glBalance = round2(glBalance + delta);

    if (delta > 0) {
      const defaultCounterparty =
        type === 'PAYABLE' ? 'Pemasok / Kreditur Umum' : 'Pelanggan Umum';
      const item: SubLedgerItem = {
        journalId: entry.id,
        type,
        accountCode,
        entryDate: entry.entryDate,
        dueDate: entry.dueDate?.trim() || '',
        referenceNo: entry.referenceNo,
        referenceType: entry.referenceType,
        counterpartyName: entry.counterpartyName?.trim() || defaultCounterparty,
        counterpartyPhone: entry.counterpartyPhone?.trim() || undefined,
        description: entry.description,
        originalAmount: delta,
        paidAmount: 0,
        remainingAmount: delta,
        status: 'UNPAID',
        daysUntilDue: null,
        isOverdue: false,
        isDueWithin7Days: false,
        payments: [],
      };
      items.push(item);
      itemById.set(item.journalId, item);
    } else {
      let remainingToApply = round2(-delta);
      const targetId = (entry.settlementTargetId ?? '').trim();
      if (targetId && itemById.has(targetId)) {
        const target = itemById.get(targetId)!;
        if (target.remainingAmount > 0.005) {
          const applied = round2(Math.min(remainingToApply, target.remainingAmount));
          if (applied > 0) {
            applyPaymentToItem(target, entry, applied, false);
            remainingToApply = round2(remainingToApply - applied);
          }
        }
      }

      if (remainingToApply > 0.005) {
        for (const candidate of items) {
          if (remainingToApply <= 0.005) break;
          if (candidate.remainingAmount <= 0.005) continue;
          const applied = round2(Math.min(remainingToApply, candidate.remainingAmount));
          if (applied > 0) {
            applyPaymentToItem(candidate, entry, applied, true);
            remainingToApply = round2(remainingToApply - applied);
          }
        }
      }
    }
  }

  let totalOriginal = 0;
  let totalPaid = 0;
  let totalRemaining = 0;
  let openCount = 0;
  let overdueCount = 0;
  let dueSoonCount = 0;

  for (const item of items) {
    item.paidAmount = round2(item.paidAmount);
    item.remainingAmount = round2(Math.max(0, item.originalAmount - item.paidAmount));
    if (item.remainingAmount <= 0.005) {
      item.remainingAmount = 0;
      item.status = 'PAID';
    } else if (item.paidAmount > 0.005) {
      item.status = 'PARTIAL';
    } else {
      item.status = 'UNPAID';
    }

    if (item.remainingAmount > 0) {
      openCount += 1;
      const dueUtcMs = item.dueDate ? parseIsoDateUtcMs(item.dueDate) : null;
      if (dueUtcMs !== null && refUtcMs !== null) {
        const diffDays = Math.round((dueUtcMs - refUtcMs) / 86_400_000);
        item.daysUntilDue = diffDays;
        item.isOverdue = diffDays < 0;
        item.isDueWithin7Days = diffDays >= 0 && diffDays <= 7;
        if (item.isOverdue) overdueCount += 1;
        else if (item.isDueWithin7Days) dueSoonCount += 1;
      }
    }

    item.payments.sort((a, b) => {
      const byDate = b.entryDate.localeCompare(a.entryDate);
      return byDate !== 0 ? byDate : b.referenceNo.localeCompare(a.referenceNo);
    });

    totalOriginal = round2(totalOriginal + item.originalAmount);
    totalPaid = round2(totalPaid + item.paidAmount);
    totalRemaining = round2(totalRemaining + item.remainingAmount);
  }

  items.sort((a, b) => {
    const aOpen = a.status !== 'PAID' ? 0 : 1;
    const bOpen = b.status !== 'PAID' ? 0 : 1;
    if (aOpen !== bOpen) return aOpen - bOpen;
    if (aOpen === 0) {
      const aUrgent = a.isOverdue ? 0 : a.isDueWithin7Days ? 1 : 2;
      const bUrgent = b.isOverdue ? 0 : b.isDueWithin7Days ? 1 : 2;
      if (aUrgent !== bUrgent) return aUrgent - bUrgent;
    }
    const byDate = b.entryDate.localeCompare(a.entryDate);
    return byDate !== 0 ? byDate : b.referenceNo.localeCompare(a.referenceNo);
  });

  const difference = round2(totalRemaining - glBalance);
  return {
    type,
    accountCode,
    referenceDate: refDate,
    items,
    totalOriginal,
    totalPaid,
    totalRemaining,
    glBalance,
    isReconciled: Math.abs(difference) < 0.01,
    difference,
    openCount,
    overdueCount,
    dueSoonCount,
    dueAlertCount: overdueCount + dueSoonCount,
  };
}

export const STOCK_OPNAME_REASON_LABELS: Record<StockOpnameReason, string> = {
  DAMAGED: 'Barang Rusak',
  LOST_VARIANCE: 'Hilang / Selisih Kurang',
  EXPIRED: 'Kadaluarsa',
  SURPLUS_CORRECTION: 'Koreksi Lebih',
};

export function getLastBatchUnitCost(
  batches: InventoryBatch[],
  itemId: string,
): number {
  const itemBatches = batches
    .filter((b) => b.itemId === itemId && b.unitCost > 0)
    .sort((a, b) => {
      const byDate = b.receivedDate.localeCompare(a.receivedDate);
      if (byDate !== 0) return byDate;
      return b.batchCode.localeCompare(a.batchCode);
    });
  return itemBatches[0]?.unitCost ?? 0;
}

export function buildStockOpnameJournalLines(
  direction: StockMovementDirection,
  totalValue: number,
): Omit<JournalLine, 'id'>[] {
  const amount = round2(totalValue);
  if (amount <= 0) {
    throw new Error('Nilai penyesuaian stok opname harus lebih besar dari 0.');
  }
  const lines =
    direction === 'OUT'
      ? [
          {
            accountCode: '6107',
            accountName: 'Beban Selisih & Kerusakan Persediaan',
            debit: amount,
            credit: 0,
          },
          {
            accountCode: '1301',
            accountName: 'Persediaan Barang Dagang (FIFO)',
            debit: 0,
            credit: amount,
          },
        ]
      : [
          {
            accountCode: '1301',
            accountName: 'Persediaan Barang Dagang (FIFO)',
            debit: amount,
            credit: 0,
          },
          {
            accountCode: '4203',
            accountName: 'Pendapatan / Koreksi Selisih Stok',
            debit: 0,
            credit: amount,
          },
        ];
  assertBalancedJournal(lines);
  return lines;
}

export function computeStockOpnamePlan(params: {
  item: InventoryItem;
  batches: InventoryBatch[];
  physicalQty: number;
  opnameReason: StockOpnameReason;
  estimatedUnitCost?: number;
}): StockOpnamePlan {
  const { item, batches, opnameReason } = params;
  const itemBatches = batches.filter((b) => b.itemId === item.id);
  const systemQty = round2(itemBatches.reduce((s, b) => s + b.qtyRemaining, 0));
  const physicalQty = Number.isFinite(params.physicalQty) ? round2(params.physicalQty) : NaN;

  if (!Number.isFinite(physicalQty) || physicalQty < 0) {
    return {
      item,
      systemQty,
      physicalQty: 0,
      varianceQty: 0,
      direction: null,
      movementReason: null,
      unitCost: 0,
      totalValue: 0,
      balanceAfter: systemQty,
      allocations: [],
      updatedBatches: [],
      journalLines: [],
      noChange: false,
      error: 'Stok fisik aktual harus berupa angka >= 0.',
    };
  }

  const varianceQty = round2(physicalQty - systemQty);

  if (Math.abs(varianceQty) < 0.0001) {
    return {
      item,
      systemQty,
      physicalQty,
      varianceQty: 0,
      direction: null,
      movementReason: null,
      unitCost: 0,
      totalValue: 0,
      balanceAfter: systemQty,
      allocations: [],
      updatedBatches: [],
      journalLines: [],
      noChange: true,
      error: null,
    };
  }

  if (varianceQty < 0) {
    const shortageQty = round2(-varianceQty);
    try {
      const fifo = computeFifoConsumption(itemBatches, shortageQty);
      const totalValue = round2(fifo.totalCogs);
      const unitCost = shortageQty > 0 ? round2(totalValue / shortageQty) : 0;
      const movementReason: StockMovementReason =
        opnameReason === 'DAMAGED' || opnameReason === 'EXPIRED' ? 'DAMAGED' : 'ADJUSTMENT_OUT';
      const journalLines = totalValue > 0 ? buildStockOpnameJournalLines('OUT', totalValue) : [];
      return {
        item,
        systemQty,
        physicalQty,
        varianceQty,
        direction: 'OUT',
        movementReason,
        unitCost,
        totalValue,
        balanceAfter: round2(Math.max(0, systemQty - shortageQty)),
        allocations: fifo.allocations,
        updatedBatches: fifo.updatedBatches,
        journalLines,
        noChange: false,
        error: null,
      };
    } catch (err) {
      return {
        item,
        systemQty,
        physicalQty,
        varianceQty,
        direction: 'OUT',
        movementReason: 'ADJUSTMENT_OUT',
        unitCost: 0,
        totalValue: 0,
        balanceAfter: systemQty,
        allocations: [],
        updatedBatches: [],
        journalLines: [],
        noChange: false,
        error: err instanceof Error ? err.message : 'Gagal menghitung pengurangan layer FIFO.',
      };
    }
  }

  // Surplus (physical > system)
  const surplusQty = round2(varianceQty);
  const lastCost = getLastBatchUnitCost(batches, item.id);
  const candidateCost =
    params.estimatedUnitCost !== undefined &&
    Number.isFinite(params.estimatedUnitCost) &&
    params.estimatedUnitCost > 0
      ? round2(params.estimatedUnitCost)
      : round2(lastCost);

  if (candidateCost <= 0) {
    return {
      item,
      systemQty,
      physicalQty,
      varianceQty,
      direction: 'IN',
      movementReason: 'ADJUSTMENT_IN',
      unitCost: 0,
      totalValue: 0,
      balanceAfter: systemQty,
      allocations: [],
      updatedBatches: [],
      journalLines: [],
      noChange: false,
      error: 'Masukkan harga satuan estimasi (HPP > 0) untuk menambah layer FIFO selisih lebih.',
    };
  }

  const totalValue = round2(surplusQty * candidateCost);
  const journalLines = buildStockOpnameJournalLines('IN', totalValue);
  return {
    item,
    systemQty,
    physicalQty,
    varianceQty,
    direction: 'IN',
    movementReason: 'ADJUSTMENT_IN',
    unitCost: candidateCost,
    totalValue,
    balanceAfter: round2(systemQty + surplusQty),
    allocations: [],
    updatedBatches: [],
    journalLines,
    noChange: false,
    error: null,
  };
}

export function buildSalesReturnJournalLines(
  totalReturnRevenue: number,
  totalReturnCogs: number,
  paymentMethod: PaymentMethod,
): Omit<JournalLine, 'id'>[] {
  const rev = round2(totalReturnRevenue);
  const cogs = round2(totalReturnCogs);
  if (rev <= 0) {
    throw new Error('Nilai retur penjualan harus lebih besar dari 0.');
  }
  const settlement = getSettlementAccount(paymentMethod, 'SALE');
  const lines: Omit<JournalLine, 'id'>[] = [
    {
      accountCode: '4102',
      accountName: 'Retur & Potongan Penjualan',
      debit: rev,
      credit: 0,
    },
    {
      accountCode: settlement.code,
      accountName: settlement.name,
      debit: 0,
      credit: rev,
    },
  ];
  if (cogs > 0) {
    lines.push(
      {
        accountCode: '1301',
        accountName: 'Persediaan Barang Dagang (FIFO)',
        debit: cogs,
        credit: 0,
      },
      {
        accountCode: '5101',
        accountName: 'Beban Pokok Penjualan (HPP FIFO)',
        debit: 0,
        credit: cogs,
      },
    );
  }
  assertBalancedJournal(lines);
  return lines;
}

export function buildPurchaseReturnJournalLines(
  totalReturnCost: number,
  paymentMethod: PaymentMethod,
): Omit<JournalLine, 'id'>[] {
  const amount = round2(totalReturnCost);
  if (amount <= 0) {
    throw new Error('Nilai retur pembelian harus lebih besar dari 0.');
  }
  const settlement = getSettlementAccount(paymentMethod, 'PURCHASE');
  const lines: Omit<JournalLine, 'id'>[] = [
    {
      accountCode: settlement.code,
      accountName: settlement.name,
      debit: amount,
      credit: 0,
    },
    {
      accountCode: '1301',
      accountName: 'Persediaan Barang Dagang (FIFO)',
      debit: 0,
      credit: amount,
    },
  ];
  assertBalancedJournal(lines);
  return lines;
}

export function buildSaleReturnableLines(
  saleJournal: JournalEntry,
  items: InventoryItem[],
  stockMovements: StockMovementRecord[],
  batches: InventoryBatch[],
): SaleReturnableLine[] {
  const itemBySku = new Map(items.map((i) => [i.sku.toUpperCase(), i]));
  const itemById = new Map(items.map((i) => [i.id, i]));

  const saleMovs = stockMovements.filter(
    (m) =>
      m.direction === 'OUT' &&
      m.reason === 'SALE' &&
      (m.journalEntryId === saleJournal.id || m.referenceNo === saleJournal.referenceNo),
  );

  const returnMovs = stockMovements.filter(
    (m) =>
      m.direction === 'IN' &&
      m.reason === 'RETURN_IN' &&
      (m.sourceJournalId === saleJournal.id ||
        (!m.sourceJournalId &&
          m.notes.toUpperCase().includes(saleJournal.referenceNo.toUpperCase()))),
  );

  const returnedBySku = new Map<string, number>();
  for (const rm of returnMovs) {
    const key = rm.sku.toUpperCase();
    returnedBySku.set(key, round2((returnedBySku.get(key) ?? 0) + rm.qty));
  }

  const totalRevFromJournal = round2(
    saleJournal.lines
      .filter((l) => l.accountCode === '4101')
      .reduce((s, l) => s + l.credit, 0),
  );
  const totalCogsFromJournal = round2(
    saleJournal.lines
      .filter((l) => l.accountCode === '5101')
      .reduce((s, l) => s + l.debit, 0),
  );

  const results: SaleReturnableLine[] = [];

  if (saleJournal.lineItems && saleJournal.lineItems.length > 0) {
    const totalSaleUnits = saleJournal.lineItems.reduce((s, l) => s + l.qty, 0);
    for (const li of saleJournal.lineItems) {
      const skuKey = li.sku.toUpperCase();
      const matchedItem = itemBySku.get(skuKey);
      const matchedMov = saleMovs.find((m) => m.sku.toUpperCase() === skuKey);
      const resolvedItemId = matchedItem?.id ?? matchedMov?.itemId ?? '';
      const returnedQty = round2(returnedBySku.get(skuKey) ?? 0);
      const remainingQty = round2(Math.max(0, li.qty - returnedQty));
      const fallbackCogsPerUnit =
        matchedMov && matchedMov.qty > 0
          ? round2(matchedMov.totalValue / matchedMov.qty)
          : totalSaleUnits > 0 && totalCogsFromJournal > 0
          ? round2(totalCogsFromJournal / totalSaleUnits)
          : getLastBatchUnitCost(batches, resolvedItemId);
      results.push({
        itemId: resolvedItemId,
        sku: li.sku,
        itemName: li.itemName,
        unit: li.unit,
        soldQty: round2(li.qty),
        returnedQty,
        remainingQty,
        unitPrice: round2(li.unitPrice),
        unitCogs: round2(fallbackCogsPerUnit),
      });
    }
    return results;
  }

  if (saleMovs.length > 0) {
    const totalQty = saleMovs.reduce((s, m) => s + m.qty, 0);
    for (const m of saleMovs) {
      const skuKey = m.sku.toUpperCase();
      const matchedItem = itemById.get(m.itemId) ?? itemBySku.get(skuKey);
      const returnedQty = round2(returnedBySku.get(skuKey) ?? 0);
      const remainingQty = round2(Math.max(0, m.qty - returnedQty));
      const unitPrice =
        saleMovs.length === 1 && m.qty > 0 && totalRevFromJournal > 0
          ? round2(totalRevFromJournal / m.qty)
          : totalQty > 0 && totalRevFromJournal > 0
          ? round2(totalRevFromJournal / totalQty)
          : matchedItem?.defaultSellingPrice ?? m.unitCost;
      const unitCogs = m.qty > 0 ? round2(m.totalValue / m.qty) : m.unitCost;
      results.push({
        itemId: m.itemId,
        sku: m.sku,
        itemName: m.itemName,
        unit: m.unit,
        soldQty: round2(m.qty),
        returnedQty,
        remainingQty,
        unitPrice,
        unitCogs,
      });
    }
    return results;
  }

  return results;
}

export function computeBatchReturnedQty(
  batchId: string,
  stockMovements: StockMovementRecord[],
): number {
  return round2(
    stockMovements
      .filter(
        (m) => m.direction === 'OUT' && m.reason === 'RETURN_OUT' && m.sourceBatchId === batchId,
      )
      .reduce((s, m) => s + m.qty, 0),
  );
}


