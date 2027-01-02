import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PERIOD_LOCK_ERROR_MESSAGE,
  buildLockedPeriodId,
  findLockedPeriodForDate,
  formatLockedPeriodLabel,
  getPeriodLockErrorMessage,
  isDateInLockedPeriod,
  sortLockedPeriods,
  validateLockedPeriodInput,
} from './period-lock';
import {
  buildBackupExcelSheets,
  buildBackupFilename,
  buildBackupSummaryCsv,
  buildTenantBackupPayload,
} from './backup-export';
import { createDemoWorkspace } from './erp-engine';
import { hasPermission } from './rbac';
import type { LockedPeriodRecord } from './erp-types';

test('period lock IDs, labels, and validation', () => {
  assert.equal(buildLockedPeriodId('YEAR', 2026), 'Y-2026');
  assert.equal(buildLockedPeriodId('MONTH', 2027, 1), 'M-2027-01');
  assert.equal(buildLockedPeriodId('MONTH', 2027, 12), 'M-2027-12');

  assert.equal(formatLockedPeriodLabel('YEAR', 2026), 'Tahun Buku 2026');
  assert.equal(formatLockedPeriodLabel('MONTH', 2027, 1), 'Januari 2027');

  assert.equal(validateLockedPeriodInput('YEAR', 2026, 0), null);
  assert.equal(validateLockedPeriodInput('MONTH', 2027, 1), null);
  assert.notEqual(validateLockedPeriodInput('YEAR', 1999, 0), null);
  assert.notEqual(validateLockedPeriodInput('MONTH', 2027, 13), null);
});

test('period lock date matching prioritizes YEAR lock and blocks MONTH lock', () => {
  const locks: LockedPeriodRecord[] = [
    {
      id: 'M-2027-01',
      companyId: 'co-1',
      scope: 'MONTH',
      year: 2027,
      month: 1,
      label: 'Januari 2027',
      lockedByUid: 'u-owner',
      lockedByRole: 'owner',
    },
    {
      id: 'Y-2026',
      companyId: 'co-1',
      scope: 'YEAR',
      year: 2026,
      month: 0,
      label: 'Tahun Buku 2026',
      lockedByUid: 'u-owner',
      lockedByRole: 'owner',
    },
  ];

  assert.equal(isDateInLockedPeriod('2026-06-15', locks), true);
  assert.equal(findLockedPeriodForDate('2026-12-31', locks)?.id, 'Y-2026');
  assert.equal(isDateInLockedPeriod('2027-01-01', locks), true);
  assert.equal(findLockedPeriodForDate('2027-01-20', locks)?.id, 'M-2027-01');
  assert.equal(isDateInLockedPeriod('2027-02-01', locks), false);
  assert.equal(findLockedPeriodForDate('invalid', locks), null);

  const errMsg = getPeriodLockErrorMessage(locks[0]);
  assert.ok(errMsg.startsWith(PERIOD_LOCK_ERROR_MESSAGE));
  assert.ok(errMsg.includes('Januari 2027'));

  const sorted = sortLockedPeriods([
    { ...locks[0], id: 'M-2027-02', month: 2, label: 'Februari 2027' },
    locks[1],
    locks[0],
  ]);
  assert.deepEqual(
    sorted.map((s) => s.id),
    ['M-2027-02', 'M-2027-01', 'Y-2026'],
  );
});

test('RBAC permissions for period lock and backup', () => {
  assert.equal(hasPermission('owner', 'reports', 'lock_period'), true);
  assert.equal(hasPermission('owner', 'reports', 'unlock_period'), true);
  assert.equal(hasPermission('owner', 'settings', 'backup'), true);

  assert.equal(hasPermission('akuntan', 'reports', 'lock_period'), true);
  assert.equal(hasPermission('akuntan', 'reports', 'unlock_period'), false);
  assert.equal(hasPermission('akuntan', 'settings', 'backup'), false);

  assert.equal(hasPermission('kasir', 'reports', 'lock_period'), false);
  assert.equal(hasPermission('kasir', 'reports', 'unlock_period'), false);
  assert.equal(hasPermission('kasir', 'settings', 'backup'), false);
});

test('backup payload, filename, CSV, and Excel sheet builders include full tenant data', () => {
  const demo = createDemoWorkspace();
  const sampleLocks: LockedPeriodRecord[] = [
    {
      id: 'Y-2026',
      companyId: demo.company.id,
      scope: 'YEAR',
      year: 2026,
      month: 0,
      label: 'Tahun Buku 2026',
      reason: 'Audit selesai',
      lockedByUid: 'demo-owner',
      lockedByName: 'Budi Santoso',
      lockedByRole: 'owner',
    },
  ];

  const fixedDate = new Date('2027-01-02T10:00:00.000Z');
  assert.equal(buildBackupFilename('json', fixedDate), 'backup-ventureledger-2027-01-02.json');
  assert.equal(buildBackupFilename('xlsx', fixedDate), 'backup-ventureledger-2027-01-02.xlsx');
  assert.equal(buildBackupFilename('csv', fixedDate), 'backup-ventureledger-2027-01-02.csv');

  const payload = buildTenantBackupPayload({
    company: demo.company,
    accounts: demo.accounts,
    owners: demo.owners,
    items: demo.items,
    batches: demo.batches,
    stockMovements: demo.stockMovements,
    journals: demo.journals,
    closings: demo.closingHistory,
    lockedPeriods: sampleLocks,
    exportedBy: 'owner@example.com',
    exportedAt: fixedDate,
  });

  assert.equal(payload.appName, 'VentureLedger ERP');
  assert.equal(payload.company.id, demo.company.id);
  assert.equal(payload.summary.totalItems, demo.items.length);
  assert.equal(payload.summary.totalJournals, demo.journals.length);
  assert.equal(payload.summary.totalLockedPeriods, 1);
  assert.ok(payload.derived.assetsSnapshot.length > 0);

  const csv = buildBackupSummaryCsv(payload);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('Tanggal,No_Referensi,Jenis_Transaksi'));
  assert.ok(csv.includes('INV-2026-074'));

  const sheets = buildBackupExcelSheets(payload);
  const sheetNames = sheets.map((s) => s.sheetName);
  assert.ok(sheetNames.includes('Ringkasan_Profil'));
  assert.ok(sheetNames.includes('SKU_Produk'));
  assert.ok(sheetNames.includes('Layer_FIFO'));
  assert.ok(sheetNames.includes('Jurnal_Umum'));
  assert.ok(sheetNames.includes('Utang_Piutang'));
  assert.ok(sheetNames.includes('Aset_Neraca'));
  assert.ok(sheetNames.includes('Pemilik_Modal'));
  assert.ok(sheetNames.includes('Periode_Terkunci'));
  assert.ok(sheets.every((s) => s.sheetName.length <= 31));
});
