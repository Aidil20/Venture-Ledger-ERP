import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CALK_DEFAULT_ADDITIONAL_NOTES,
  CALK_EMPTY_INVENTORY_TEXT,
  CALK_EMPTY_PAYABLE_TEXT,
  CALK_EMPTY_RECEIVABLE_TEXT,
  buildCalkDocumentData,
  formatCalkPercentage,
} from './calk-builder.ts';
import type {
  BalanceSheetReport,
  CashFlowStatementReport,
  CompanyOwner,
  CompanyProfile,
  IncomeStatementReport,
  InventoryBatch,
  InventoryItem,
  JournalEntry,
  SubLedgerReport,
} from './erp-types.ts';

function makeBaseCompany(overrides: Partial<CompanyProfile> = {}): CompanyProfile {
  return {
    id: 'cmp-1',
    name: 'CV Nusantara Maju',
    entityType: 'CV',
    accountingStandard: 'SAK_EMKM',
    inventoryMethod: 'FIFO',
    taxRegime: 'UMKM_FINAL_05',
    npwp: '01.234.567.8-012.000',
    nitku: '',
    address: 'Jl. Merdeka No. 10, Bandung',
    email: '',
    phone: '08123456789',
    fiscalYearStartMonth: 1,
    ...overrides,
  };
}

function makeSubLedger(
  type: 'PAYABLE' | 'RECEIVABLE',
  remainingAmounts: number[],
): SubLedgerReport {
  return {
    type,
    accountCode: type === 'PAYABLE' ? '2101' : '1201',
    referenceDate: '2027-01-01',
    items: remainingAmounts.map((rem, idx) => ({
      journalId: `${type}-${idx}`,
      type,
      accountCode: type === 'PAYABLE' ? '2101' : '1201',
      entryDate: '2027-01-01',
      dueDate: '2027-01-31',
      referenceNo: `INV-${idx + 1}`,
      referenceType: type === 'PAYABLE' ? 'PURCHASE' : 'SALE',
      counterpartyName: `Pihak ${idx + 1}`,
      description: 'Transaksi',
      originalAmount: rem,
      paidAmount: 0,
      remainingAmount: rem,
      status: rem > 0 ? 'UNPAID' : 'PAID',
      daysUntilDue: 30,
      isOverdue: false,
      isDueWithin7Days: false,
      payments: [],
    })),
    totalOriginal: remainingAmounts.reduce((s, n) => s + n, 0),
    totalPaid: 0,
    totalRemaining: remainingAmounts.reduce((s, n) => s + n, 0),
    glBalance: remainingAmounts.reduce((s, n) => s + n, 0),
    isReconciled: true,
    difference: 0,
    openCount: remainingAmounts.filter((n) => n > 0).length,
    overdueCount: 0,
    dueSoonCount: 0,
    dueAlertCount: 0,
  };
}

function makeIncomeStatement(standard: 'SAK_EMKM' | 'SAK_EP'): IncomeStatementReport {
  return {
    standard,
    startDate: '2027-01-01',
    endDate: '2027-12-31',
    lines: [
      { reportCode: '4101', lineItem: 'Pendapatan Penjualan', category: 'REVENUE', amount: 15000000 },
      { reportCode: '5101', lineItem: 'Beban Pokok Penjualan (FIFO)', category: 'COGS', amount: 9000000 },
      { reportCode: '6101', lineItem: 'Beban Operasional', category: 'EXPENSE', amount: 2500000 },
    ],
    totalRevenue: 15000000,
    totalCogs: 9000000,
    grossProfit: 6000000,
    totalOperatingExpense: 2500000,
    totalTaxExpense: 0,
    netProfitBeforeTax: 3500000,
    netProfitAfterTax: 3500000,
  };
}

function makeBalanceSheet(standard: 'SAK_EMKM' | 'SAK_EP', opts?: { zeroSubLedgers?: boolean }): BalanceSheetReport {
  const zero = opts?.zeroSubLedgers ?? false;
  return {
    standard,
    asOfDate: '2027-12-31',
    assets: [
      { reportCode: '1101', lineItem: 'Kas Tunai', category: 'ASSET', amount: 5000000 },
      { reportCode: '1102', lineItem: 'Bank Operasional', category: 'ASSET', amount: 12000000 },
      ...(zero ? [] : [{ reportCode: '1201', lineItem: 'Piutang Usaha', category: 'ASSET' as const, amount: 3000000 }]),
      ...(zero ? [] : [{ reportCode: '1301', lineItem: 'Persediaan Barang Dagang', category: 'ASSET' as const, amount: 4500000 }]),
    ],
    liabilities: zero
      ? []
      : [{ reportCode: '2101', lineItem: 'Utang Usaha', category: 'LIABILITY', amount: 2000000 }],
    equity: [
      { reportCode: '3101', lineItem: 'Modal Disetor', category: 'EQUITY', amount: 19000000 },
      { reportCode: '3999', lineItem: 'Laba Tahun Berjalan', category: 'EQUITY', amount: 3500000 },
    ],
    totalAssets: zero ? 17000000 : 24500000,
    totalLiabilities: zero ? 0 : 2000000,
    totalEquity: 22500000,
    totalLiabilitiesAndEquity: zero ? 22500000 : 24500000,
    isBalanced: !zero,
    difference: zero ? -5500000 : 0,
  };
}

function makeCashFlow(standard: 'SAK_EMKM' | 'SAK_EP'): CashFlowStatementReport {
  return {
    standard,
    startDate: '2027-01-01',
    endDate: '2027-12-31',
    operatingLines: [],
    investingLines: [],
    financingLines: [],
    netOperatingCash: 1000000,
    netInvestingCash: 0,
    netFinancingCash: 16000000,
    netCashChange: 17000000,
    openingCashAndEquivalents: 0,
    endingCashAndEquivalents: 17000000,
    balanceSheetCashAndEquivalents: 17000000,
    isReconciled: true,
    difference: 0,
    cashEquivalentsBreakdown: [
      { code: '1101', name: 'Kas Tunai', openingBalance: 0, netChange: 5000000, endingBalance: 5000000 },
      { code: '1102', name: 'Bank Operasional', openingBalance: 0, netChange: 12000000, endingBalance: 12000000 },
    ],
  };
}

const SAMPLE_OWNERS: CompanyOwner[] = [
  {
    id: 'own-1',
    companyId: 'cmp-1',
    ownerName: 'Budi Santoso',
    ownerTaxType: 'WP_OP',
    role: 'Direktur Utama',
    profitSharePercentage: 60,
    capitalContribution: 11400000,
  },
  {
    id: 'own-2',
    companyId: 'cmp-1',
    ownerName: 'Siti Rahma',
    ownerTaxType: 'WP_OP',
    role: 'Komisaris',
    profitSharePercentage: 40,
    capitalContribution: 7600000,
  },
];

const SAMPLE_JOURNALS: JournalEntry[] = [
  {
    id: 'j-cap-1',
    companyId: 'cmp-1',
    entryDate: '2027-01-01',
    referenceType: 'OPENING',
    referenceNo: 'CAP-001',
    description: 'Setoran modal awal Budi',
    capitalOwnerId: 'own-1',
    capitalOwnerName: 'Budi Santoso',
    lines: [
      { id: 'jl-1', accountCode: '1102', accountName: 'Bank Operasional', debit: 11400000, credit: 0 },
      { id: 'jl-2', accountCode: '3101', accountName: 'Modal Disetor', debit: 0, credit: 11400000 },
    ],
  },
  {
    id: 'j-cap-2',
    companyId: 'cmp-1',
    entryDate: '2027-01-01',
    referenceType: 'MANUAL',
    referenceNo: 'CAP-002',
    description: 'Setoran modal Siti',
    capitalOwnerId: 'own-2',
    capitalOwnerName: 'Siti Rahma',
    lines: [
      { id: 'jl-3', accountCode: '1101', accountName: 'Kas Tunai', debit: 7600000, credit: 0 },
      { id: 'jl-4', accountCode: '3101', accountName: 'Modal Disetor', debit: 0, credit: 7600000 },
    ],
  },
];

const SAMPLE_ITEMS: InventoryItem[] = [
  { id: 'it-1', companyId: 'cmp-1', sku: 'SKU-A', name: 'Barang A', unit: 'pcs', defaultSellingPrice: 150000, reorderPoint: 5, isActive: true },
  { id: 'it-2', companyId: 'cmp-1', sku: 'SKU-B', name: 'Barang B', unit: 'pcs', defaultSellingPrice: 200000, reorderPoint: 3, isActive: true },
];

const SAMPLE_BATCHES: InventoryBatch[] = [
  { id: 'b-1', companyId: 'cmp-1', itemId: 'it-1', batchCode: 'B-001', receivedDate: '2027-01-01', qtyReceived: 30, qtyRemaining: 20, unitCost: 100000, referenceNo: 'PO-001' },
  { id: 'b-2', companyId: 'cmp-1', itemId: 'it-1', batchCode: 'B-002', receivedDate: '2027-01-02', qtyReceived: 10, qtyRemaining: 10, unitCost: 100000, referenceNo: 'PO-002' },
  { id: 'b-3', companyId: 'cmp-1', itemId: 'it-2', batchCode: 'B-003', receivedDate: '2027-01-02', qtyReceived: 10, qtyRemaining: 10, unitCost: 150000, referenceNo: 'PO-003' },
  { id: 'b-4', companyId: 'cmp-1', itemId: 'it-2', batchCode: 'B-004', receivedDate: '2026-12-01', qtyReceived: 5, qtyRemaining: 0, unitCost: 140000, referenceNo: 'PO-000' },
];

test('buildCalkDocumentData adapts narratives between SAK_EMKM and SAK_EP', () => {
  const emkm = buildCalkDocumentData({
    company: makeBaseCompany({ accountingStandard: 'SAK_EMKM' }),
    standard: 'SAK_EMKM',
    period: { label: 'Tahun Buku 2027', startDate: '2027-01-01', endDate: '2027-12-31', fiscalYear: 2027 },
    incomeStatement: makeIncomeStatement('SAK_EMKM'),
    balanceSheet: makeBalanceSheet('SAK_EMKM'),
    cashFlowStatement: makeCashFlow('SAK_EMKM'),
    items: SAMPLE_ITEMS,
    batches: SAMPLE_BATCHES,
    owners: SAMPLE_OWNERS,
    journals: SAMPLE_JOURNALS,
    payablesReport: makeSubLedger('PAYABLE', [2000000]),
    receivablesReport: makeSubLedger('RECEIVABLE', [3000000, 0]),
    printDateLabel: '01 Januari 2027',
  });

  const ep = buildCalkDocumentData({
    company: makeBaseCompany({ accountingStandard: 'SAK_EP' }),
    standard: 'SAK_EP',
    period: { label: 'Tahun Buku 2027', startDate: '2027-01-01', endDate: '2027-12-31', fiscalYear: 2027 },
    incomeStatement: makeIncomeStatement('SAK_EP'),
    balanceSheet: makeBalanceSheet('SAK_EP'),
    cashFlowStatement: makeCashFlow('SAK_EP'),
    items: SAMPLE_ITEMS,
    batches: SAMPLE_BATCHES,
    owners: SAMPLE_OWNERS,
    journals: SAMPLE_JOURNALS,
    payablesReport: makeSubLedger('PAYABLE', [2000000]),
    receivablesReport: makeSubLedger('RECEIVABLE', [3000000]),
    printDateLabel: '01 Januari 2027',
  });

  assert.equal(emkm.standardLabel, 'SAK EMKM');
  assert.match(emkm.policies[0].description, /SAK EMKM/);
  assert.match(emkm.policies[1].description, /biaya historis/i);
  assert.match(emkm.policies[2].description, /FIFO/);

  assert.equal(ep.standardLabel, 'SAK EP');
  assert.match(ep.policies[0].description, /SAK EP/);
  assert.match(ep.policies[1].description, /basis akrual/i);
});

test('buildCalkDocumentData omits blank identity rows and reconciles all financial figures', () => {
  const calk = buildCalkDocumentData({
    company: makeBaseCompany({
      email: '   ',
      nitku: '',
      businessSector: 'Perdagangan Bahan Bangunan',
      calkSignCity: 'Bandung',
    }),
    standard: 'SAK_EP',
    period: { label: 'Tahun Buku 2027', startDate: '2027-01-01', endDate: '2027-12-31', fiscalYear: 2027 },
    incomeStatement: makeIncomeStatement('SAK_EP'),
    balanceSheet: makeBalanceSheet('SAK_EP'),
    cashFlowStatement: makeCashFlow('SAK_EP'),
    items: SAMPLE_ITEMS,
    batches: SAMPLE_BATCHES,
    owners: SAMPLE_OWNERS,
    journals: SAMPLE_JOURNALS,
    payablesReport: makeSubLedger('PAYABLE', [2000000]),
    receivablesReport: makeSubLedger('RECEIVABLE', [2000000, 1000000, 0]),
    printDateLabel: '15 Januari 2027',
  });

  // Blank email & nitku omitted
  assert.equal(calk.entityRows.some((r) => r.label === 'Email'), false);
  assert.equal(calk.entityRows.some((r) => r.label === 'NITKU'), false);
  assert.equal(calk.entityRows.find((r) => r.label === 'Bidang Usaha')?.value, 'Perdagangan Bahan Bangunan');

  // Cash & Bank matches 1101 + 1102
  assert.equal(calk.totalCashAndBank, 17000000);
  assert.equal(calk.cashAndBankRows.length, 2);

  // Receivables matches 1201 + open invoice count excludes 0-remaining invoice
  assert.equal(calk.receivablesBalance, 3000000);
  assert.equal(calk.receivablesUnpaidCount, 2);
  assert.equal(calk.receivablesEmptyNote, null);

  // FIFO inventory matches active batches (qtyRemaining > 0)
  assert.equal(calk.inventoryGlBalance, 4500000);
  assert.equal(calk.inventoryCurrentFifoValue, 4500000);
  assert.equal(calk.inventoryRegisteredSkuCount, 2);
  assert.equal(calk.inventoryTotalUnits, 40);
  assert.equal(calk.inventoryActiveBatchCount, 3);
  assert.equal(calk.inventoryIsCurrentSnapshotDifferent, false);

  // Payables matches 2101
  assert.equal(calk.payablesBalance, 2000000);
  assert.equal(calk.payablesUnpaidCount, 1);

  // Capital matches 3101 & owner totals
  assert.equal(calk.capitalGlBalance, 19000000);
  assert.equal(calk.totalOwnerCapital, 19000000);
  assert.equal(calk.capitalTotalPct, 100);
  assert.equal(calk.ownerRows[0].ownerName, 'Budi Santoso');
  assert.equal(calk.ownerRows[0].capitalContribution, 11400000);

  // P&L exact reconciliation
  assert.equal(calk.totalRevenue, 15000000);
  assert.equal(calk.totalCogs, 9000000);
  assert.equal(calk.grossProfit, 6000000);
  assert.equal(calk.totalOperatingExpense, 2500000);
  assert.equal(calk.netProfitBeforeTax, 3500000);

  // Default notes & signature fallback to first owner
  assert.equal(calk.isDefaultAdditionalNotes, true);
  assert.equal(calk.additionalNotes, CALK_DEFAULT_ADDITIONAL_NOTES);
  assert.equal(calk.signDateLine, 'Bandung, 15 Januari 2027');
  assert.equal(calk.signName, 'Budi Santoso');
  assert.equal(calk.signRole, 'Direktur Utama');
});

test('buildCalkDocumentData handles zero-balance sub-ledgers and custom overrides', () => {
  const calk = buildCalkDocumentData({
    company: makeBaseCompany(),
    standard: 'SAK_EMKM',
    period: { label: 'Januari 2027', startDate: '2027-01-01', endDate: '2027-01-31', fiscalYear: 2027 },
    incomeStatement: makeIncomeStatement('SAK_EMKM'),
    balanceSheet: makeBalanceSheet('SAK_EMKM', { zeroSubLedgers: true }),
    cashFlowStatement: makeCashFlow('SAK_EMKM'),
    items: [],
    batches: [],
    owners: SAMPLE_OWNERS,
    journals: SAMPLE_JOURNALS,
    payablesReport: makeSubLedger('PAYABLE', []),
    receivablesReport: makeSubLedger('RECEIVABLE', []),
    customOverrides: {
      calkAdditionalNotes: 'Perusahaan membuka cabang baru pada Februari 2027.',
      calkSignCity: 'Surabaya',
      calkSignName: 'Andi Wijaya',
      calkSignRole: 'Kuasa Direksi',
    },
    printDateLabel: '31 Januari 2027',
  });

  assert.equal(calk.receivablesEmptyNote, CALK_EMPTY_RECEIVABLE_TEXT);
  assert.equal(calk.payablesEmptyNote, CALK_EMPTY_PAYABLE_TEXT);
  assert.equal(calk.inventoryEmptyNote, CALK_EMPTY_INVENTORY_TEXT);
  assert.equal(calk.isDefaultAdditionalNotes, false);
  assert.equal(calk.additionalNotes, 'Perusahaan membuka cabang baru pada Februari 2027.');
  assert.equal(calk.signDateLine, 'Surabaya, 31 Januari 2027');
  assert.equal(calk.signName, 'Andi Wijaya');
  assert.equal(calk.signRole, 'Kuasa Direksi');
  assert.equal(formatCalkPercentage(60), '60,00%');
});

test('buildCalkDocumentData preserves real GL balances for 1201/1301/2101/3101 under SAK_EMKM aggregation', () => {
  const accounts = [
    { id: 'a1', companyId: 'cmp-1', code: '1102', name: 'Bank Operasional', category: 'ASSET' as const, normalBalance: 'DEBIT' as const, fiscalRuleCode: 'NONE' },
    { id: 'a2', companyId: 'cmp-1', code: '1201', name: 'Piutang Usaha', category: 'ASSET' as const, normalBalance: 'DEBIT' as const, fiscalRuleCode: 'NONE' },
    { id: 'a3', companyId: 'cmp-1', code: '1301', name: 'Persediaan', category: 'ASSET' as const, normalBalance: 'DEBIT' as const, fiscalRuleCode: 'NONE' },
    { id: 'a4', companyId: 'cmp-1', code: '2101', name: 'Utang Usaha', category: 'LIABILITY' as const, normalBalance: 'CREDIT' as const, fiscalRuleCode: 'NONE' },
    { id: 'a5', companyId: 'cmp-1', code: '3101', name: 'Modal Disetor', category: 'EQUITY' as const, normalBalance: 'CREDIT' as const, fiscalRuleCode: 'NONE' },
  ];
  const journals: JournalEntry[] = [
    ...SAMPLE_JOURNALS,
    {
      id: 'j-ar',
      companyId: 'cmp-1',
      entryDate: '2027-01-10',
      referenceType: 'SALE',
      referenceNo: 'INV-1',
      description: 'Piutang',
      lines: [
        { id: 'l1', accountCode: '1201', accountName: 'Piutang Usaha', debit: 5000000, credit: 0 },
        { id: 'l2', accountCode: '2101', accountName: 'Utang Usaha', debit: 0, credit: 2000000 },
        { id: 'l3', accountCode: '1301', accountName: 'Persediaan', debit: 3000000, credit: 0 },
        { id: 'l4', accountCode: '1102', accountName: 'Bank Operasional', debit: 0, credit: 6000000 },
      ],
    },
  ];
  // Simulated SAK_EMKM aggregated balance sheet (no 1201/1301/2101/3101 codes!)
  const emkmBalanceSheet: BalanceSheetReport = {
    standard: 'SAK_EMKM',
    asOfDate: '2027-12-31',
    assets: [{ reportCode: '1100', lineItem: 'Aset Lancar', category: 'ASSET', amount: 21000000 }],
    liabilities: [{ reportCode: '2100', lineItem: 'Liabilitas Jp. Pendek', category: 'LIABILITY', amount: 2000000 }],
    equity: [{ reportCode: '3100', lineItem: 'Modal', category: 'EQUITY', amount: 19000000 }],
    totalAssets: 21000000,
    totalLiabilities: 2000000,
    totalEquity: 19000000,
    totalLiabilitiesAndEquity: 21000000,
    isBalanced: true,
    difference: 0,
  };

  const calk = buildCalkDocumentData({
    company: makeBaseCompany({ accountingStandard: 'SAK_EMKM' }),
    standard: 'SAK_EMKM',
    period: { label: 'Tahun Buku 2027', startDate: '2027-01-01', endDate: '2027-12-31', fiscalYear: 2027 },
    accounts,
    incomeStatement: makeIncomeStatement('SAK_EMKM'),
    balanceSheet: emkmBalanceSheet,
    cashFlowStatement: makeCashFlow('SAK_EMKM'),
    items: SAMPLE_ITEMS,
    batches: SAMPLE_BATCHES,
    owners: SAMPLE_OWNERS,
    journals,
    payablesReport: makeSubLedger('PAYABLE', [2000000]),
    receivablesReport: makeSubLedger('RECEIVABLE', [5000000]),
    printDateLabel: '31 Desember 2027',
  });

  assert.equal(calk.receivablesBalance, 5000000);
  assert.equal(calk.inventoryGlBalance, 3000000);
  assert.equal(calk.payablesBalance, 2000000);
  assert.equal(calk.capitalGlBalance, 19000000);
  assert.equal(calk.receivablesEmptyNote, null);
  assert.equal(calk.payablesEmptyNote, null);
  assert.match(calk.pnlSectionHeading, /4000, 5000, 6100/);
});
