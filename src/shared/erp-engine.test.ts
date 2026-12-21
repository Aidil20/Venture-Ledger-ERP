import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertBalancedJournal,
  buildSaleJournalLines,
  computeFifoConsumption,
  computeVEquityDistribution,
  createDemoWorkspace,
  generateBalanceSheet,
  generateIncomeStatement,
  runVTaxFiscalReconciliation,
} from './erp-engine.ts';
import type { InventoryBatch } from './erp-types.ts';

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
  const debtFreeJournals = [demo.journals[demo.journals.length - 1]]; // OPENING only (420M cash+bank, 0 debt)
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



