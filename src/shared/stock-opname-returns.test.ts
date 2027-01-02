import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCoaTemplate,
  buildPurchaseReturnJournalLines,
  buildSaleReturnableLines,
  buildSalesReturnJournalLines,
  buildSubLedgerReport,
  computeStockOpnamePlan,
  ensureTemplateAccounts,
} from './erp-engine';
import { hasPermission } from './rbac';
import type {
  ChartOfAccount,
  InventoryBatch,
  InventoryItem,
  JournalEntry,
  StockMovementRecord,
} from './erp-types';

const sampleItem: InventoryItem = {
  id: 'item-1',
  companyId: 'co-1',
  sku: 'KOPI-01',
  name: 'Kopi Arabika 1Kg',
  unit: 'Kg',
  defaultSellingPrice: 150_000,
  reorderPoint: 10,
  isActive: true,
};

const sampleBatches: InventoryBatch[] = [
  {
    id: 'b-1',
    companyId: 'co-1',
    itemId: 'item-1',
    batchCode: 'BCH-001',
    receivedDate: '2027-01-01',
    qtyReceived: 20,
    qtyRemaining: 10,
    unitCost: 80_000,
    referenceNo: 'PO-001',
  },
  {
    id: 'b-2',
    companyId: 'co-1',
    itemId: 'item-1',
    batchCode: 'BCH-002',
    receivedDate: '2027-01-05',
    qtyReceived: 15,
    qtyRemaining: 15,
    unitCost: 100_000,
    referenceNo: 'PO-002',
  },
];

test('computeStockOpnamePlan shortage consumes oldest FIFO layers and balances D 6107 / K 1301', () => {
  // System qty = 25, physical = 12 -> shortage 13 (10 @ 80k + 3 @ 100k = 1.100.000)
  const plan = computeStockOpnamePlan({
    item: sampleItem,
    batches: sampleBatches,
    physicalQty: 12,
    opnameReason: 'DAMAGED',
  });
  assert.equal(plan.error, null);
  assert.equal(plan.noChange, false);
  assert.equal(plan.direction, 'OUT');
  assert.equal(plan.movementReason, 'DAMAGED');
  assert.equal(plan.systemQty, 25);
  assert.equal(plan.varianceQty, -13);
  assert.equal(plan.balanceAfter, 12);
  assert.equal(plan.totalValue, 1_100_000);
  assert.equal(plan.allocations.length, 2);
  assert.equal(plan.allocations[0].batchId, 'b-1');
  assert.equal(plan.allocations[0].qtyUsed, 10);
  assert.equal(plan.allocations[1].batchId, 'b-2');
  assert.equal(plan.allocations[1].qtyUsed, 3);
  assert.equal(plan.journalLines[0].accountCode, '6107');
  assert.equal(plan.journalLines[0].debit, 1_100_000);
  assert.equal(plan.journalLines[1].accountCode, '1301');
  assert.equal(plan.journalLines[1].credit, 1_100_000);
});

test('computeStockOpnamePlan lost variance uses ADJUSTMENT_OUT and surplus uses last batch unit cost', () => {
  const lost = computeStockOpnamePlan({
    item: sampleItem,
    batches: sampleBatches,
    physicalQty: 20,
    opnameReason: 'LOST_VARIANCE',
  });
  assert.equal(lost.movementReason, 'ADJUSTMENT_OUT');
  assert.equal(lost.totalValue, 400_000); // 5 * 80k

  const surplus = computeStockOpnamePlan({
    item: sampleItem,
    batches: sampleBatches,
    physicalQty: 30,
    opnameReason: 'SURPLUS_CORRECTION',
  });
  assert.equal(surplus.error, null);
  assert.equal(surplus.direction, 'IN');
  assert.equal(surplus.movementReason, 'ADJUSTMENT_IN');
  assert.equal(surplus.varianceQty, 5);
  assert.equal(surplus.unitCost, 100_000); // latest batch b-2
  assert.equal(surplus.totalValue, 500_000);
  assert.equal(surplus.journalLines[0].accountCode, '1301');
  assert.equal(surplus.journalLines[0].debit, 500_000);
  assert.equal(surplus.journalLines[1].accountCode, '4203');
  assert.equal(surplus.journalLines[1].credit, 500_000);
});

test('computeStockOpnamePlan handles zero variance and negative physical qty validation', () => {
  const exact = computeStockOpnamePlan({
    item: sampleItem,
    batches: sampleBatches,
    physicalQty: 25,
    opnameReason: 'DAMAGED',
  });
  assert.equal(exact.noChange, true);
  assert.equal(exact.error, null);

  const invalid = computeStockOpnamePlan({
    item: sampleItem,
    batches: sampleBatches,
    physicalQty: -2,
    opnameReason: 'DAMAGED',
  });
  assert.ok(invalid.error);
});

test('computeStockOpnamePlan surplus requires estimated cost when no prior batch exists', () => {
  const plan = computeStockOpnamePlan({
    item: sampleItem,
    batches: [],
    physicalQty: 5,
    opnameReason: 'SURPLUS_CORRECTION',
  });
  assert.ok(plan.error);

  const withEst = computeStockOpnamePlan({
    item: sampleItem,
    batches: [],
    physicalQty: 5,
    opnameReason: 'SURPLUS_CORRECTION',
    estimatedUnitCost: 75_000,
  });
  assert.equal(withEst.error, null);
  assert.equal(withEst.totalValue, 375_000);
});

test('sales return journal lines and remaining returnable qty calculation', () => {
  const linesCredit = buildSalesReturnJournalLines(300_000, 180_000, 'CREDIT');
  assert.equal(linesCredit.length, 4);
  assert.equal(linesCredit[0].accountCode, '4102');
  assert.equal(linesCredit[0].debit, 300_000);
  assert.equal(linesCredit[1].accountCode, '1201');
  assert.equal(linesCredit[1].credit, 300_000);
  assert.equal(linesCredit[2].accountCode, '1301');
  assert.equal(linesCredit[2].debit, 180_000);
  assert.equal(linesCredit[3].accountCode, '5101');
  assert.equal(linesCredit[3].credit, 180_000);

  const saleJournal: JournalEntry = {
    id: 'jrn-sale-1',
    companyId: 'co-1',
    entryDate: '2027-01-10',
    referenceType: 'SALE',
    referenceNo: 'INV-001',
    description: 'Penjualan kredit',
    lineItems: [
      { sku: 'KOPI-01', itemName: 'Kopi Arabika 1Kg', qty: 10, unit: 'Kg', unitPrice: 150_000 },
    ],
    lines: [
      { id: 'l1', accountCode: '1201', accountName: 'Piutang Usaha', debit: 1_500_000, credit: 0 },
      { id: 'l2', accountCode: '4101', accountName: 'Penjualan Barang Dagang', debit: 0, credit: 1_500_000 },
      { id: 'l3', accountCode: '5101', accountName: 'Beban Pokok Penjualan (HPP FIFO)', debit: 800_000, credit: 0 },
      { id: 'l4', accountCode: '1301', accountName: 'Persediaan Barang Dagang (FIFO)', debit: 0, credit: 800_000 },
    ],
  };

  const movs: StockMovementRecord[] = [
    {
      id: 'm1',
      companyId: 'co-1',
      itemId: 'item-1',
      sku: 'KOPI-01',
      itemName: 'Kopi Arabika 1Kg',
      unit: 'Kg',
      movementDate: '2027-01-10',
      direction: 'OUT',
      reason: 'SALE',
      referenceNo: 'INV-001',
      qty: 10,
      unitCost: 80_000,
      totalValue: 800_000,
      balanceAfter: 15,
      notes: '',
      journalEntryId: 'jrn-sale-1',
    },
    {
      id: 'm2',
      companyId: 'co-1',
      itemId: 'item-1',
      sku: 'KOPI-01',
      itemName: 'Kopi Arabika 1Kg',
      unit: 'Kg',
      movementDate: '2027-01-11',
      direction: 'IN',
      reason: 'RETURN_IN',
      referenceNo: 'RJL-001',
      qty: 3,
      unitCost: 80_000,
      totalValue: 240_000,
      balanceAfter: 18,
      notes: 'Retur faktur INV-001',
      journalEntryId: 'jrn-ret-1',
      sourceJournalId: 'jrn-sale-1',
    },
  ];

  const returnable = buildSaleReturnableLines(saleJournal, [sampleItem], movs, sampleBatches);
  assert.equal(returnable.length, 1);
  assert.equal(returnable[0].soldQty, 10);
  assert.equal(returnable[0].returnedQty, 3);
  assert.equal(returnable[0].remainingQty, 7);
  assert.equal(returnable[0].unitCogs, 80_000);
});

test('purchase return journal lines and same-day AR/AP sub-ledger offset reconciliation', () => {
  const prLines = buildPurchaseReturnJournalLines(250_000, 'CREDIT');
  assert.equal(prLines[0].accountCode, '2101');
  assert.equal(prLines[0].debit, 250_000);
  assert.equal(prLines[1].accountCode, '1301');
  assert.equal(prLines[1].credit, 250_000);

  const journals: JournalEntry[] = [
    {
      id: 'po-j1',
      companyId: 'co-1',
      entryDate: '2027-01-12',
      referenceType: 'PURCHASE',
      referenceNo: 'PO-100',
      description: 'Pembelian tempo',
      counterpartyName: 'PT Supplier',
      lines: [
        { id: '1', accountCode: '1301', accountName: 'Persediaan Barang Dagang (FIFO)', debit: 1_000_000, credit: 0 },
        { id: '2', accountCode: '2101', accountName: 'Utang Usaha', debit: 0, credit: 1_000_000 },
      ],
    },
    {
      id: 'ret-po-j1',
      companyId: 'co-1',
      entryDate: '2027-01-12',
      referenceType: 'PURCHASE_RETURN',
      referenceNo: 'RBL-100',
      description: 'Retur pembelian PO-100',
      settlementTargetId: 'po-j1',
      lines: [
        { id: '3', accountCode: '2101', accountName: 'Utang Usaha', debit: 250_000, credit: 0 },
        { id: '4', accountCode: '1301', accountName: 'Persediaan Barang Dagang (FIFO)', debit: 0, credit: 250_000 },
      ],
    },
  ];
  const apReport = buildSubLedgerReport(journals, 'PAYABLE', '2027-01-15');
  assert.equal(apReport.isReconciled, true);
  assert.equal(apReport.totalRemaining, 750_000);
  assert.equal(apReport.items[0].status, 'PARTIAL');
});

test('RBAC restricts opname, sales return, and purchase return to owner & akuntan only', () => {
  assert.equal(hasPermission('owner', 'inventory', 'opname'), true);
  assert.equal(hasPermission('akuntan', 'inventory', 'opname'), true);
  assert.equal(hasPermission('kasir', 'inventory', 'opname'), false);

  assert.equal(hasPermission('owner', 'sales', 'return'), true);
  assert.equal(hasPermission('akuntan', 'sales', 'return'), true);
  assert.equal(hasPermission('kasir', 'sales', 'return'), false);

  assert.equal(hasPermission('owner', 'purchases', 'return'), true);
  assert.equal(hasPermission('akuntan', 'purchases', 'return'), true);
  assert.equal(hasPermission('kasir', 'purchases', 'return'), false);
});

test('ensureTemplateAccounts injects missing 4203 and 6107 accounts for older companies', () => {
  const legacyAccounts: ChartOfAccount[] = buildCoaTemplate('PT_UMUM')
    .filter((a) => a.code !== '4203' && a.code !== '6107')
    .map((a, i) => ({ id: `acc-${i}`, companyId: 'co-1', ...a }));
  const synced = ensureTemplateAccounts(legacyAccounts, 'PT_UMUM', 'co-1');
  assert.ok(synced.some((a) => a.code === '4203'));
  assert.ok(synced.some((a) => a.code === '6107'));
});
