import test from 'node:test';
import assert from 'node:assert/strict';
import { computeQuickStartProgress } from './quickstart-guide';
import {
  BANK_STATEMENT_CSV_TEMPLATE,
  extractBankMutations,
  parseBankCsvTable,
  parseBankCurrencyAmount,
  parseIndonesianBankDate,
  reconcileBankMutations,
} from './bank-reconciliation';
import { createDemoWorkspace } from './erp-engine';
import { hasPermission } from './rbac';

test('Quick-start guide auto-detects 0/3, 1/3, 2/3, 3/3 and hides for completed or kasir', () => {
  const demo = createDemoWorkspace();
  const bareCompany = {
    ...demo.company,
    address: '',
    phone: '',
  };

  // 0/3 on brand-new tenant
  const p0 = computeQuickStartProgress({
    company: bareCompany,
    items: [],
    journals: [],
    userRole: 'owner',
  });
  assert.equal(p0.completedCount, 0);
  assert.equal(p0.visible, true);
  assert.equal(p0.allCompleted, false);

  // 1/3 after completing address/phone
  const p1 = computeQuickStartProgress({
    company: { ...bareCompany, phone: '08123456789' },
    items: [],
    journals: [],
    userRole: 'owner',
  });
  assert.equal(p1.completedCount, 1);
  assert.equal(p1.steps[0].completed, true);
  assert.equal(p1.steps[1].completed, false);
  assert.equal(p1.visible, true);

  // 2/3 after adding SKU or 3101 capital journal
  const p2 = computeQuickStartProgress({
    company: { ...bareCompany, address: 'Jl. Sudirman No. 1' },
    items: [demo.items[0]],
    journals: [],
    userRole: 'akuntan',
  });
  assert.equal(p2.completedCount, 2);
  assert.equal(p2.steps[1].completed, true);
  assert.equal(p2.visible, true);

  // Dismissed hides immediately
  const pDismissed = computeQuickStartProgress({
    company: bareCompany,
    items: [],
    journals: [],
    userRole: 'owner',
    dismissed: true,
  });
  assert.equal(pDismissed.visible, false);

  // Kasir never sees Quick-Start guide
  const pKasir = computeQuickStartProgress({
    company: bareCompany,
    items: [],
    journals: [],
    userRole: 'kasir',
  });
  assert.equal(pKasir.visible, false);

  // 3/3 auto-hides on full demo workspace
  const p3 = computeQuickStartProgress({
    company: demo.company,
    items: demo.items,
    journals: demo.journals,
    userRole: 'owner',
  });
  assert.equal(p3.completedCount, 3);
  assert.equal(p3.allCompleted, true);
  assert.equal(p3.visible, false);
});

test('Bank CSV parser handles semicolon delimiters, Indonesian/US amounts, BCA CR/DB and dates', () => {
  assert.equal(parseIndonesianBankDate('15/01/2027'), '2027-01-15');
  assert.equal(parseIndonesianBankDate('2027-01-05'), '2027-01-05');
  assert.equal(parseIndonesianBankDate('05/02', 2027), '2027-02-05');
  assert.equal(parseIndonesianBankDate('12 Jan 2027'), '2027-01-12');
  assert.equal(parseIndonesianBankDate('Saldo Awal'), null);

  assert.deepEqual(parseBankCurrencyAmount('1.500.000,00'), { amount: 1500000, embeddedType: undefined });
  assert.deepEqual(parseBankCurrencyAmount('2,450,000.00 CR'), { amount: 2450000, embeddedType: 'IN' });
  assert.deepEqual(parseBankCurrencyAmount('Rp 350.000 DB'), { amount: 350000, embeddedType: 'OUT' });
  assert.deepEqual(parseBankCurrencyAmount('(125.000)'), { amount: -125000, embeddedType: undefined });

  const bcaStyleCsv = [
    'No. Rekening;1234567890',
    'Tanggal;Keterangan;Jumlah;Mutasi',
    '15/01/2027;"TRSF E-BANKING CR PT KOPI";1500000,00;CR',
    '16/01/2027;"BIAYA ADM BANK";25.000,00;DB',
    'Saldo Akhir;;1475000,00;',
  ].join('\n');

  const table = parseBankCsvTable(bcaStyleCsv);
  assert.equal(table.delimiter, ';');
  assert.equal(table.headerRowIndex, 1);
  assert.equal(table.detectedMapping.amountMode, 'AMOUNT_WITH_TYPE');

  const mutations = extractBankMutations(table, table.detectedMapping, 2027);
  assert.equal(mutations.length, 2);
  assert.deepEqual(mutations[0].direction, 'IN');
  assert.equal(mutations[0].amount, 1500000);
  assert.deepEqual(mutations[1].direction, 'OUT');
  assert.equal(mutations[1].amount, 25000);

  // Also test shipped template
  const tplTable = parseBankCsvTable(BANK_STATEMENT_CSV_TEMPLATE);
  const tplMutations = extractBankMutations(tplTable, tplTable.detectedMapping, 2027);
  assert.equal(tplMutations.length, 4);
});

test('Bank reconciliation smart-matches GL 1102 within ±3 days, flags >3 days/open AR, and tracks summary', () => {
  const demo = createDemoWorkspace();
  // Demo has:
  // - dl-5 (2026-08-30) Bank 1102 credit 147,000,000 (OUT)
  // - dl-6 (2026-09-10) Bank 1102 debit 10,000,000 (IN)
  // - Open AR on INV-2026-074 (2026-06-25) 50,000,000
  const csv = [
    'Tanggal,Keterangan,Debit (Keluar),Kredit (Masuk)',
    '2026-09-11,"DIVIDEN PT MITRA (cocok +-1 hari)",0,10000000',
    '2026-09-05,"PEMBAYARAN BEBAN (selisih > 3 hari)",147000000,0',
    '2026-09-12,"PELUNASAN PIUTANG HORECA",0,50000000',
    '2026-09-15,"BIAYA ADMIN BANK BELUM DICATAT",35000,0',
  ].join('\n');

  const table = parseBankCsvTable(csv);
  const mutations = extractBankMutations(table, table.detectedMapping, 2026);
  const recon = reconcileBankMutations({
    mutations,
    journals: demo.journals,
    openReceivables: [
      {
        journalId: 'dl-4',
        type: 'RECEIVABLE',
        accountCode: '1201',
        referenceNo: 'INV-2026-074',
        referenceType: 'SALE',
        entryDate: '2026-06-25',
        dueDate: '2026-07-25',
        counterpartyName: 'Hotel & Cafe Nusantara Group',
        description: 'Penjualan B2B',
        originalAmount: 50000000,
        paidAmount: 0,
        remainingAmount: 50000000,
        status: 'UNPAID',
        isOverdue: true,
        isDueWithin7Days: false,
        daysUntilDue: -30,
        payments: [],
      },
    ],
    reconciledKeys: [mutations[0].rowKey],
  });

  assert.equal(recon.rows[0].status, 'MATCHED');
  assert.equal(recon.rows[0].reconciled, true);
  assert.equal(recon.rows[0].matchedJournal?.referenceNo, 'INC-2026-003');

  assert.equal(recon.rows[1].status, 'CHECK');
  assert.match(recon.rows[1].reason, /selisih tanggal/i);

  assert.equal(recon.rows[2].status, 'CHECK');
  assert.equal(recon.rows[2].subLedgerCandidate?.referenceNo, 'INV-2026-074');

  assert.equal(recon.rows[3].status, 'UNRECORDED');
  assert.equal(recon.rows[3].reconciled, false);

  assert.equal(recon.summary.totalMutations, 4);
  assert.equal(recon.summary.matchedCount, 1);
  assert.equal(recon.summary.checkCount, 2);
  assert.equal(recon.summary.unrecordedCount, 1);
  assert.equal(recon.summary.reconciledCount, 1);
  assert.equal(recon.summary.unrecordedAmount, 35000);
});

test('RBAC allows owner & akuntan for bank_reconciliation and blocks kasir', () => {
  assert.equal(hasPermission('owner', 'bank_reconciliation', 'view'), true);
  assert.equal(hasPermission('akuntan', 'bank_reconciliation', 'view'), true);
  assert.equal(hasPermission('kasir', 'bank_reconciliation', 'view'), false);
});
