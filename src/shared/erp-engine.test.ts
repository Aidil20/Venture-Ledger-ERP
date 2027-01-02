import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertBalancedJournal,
  buildPayablesSettlementJournalLines,
  buildReceivablesSettlementJournalLines,
  buildSaleJournalLines,
  buildSubLedgerReport,
  computeDailyStockMutationReport,
  computeFifoConsumption,
  computeFinancialRatios,
  computeOwnerSyncPlan,
  computeVEquityDistribution,
  createDemoWorkspace,
  generateBalanceSheet,
  generateCashFlowStatement,
  generateIncomeStatement,
  getAvailableFiscalYears,
  mergePaginatedById,
  partitionBatchOps,
  resolveDefaultFiscalYear,
  runVTaxFiscalReconciliation,
} from './erp-engine.ts';
import type { CompanyOwner, InventoryBatch, InventoryItem, JournalEntry } from './erp-types.ts';

test('assertBalancedJournal accepts balanced lines and rejects unbalanced lines', () => {
  const ok = assertBalancedJournal([
    { debit: 150000, credit: 0 },
    { debit: 0, credit: 150000 },
  ]);
  assert.equal(ok.isBalanced, true);
  assert.equal(ok.totalDebit, 150000);

  assert.throws(
    () =>
      assertBalancedJournal([
        { debit: 100000, credit: 0 },
        { debit: 0, credit: 95000 },
      ]),
    /tidak seimbang/,
  );

  assert.throws(
    () => assertBalancedJournal([{ debit: 100000, credit: 100000 }, { debit: 0, credit: 0 }]),
    /salah satu sisi/,
  );
});

test('computeFifoConsumption consumes oldest batch layer first and computes exact HPP', () => {
  const batches: InventoryBatch[] = [
    {
      id: 'b2',
      companyId: 'c1',
      itemId: 'i1',
      batchCode: 'B-02',
      receivedDate: '2026-03-01',
      qtyReceived: 50,
      qtyRemaining: 50,
      unitCost: 10000,
      referenceNo: 'PO-2',
    },
    {
      id: 'b1',
      companyId: 'c1',
      itemId: 'i1',
      batchCode: 'B-01',
      receivedDate: '2026-01-01',
      qtyReceived: 30,
      qtyRemaining: 30,
      unitCost: 8000,
      referenceNo: 'PO-1',
    },
  ];

  const result = computeFifoConsumption(batches, 50);
  assert.equal(result.totalQtyUsed, 50);
  // 30 * 8000 + 20 * 10000 = 240,000 + 200,000 = 440,000
  assert.equal(result.totalCogs, 440000);
  assert.equal(result.allocations.length, 2);
  assert.equal(result.allocations[0].batchId, 'b1');
  assert.equal(result.updatedBatches[0].qtyRemaining, 0);
  assert.equal(result.updatedBatches[1].qtyRemaining, 30);

  assert.throws(() => computeFifoConsumption(batches, 100), /tidak mencukupi/);
});

test('buildSaleJournalLines produces 4 balanced lines', () => {
  const lines = buildSaleJournalLines(7_000_000, 4_500_000, 'BANK');
  assert.equal(lines.length, 4);
  assert.equal(lines[0].accountCode, '1102');
  assert.equal(lines[0].debit, 7_000_000);
  assert.equal(lines[1].accountCode, '4101');
  assert.equal(lines[1].credit, 7_000_000);
  assert.equal(lines[2].accountCode, '5101');
  assert.equal(lines[2].debit, 4_500_000);
  assert.equal(lines[3].accountCode, '1301');
  assert.equal(lines[3].credit, 4_500_000);
});

test('V-Tax Auto-Fiscal computes exact Pasal 31E 11%, proportional > 4.8M, and UMKM Final 0.5%', () => {
  const accounts = [
    { code: '4101', name: 'Penjualan', category: 'REVENUE' as const, commercialAmount: 850_000_000, fiscalRuleCode: 'REVENUE_NON_FINAL' },
    { code: '4202', name: 'Dividen Saham DN', category: 'REVENUE' as const, commercialAmount: 10_000_000, fiscalRuleCode: 'INCOME_NON_OBJECT_DIVIDEND' },
    { code: '5101', name: 'HPP FIFO', category: 'COGS' as const, commercialAmount: 470_000_000, fiscalRuleCode: 'DEDUCTIBLE_COGS' },
    { code: '6101', name: 'Beban Gaji', category: 'EXPENSE' as const, commercialAmount: 147_000_000, fiscalRuleCode: 'DEDUCTIBLE_OPEX' },
    { code: '6105', name: 'Denda Pajak', category: 'EXPENSE' as const, commercialAmount: 3_000_000, fiscalRuleCode: 'NON_DEDUCTIBLE_PENALTY' },
  ];

  const badan = runVTaxFiscalReconciliation({
    fiscalYear: 2026,
    accounts,
    taxRegime: 'PPH_BADAN_UMUM',
    foreignTaxCreditPph24: 1_000_000,
    installmentPph25Paid: 2_000_000,
  });

  // Commercial profit = 850 + 10 - 470 - 147 - 3 = 240,000,000
  assert.equal(badan.commercialNetProfit, 240_000_000);
  // Negative correction (dividen DN) = 10,000,000
  assert.equal(badan.totalNegativeCorrection, 10_000_000);
  // Positive correction includes denda (3,000,000) + proportional non-deductible portion of 147M
  assert.ok(badan.totalPositiveCorrection >= 3_000_000);
  assert.equal(badan.pph29Underpayment, Math.max(0, badan.taxPayable - 3_000_000));
  assert.match(badan.appliedRule, /31E/);

  const finalUmkm = runVTaxFiscalReconciliation({
    fiscalYear: 2026,
    accounts: [
      { code: '4101', name: 'Penjualan', category: 'REVENUE', commercialAmount: 1_000_000_000, fiscalRuleCode: 'REVENUE_NON_FINAL' },
    ],
    taxRegime: 'UMKM_FINAL_05',
  });
  assert.equal(finalUmkm.taxPayable, 5_000_000);

  const bigCorp = runVTaxFiscalReconciliation({
    fiscalYear: 2026,
    accounts: [
      { code: '4101', name: 'Penjualan', category: 'REVENUE', commercialAmount: 9_600_000_000, fiscalRuleCode: 'REVENUE_NON_FINAL' },
      { code: '5101', name: 'HPP', category: 'COGS', commercialAmount: 8_600_000_000, fiscalRuleCode: 'DEDUCTIBLE_COGS' },
    ],
    taxRegime: 'PPH_BADAN_UMUM',
  });
  // Fiscal profit = 1B. Half at 11% (55M) + half at 22% (110M) = 165M
  assert.equal(bigCorp.taxPayable, 165_000_000);
});

test('computeVEquityDistribution applies PT_UMUM, Reinvestasi UU HPP, WP_BADAN, and CV rules', () => {
  const owners = [
    { id: 'o1', companyId: 'c1', ownerName: 'A', ownerTaxType: 'WP_OP' as const, role: 'Direktur', profitSharePercentage: 60, capitalContribution: 60 },
    { id: 'o2', companyId: 'c1', ownerName: 'B', ownerTaxType: 'WP_OP' as const, role: 'Komisaris', profitSharePercentage: 40, capitalContribution: 40 },
  ];

  const ptReinvest = computeVEquityDistribution({
    entityType: 'PT_UMUM',
    fiscalYear: 2026,
    netProfitAfterTax: 214_370_000,
    retainedEarningsPct: 20,
    reinvestDividendInId: true,
    owners,
  });
  assert.equal(ptReinvest.retainedEarningsAmount, 42_874_000);
  assert.equal(ptReinvest.distributableProfit, 171_496_000);
  assert.equal(ptReinvest.totalPphWithheld, 0);
  assert.equal(ptReinvest.allocations[0].grossDividend, 102_897_600);
  assert.equal(ptReinvest.allocations[1].grossDividend, 68_598_400);

  const ptTaxed = computeVEquityDistribution({
    entityType: 'PT_UMUM',
    fiscalYear: 2026,
    netProfitAfterTax: 100_000_000,
    retainedEarningsPct: 0,
    reinvestDividendInId: false,
    owners,
  });
  assert.equal(ptTaxed.totalPphWithheld, 10_000_000);
  assert.equal(ptTaxed.totalNetDistributed, 90_000_000);

  const cv = computeVEquityDistribution({
    entityType: 'CV',
    fiscalYear: 2026,
    netProfitAfterTax: 100_000_000,
    retainedEarningsPct: 0,
    reinvestDividendInId: false,
    owners,
  });
  assert.equal(cv.totalPphWithheld, 0);
  assert.match(cv.allocations[0].taxTreatmentNote, /Bukan Objek PPh/);
});

test('demo workspace produces balanced balance sheet and matching FIFO inventory valuation', () => {
  const demo = createDemoWorkspace();
  const bsEp = generateBalanceSheet(demo.accounts, demo.journals, 'SAK_EP', '2026-01-01', '2026-12-31');
  const bsEmkm = generateBalanceSheet(demo.accounts, demo.journals, 'SAK_EMKM', '2026-01-01', '2026-12-31');
  assert.equal(bsEp.isBalanced, true);
  assert.equal(bsEmkm.isBalanced, true);

  const plEp = generateIncomeStatement(demo.accounts, demo.journals, 'SAK_EP', '2026-01-01', '2026-12-31');
  assert.equal(plEp.totalRevenue, 860_000_000);
  assert.equal(plEp.netProfitBeforeTax, 240_000_000);

  const invLedger = bsEp.assets.find((a) => a.reportCode === '1301')?.amount ?? 0;
  const invFifoSum = demo.batches.reduce((s, b) => s + b.qtyRemaining * b.unitCost, 0);
  assert.equal(invLedger, invFifoSum);
});

test('computeStockSummaryAndAlerts flags OUT_OF_STOCK, LOW_STOCK, and SAFE in priority order', async () => {
  const { computeStockSummaryAndAlerts } = await import('./erp-engine.ts');
  const items = [
    { id: 'i-safe', companyId: 'c1', sku: 'SKU-A', name: 'Aman', unit: 'Pcs', defaultSellingPrice: 10000, reorderPoint: 10 },
    { id: 'i-low', companyId: 'c1', sku: 'SKU-B', name: 'Menipis', unit: 'Box', defaultSellingPrice: 50000, reorderPoint: 60 },
    { id: 'i-out', companyId: 'c1', sku: 'SKU-C', name: 'Habis', unit: 'Kg', defaultSellingPrice: 20000, reorderPoint: 15 },
  ];
  const batches: InventoryBatch[] = [
    { id: 'b1', companyId: 'c1', itemId: 'i-safe', batchCode: 'B1', receivedDate: '2026-01-01', qtyReceived: 25, qtyRemaining: 25, unitCost: 5000, referenceNo: 'PO-1' },
    { id: 'b2', companyId: 'c1', itemId: 'i-low', batchCode: 'B2', receivedDate: '2026-01-02', qtyReceived: 50, qtyRemaining: 50, unitCost: 30000, referenceNo: 'PO-2' },
  ];
  const summaries = computeStockSummaryAndAlerts(items, batches);
  assert.equal(summaries[0].item.sku, 'SKU-C');
  assert.equal(summaries[0].status, 'OUT_OF_STOCK');
  assert.equal(summaries[0].shortageQty, 15);
  assert.equal(summaries[1].item.sku, 'SKU-B');
  assert.equal(summaries[1].status, 'LOW_STOCK');
  assert.equal(summaries[1].shortageQty, 10);
  assert.equal(summaries[2].item.sku, 'SKU-A');
  assert.equal(summaries[2].status, 'SAFE');
  assert.equal(summaries[2].shortageQty, 0);
});

test('computeDailyStockMutationReport reconciles opening, in, out, and closing stock with demo seed', async () => {
  const { computeDailyStockMutationReport, computeStockSummaryAndAlerts, buildStockInJournalLines, buildStockOutJournalLines, buildStockMutationCsv } = await import('./erp-engine.ts');
  const demo = createDemoWorkspace();
  const alerts = computeStockSummaryAndAlerts(demo.items, demo.batches);
  assert.equal(alerts[0].item.sku, 'SKU-003');
  assert.equal(alerts[0].status, 'LOW_STOCK');

  const fullReport = computeDailyStockMutationReport(demo.items, demo.batches, demo.stockMovements, {
    startDate: '2026-01-01',
    endDate: '2026-12-31',
  });
  assert.equal(fullReport.totalTransactions, 8);
  // Check SKU-001 closing stock matches current batch qtyRemaining (1640)
  const sku1Rows = fullReport.rows.filter((r) => r.sku === 'SKU-001');
  assert.equal(sku1Rows[0].closingStock, 1640);
  const sku2Rows = fullReport.rows.filter((r) => r.sku === 'SKU-002');
  assert.equal(sku2Rows[0].closingStock, 820);
  const sku3Rows = fullReport.rows.filter((r) => r.sku === 'SKU-003');
  assert.equal(sku3Rows[0].closingStock, 50);

  // Filter mid-year range for SKU-001: opening on 2026-04-01 should be 740, +900 -> 1640
  const midYear = computeDailyStockMutationReport(demo.items, demo.batches, demo.stockMovements, {
    startDate: '2026-04-01',
    endDate: '2026-12-31',
    itemId: 'demo-item-1',
  });
  assert.equal(midYear.rows.length, 1);
  assert.equal(midYear.rows[0].openingStock, 740);
  assert.equal(midYear.rows[0].qtyIn, 900);
  assert.equal(midYear.rows[0].closingStock, 1640);

  const inLines = buildStockInJournalLines(500_000, 'RETURN_IN');
  assertBalancedJournal(inLines);
  const outLines = buildStockOutJournalLines(300_000, 'DAMAGED');
  assertBalancedJournal(outLines);
  const usageLines = buildStockOutJournalLines(150_000, 'INTERNAL_USAGE');
  assertBalancedJournal(usageLines);
  assert.equal(usageLines[0].accountCode, '6103');

  const csv = buildStockMutationCsv(midYear, demo.company.name);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.match(csv, /SKU-001/);
});

test('computeMonthlyCashFlowTrend computes 12 months with Kas/Bank filters and reconciles ending balance', async () => {
  const { computeMonthlyCashFlowTrend, formatCompactIDR } = await import('./erp-engine.ts');
  const demo = createDemoWorkspace();

  const allTrend = computeMonthlyCashFlowTrend(demo.journals, 2026, 'ALL');
  assert.equal(allTrend.points.length, 12);
  // Opening = Bank 680M + Kas 40M = 720M
  assert.equal(allTrend.openingBalance, 720_000_000);
  // Jan has PO-2026-001 outflow 365,480,000 (OPENING excluded from inflow)
  assert.equal(allTrend.points[0].inflow, 0);
  assert.equal(allTrend.points[0].outflow, 365_480_000);
  assert.equal(allTrend.points[0].endingBalance, 354_520_000);
  // Feb has INV-2026-018 inflow 460M
  assert.equal(allTrend.points[1].inflow, 460_000_000);
  assert.equal(allTrend.points[1].netCashFlow, 460_000_000);
  // Oct has EXP-2026-052 Kas 3M outflow
  assert.equal(allTrend.points[9].outflow, 3_000_000);

  // Ending cash + bank must match Balance Sheet Kas (1101) + Bank (1102)
  const bs = generateBalanceSheet(demo.accounts, demo.journals, 'SAK_EP', '2026-01-01', '2026-12-31');
  const kasBs = bs.assets.find((a) => a.reportCode === '1101')?.amount ?? 0;
  const bankBs = bs.assets.find((a) => a.reportCode === '1102')?.amount ?? 0;
  assert.equal(allTrend.endingBalance, kasBs + bankBs);

  const kasOnly = computeMonthlyCashFlowTrend(demo.journals, 2026, '1101');
  assert.equal(kasOnly.openingBalance, 40_000_000);
  assert.equal(kasOnly.totalOutflow, 3_000_000);
  assert.equal(kasOnly.endingBalance, kasBs);

  const bankOnly = computeMonthlyCashFlowTrend(demo.journals, 2026, '1102');
  assert.equal(bankOnly.openingBalance, 680_000_000);
  assert.equal(bankOnly.endingBalance, bankBs);

  assert.equal(formatCompactIDR(0), '0');
  assert.equal(formatCompactIDR(150_000_000), '150 Jt');
  assert.equal(formatCompactIDR(-2_500_000), '-2,5 Jt');
});

test('resolveReportPeriod handles monthly, leap-year February, quarterly, annual, and balanced periodic Neraca', async () => {
  const { resolveReportPeriod } = await import('./erp-engine.ts');
  const demo = createDemoWorkspace();

  const feb2026 = resolveReportPeriod(2026, 'MONTHLY', 2, 1);
  assert.equal(feb2026.startDate, '2026-02-01');
  assert.equal(feb2026.endDate, '2026-02-28');
  assert.equal(feb2026.periodSlug, '2026-02');
  assert.equal(feb2026.label, 'Februari 2026');

  const feb2024 = resolveReportPeriod(2024, 'MONTHLY', 2, 1);
  assert.equal(feb2024.endDate, '2024-02-29');

  const q1 = resolveReportPeriod(2026, 'QUARTERLY', 1, 1);
  assert.equal(q1.startDate, '2026-01-01');
  assert.equal(q1.endDate, '2026-03-31');
  assert.equal(q1.periodSlug, '2026-Q1');

  const q3 = resolveReportPeriod(2026, 'QUARTERLY', 1, 3);
  assert.equal(q3.startDate, '2026-07-01');
  assert.equal(q3.endDate, '2026-09-30');
  assert.equal(q3.periodSlug, '2026-Q3');

  const annual = resolveReportPeriod(2026, 'ANNUAL', 1, 1);
  assert.equal(annual.startDate, '2026-01-01');
  assert.equal(annual.endDate, '2026-12-31');

  // Verify Laba Rugi and Neraca on Feb 2026 & Q1 2026
  const febPl = generateIncomeStatement(demo.accounts, demo.journals, 'SAK_EP', feb2026.startDate, feb2026.endDate);
  assert.equal(febPl.totalRevenue, 460_000_000);
  const febBs = generateBalanceSheet(demo.accounts, demo.journals, 'SAK_EP', '2026-01-01', feb2026.endDate);
  assert.equal(febBs.isBalanced, true);

  const q1Bs = generateBalanceSheet(demo.accounts, demo.journals, 'SAK_EP', '2026-01-01', q1.endDate);
  assert.equal(q1Bs.isBalanced, true);
});

test('computeFinancialRatios calculates SAK EP and SAK EMKM liquidity and profitability ratios accurately', async () => {
  const { computeFinancialRatios, formatPercentID, formatRatioX } = await import('./erp-engine.ts');
  const demo = createDemoWorkspace();

  const plEp = generateIncomeStatement(demo.accounts, demo.journals, 'SAK_EP', '2026-01-01', '2026-12-31');
  const bsEp = generateBalanceSheet(demo.accounts, demo.journals, 'SAK_EP', '2026-01-01', '2026-12-31');
  const ratiosEp = computeFinancialRatios({
    accounts: demo.accounts,
    journals: demo.journals,
    standard: 'SAK_EP',
    incomeStatement: plEp,
    balanceSheet: bsEp,
  });

  assert.equal(ratiosEp.currentAssets, 1_080_000_000);
  assert.equal(ratiosEp.currentLiabilities, 120_000_000);
  assert.equal(ratiosEp.netWorkingCapital, 960_000_000);
  assert.equal(ratiosEp.currentRatio, 9);
  assert.equal(ratiosEp.quickRatio, 7.2);
  assert.equal(ratiosEp.cashRatio, 6.79);
  assert.equal(ratiosEp.grossProfitMargin, 45.35);
  assert.equal(ratiosEp.operatingMargin, 27.91);
  assert.equal(ratiosEp.netProfitMargin, 27.91);
  assert.equal(ratiosEp.returnOnAssets, 20.69);
  assert.equal(ratiosEp.returnOnEquity, 23.08);
  assert.equal(ratiosEp.liquidityStatus, 'HEALTHY');
  assert.equal(ratiosEp.profitabilityStatus, 'HEALTHY');

  // SAK EMKM mode preserves exact underlying ledger ratio integrity
  const plEmkm = generateIncomeStatement(demo.accounts, demo.journals, 'SAK_EMKM', '2026-01-01', '2026-12-31');
  const bsEmkm = generateBalanceSheet(demo.accounts, demo.journals, 'SAK_EMKM', '2026-01-01', '2026-12-31');
  const ratiosEmkm = computeFinancialRatios({
    accounts: demo.accounts,
    journals: demo.journals,
    standard: 'SAK_EMKM',
    incomeStatement: plEmkm,
    balanceSheet: bsEmkm,
  });
  assert.equal(ratiosEmkm.currentRatio, 9);
  assert.equal(ratiosEmkm.cashRatio, 6.79);
  assert.equal(ratiosEmkm.grossProfitMargin, 45.35);
  assert.equal(ratiosEmkm.netProfitMargin, 27.91);

  // Edge case: January only (no revenue, zero revenue -> null margins; has debt & assets)
  const janPl = generateIncomeStatement(demo.accounts, demo.journals, 'SAK_EP', '2026-01-01', '2026-01-31');
  const janBs = generateBalanceSheet(demo.accounts, demo.journals, 'SAK_EP', '2026-01-01', '2026-01-31');
  const janRatios = computeFinancialRatios({
    accounts: demo.accounts,
    journals: demo.journals,
    standard: 'SAK_EP',
    incomeStatement: janPl,
    balanceSheet: janBs,
  });
  assert.equal(janRatios.grossProfitMargin, null);
  assert.equal(janRatios.netProfitMargin, null);
  assert.equal(janRatios.profitabilityStatus, 'NO_DATA');
  assert.equal(janRatios.currentLiabilities, 70_000_000);

  // Edge case: zero liabilities
  const debtFreeJournals = demo.journals.filter((j) => j.referenceType === 'OPENING'); // OPENING only (420M cash+bank, 0 debt)
  const dfPl = generateIncomeStatement(demo.accounts, debtFreeJournals, 'SAK_EMKM', '2026-01-01', '2026-12-31');
  const dfBs = generateBalanceSheet(demo.accounts, debtFreeJournals, 'SAK_EMKM', '2026-01-01', '2026-12-31');
  const dfRatios = computeFinancialRatios({
    accounts: demo.accounts,
    journals: debtFreeJournals,
    standard: 'SAK_EMKM',
    incomeStatement: dfPl,
    balanceSheet: dfBs,
  });
  assert.equal(dfRatios.currentRatio, null);
  assert.equal(dfRatios.liquidityStatus, 'HEALTHY');
  assert.match(dfRatios.liquidityLabel, /Tanpa Utang/);

  assert.equal(formatRatioX(9), '9,00x');
  assert.equal(formatRatioX(null), '—');
  assert.equal(formatPercentID(45.35), '45,35%');
  assert.equal(formatPercentID(null), '—');
});

test('Pro subscription evaluates 14-day trial, H-3 reminder, Read-Only expiration, and Early Renewal +30d stacking', async () => {
  const {
    PRO_EXTENSION_DAYS,
    PRO_MONTHLY_PRICE_IDR,
    TRIAL_DAYS,
    buildTrialExpiryDate,
    computeExtendedExpiresAt,
    evaluateSubscriptionState,
  } = await import('./subscription.ts');

  assert.equal(PRO_MONTHLY_PRICE_IDR, 150_000);
  assert.equal(TRIAL_DAYS, 14);
  assert.equal(PRO_EXTENSION_DAYS, 30);

  const now = new Date('2026-12-01T00:00:00.000Z');
  const trialExpiry = buildTrialExpiryDate(now);
  assert.equal(trialExpiry.toISOString(), '2026-12-15T00:00:00.000Z');

  // Day 1 of 14-day trial -> active, not expiring soon
  const trialState = evaluateSubscriptionState(
    { plan: 'PRO', status: 'TRIAL', expiresAt: trialExpiry.toISOString(), lastOrderId: '' },
    now,
  );
  assert.equal(trialState.isProActive, true);
  assert.equal(trialState.isTrial, true);
  assert.equal(trialState.daysLeft, 14);
  assert.equal(trialState.isExpiringSoon, false);

  // H-3 reminder window
  const h3Now = new Date('2026-12-12T06:00:00.000Z');
  const h3State = evaluateSubscriptionState(
    { plan: 'PRO', status: 'TRIAL', expiresAt: trialExpiry.toISOString(), lastOrderId: '' },
    h3Now,
  );
  assert.equal(h3State.isProActive, true);
  assert.equal(h3State.daysLeft, 3);
  assert.equal(h3State.isExpiringSoon, true);

  // Early renewal while 3 days remaining -> stacks +30 days on top of Dec 15 => Jan 14 (+33d from Dec 12)
  const earlyExtended = computeExtendedExpiresAt(trialExpiry, h3Now);
  assert.equal(earlyExtended.toISOString(), '2027-01-14T00:00:00.000Z');

  // Expired -> Read-Only (isProActive false, status EXPIRED, daysLeft 0)
  const afterExpiry = new Date('2026-12-16T00:00:00.000Z');
  const expiredState = evaluateSubscriptionState(
    { plan: 'PRO', status: 'TRIAL', expiresAt: trialExpiry.toISOString(), lastOrderId: '' },
    afterExpiry,
  );
  assert.equal(expiredState.isProActive, false);
  assert.equal(expiredState.status, 'EXPIRED');
  assert.equal(expiredState.daysLeft, 0);

  // Renewal after expiration starts +30 days from `now`
  const lateExtended = computeExtendedExpiresAt(trialExpiry, afterExpiry);
  assert.equal(lateExtended.toISOString(), '2027-01-15T00:00:00.000Z');
});

test('public legal document routes normalize trailing slashes and reject protected paths', async () => {
  const { getLegalRouteFromPath } = await import('../lib/legal-navigation.ts');
  assert.equal(getLegalRouteFromPath('/syarat-ketentuan'), '/syarat-ketentuan');
  assert.equal(getLegalRouteFromPath('/syarat-ketentuan/'), '/syarat-ketentuan');
  assert.equal(getLegalRouteFromPath('/kebijakan-refund'), '/kebijakan-refund');
  assert.equal(getLegalRouteFromPath('/kebijakan-privasi'), '/kebijakan-privasi');
  assert.equal(getLegalRouteFromPath('/legal'), '/legal');
  assert.equal(getLegalRouteFromPath('/'), null);
  assert.equal(getLegalRouteFromPath('/dashboard'), null);
});

test('generateCashFlowStatement computes SAK EP & SAK EMKM operating/investing/financing flows and reconciles with Neraca 1101+1102', async () => {
  const { generateCashFlowStatement } = await import('./erp-engine.ts');
  const demo = createDemoWorkspace();

  const cfEp = generateCashFlowStatement(demo.accounts, demo.journals, 'SAK_EP', '2026-01-01', '2026-12-31');
  assert.equal(cfEp.openingCashAndEquivalents, 720_000_000);
  // Sales cash collected: 460M + 340M = 800M; Outflows: 365.48M + 200M + 147M + 3M = 715.48M => Net Operating = +84,520,000
  assert.equal(cfEp.netOperatingCash, 84_520_000);
  // Dividend received from equity investment (4202): +10,000,000
  assert.equal(cfEp.netInvestingCash, 10_000_000);
  assert.equal(cfEp.netFinancingCash, 0);
  assert.equal(cfEp.netCashChange, 94_520_000);
  assert.equal(cfEp.endingCashAndEquivalents, 814_520_000);
  assert.equal(cfEp.balanceSheetCashAndEquivalents, 814_520_000);
  assert.equal(cfEp.isReconciled, true);
  assert.equal(cfEp.difference, 0);

  // SAK EMKM collapses detailed lines into summarized direct-method rows while preserving identical net totals
  const cfEmkm = generateCashFlowStatement(demo.accounts, demo.journals, 'SAK_EMKM', '2026-01-01', '2026-12-31');
  assert.equal(cfEmkm.netOperatingCash, cfEp.netOperatingCash);
  assert.equal(cfEmkm.netInvestingCash, cfEp.netInvestingCash);
  assert.equal(cfEmkm.endingCashAndEquivalents, cfEp.endingCashAndEquivalents);
  assert.equal(cfEmkm.isReconciled, true);
  assert.ok(cfEmkm.operatingLines.some((l) => l.reportCode === 'AK-OP-01' && l.amount === 800_000_000));
  assert.ok(cfEmkm.operatingLines.some((l) => l.reportCode === 'AK-OP-02' && l.amount === 565_480_000));

  // Monthly slice (February 2026): Jan purchase (-365.48M) + Opening (720M) => Feb opening = 354,520,000
  const cfFeb = generateCashFlowStatement(demo.accounts, demo.journals, 'SAK_EP', '2026-02-01', '2026-02-28');
  assert.equal(cfFeb.openingCashAndEquivalents, 354_520_000);
  assert.equal(cfFeb.netOperatingCash, 460_000_000);
  assert.equal(cfFeb.endingCashAndEquivalents, 814_520_000);
  assert.equal(cfFeb.isReconciled, true);

  // Add internal transfer (Bank -> Kas 15M), fixed asset purchase (-25M), and dividend payout (-30M)
  const extendedJournals = [
    ...demo.journals,
    {
      id: 'ext-transfer',
      companyId: demo.company.id,
      entryDate: '2026-11-01',
      referenceType: 'MANUAL' as const,
      referenceNo: 'TRF-2026-001',
      description: 'Tarik tunai dari Bank Operasional ke Kas Operasional',
      lines: [
        { id: 't1', accountCode: '1101', accountName: 'Kas Operasional', debit: 15_000_000, credit: 0 },
        { id: 't2', accountCode: '1102', accountName: 'Bank Operasional', debit: 0, credit: 15_000_000 },
      ],
    },
    {
      id: 'ext-asset',
      companyId: demo.company.id,
      entryDate: '2026-11-05',
      referenceType: 'MANUAL' as const,
      referenceNo: 'AST-2026-001',
      description: 'Pembelian mesin roasting baru',
      lines: [
        { id: 'a1', accountCode: '1601', accountName: 'Aset Tetap (Peralatan & Kendaraan)', debit: 25_000_000, credit: 0 },
        { id: 'a2', accountCode: '1102', accountName: 'Bank Operasional', debit: 0, credit: 25_000_000 },
      ],
    },
    {
      id: 'ext-div',
      companyId: demo.company.id,
      entryDate: '2026-12-20',
      referenceType: 'CLOSING' as const,
      referenceNo: 'DIV-2026-001',
      description: 'Pembayaran dividen tunai kepada pemegang saham',
      lines: [
        { id: 'd1', accountCode: '2205', accountName: 'Utang Dividen / Bagi Hasil', debit: 30_000_000, credit: 0 },
        { id: 'd2', accountCode: '1102', accountName: 'Bank Operasional', debit: 0, credit: 30_000_000 },
      ],
    },
  ];

  const cfExt = generateCashFlowStatement(demo.accounts, extendedJournals, 'SAK_EP', '2026-01-01', '2026-12-31');
  // Internal transfer 15M must NOT inflate operating/investing/financing flows, but DOES move 1101 +15M and 1102 -15M
  assert.equal(cfExt.netOperatingCash, 84_520_000);
  assert.equal(cfExt.netInvestingCash, -15_000_000); // +10M dividend inflow - 25M asset purchase
  assert.equal(cfExt.netFinancingCash, -30_000_000); // -30M dividend payout
  assert.equal(cfExt.endingCashAndEquivalents, 814_520_000 - 55_000_000);
  assert.equal(cfExt.isReconciled, true);
  const kasBreakdown = cfExt.cashEquivalentsBreakdown.find((b) => b.code === '1101');
  assert.equal(kasBreakdown?.endingBalance, 37_000_000 + 15_000_000);
});

test('normalizeClosingRecord, computeClosingTrackingSummary, and settlement journals reconcile with Neraca & Arus Kas', async () => {
  const {
    buildClosingDividendPayoutJournalLines,
    buildClosingTaxSettlementJournalLines,
    computeClosingTrackingSummary,
    generateCashFlowStatement,
    normalizeClosingRecord,
  } = await import('./erp-engine.ts');
  const demo = createDemoWorkspace();

  // Legacy record without tracking fields defaults cleanly to TERUTANG when net > 0 / tax > 0
  const legacyNorm = normalizeClosingRecord({
    id: 'cls-legacy',
    companyId: demo.company.id,
    fiscalYear: 2025,
    closingDate: '2025-12-31',
    netProfitAfterTax: 100_000_000,
    retainedEarningsPct: 20,
    retainedEarningsAmount: 20_000_000,
    distributableProfit: 80_000_000,
    reinvestDividendInId: false,
    totalPphWithheld: 8_000_000,
    journalReferenceNo: 'CLS-2025-0001',
    allocations: [],
  });
  assert.equal(legacyNorm.totalNetDistributed, 72_000_000);
  assert.equal(legacyNorm.totalTaxObligation, 8_000_000);
  assert.equal(legacyNorm.dividendPayoutStatus, 'TERUTANG');
  assert.equal(legacyNorm.taxPaymentStatus, 'TERUTANG');

  // Settled 2026 record with corporate PPh 29 underpayment + 0% dividend reinvestment
  const paidReinvestNorm = normalizeClosingRecord({
    id: 'cls-2026',
    companyId: demo.company.id,
    fiscalYear: 2026,
    closingDate: '2026-12-31',
    netProfitAfterTax: 200_000_000,
    retainedEarningsPct: 50,
    retainedEarningsAmount: 100_000_000,
    distributableProfit: 100_000_000,
    reinvestDividendInId: true,
    totalPphWithheld: 0,
    totalNetDistributed: 100_000_000,
    corporateTaxPayable: 25_000_000,
    pph29Underpayment: 15_000_000,
    journalReferenceNo: 'CLS-2026-0002',
    allocations: [],
    dividendPayoutStatus: 'DIBAYAR',
    dividendPaidDate: '2026-12-31',
    dividendPaymentMethod: 'BANK',
    dividendSettlementRefNo: 'DIV-2026-0002',
    taxPaymentStatus: 'DISETOR',
    taxPaidDate: '2026-12-31',
    taxPaymentMethod: 'BANK',
    taxNtpn: 'NTPN-99887766',
    taxSettlementRefNo: 'SSP-2026-0002',
  });
  assert.equal(paidReinvestNorm.totalTaxObligation, 15_000_000);

  // Zero distribution / zero tax -> NIHIL
  const nihilNorm = normalizeClosingRecord({
    id: 'cls-nihil',
    companyId: demo.company.id,
    fiscalYear: 2024,
    closingDate: '2024-12-31',
    netProfitAfterTax: 50_000_000,
    retainedEarningsPct: 100,
    retainedEarningsAmount: 50_000_000,
    distributableProfit: 0,
    reinvestDividendInId: true,
    totalPphWithheld: 0,
    journalReferenceNo: 'CLS-2024-0001',
    allocations: [],
  });
  assert.equal(nihilNorm.dividendPayoutStatus, 'NIHIL');
  assert.equal(nihilNorm.taxPaymentStatus, 'NIHIL');

  const summary = computeClosingTrackingSummary([legacyNorm, paidReinvestNorm, nihilNorm]);
  assert.equal(summary.totalClosings, 3);
  assert.equal(summary.totalGrossDividend, 180_000_000);
  assert.equal(summary.totalNetPaid, 100_000_000);
  assert.equal(summary.totalNetPayable, 72_000_000);
  assert.equal(summary.totalTaxWithheld, 8_000_000);
  assert.equal(summary.totalTaxSettled, 15_000_000);
  assert.equal(summary.totalTaxPayable, 8_000_000);

  // Settlement journal lines balance and clear 2205 / 2202
  const divPayoutLines = buildClosingDividendPayoutJournalLines(72_000_000, 'BANK');
  assertBalancedJournal(divPayoutLines);
  assert.equal(divPayoutLines[0].accountCode, '2205');
  assert.equal(divPayoutLines[1].accountCode, '1102');

  const taxSettleLines = buildClosingTaxSettlementJournalLines(8_000_000, 15_000_000, 'CASH');
  assertBalancedJournal(taxSettleLines);
  assert.equal(taxSettleLines[0].accountCode, '2202');
  assert.equal(taxSettleLines[0].debit, 8_000_000);
  assert.equal(taxSettleLines[1].accountCode, '6201');
  assert.equal(taxSettleLines[1].debit, 15_000_000);
  assert.equal(taxSettleLines[2].accountCode, '1101');
  assert.equal(taxSettleLines[2].credit, 23_000_000);

  // End-to-end ledger check: accrue closing (3401 -> 2205 + 2202), then settle both
  const journalsWithSettlement = [
    ...demo.journals,
    {
      id: 'cls-jrn',
      companyId: demo.company.id,
      entryDate: '2026-12-31',
      referenceType: 'CLOSING' as const,
      referenceNo: 'CLS-2026-TEST',
      description: 'Tutup buku dividen',
      lines: [
        { id: 'c1', accountCode: '3401', accountName: 'Dividen / Bagi Hasil', debit: 80_000_000, credit: 0 },
        { id: 'c2', accountCode: '2205', accountName: 'Utang Dividen / Bagi Hasil', debit: 0, credit: 72_000_000 },
        { id: 'c3', accountCode: '2202', accountName: 'Utang PPh', debit: 0, credit: 8_000_000 },
      ],
    },
    {
      id: 'div-jrn',
      companyId: demo.company.id,
      entryDate: '2026-12-31',
      referenceType: 'CLOSING' as const,
      referenceNo: 'DIV-2026-TEST',
      description: 'Pencairan dividen',
      lines: divPayoutLines.map((l, i) => ({ id: `dp-${i}`, ...l })),
    },
    {
      id: 'tax-jrn',
      companyId: demo.company.id,
      entryDate: '2026-12-31',
      referenceType: 'CLOSING' as const,
      referenceNo: 'SSP-2026-TEST',
      description: 'Setor PPh dividen & badan',
      lines: taxSettleLines.map((l, i) => ({ id: `tx-${i}`, ...l })),
    },
  ];

  const bsAfter = generateBalanceSheet(demo.accounts, journalsWithSettlement, 'SAK_EP', '2026-01-01', '2026-12-31');
  assert.equal(bsAfter.isBalanced, true);
  // Both 2205 (dividend payable) and 2202 (tax payable) are fully cleared to 0
  assert.equal(bsAfter.liabilities.find((l) => l.reportCode === '2205'), undefined);
  assert.equal(bsAfter.liabilities.find((l) => l.reportCode === '2202'), undefined);

  const cfAfter = generateCashFlowStatement(demo.accounts, journalsWithSettlement, 'SAK_EP', '2026-01-01', '2026-12-31');
  assert.equal(cfAfter.isReconciled, true);
  assert.equal(cfAfter.netFinancingCash, -72_000_000);
});

test('Coretax Jalur 1 XML helpers normalize 15/16-digit TIN, derive 22-digit NITKU, escape XML, and build valid SPT/e-Faktur/e-Bupot XML', async () => {
  const {
    buildCoretaxDividendEbupotXml,
    buildCoretaxSptWorksheetXml,
    buildCoretaxTaxInvoiceBulkXml,
    deriveCoretaxNitku22,
    escapeXml,
    normalizeCoretaxTin16,
  } = await import('./erp-engine.ts');
  const demo = createDemoWorkspace();

  // 1. TIN 15 -> 16 normalization & 22-digit NITKU
  const tin15 = normalizeCoretaxTin16('09.452.810.3-014.000');
  assert.equal(tin15.tin16, '0094528103014000');
  assert.equal(tin15.isValid, true);
  assert.equal(tin15.wasLegacy15Converted, true);

  const tin16 = normalizeCoretaxTin16('3275011204900003');
  assert.equal(tin16.tin16, '3275011204900003');
  assert.equal(tin16.isValid, true);
  assert.equal(tin16.wasLegacy15Converted, false);

  const tinEmpty = normalizeCoretaxTin16('');
  assert.equal(tinEmpty.tin16, '0000000000000000');
  assert.equal(tinEmpty.isValid, false);

  const nitkuHq = deriveCoretaxNitku22(tin15.tin16, '');
  assert.equal(nitkuHq.nitku22, '0094528103014000000000');
  assert.equal(nitkuHq.isDefaultHq, true);
  assert.equal(nitkuHq.isValid, true);

  const nitkuBranch = deriveCoretaxNitku22(tin15.tin16, '000002');
  assert.equal(nitkuBranch.nitku22, '0094528103014000000002');
  assert.equal(nitkuBranch.isDefaultHq, false);

  // 2. Strict XML escaping
  assert.equal(escapeXml('PT Maju & Jaya <"Test"> \'OK\''), 'PT Maju &amp; Jaya &lt;&quot;Test&quot;&gt; &apos;OK&apos;');

  // 3. SPT Rekonsiliasi XML
  const recon = runVTaxFiscalReconciliation({
    fiscalYear: 2026,
    accounts: [
      { code: '4101', name: 'Penjualan Barang Dagang', category: 'REVENUE', commercialAmount: 850_000_000, fiscalRuleCode: 'REVENUE_NON_FINAL' },
      { code: '5101', name: 'HPP FIFO', category: 'COGS', commercialAmount: 470_000_000, fiscalRuleCode: 'DEDUCTIBLE_COGS' },
    ],
    taxRegime: 'PPH_BADAN_UMUM',
  });
  const sptXml = buildCoretaxSptWorksheetXml({
    company: { ...demo.company, name: 'PT Kopi & Roastery <Nusantara>' },
    reconciliation: recon,
  });
  assert.ok(sptXml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.match(sptXml, /<TIN>0094528103014000<\/TIN>/);
  assert.match(sptXml, /<NITKU>0094528103014000000000<\/NITKU>/);
  assert.match(sptXml, /<Name>PT Kopi &amp; Roastery &lt;Nusantara&gt;<\/Name>/);
  assert.match(sptXml, /<TaxPayable>41800000<\/TaxPayable>/);

  // 4. e-Faktur <TaxInvoiceBulk> XML from SALE journals
  const fakturDppLain = buildCoretaxTaxInvoiceBulkXml({
    company: demo.company,
    journals: demo.journals,
    fiscalYear: 2026,
    vatMode: 'DPP_NILAI_LAIN_12',
  });
  assert.equal(fakturDppLain.invoiceCount, 2); // INV-2026-018 (460M) & INV-2026-074 (390M)
  assert.equal(fakturDppLain.totalDpp, 850_000_000);
  // 11/12 * 850M * 12% = 93,500,000
  assert.equal(fakturDppLain.totalVat, 93_500_000);
  assert.match(fakturDppLain.xml, /<TaxInvoiceBulk /);
  assert.match(fakturDppLain.xml, /<TrxCode>04<\/TrxCode>/);
  assert.match(fakturDppLain.xml, /<TaxInvoiceDate>2026-02-20<\/TaxInvoiceDate>/);
  assert.match(fakturDppLain.xml, /<RefDesc>INV-2026-018<\/RefDesc>/);

  const fakturStd11 = buildCoretaxTaxInvoiceBulkXml({
    company: demo.company,
    journals: demo.journals,
    fiscalYear: 2026,
    vatMode: 'STANDARD_11',
  });
  assert.equal(fakturStd11.totalVat, 93_500_000);
  assert.match(fakturStd11.xml, /<TrxCode>01<\/TrxCode>/);

  // 5. e-Bupot Dividen XML (28-419-01 & 411128-100)
  const ownersWithTin = demo.owners.map((o, idx) => ({
    ...o,
    npwpOrNik: idx === 0 ? '3275011204900001' : '3275011204900002',
  }));
  const distTaxed = computeVEquityDistribution({
    entityType: 'PT_UMUM',
    fiscalYear: 2026,
    netProfitAfterTax: 100_000_000,
    retainedEarningsPct: 0,
    reinvestDividendInId: false,
    owners: ownersWithTin,
  });
  const ebupotRes = buildCoretaxDividendEbupotXml({
    company: demo.company,
    owners: ownersWithTin,
    record: {
      id: 'cls-taxed',
      companyId: demo.company.id,
      fiscalYear: 2026,
      closingDate: '2026-12-31',
      netProfitAfterTax: distTaxed.netProfitAfterTax,
      retainedEarningsPct: distTaxed.retainedEarningsPct,
      retainedEarningsAmount: distTaxed.retainedEarningsAmount,
      distributableProfit: distTaxed.distributableProfit,
      reinvestDividendInId: false,
      totalPphWithheld: distTaxed.totalPphWithheld,
      totalNetDistributed: distTaxed.totalNetDistributed,
      journalReferenceNo: 'CLS-2026-8888',
      allocations: distTaxed.allocations,
      taxPaymentStatus: 'DISETOR',
      taxPaidDate: '2026-12-31',
      taxNtpn: 'NTPN-ABC12345',
    },
  });
  assert.equal(ebupotRes.recordCount, 2);
  assert.equal(ebupotRes.taxedCount, 2);
  assert.equal(ebupotRes.totalGross, 100_000_000);
  assert.equal(ebupotRes.totalTax, 10_000_000);
  assert.match(ebupotRes.xml, /<TaxObjectCode>28-419-01<\/TaxObjectCode>/);
  assert.match(ebupotRes.xml, /<KapKjs>411128-100<\/KapKjs>/);
  assert.match(ebupotRes.xml, /<RecipientTIN>3275011204900001<\/RecipientTIN>/);
  assert.match(ebupotRes.xml, /<NTPN>NTPN-ABC12345<\/NTPN>/);
});

test('mergePaginatedById deduplicates cursored pages while preserving order and Pra-Komersial Midtrans order builder works', async () => {
  const {
    MIDTRANS_PRE_COMMERCIAL_STEPS,
    buildPreCommercialMidtransOrder,
    mergePaginatedById,
  } = await import('./erp-engine.ts');

  const page1 = [
    { id: 'j-3', label: 'C' },
    { id: 'j-2', label: 'B' },
  ];
  const page2 = [
    { id: 'j-2', label: 'B-dup' },
    { id: 'j-1', label: 'A' },
  ];
  const merged = mergePaginatedById(page1, page2);
  assert.deepEqual(
    merged.map((x) => x.id),
    ['j-3', 'j-2', 'j-1'],
  );
  assert.equal(merged[1].label, 'B');

  assert.equal(MIDTRANS_PRE_COMMERCIAL_STEPS.length, 4);
  assert.equal(MIDTRANS_PRE_COMMERCIAL_STEPS[0].stepNumber, 1);
  assert.equal(MIDTRANS_PRE_COMMERCIAL_STEPS[3].stepNumber, 4);

  const order = buildPreCommercialMidtransOrder({
    companyId: 'demo-co-1',
    companyName: 'PT Venture Kopi Nusantara',
    customerEmail: 'pt.ventuream@gmail.com',
    customerName: 'Aidil Syahdan',
    now: new Date('2026-12-23T12:00:00.000Z'),
  });
  assert.ok(order.orderId.startsWith('PRECOM-'));
  assert.equal(order.grossAmount, 150_000);
  assert.ok(order.vaNumberByChannel.BCA_VA.startsWith('3901'));
  assert.ok(order.vaNumberByChannel.QRIS.startsWith('QRIS-MT-'));
});

test('getMidtransClientConfig enforces real Sandbox/Production keys and ignores MIDTRANS_PRE_COMMERCIAL override', async () => {
  const { getMidtransClientConfig } = await import('../lib/midtrans-service.ts');
  const { buildMidtransOrderId } = await import('./erp-engine.ts');
  const prevPreCom = process.env.MIDTRANS_PRE_COMMERCIAL;
  const prevIsProd = process.env.MIDTRANS_IS_PRODUCTION;
  const prevServerKey = process.env.MIDTRANS_SERVER_KEY;
  const prevClientKey = process.env.MIDTRANS_CLIENT_KEY;

  try {
    // 1. Default Sandbox mode with valid SB-Mid-* keys
    delete process.env.MIDTRANS_PRE_COMMERCIAL;
    process.env.MIDTRANS_IS_PRODUCTION = 'false';
    process.env.MIDTRANS_SERVER_KEY = 'SB-Mid-server-test-sandbox-secret';
    process.env.MIDTRANS_CLIENT_KEY = 'SB-Mid-client-test-sandbox-public';

    const sandboxReadyCfg = getMidtransClientConfig();
    assert.equal(sandboxReadyCfg.isProduction, false);
    assert.equal(sandboxReadyCfg.configured, true);
    assert.equal(sandboxReadyCfg.clientKey, 'SB-Mid-client-test-sandbox-public');
    assert.equal(sandboxReadyCfg.configIssue, null);
    assert.equal(sandboxReadyCfg.snapJsUrl, 'https://app.sandbox.midtrans.com/snap/snap.js');

    // 2. Sandbox rejects SB-Mid-server- or Mid-server- key in MIDTRANS_CLIENT_KEY while keeping serverKeyValid=true
    process.env.MIDTRANS_CLIENT_KEY = 'SB-Mid-server-wrong-on-purpose';
    const sandboxServerInClientCfg = getMidtransClientConfig();
    assert.equal(sandboxServerInClientCfg.configured, false);
    assert.equal(sandboxServerInClientCfg.clientKey, '');
    assert.equal(sandboxServerInClientCfg.serverKeyValid, true);
    assert.equal(sandboxServerInClientCfg.clientKeyValid, false);
    assert.equal(sandboxServerInClientCfg.clientKeyKind, 'SANDBOX_SERVER');
    assert.ok(sandboxServerInClientCfg.configIssue?.includes('SB-Mid-server-'));

    process.env.MIDTRANS_CLIENT_KEY = 'Mid-server-wrong-on-purpose';
    const mismatchCfg = getMidtransClientConfig();
    assert.equal(mismatchCfg.configured, false);
    assert.equal(mismatchCfg.clientKeyKind, 'PRODUCTION_SERVER');
    assert.ok(mismatchCfg.configIssue?.includes('Server Key'));

    // 3. Sandbox rejects Production Mid-client- key when MIDTRANS_IS_PRODUCTION is false
    process.env.MIDTRANS_SERVER_KEY = 'Mid-server-prod-key';
    process.env.MIDTRANS_CLIENT_KEY = 'Mid-client-prod-key';
    const prodInSandboxCfg = getMidtransClientConfig();
    assert.equal(prodInSandboxCfg.configured, false);
    assert.ok(prodInSandboxCfg.configIssue?.includes('SB-Mid-'));

    // 4. Even if MIDTRANS_PRE_COMMERCIAL=true is leftover in env, commercial Production mode stays active
    process.env.MIDTRANS_PRE_COMMERCIAL = 'true';
    process.env.MIDTRANS_IS_PRODUCTION = 'true';
    const prodCfg = getMidtransClientConfig();
    assert.equal(prodCfg.isProduction, true);
    assert.equal(prodCfg.configured, true);
    assert.equal(prodCfg.clientKey, 'Mid-client-prod-key');
    assert.equal(prodCfg.snapJsUrl, 'https://app.midtrans.com/snap/snap.js');
    assert.equal(prodCfg.configIssue, null);

    // 5. Order ID prefix follows Sandbox vs Production
    const sbxOrderId = buildMidtransOrderId({ companyId: 'co-abc123', isProduction: false });
    const proOrderId = buildMidtransOrderId({ companyId: 'co-abc123', isProduction: true });
    assert.ok(sbxOrderId.startsWith('VLD-SBX-'));
    assert.ok(proOrderId.startsWith('VLD-PRO-'));
  } finally {
    if (prevPreCom === undefined) delete process.env.MIDTRANS_PRE_COMMERCIAL;
    else process.env.MIDTRANS_PRE_COMMERCIAL = prevPreCom;

    if (prevIsProd === undefined) delete process.env.MIDTRANS_IS_PRODUCTION;
    else process.env.MIDTRANS_IS_PRODUCTION = prevIsProd;

    if (prevServerKey === undefined) delete process.env.MIDTRANS_SERVER_KEY;
    else process.env.MIDTRANS_SERVER_KEY = prevServerKey;

    if (prevClientKey === undefined) delete process.env.MIDTRANS_CLIENT_KEY;
    else process.env.MIDTRANS_CLIENT_KEY = prevClientKey;
  }
});

test('verifyFirebaseIdTokenWithCerts verifies RS256 signature and enforces Firebase claims', async () => {
  const crypto = await import('node:crypto');
  const { verifyFirebaseIdTokenWithCerts } = await import('../lib/firebase-jwt.js');

  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const signJwt = (header: object, payload: object) => {
    const h = Buffer.from(JSON.stringify(header)).toString('base64url');
    const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const sig = crypto.createSign('RSA-SHA256').update(`${h}.${p}`).sign(privateKey).toString('base64url');
    return `${h}.${p}.${sig}`;
  };

  const nowSec = 1_800_000_000;
  const projectId = 'utopian-scarab-t4flp';
  const certs = { 'kid-1': publicKey };

  const validToken = signJwt(
    { alg: 'RS256', kid: 'kid-1' },
    {
      aud: projectId,
      iss: `https://securetoken.google.com/${projectId}`,
      sub: 'user-uid-123',
      email: 'director@ventuream.id',
      name: 'Direktur PT',
      iat: nowSec - 60,
      auth_time: nowSec - 60,
      exp: nowSec + 3600,
    },
  );

  const verified = verifyFirebaseIdTokenWithCerts(validToken, certs, projectId, nowSec);
  assert.equal(verified.uid, 'user-uid-123');
  assert.equal(verified.email, 'director@ventuream.id');

  // Expired token rejected
  const expiredToken = signJwt(
    { alg: 'RS256', kid: 'kid-1' },
    {
      aud: projectId,
      iss: `https://securetoken.google.com/${projectId}`,
      sub: 'user-uid-123',
      iat: nowSec - 4000,
      exp: nowSec - 10,
    },
  );
  assert.throws(() => verifyFirebaseIdTokenWithCerts(expiredToken, certs, projectId, nowSec), /kedaluwarsa/);

  // Wrong audience rejected
  const wrongAudToken = signJwt(
    { alg: 'RS256', kid: 'kid-1' },
    {
      aud: 'other-project',
      iss: `https://securetoken.google.com/${projectId}`,
      sub: 'user-uid-123',
      iat: nowSec - 10,
      exp: nowSec + 3600,
    },
  );
  assert.throws(() => verifyFirebaseIdTokenWithCerts(wrongAudToken, certs, projectId, nowSec), /Audience/);
});

test('Vercel serverless api/index handler serves JSON for billing config, auth gates, and webhook verification', async () => {
  const { EventEmitter } = await import('node:events');
  const { default: vercelHandler } = await import('../../api/index.js');

  const invokeHandler = async (opts: {
    method: string;
    url: string;
    headers?: Record<string, string>;
    body?: unknown;
  }) => {
    const req = new EventEmitter() as unknown as import('node:http').IncomingMessage & { body?: unknown };
    req.method = opts.method;
    req.url = opts.url;
    req.headers = opts.headers ?? {};
    if (opts.body !== undefined) {
      req.body = opts.body;
    }

    let statusCode = 200;
    const responseHeaders: Record<string, string> = {};
    let rawBody = '';

    const mockRes = {
      headersSent: false,
      set statusCode(val: number) {
        statusCode = val;
      },
      get statusCode() {
        return statusCode;
      },
      setHeader(name: string, val: string) {
        responseHeaders[name.toLowerCase()] = String(val);
      },
      end(chunk?: string | Buffer) {
        mockRes.headersSent = true;
        if (chunk) rawBody += chunk.toString();
      },
    };
    const res = mockRes as unknown as import('node:http').ServerResponse;

    await vercelHandler(req, res);
    return {
      statusCode,
      headers: responseHeaders,
      json: rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : null,
    };
  };

  const health = await invokeHandler({ method: 'GET', url: '/api/health' });
  assert.equal(health.statusCode, 200);
  assert.equal(health.json?.ok, true);
  assert.equal(health.json?.runtime, 'vercel-serverless');

  const cfg = await invokeHandler({ method: 'GET', url: '/api/v1/billing/config' });
  assert.equal(cfg.statusCode, 200);
  assert.equal(typeof cfg.json?.serverKeyValid, 'boolean');
  assert.equal(typeof cfg.json?.clientKeyValid, 'boolean');

  const unauthCreate = await invokeHandler({
    method: 'POST',
    url: '/api/v1/billing/create-transaction',
    body: { companyId: 'co-1' },
  });
  assert.equal(unauthCreate.statusCode, 401);

  const badWebhook = await invokeHandler({
    method: 'POST',
    url: '/api/v1/billing/midtrans-webhook',
    body: {
      order_id: 'VLD-SBX-1234',
      status_code: '200',
      gross_amount: '150000.00',
      signature_key: '0'.repeat(64),
      transaction_status: 'settlement',
    },
  });
  assert.equal(badWebhook.statusCode, 403);

  const prevSecret = process.env.MIDTRANS_SIGNATURE_SECRET_KEY;
  process.env.MIDTRANS_SIGNATURE_SECRET_KEY = 'test-webhook-secret-key';
  try {
    const nodeCrypto = await import('node:crypto');
    const orderId = 'VLD-SBX-TEST01-12345678-9012';
    const validSig = nodeCrypto
      .createHash('sha512')
      .update(`${orderId}200150000.00test-webhook-secret-key`)
      .digest('hex');
    const okWebhook = await invokeHandler({
      method: 'POST',
      url: '/api/v1/billing/midtrans-webhook',
      body: {
        order_id: orderId,
        status_code: '200',
        gross_amount: '150000.00',
        signature_key: validSig,
        transaction_status: 'settlement',
      },
    });
    assert.equal(okWebhook.statusCode, 200);
    assert.equal(okWebhook.json?.ok, true);
    assert.equal(okWebhook.json?.orderId, orderId);
  } finally {
    if (prevSecret === undefined) delete process.env.MIDTRANS_SIGNATURE_SECRET_KEY;
    else process.env.MIDTRANS_SIGNATURE_SECRET_KEY = prevSecret;
  }
});

test('evaluateBillingVerificationResult enforces idempotency, terminal failures, and valid Midtrans order IDs', async () => {
  const {
    evaluateBillingVerificationResult,
    isMidtransTerminalFailure,
    isValidMidtransOrderId,
  } = await import('./subscription.ts');

  assert.equal(isValidMidtransOrderId('VLD-PRO-ABC123-12345678-9999'), true);
  assert.equal(isValidMidtransOrderId('VLD-SBX-XYZ999-87654321-1111'), true);
  assert.equal(isValidMidtransOrderId('FAKE-ORDER-1234'), false);
  assert.equal(isMidtransTerminalFailure('expire'), true);
  assert.equal(isMidtransTerminalFailure('pending'), false);

  const now = new Date('2027-01-10T00:00:00.000Z');
  const first = evaluateBillingVerificationResult({
    orderId: 'VLD-PRO-CO1-11111111-1234',
    transactionStatus: 'settlement',
    currentExpiresAtIso: '2027-01-15T00:00:00.000Z',
    lastActivatedOrderId: '',
    now,
  });
  assert.equal(first.processed, true);
  assert.equal(first.alreadyPaid, false);
  assert.equal(first.pendingOrderStatus, 'PAID');
  assert.equal(first.subscription?.expiresAt, '2027-02-14T00:00:00.000Z');

  // Re-checking the same order must NOT double-extend
  const duplicate = evaluateBillingVerificationResult({
    orderId: 'VLD-PRO-CO1-11111111-1234',
    transactionStatus: 'settlement',
    currentExpiresAtIso: '2027-02-14T00:00:00.000Z',
    lastActivatedOrderId: 'VLD-PRO-CO1-11111111-1234',
    now,
  });
  assert.equal(duplicate.processed, false);
  assert.equal(duplicate.alreadyPaid, true);
  assert.equal(duplicate.subscription, null);

  // capture + accept activates; capture + challenge stays pending
  const capAccept = evaluateBillingVerificationResult({
    orderId: 'VLD-PRO-CO1-22222222-5678',
    transactionStatus: 'capture',
    fraudStatus: 'accept',
    now,
  });
  assert.equal(capAccept.processed, true);
  assert.equal(capAccept.pendingOrderStatus, 'PAID');

  const capChallenge = evaluateBillingVerificationResult({
    orderId: 'VLD-PRO-CO1-22222222-5678',
    transactionStatus: 'capture',
    fraudStatus: 'challenge',
    now,
  });
  assert.equal(capChallenge.processed, false);
  assert.equal(capChallenge.pendingOrderStatus, 'PENDING');

  const expired = evaluateBillingVerificationResult({
    orderId: 'VLD-PRO-CO1-33333333-9999',
    transactionStatus: 'expire',
    now,
  });
  assert.equal(expired.processed, false);
  assert.equal(expired.pendingOrderStatus, 'FAILED');
});

test('computeOwnerSyncPlan emits minimal diffs, preserves IDs, and skips no-op updates', () => {
  const existing: CompanyOwner[] = [
    {
      id: 'own-1',
      companyId: 'co-1',
      ownerName: 'Andi Pratama',
      ownerTaxType: 'WP_OP',
      npwpOrNik: '3171000000000001',
      role: 'Direktur',
      profitSharePercentage: 60,
      capitalContribution: 60_000_000,
    },
    {
      id: 'own-2',
      companyId: 'co-1',
      ownerName: 'Budi Santoso',
      ownerTaxType: 'WP_BADAN',
      npwpOrNik: '0123456789012345',
      role: 'Komisaris',
      profitSharePercentage: 40,
      capitalContribution: 40_000_000,
    },
  ];

  let seq = 0;
  const genId = () => `own-new-${++seq}`;

  // 1. Exact same values (even without passing id) -> 0 creates, 0 updates, 0 deletes
  const noopPlan = computeOwnerSyncPlan(
    'co-1',
    existing,
    [
      {
        ownerName: 'Andi Pratama',
        ownerTaxType: 'WP_OP',
        npwpOrNik: '3171000000000001',
        role: 'Direktur',
        profitSharePercentage: 60,
        capitalContribution: 60_000_000,
      },
      {
        ownerName: 'Budi Santoso',
        ownerTaxType: 'WP_BADAN',
        npwpOrNik: '0123456789012345',
        role: 'Komisaris',
        profitSharePercentage: 40,
        capitalContribution: 40_000_000,
      },
    ],
    genId,
  );
  assert.equal(noopPlan.creates.length, 0);
  assert.equal(noopPlan.updates.length, 0);
  assert.equal(noopPlan.deleteIds.length, 0);
  assert.deepEqual(
    noopPlan.resultingOwners.map((o) => o.id),
    ['own-1', 'own-2'],
  );

  // 2. Edit own-1, remove own-2, add Citra -> 1 update (own-1 preserved), 1 create, 1 delete
  const diffPlan = computeOwnerSyncPlan(
    'co-1',
    existing,
    [
      {
        id: 'own-1',
        ownerName: 'Andi Pratama',
        ownerTaxType: 'WP_OP',
        npwpOrNik: '3171000000000001',
        role: 'Direktur Utama',
        profitSharePercentage: 70,
        capitalContribution: 60_000_000,
      },
      {
        ownerName: 'Citra Dewi',
        ownerTaxType: 'WP_OP',
        npwpOrNik: '',
        role: 'Pemegang Saham',
        profitSharePercentage: 30,
        capitalContribution: 30_000_000,
      },
    ],
    genId,
  );
  assert.equal(diffPlan.updates.length, 1);
  assert.equal(diffPlan.updates[0].id, 'own-1');
  assert.equal(diffPlan.updates[0].role, 'Direktur Utama');
  assert.equal(diffPlan.creates.length, 1);
  assert.equal(diffPlan.creates[0].id, 'own-new-1');
  assert.deepEqual(diffPlan.deleteIds, ['own-2']);
});

test('partitionBatchOps splits operations cleanly within Firestore cross-doc rule budgets', () => {
  assert.deepEqual(partitionBatchOps([], 15), []);
  assert.deepEqual(partitionBatchOps([1, 2, 3], 15), [[1, 2, 3]]);

  const thirtyOne = Array.from({ length: 31 }, (_, idx) => idx + 1);
  const chunks = partitionBatchOps(thirtyOne, 15);
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].length, 15);
  assert.equal(chunks[1].length, 15);
  assert.equal(chunks[2].length, 1);
  assert.deepEqual(chunks[2], [31]);
});

test('paginateItems slices cleanly, clamps out-of-range pages, and formats visible page windows', async () => {
  const { paginateItems, getVisiblePageNumbers } = await import('./erp-engine.ts');

  const empty = paginateItems([], 3, 10);
  assert.deepEqual(empty, {
    pageItems: [],
    safePage: 1,
    totalPages: 1,
    totalItems: 0,
    startIndex: 0,
    endIndex: 0,
  });

  const rows = Array.from({ length: 23 }, (_, idx) => `row-${idx + 1}`);
  const p1 = paginateItems(rows, 1, 10);
  assert.equal(p1.safePage, 1);
  assert.equal(p1.totalPages, 3);
  assert.equal(p1.totalItems, 23);
  assert.equal(p1.startIndex, 1);
  assert.equal(p1.endIndex, 10);
  assert.equal(p1.pageItems[0], 'row-1');
  assert.equal(p1.pageItems[9], 'row-10');

  const p3 = paginateItems(rows, 99, 10);
  assert.equal(p3.safePage, 3);
  assert.equal(p3.startIndex, 21);
  assert.equal(p3.endIndex, 23);
  assert.deepEqual(p3.pageItems, ['row-21', 'row-22', 'row-23']);

  assert.deepEqual(getVisiblePageNumbers(1, 3), [1, 2, 3]);
  assert.deepEqual(getVisiblePageNumbers(1, 8), [1, 2, 'ellipsis', 8]);
  assert.deepEqual(getVisiblePageNumbers(5, 8), [1, 'ellipsis', 4, 5, 6, 'ellipsis', 8]);
  assert.deepEqual(getVisiblePageNumbers(8, 8), [1, 'ellipsis', 7, 8]);
});

test('filterAndSummarizeSalesInvoices filters by invoice no, description, payment method, and date range for auditing', async () => {
  const { createDemoWorkspace, filterAndSummarizeSalesInvoices } = await import('./erp-engine.ts');
  const demo = createDemoWorkspace();

  const all = filterAndSummarizeSalesInvoices(demo.journals);
  assert.equal(all.totalCount, 2);
  assert.equal(all.totalRevenue, 850_000_000);
  assert.equal(all.totalCogs, 470_000_000);
  assert.equal(all.totalGrossProfit, 380_000_000);
  assert.equal(all.invoices[0].journal.referenceNo, 'INV-2026-074');
  assert.equal(all.invoices[0].paymentMethod, 'CREDIT');
  assert.equal(all.invoices[1].journal.referenceNo, 'INV-2026-018');
  assert.equal(all.invoices[1].paymentMethod, 'BANK');

  // Filter by invoice number substring
  const byNo = filterAndSummarizeSalesInvoices(demo.journals, { searchQuery: '018' });
  assert.equal(byNo.totalCount, 1);
  assert.equal(byNo.invoices[0].journal.referenceNo, 'INV-2026-018');
  assert.equal(byNo.totalRevenue, 460_000_000);

  // Filter by customer description & date range
  const byDateAndText = filterAndSummarizeSalesInvoices(demo.journals, {
    searchQuery: 'horeca',
    startDate: '2026-06-01',
    endDate: '2026-06-30',
  });
  assert.equal(byDateAndText.totalCount, 1);
  assert.equal(byDateAndText.invoices[0].journal.referenceNo, 'INV-2026-074');

  // Filter by payment method
  const cashOnly = filterAndSummarizeSalesInvoices(demo.journals, { paymentMethod: 'CASH' });
  assert.equal(cashOnly.totalCount, 0);
  assert.equal(cashOnly.totalRevenue, 0);

  const creditOnly = filterAndSummarizeSalesInvoices(demo.journals, { paymentMethod: 'CREDIT' });
  assert.equal(creditOnly.totalCount, 1);
  assert.equal(creditOnly.totalRevenue, 390_000_000);
});

test('buildCapitalContributionJournalLines builds balanced 1101/1102 to 3101 entries and rejects zero totals', async () => {
  const {
    buildCapitalContributionJournalLines,
    computeMonthlyCashFlowTrend,
  } = await import('./erp-engine.ts');

  assert.throws(() =>
    buildCapitalContributionJournalLines({ cashAmount: 0, bankAmount: 0 }),
  );

  const lines = buildCapitalContributionJournalLines({
    cashAmount: 10_000_000,
    bankAmount: 90_000_000,
    capitalAccountName: 'Modal Disetor Pemegang Saham',
  });
  assert.equal(lines.length, 3);
  assert.equal(lines[0].accountCode, '1101');
  assert.equal(lines[0].debit, 10_000_000);
  assert.equal(lines[1].accountCode, '1102');
  assert.equal(lines[1].debit, 90_000_000);
  assert.equal(lines[2].accountCode, '3101');
  assert.equal(lines[2].credit, 100_000_000);

  // Brand-new entity with no opening journal has Rp 0 opening & ending cash
  const emptyTrend = computeMonthlyCashFlowTrend([], 2026, 'ALL');
  assert.equal(emptyTrend.openingBalance, 0);
  assert.equal(emptyTrend.endingBalance, 0);

  // After user records OPENING capital contribution, opening balance equals 100M and inflow remains 0
  const openingJournal = {
    id: 'j-open',
    companyId: 'co-new',
    entryDate: '2026-01-05',
    referenceType: 'OPENING' as const,
    referenceNo: 'MOD-20260105-001',
    description: 'Saldo awal dari modal disetor',
    lines: lines.map((l, idx) => ({ id: `l-${idx}`, ...l })),
  };
  const seededTrend = computeMonthlyCashFlowTrend([openingJournal], 2026, 'ALL');
  assert.equal(seededTrend.openingBalance, 100_000_000);
  assert.equal(seededTrend.totalInflow, 0);
  assert.equal(seededTrend.endingBalance, 100_000_000);
});

test('summarizeCapitalContributionsByOwner and computeEffectiveOwners handle mapped, legacy unmapped, zero totals, rounding, and V-Equity modes', async () => {
  const {
    UNMAPPED_CAPITAL_OWNER_LABEL,
    computeAutoOwnershipPercentages,
    computeEffectiveOwners,
    computeVEquityDistribution,
    summarizeCapitalContributionsByOwner,
  } = await import('./erp-engine.ts');

  const owners = [
    {
      id: 'own-a',
      companyId: 'co-1',
      ownerName: 'Budi Santoso',
      ownerTaxType: 'WP_OP' as const,
      role: 'Direktur',
      profitSharePercentage: 50,
      capitalContribution: 0,
    },
    {
      id: 'own-b',
      companyId: 'co-1',
      ownerName: 'Siti Rahma',
      ownerTaxType: 'WP_OP' as const,
      role: 'Komisaris',
      profitSharePercentage: 50,
      capitalContribution: 0,
    },
  ];

  // Zero-capital safety: never NaN
  const emptySummary = summarizeCapitalContributionsByOwner([], owners);
  assert.equal(emptySummary.totalMapped, 0);
  assert.equal(emptySummary.totalUnmapped, 0);
  const zeroEffective = computeEffectiveOwners(owners, 'AUTO_FROM_CAPITAL', emptySummary.byOwnerId);
  assert.equal(zeroEffective[0].profitSharePercentage, 0);
  assert.equal(zeroEffective[1].profitSharePercentage, 0);
  assert.equal(Number.isNaN(zeroEffective[0].profitSharePercentage), false);

  // Mixed mapped + legacy unmapped 3101 entries
  const journals = [
    {
      id: 'j-legacy',
      companyId: 'co-1',
      entryDate: '2026-01-01',
      referenceType: 'OPENING' as const,
      referenceNo: 'OPN-OLD',
      description: 'Saldo awal lama tanpa pemetaan pemilik',
      lines: [
        { id: 'l1', accountCode: '1102', accountName: 'Bank', debit: 50_000_000, credit: 0 },
        { id: 'l2', accountCode: '3101', accountName: 'Modal Disetor', debit: 0, credit: 50_000_000 },
      ],
    },
    {
      id: 'j-a1',
      companyId: 'co-1',
      entryDate: '2026-01-02',
      referenceType: 'OPENING' as const,
      referenceNo: 'MOD-001',
      description: 'Setoran awal Budi',
      capitalOwnerId: 'own-a',
      capitalOwnerName: 'Budi Santoso',
      lines: [
        { id: 'l3', accountCode: '1101', accountName: 'Kas', debit: 10_000_000, credit: 0 },
        { id: 'l4', accountCode: '1102', accountName: 'Bank', debit: 50_000_000, credit: 0 },
        { id: 'l5', accountCode: '3101', accountName: 'Modal Disetor', debit: 0, credit: 60_000_000 },
      ],
    },
    {
      id: 'j-b1',
      companyId: 'co-1',
      entryDate: '2026-01-03',
      referenceType: 'MANUAL' as const,
      referenceNo: 'MOD-002',
      description: 'Setoran tambahan Siti',
      capitalOwnerId: 'own-b',
      capitalOwnerName: 'Siti Rahma',
      lines: [
        { id: 'l6', accountCode: '1102', accountName: 'Bank', debit: 40_000_000, credit: 0 },
        { id: 'l7', accountCode: '3101', accountName: 'Modal Disetor', debit: 0, credit: 40_000_000 },
      ],
    },
  ];

  const summary = summarizeCapitalContributionsByOwner(journals, owners);
  assert.equal(summary.byOwnerId['own-a'], 60_000_000);
  assert.equal(summary.byOwnerId['own-b'], 40_000_000);
  assert.equal(summary.totalMapped, 100_000_000);
  assert.equal(summary.totalUnmapped, 50_000_000);
  assert.equal(summary.totalAll, 150_000_000);
  const legacyRow = summary.entries.find((e) => e.journalId === 'j-legacy');
  assert.equal(legacyRow?.isMapped, false);
  assert.equal(legacyRow?.ownerName, UNMAPPED_CAPITAL_OWNER_LABEL);

  // AUTO mode overrides 50/50 custom ratios with 60/40 from capital ledger
  const autoEffective = computeEffectiveOwners(owners, 'AUTO_FROM_CAPITAL', summary.byOwnerId);
  assert.equal(autoEffective[0].capitalContribution, 60_000_000);
  assert.equal(autoEffective[0].profitSharePercentage, 60);
  assert.equal(autoEffective[1].capitalContribution, 40_000_000);
  assert.equal(autoEffective[1].profitSharePercentage, 40);

  // CUSTOM mode preserves manual 50/50 ratios while displaying real 3101 capital
  const customEffective = computeEffectiveOwners(owners, 'CUSTOM_PERCENT', summary.byOwnerId);
  assert.equal(customEffective[0].capitalContribution, 60_000_000);
  assert.equal(customEffective[0].profitSharePercentage, 50);
  assert.equal(customEffective[1].capitalContribution, 40_000_000);
  assert.equal(customEffective[1].profitSharePercentage, 50);

  // V-Equity reads active effective ratios
  const distAuto = computeVEquityDistribution({
    entityType: 'CV',
    fiscalYear: 2026,
    netProfitAfterTax: 100_000_000,
    retainedEarningsPct: 0,
    reinvestDividendInId: false,
    owners: autoEffective,
  });
  assert.equal(distAuto.allocations[0].grossDividend, 60_000_000);
  assert.equal(distAuto.allocations[1].grossDividend, 40_000_000);

  const distCustom = computeVEquityDistribution({
    entityType: 'CV',
    fiscalYear: 2026,
    netProfitAfterTax: 100_000_000,
    retainedEarningsPct: 0,
    reinvestDividendInId: false,
    owners: customEffective,
  });
  assert.equal(distCustom.allocations[0].grossDividend, 50_000_000);
  assert.equal(distCustom.allocations[1].grossDividend, 50_000_000);

  // Equal 3-way split adjusts rounding remainder so sum is exact 100.00%
  const threeWay = computeAutoOwnershipPercentages([100, 100, 100]);
  assert.deepEqual(threeWay.percentages, [33.33, 33.33, 33.34]);
  assert.equal(
    threeWay.percentages.reduce((s, n) => s + n, 0),
    100,
  );
});

test('resolveDefaultFiscalYear and getAvailableFiscalYears auto-sync to 2027 real-time transactions', () => {
  // Empty ledger falls back to current year (2027)
  assert.equal(resolveDefaultFiscalYear([], 2027), 2027);

  const demo = createDemoWorkspace();
  // Demo seed has 2026 transactions
  assert.equal(resolveDefaultFiscalYear(demo.journals, 2027), 2026);
  const baseYears = getAvailableFiscalYears(demo.journals, demo.closingHistory, 2027);
  assert.deepEqual(baseYears, [2026, 2027, 2028]);

  // Adding a 2027-01-01 transaction auto-promotes default fiscal year to 2027
  const tx2027: JournalEntry[] = [
    ...demo.journals,
    {
      id: 'j-2027-open',
      companyId: demo.company.id,
      entryDate: '2027-01-01',
      referenceType: 'MANUAL',
      referenceNo: 'MOD-20270101',
      description: 'Tambahan modal kerja 2027',
      lines: [
        { id: 'l1', accountCode: '1102', accountName: 'Bank Operasional', debit: 50_000_000, credit: 0 },
        { id: 'l2', accountCode: '3101', accountName: 'Modal Disetor Pemegang Saham', debit: 0, credit: 50_000_000 },
      ],
    },
    {
      id: 'j-2027-po',
      companyId: demo.company.id,
      entryDate: '2027-01-01',
      referenceType: 'PURCHASE',
      referenceNo: 'PO-20270101',
      description: 'Pembelian kredit awal 2027',
      counterpartyName: 'PT Sumber Kopi Gayo',
      dueDate: '2027-01-06',
      lines: [
        { id: 'l3', accountCode: '1301', accountName: 'Persediaan Barang Dagang (FIFO)', debit: 20_000_000, credit: 0 },
        { id: 'l4', accountCode: '2101', accountName: 'Utang Usaha', debit: 0, credit: 20_000_000 },
      ],
    },
    {
      id: 'j-2027-sale',
      companyId: demo.company.id,
      entryDate: '2027-01-01',
      referenceType: 'SALE',
      referenceNo: 'INV-20270101',
      description: 'Penjualan 2027-01-01',
      counterpartyName: 'CV Kedai Maju',
      dueDate: '2027-01-15',
      lines: [
        { id: 'l5', accountCode: '1201', accountName: 'Piutang Usaha', debit: 35_000_000, credit: 0 },
        { id: 'l6', accountCode: '4101', accountName: 'Penjualan Barang Dagang', debit: 0, credit: 35_000_000 },
        { id: 'l7', accountCode: '5101', accountName: 'Beban Pokok Penjualan (HPP FIFO)', debit: 15_000_000, credit: 0 },
        { id: 'l8', accountCode: '1301', accountName: 'Persediaan Barang Dagang (FIFO)', debit: 0, credit: 15_000_000 },
      ],
    },
    {
      id: 'j-2027-exp',
      companyId: demo.company.id,
      entryDate: '2027-01-01',
      referenceType: 'EXPENSE',
      referenceNo: 'EXP-20270101',
      description: 'Beban gaji awal tahun 2027',
      lines: [
        { id: 'l9', accountCode: '6101', accountName: 'Beban Gaji & Tunjangan', debit: 5_000_000, credit: 0 },
        { id: 'l10', accountCode: '1102', accountName: 'Bank Operasional', debit: 0, credit: 5_000_000 },
      ],
    },
  ];

  assert.equal(resolveDefaultFiscalYear(tx2027, 2027), 2027);

  const pl2027 = generateIncomeStatement(demo.accounts, tx2027, 'SAK_EP', '2027-01-01', '2027-12-31');
  assert.equal(pl2027.totalRevenue, 35_000_000);
  assert.equal(pl2027.totalCogs, 15_000_000);
  assert.equal(pl2027.grossProfit, 20_000_000);
  assert.equal(pl2027.totalOperatingExpense, 5_000_000);
  assert.equal(pl2027.netProfitBeforeTax, 15_000_000);

  const bs2027 = generateBalanceSheet(demo.accounts, tx2027, 'SAK_EP', '2027-01-01', '2027-12-31');
  assert.equal(bs2027.isBalanced, true);

  const cf2027 = generateCashFlowStatement(demo.accounts, tx2027, 'SAK_EP', '2027-01-01', '2027-12-31');
  assert.equal(cf2027.isReconciled, true);
  assert.equal(cf2027.netFinancingCash, 50_000_000);

  const ratios2027 = computeFinancialRatios({
    accounts: demo.accounts,
    journals: tx2027,
    standard: 'SAK_EP',
    incomeStatement: pl2027,
    balanceSheet: bs2027,
  });
  assert.equal(ratios2027.totalRevenue, 35_000_000);
  assert.ok(ratios2027.grossProfitMargin !== null && Math.abs(ratios2027.grossProfitMargin - 57.14) < 0.05);

  const vTax2027 = runVTaxFiscalReconciliation({
    fiscalYear: 2027,
    taxRegime: 'PPH_BADAN_UMUM',
    accounts: [
      { code: '4101', name: 'Penjualan', category: 'REVENUE', commercialAmount: 35_000_000, fiscalRuleCode: 'REV_REGULAR' },
      { code: '5101', name: 'HPP', category: 'COGS', commercialAmount: 15_000_000, fiscalRuleCode: 'COGS_DEDUCTIBLE' },
      { code: '6101', name: 'Beban Gaji', category: 'EXPENSE', commercialAmount: 5_000_000, fiscalRuleCode: 'EXP_DEDUCTIBLE' },
    ],
  });
  assert.equal(vTax2027.fiscalYear, 2027);
  assert.equal(vTax2027.commercialNetProfit, 15_000_000);

  const vEq2027 = computeVEquityDistribution({
    entityType: 'PT_UMUM',
    fiscalYear: 2027,
    netProfitAfterTax: vTax2027.netProfitAfterTaxForDividend,
    retainedEarningsPct: 20,
    reinvestDividendInId: true,
    owners: demo.owners,
  });
  assert.equal(vEq2027.fiscalYear, 2027);
  assert.ok(vEq2027.distributableProfit > 0);

  const mov2027 = computeDailyStockMutationReport(
    demo.items,
    demo.batches,
    [
      {
        id: 'mov-2027-1',
        companyId: demo.company.id,
        itemId: demo.items[0].id,
        sku: demo.items[0].sku,
        itemName: demo.items[0].name,
        unit: demo.items[0].unit,
        movementDate: '2027-01-01',
        direction: 'IN',
        reason: 'PURCHASE',
        referenceNo: 'PO-20270101',
        qty: 50,
        unitCost: 90_000,
        totalValue: 4_500_000,
        balanceAfter: 1_690,
        notes: 'Stok 2027',
      },
    ],
    { startDate: '2027-01-01', endDate: '2027-12-31' },
  );
  assert.equal(mov2027.totalQtyIn, 50);
  assert.equal(mov2027.totalValueIn, 4_500_000);
});

test('buildSubLedgerReport tracks partial & full AP (2101) / AR (1201) settlements, due alerts, and reconciles 100% with GL', () => {
  const po1: JournalEntry = {
    id: 'j-po-1',
    companyId: 'co-1',
    entryDate: '2026-12-20',
    dueDate: '2026-12-28', // Overdue relative to 2027-01-01
    referenceType: 'PURCHASE',
    referenceNo: 'PO-001',
    counterpartyName: 'PT Kopi Aceh',
    description: 'Pembelian tempo 1',
    lines: [
      { id: '1', accountCode: '1301', accountName: 'Persediaan', debit: 10_000_000, credit: 0 },
      { id: '2', accountCode: '2101', accountName: 'Utang Usaha', debit: 0, credit: 10_000_000 },
    ],
  };
  const po2: JournalEntry = {
    id: 'j-po-2',
    companyId: 'co-1',
    entryDate: '2027-01-01',
    dueDate: '2027-01-05', // Due within 7 days (4 days) relative to 2027-01-01
    referenceType: 'PURCHASE',
    referenceNo: 'PO-002',
    counterpartyName: 'CV Packaging Jaya',
    description: 'Pembelian tempo 2',
    lines: [
      { id: '3', accountCode: '1301', accountName: 'Persediaan', debit: 6_000_000, credit: 0 },
      { id: '4', accountCode: '2101', accountName: 'Utang Usaha', debit: 0, credit: 6_000_000 },
    ],
  };

  // Partial payment targeting PO-001 (Rp 4.000.000) + full settlement of PO-002 (Rp 6.000.000)
  const apPayPartialLines = buildPayablesSettlementJournalLines({ amount: 4_000_000, paymentMethod: 'BANK' });
  const apPay1: JournalEntry = {
    id: 'j-ap-1',
    companyId: 'co-1',
    entryDate: '2027-01-01',
    referenceType: 'AP_PAYMENT',
    referenceNo: 'PAY-001',
    settlementTargetId: 'j-po-1',
    counterpartyName: 'PT Kopi Aceh',
    description: 'Cicilan 1 PO-001',
    lines: apPayPartialLines.map((l, idx) => ({ id: `ap1-${idx}`, ...l })),
  };
  const apPayFullLines = buildPayablesSettlementJournalLines({ amount: 6_000_000, paymentMethod: 'CASH' });
  const apPay2: JournalEntry = {
    id: 'j-ap-2',
    companyId: 'co-1',
    entryDate: '2027-01-01',
    referenceType: 'AP_PAYMENT',
    referenceNo: 'PAY-002',
    settlementTargetId: 'j-po-2',
    counterpartyName: 'CV Packaging Jaya',
    description: 'Pelunasan PO-002',
    lines: apPayFullLines.map((l, idx) => ({ id: `ap2-${idx}`, ...l })),
  };

  const sale1: JournalEntry = {
    id: 'j-sale-1',
    companyId: 'co-1',
    entryDate: '2026-12-29',
    dueDate: '2027-01-04', // Due within 7 days (3 days)
    referenceType: 'SALE',
    referenceNo: 'INV-001',
    counterpartyName: 'Hotel Nusantara',
    description: 'Penjualan tempo',
    lines: [
      { id: '5', accountCode: '1201', accountName: 'Piutang Usaha', debit: 15_000_000, credit: 0 },
      { id: '6', accountCode: '4101', accountName: 'Penjualan', debit: 0, credit: 15_000_000 },
      { id: '7', accountCode: '5101', accountName: 'HPP', debit: 9_000_000, credit: 0 },
      { id: '8', accountCode: '1301', accountName: 'Persediaan', debit: 0, credit: 9_000_000 },
    ],
  };

  // Partial AR collection without explicit targetId -> FIFO auto-matches sale1
  const arPayLines = buildReceivablesSettlementJournalLines({ amount: 5_000_000, paymentMethod: 'BANK' });
  const arPay1: JournalEntry = {
    id: 'j-ar-1',
    companyId: 'co-1',
    entryDate: '2027-01-01',
    referenceType: 'AR_PAYMENT',
    referenceNo: 'RCV-001',
    counterpartyName: 'Hotel Nusantara',
    description: 'Termin 1 INV-001',
    lines: arPayLines.map((l, idx) => ({ id: `ar1-${idx}`, ...l })),
  };

  const allJournals = [po1, po2, apPay1, apPay2, sale1, arPay1];
  const payables = buildSubLedgerReport(allJournals, 'PAYABLE', '2027-01-01');
  const receivables = buildSubLedgerReport(allJournals, 'RECEIVABLE', '2027-01-01');

  // Verify AP report
  assert.equal(payables.totalOriginal, 16_000_000);
  assert.equal(payables.totalPaid, 10_000_000);
  assert.equal(payables.totalRemaining, 6_000_000);
  assert.equal(payables.glBalance, 6_000_000);
  assert.equal(payables.isReconciled, true);
  assert.equal(payables.openCount, 1);
  assert.equal(payables.overdueCount, 1);
  const po1Row = payables.items.find((i) => i.journalId === 'j-po-1')!;
  const po2Row = payables.items.find((i) => i.journalId === 'j-po-2')!;
  assert.equal(po1Row.status, 'PARTIAL');
  assert.equal(po1Row.remainingAmount, 6_000_000);
  assert.equal(po1Row.payments.length, 1);
  assert.equal(po2Row.status, 'PAID');
  assert.equal(po2Row.remainingAmount, 0);

  // Verify AR report
  assert.equal(receivables.totalOriginal, 15_000_000);
  assert.equal(receivables.totalPaid, 5_000_000);
  assert.equal(receivables.totalRemaining, 10_000_000);
  assert.equal(receivables.glBalance, 10_000_000);
  assert.equal(receivables.isReconciled, true);
  assert.equal(receivables.dueSoonCount, 1);
  assert.equal(receivables.items[0].status, 'PARTIAL');
  assert.equal(receivables.items[0].payments[0].isAutoMatched, true);
});

test('inventory low-stock notification badge ignores empty products, reorderPoint <= 0, and inactive SKUs', async () => {
  const { computeStockSummaryAndAlerts, countLowStockAlerts, canDeleteInventoryItem } = await import('./erp-engine.ts');

  // Empty item list produces 0 summaries and 0 alerts
  const emptySummaries = computeStockSummaryAndAlerts([], []);
  assert.equal(emptySummaries.length, 0);
  assert.equal(countLowStockAlerts(emptySummaries), 0);

  const items: InventoryItem[] = [
    { id: 'i-zero-min', companyId: 'c1', sku: 'SKU-NEW', name: 'Produk Baru Tanpa Batas', unit: 'Pcs', defaultSellingPrice: 25000, reorderPoint: 0 },
    { id: 'i-inactive', companyId: 'c1', sku: 'SKU-OLD', name: 'Produk Nonaktif', unit: 'Pcs', defaultSellingPrice: 15000, reorderPoint: 20, isActive: false },
    { id: 'i-active-low', companyId: 'c1', sku: 'SKU-LOW', name: 'Stok Menipis Aktif', unit: 'Box', defaultSellingPrice: 50000, reorderPoint: 5, isActive: true },
    { id: 'i-active-safe', companyId: 'c1', sku: 'SKU-SAFE', name: 'Stok Aman Aktif', unit: 'Pcs', defaultSellingPrice: 10000, reorderPoint: 5, isActive: true },
  ];
  const batches: InventoryBatch[] = [
    { id: 'b-low', companyId: 'c1', itemId: 'i-active-low', batchCode: 'B-1', receivedDate: '2027-01-01', qtyReceived: 5, qtyRemaining: 5, unitCost: 30000, referenceNo: 'PO-1' },
    { id: 'b-safe', companyId: 'c1', itemId: 'i-active-safe', batchCode: 'B-2', receivedDate: '2027-01-01', qtyReceived: 6, qtyRemaining: 6, unitCost: 5000, referenceNo: 'PO-2' },
  ];

  const summaries = computeStockSummaryAndAlerts(items, batches);
  assert.equal(countLowStockAlerts(summaries), 1);

  const newSummary = summaries.find((s) => s.item.id === 'i-zero-min')!;
  const inactiveSummary = summaries.find((s) => s.item.id === 'i-inactive')!;
  const lowSummary = summaries.find((s) => s.item.id === 'i-active-low')!;
  const safeSummary = summaries.find((s) => s.item.id === 'i-active-safe')!;

  assert.equal(newSummary.status, 'SAFE');
  assert.equal(newSummary.shortageQty, 0);
  assert.equal(inactiveSummary.status, 'SAFE');
  assert.equal(lowSummary.status, 'LOW_STOCK');
  assert.equal(safeSummary.status, 'SAFE');

  // Unused SKU (no batches, no movements) can be deleted; SKU with batch or movement cannot
  assert.equal(canDeleteInventoryItem('i-zero-min', batches, []).canDelete, true);
  assert.equal(canDeleteInventoryItem('i-active-low', batches, []).canDelete, false);
  assert.equal(
    canDeleteInventoryItem('i-zero-min', [], [
      {
        id: 'm1',
        companyId: 'c1',
        itemId: 'i-zero-min',
        sku: 'SKU-NEW',
        itemName: 'Produk Baru Tanpa Batas',
        unit: 'Pcs',
        movementDate: '2027-01-01',
        direction: 'IN',
        reason: 'PURCHASE',
        referenceNo: 'PO-X',
        qty: 1,
        unitCost: 1000,
        totalValue: 1000,
        balanceAfter: 1,
        notes: '',
        journalEntryId: 'j1',
      },
    ]).canDelete,
    false,
  );
});
