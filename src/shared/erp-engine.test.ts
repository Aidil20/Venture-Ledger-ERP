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
