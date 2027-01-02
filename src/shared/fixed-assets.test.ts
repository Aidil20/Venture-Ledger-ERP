import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFixedAssetAcquisitionJournalLines,
  computeFixedAssetSnapshot,
  computeMonthlyDepreciationPlan,
  computeStraightLineMonthlyDepreciation,
  getDepreciationPostingDate,
  validateFixedAssetInput,
} from './fixed-assets';
import {
  buildCoaTemplate,
  createDemoWorkspace,
  ensureTemplateAccounts,
  generateBalanceSheet,
  generateIncomeStatement,
  buildSubLedgerReport,
} from './erp-engine';
import { buildCalkDocumentData } from './calk-builder';
import { hasPermission } from './rbac';
import type { FixedAssetRecord, JournalEntry } from './erp-types';

test('computeStraightLineMonthlyDepreciation & snapshot cap at residual value', () => {
  // (80,000,000 - 8,000,000) / 60 = 1,200,000 / month
  assert.equal(computeStraightLineMonthlyDepreciation(80_000_000, 8_000_000, 60), 1_200_000);
  // Default residual = 0 -> 12,000,000 / 12 = 1,000,000 / month
  assert.equal(computeStraightLineMonthlyDepreciation(12_000_000, 0, 12), 1_000_000);

  const asset: FixedAssetRecord = {
    id: 'fa-1',
    companyId: 'cmp-1',
    assetName: 'Laptop Akuntansi Pro',
    category: 'PERALATAN',
    acquisitionDate: '2027-01-05',
    acquisitionCost: 12_000_000,
    residualValue: 0,
    usefulLifeMonths: 12,
    depreciationMethod: 'STRAIGHT_LINE',
    purchaseSource: 'BANK',
    accumulatedDepreciation: 3_000_000,
    lastDepreciatedPeriod: '2027-03',
    depreciatedPeriods: ['2027-01', '2027-02', '2027-03'],
  };

  const snap = computeFixedAssetSnapshot(asset);
  assert.equal(snap.depreciableAmount, 12_000_000);
  assert.equal(snap.monthlyDepreciation, 1_000_000);
  assert.equal(snap.netBookValue, 9_000_000);
  assert.equal(snap.remainingDepreciable, 9_000_000);
  assert.equal(snap.remainingMonths, 9);
  assert.equal(snap.progressPct, 25);
  assert.equal(snap.isFullyDepreciated, false);
});

test('validateFixedAssetInput rejects invalid cost, residual > cost, or invalid months', () => {
  assert.ok(
    validateFixedAssetInput({
      assetName: '',
      category: 'PERALATAN',
      acquisitionDate: '2027-01-10',
      acquisitionCost: 5_000_000,
      residualValue: 0,
      usefulLifeMonths: 24,
      purchaseSource: 'BANK',
    }),
  );
  assert.ok(
    validateFixedAssetInput({
      assetName: 'Mobil Box',
      category: 'KENDARAAN',
      acquisitionDate: '2027-01-10',
      acquisitionCost: 100_000_000,
      residualValue: 120_000_000,
      usefulLifeMonths: 48,
      purchaseSource: 'BANK',
    }),
  );
  assert.equal(
    validateFixedAssetInput({
      assetName: 'Mobil Box',
      category: 'KENDARAAN',
      acquisitionDate: '2027-01-10',
      acquisitionCost: 100_000_000,
      residualValue: 10_000_000,
      usefulLifeMonths: 48,
      purchaseSource: 'PAYABLE',
    }),
    null,
  );
});

test('buildFixedAssetAcquisitionJournalLines posts D 1501 / K source or skips for OPENING', () => {
  const accounts = buildCoaTemplate('PT_UMUM').map((t, idx) => ({
    id: `acc-${idx}`,
    companyId: 'cmp-1',
    ...t,
  }));

  const bankLines = buildFixedAssetAcquisitionJournalLines({
    assetName: 'Printer Laser',
    acquisitionCost: 6_000_000,
    purchaseSource: 'BANK',
    accounts,
  });
  assert.equal(bankLines.length, 2);
  assert.deepEqual(bankLines[0], {
    accountCode: '1501',
    accountName: 'Aset Tetap',
    debit: 6_000_000,
    credit: 0,
  });
  assert.deepEqual(bankLines[1], {
    accountCode: '1102',
    accountName: 'Bank Operasional',
    debit: 0,
    credit: 6_000_000,
  });

  const payableLines = buildFixedAssetAcquisitionJournalLines({
    assetName: 'Armada Pickup',
    acquisitionCost: 180_000_000,
    purchaseSource: 'PAYABLE',
    accounts,
  });
  assert.equal(payableLines[1].accountCode, '2101');
  assert.equal(payableLines[1].credit, 180_000_000);

  const openingLines = buildFixedAssetAcquisitionJournalLines({
    assetName: 'Saldo Awal Gudang',
    acquisitionCost: 250_000_000,
    purchaseSource: 'OPENING',
    accounts,
  });
  assert.equal(openingLines.length, 0);
});

test('computeMonthlyDepreciationPlan generates balanced D 6105 / K 1502 journal and enforces strict idempotency', () => {
  const accounts = buildCoaTemplate('PT_UMUM').map((t, idx) => ({
    id: `acc-${idx}`,
    companyId: 'cmp-1',
    ...t,
  }));

  const assets: FixedAssetRecord[] = [
    {
      id: 'fa-1',
      companyId: 'cmp-1',
      assetName: 'Mesin Press',
      category: 'MESIN',
      acquisitionDate: '2027-01-03',
      acquisitionCost: 24_000_000,
      residualValue: 0,
      usefulLifeMonths: 24,
      depreciationMethod: 'STRAIGHT_LINE',
      purchaseSource: 'BANK',
      accumulatedDepreciation: 0,
      lastDepreciatedPeriod: null,
      depreciatedPeriods: [],
    },
    {
      id: 'fa-future',
      companyId: 'cmp-1',
      assetName: 'Rak Gudang Baru',
      category: 'PERALATAN',
      acquisitionDate: '2027-03-01',
      acquisitionCost: 12_000_000,
      residualValue: 0,
      usefulLifeMonths: 12,
      depreciationMethod: 'STRAIGHT_LINE',
      purchaseSource: 'CASH',
      accumulatedDepreciation: 0,
      lastDepreciatedPeriod: null,
      depreciatedPeriods: [],
    },
  ];

  const planJan = computeMonthlyDepreciationPlan({
    assets,
    journals: [],
    periodKey: '2027-01',
    accounts,
  });

  assert.equal(planJan.alreadyPosted, false);
  assert.equal(planJan.postingDate, '2027-01-31');
  assert.equal(planJan.referenceNo, 'DEP-202701');
  assert.equal(planJan.eligibleItems.length, 1);
  assert.equal(planJan.skippedAssetsCount, 1);
  assert.equal(planJan.totalDepreciation, 1_000_000);
  assert.deepEqual(planJan.journalLines, [
    { accountCode: '6105', accountName: 'Beban Penyusutan Aset Tetap', debit: 1_000_000, credit: 0 },
    { accountCode: '1502', accountName: 'Akumulasi Penyusutan Aset Tetap', debit: 0, credit: 1_000_000 },
  ]);

  // Simulate posted journal and updated asset -> running 2027-01 again MUST be blocked!
  const postedJournal: JournalEntry = {
    id: 'j-dep-1',
    companyId: 'cmp-1',
    entryDate: planJan.postingDate,
    referenceType: 'DEPRECIATION',
    referenceNo: planJan.referenceNo,
    description: 'Penyusutan Bulanan Januari 2027',
    lines: planJan.journalLines.map((l, idx) => ({ id: `jl-${idx}`, ...l })),
  };

  const duplicatePlan = computeMonthlyDepreciationPlan({
    assets: [
      {
        ...assets[0],
        accumulatedDepreciation: 1_000_000,
        lastDepreciatedPeriod: '2027-01',
        depreciatedPeriods: ['2027-01'],
      },
      assets[1],
    ],
    journals: [postedJournal],
    periodKey: '2027-01',
    accounts,
  });

  assert.equal(duplicatePlan.alreadyPosted, true);
  assert.equal(duplicatePlan.eligibleItems.length, 0);
  assert.equal(duplicatePlan.totalDepreciation, 0);

  // Also test per-asset period guard even if journal array doesn't have the entry
  const assetGuardPlan = computeMonthlyDepreciationPlan({
    assets: [
      {
        ...assets[0],
        accumulatedDepreciation: 1_000_000,
        lastDepreciatedPeriod: '2027-01',
        depreciatedPeriods: ['2027-01'],
      },
    ],
    journals: [],
    periodKey: '2027-01',
    accounts,
  });
  assert.equal(assetGuardPlan.eligibleItems.length, 0);
  assert.equal(getDepreciationPostingDate('2028-02'), '2028-02-29'); // leap year check
});

test('Fixed assets sync end-to-end with Neraca (1501 & 1502), Laba Rugi (6105), SubLedger (2101), and CALK', () => {
  const demo = createDemoWorkspace();
  const accounts = ensureTemplateAccounts(demo.accounts, demo.company.entityType, demo.company.id);

  // Add a 24,000,000 asset bought on credit (PAYABLE -> 2101)
  const assetCreditLines = buildFixedAssetAcquisitionJournalLines({
    assetName: 'Mesin Pengemas Otomatis',
    acquisitionCost: 24_000_000,
    purchaseSource: 'PAYABLE',
    accounts,
  });
  const assetCreditJournal: JournalEntry = {
    id: 'j-fa-credit',
    companyId: demo.company.id,
    entryDate: '2026-11-05',
    referenceType: 'FIXED_ASSET',
    referenceNo: 'AST-2026-002',
    description: 'Perolehan Mesin Pengemas Otomatis (Kredit)',
    counterpartyName: 'PT Mesin Nusantara',
    dueDate: '2026-12-05',
    lines: assetCreditLines.map((l, i) => ({ id: `ac-${i}`, ...l })),
  };

  // Run depreciation for 2026-11 on demo asset (80jt - 8jt / 60 = 1.2jt) + credit asset (24jt / 24 = 1jt) = 2.2jt
  const creditAsset: FixedAssetRecord = {
    id: 'fa-credit-1',
    companyId: demo.company.id,
    assetName: 'Mesin Pengemas Otomatis',
    category: 'MESIN',
    acquisitionDate: '2026-11-05',
    acquisitionCost: 24_000_000,
    residualValue: 0,
    usefulLifeMonths: 24,
    depreciationMethod: 'STRAIGHT_LINE',
    purchaseSource: 'PAYABLE',
    accumulatedDepreciation: 0,
    lastDepreciatedPeriod: null,
    depreciatedPeriods: [],
  };

  const depPlan = computeMonthlyDepreciationPlan({
    assets: [...demo.fixedAssets, creditAsset],
    journals: [...demo.journals, assetCreditJournal],
    periodKey: '2026-11',
    accounts,
  });
  assert.equal(depPlan.totalDepreciation, 2_200_000);

  const depJournal: JournalEntry = {
    id: 'j-dep-202611',
    companyId: demo.company.id,
    entryDate: depPlan.postingDate,
    referenceType: 'DEPRECIATION',
    referenceNo: depPlan.referenceNo,
    description: 'Beban Penyusutan Bulanan November 2026',
    lines: depPlan.journalLines.map((l, i) => ({ id: `dl-${i}`, ...l })),
  };

  const allJournals = [...demo.journals, assetCreditJournal, depJournal];
  const isEp = generateIncomeStatement(accounts, allJournals, 'SAK_EP', '2026-01-01', '2026-12-31');
  const bsEp = generateBalanceSheet(accounts, allJournals, 'SAK_EP', '2026-01-01', '2026-12-31');
  const bsEmkm = generateBalanceSheet(accounts, allJournals, 'SAK_EMKM', '2026-01-01', '2026-12-31');

  // Verify 6105 in Laba Rugi
  const depExpenseLine = isEp.lines.find((l) => l.reportCode === '6105');
  assert.equal(depExpenseLine?.amount, 2_200_000);

  // Verify 1501 (104M) & 1502 (-2.2M) in SAK EP Balance Sheet and balanced check!
  assert.equal(bsEp.isBalanced, true);
  assert.equal(bsEp.assets.find((a) => a.reportCode === '1501')?.amount, 104_000_000);
  assert.equal(bsEp.assets.find((a) => a.reportCode === '1502')?.amount, -2_200_000);

  // Verify SAK EMKM nets 1501 & 1502 into 1600 Aset Tetap (Neto) = 101.8M and stays balanced!
  assert.equal(bsEmkm.isBalanced, true);
  assert.equal(bsEmkm.assets.find((a) => a.reportCode === '1600')?.amount, 101_800_000);

  // Verify Payable 2101 includes AST-2026-002 and reconciles cleanly
  const payables = buildSubLedgerReport(allJournals, 'PAYABLE', '2026-12-31');
  assert.equal(payables.isReconciled, true);
  assert.ok(payables.items.some((item) => item.referenceNo === 'AST-2026-002'));

  // Verify CALK reflects 1501, 1502, Net Book Value, and 6105
  const calk = buildCalkDocumentData({
    company: demo.company,
    standard: 'SAK_EP',
    period: { label: 'Tahun Buku 2026', startDate: '2026-01-01', endDate: '2026-12-31', fiscalYear: 2026 },
    accounts,
    incomeStatement: isEp,
    balanceSheet: bsEp,
    cashFlowStatement: {
      standard: 'SAK_EP',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      operatingLines: [],
      investingLines: [],
      financingLines: [],
      netOperatingCash: 0,
      netInvestingCash: 0,
      netFinancingCash: 0,
      netCashChange: 0,
      openingCashAndEquivalents: 0,
      endingCashAndEquivalents: 0,
      cashEquivalentsBreakdown: [{ code: '1102', name: 'Bank Operasional', openingBalance: 0, netChange: 0, endingBalance: 500_000_000 }],
      balanceSheetCashAndEquivalents: 500_000_000,
      isReconciled: true,
      difference: 0,
    },
    items: demo.items,
    batches: demo.batches,
    fixedAssets: [
      { ...demo.fixedAssets[0], accumulatedDepreciation: 1_200_000, lastDepreciatedPeriod: '2026-11', depreciatedPeriods: ['2026-11'] },
      { ...creditAsset, accumulatedDepreciation: 1_000_000, lastDepreciatedPeriod: '2026-11', depreciatedPeriods: ['2026-11'] },
    ],
    owners: demo.owners,
    journals: allJournals,
    payablesReport: payables,
    receivablesReport: buildSubLedgerReport(allJournals, 'RECEIVABLE', '2026-12-31'),
  });

  assert.equal(calk.fixedAssetGrossBalance, 104_000_000);
  assert.equal(calk.fixedAssetAccumDepBalance, 2_200_000);
  assert.equal(calk.fixedAssetNetBookValue, 101_800_000);
  assert.equal(calk.fixedAssetDepreciationExpensePeriod, 2_200_000);
  assert.equal(calk.fixedAssetRows.length, 2);
});

test('RBAC blocks kasir from fixed_assets while allowing owner and akuntan', () => {
  assert.equal(hasPermission('owner', 'fixed_assets', 'view'), true);
  assert.equal(hasPermission('owner', 'fixed_assets', 'create'), true);
  assert.equal(hasPermission('akuntan', 'fixed_assets', 'view'), true);
  assert.equal(hasPermission('akuntan', 'fixed_assets', 'create'), true);
  assert.equal(hasPermission('kasir', 'fixed_assets', 'view'), false);
  assert.equal(hasPermission('kasir', 'fixed_assets', 'create'), false);
});
