import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatFirestoreCloudError,
  inspectSaleBatchRuleMismatch,
  isPermissionDeniedError,
  sanitizeJournalReferenceNo,
} from './auth-helpers.ts';
import {
  buildCapitalContributionJournalLines,
  computeFifoConsumption,
} from './erp-engine.ts';

test('isPermissionDeniedError detects Firebase error codes and permission messages', () => {
  assert.equal(isPermissionDeniedError({ code: 'permission-denied' }), true);
  assert.equal(isPermissionDeniedError({ code: 'firestore/permission-denied' }), true);
  assert.equal(
    isPermissionDeniedError(new Error('Missing or insufficient permissions.')),
    true,
  );
  assert.equal(isPermissionDeniedError({ code: 'unavailable' }), false);
  assert.equal(isPermissionDeniedError(null), false);
});

test('formatFirestoreCloudError surfaces specific email verification message when emailVerified is false', () => {
  const jsonErr = new Error(
    JSON.stringify({
      error: 'Missing or insufficient permissions.',
      operationType: 'create',
      path: 'users/uid1/companies/comp1/journals/jrn-1',
      authInfo: { userId: 'uid1', emailVerified: false },
    }),
  );
  const formattedJson = formatFirestoreCloudError(jsonErr, 'Fallback');
  assert.match(formattedJson, /emailVerified = false/);
  assert.match(formattedJson, /VentureLedger ERP/);

  const rawErr = new Error('Email akun Anda belum terverifikasi (emailVerified = false).');
  assert.match(formatFirestoreCloudError(rawErr, 'Fallback'), /emailVerified = false/);

  const permErr = new Error(
    JSON.stringify({
      error: 'Missing or insufficient permissions.',
      operationType: 'create',
      path: 'users/uid1/companies/comp1/journals/jrn-1',
      authInfo: { userId: 'uid1', emailVerified: true },
    }),
  );
  const formattedPerm = formatFirestoreCloudError(permErr, 'Fallback');
  assert.match(formattedPerm, /create pada users\/uid1\/companies\/comp1\/journals\/jrn-1/);

  assert.match(
    formatFirestoreCloudError(new Error('Quota exceeded.'), 'Fallback'),
    /Kuota akses database/,
  );
  assert.equal(formatFirestoreCloudError('', 'Fallback'), 'Fallback');
});

test('sanitizeJournalReferenceNo validates min 2 chars and generates fallback when blank', () => {
  assert.equal(sanitizeJournalReferenceNo(' MOD-2027-01 '), 'MOD-2027-01');
  const generated = sanitizeJournalReferenceNo('   ', 'MOD');
  assert.match(generated, /^MOD-\d{6}$/);
  assert.throws(
    () => sanitizeJournalReferenceNo('A', 'MOD'),
    /minimal 2 karakter/,
  );
  const longRef = sanitizeJournalReferenceNo('X'.repeat(80), 'MOD');
  assert.equal(longRef.length, 60);
});

test('buildCapitalContributionJournalLines builds balanced lines for cash, bank, and split deposits', () => {
  const cashOnly = buildCapitalContributionJournalLines({
    cashAmount: 5_000_000,
    bankAmount: 0,
    capitalAccountName: 'Modal Disetor',
  });
  assert.equal(cashOnly.length, 2);
  assert.deepEqual(
    cashOnly.map((l) => [l.accountCode, l.debit, l.credit]),
    [
      ['1101', 5_000_000, 0],
      ['3101', 0, 5_000_000],
    ],
  );

  const bankOnly = buildCapitalContributionJournalLines({
    cashAmount: 0,
    bankAmount: 10_000_000,
  });
  assert.equal(bankOnly.length, 2);
  assert.deepEqual(
    bankOnly.map((l) => [l.accountCode, l.debit, l.credit]),
    [
      ['1102', 10_000_000, 0],
      ['3101', 0, 10_000_000],
    ],
  );

  const split = buildCapitalContributionJournalLines({
    cashAmount: 2_500_000,
    bankAmount: 7_500_000,
  });
  assert.equal(split.length, 3);
  const sumDebit = split.reduce((s, l) => s + l.debit, 0);
  const sumCredit = split.reduce((s, l) => s + l.credit, 0);
  assert.equal(sumDebit, 10_000_000);
  assert.equal(sumCredit, 10_000_000);
});

test('computeFifoConsumption never increases qtyRemaining above existing batch balance due to rounding', () => {
  const result = computeFifoConsumption(
    [
      {
        id: 'bch-legacy-1',
        companyId: 'co-1',
        itemId: 'item-1',
        batchCode: 'BCH-LEGACY-01',
        receivedDate: '2026-12-01',
        qtyReceived: 1.006,
        qtyRemaining: 1.006,
        unitCost: 10_000,
        referenceNo: 'PUR-001',
      },
    ],
    0.0001,
  );
  assert.equal(result.updatedBatches.length, 1);
  assert.ok(
    result.updatedBatches[0].qtyRemaining <= 1.006,
    `Expected qtyRemaining <= 1.006, got ${result.updatedBatches[0].qtyRemaining}`,
  );
  assert.ok(result.updatedBatches[0].qtyRemaining >= 0);
});

test('formatFirestoreCloudError preserves descriptive batch target paths', () => {
  const batchErr = new Error(
    JSON.stringify({
      error: 'Missing or insufficient permissions.',
      operationType: 'write',
      path: 'users/uid1/companies/co-1 [batch: batches/bch-1, journals/jrn-1, stockMovements/mov-1]',
      authInfo: { userId: 'uid1', emailVerified: true },
    }),
  );
  const formatted = formatFirestoreCloudError(batchErr, 'Fallback');
  assert.match(formatted, /batches\/bch-1/);
  assert.match(formatted, /journals\/jrn-1/);
  assert.match(formatted, /stockMovements\/mov-1/);
});

test('inspectSaleBatchRuleMismatch detects expired trial, locked period, extra batch keys, and qty drift', () => {
  const issues = inspectSaleBatchRuleMismatch({
    uid: 'uid-1',
    companyId: 'co-1',
    entryDate: '2027-01-02',
    companyExists: true,
    companyData: {
      ownerUid: 'uid-1',
      subscription: { status: 'TRIAL' },
    },
    companyExpiresAtMs: Date.parse('2026-12-31T00:00:00.000Z'),
    yearLocked: false,
    monthLocked: true,
    batchChecks: [
      {
        batchId: 'bch-1',
        exists: true,
        data: {
          ownerUid: 'uid-1',
          companyId: 'co-1',
          itemId: 'itm-1',
          batchCode: 'BCH-1',
          receivedDate: '2027-01-02',
          qtyReceived: 10,
          qtyRemaining: 5,
          unitCost: 1000,
          referenceNo: 'PO-01',
          createdAt: {},
          legacyExtra: true,
        },
        incomingQtyRemaining: 6,
      },
    ],
    journalDoc: {
      entryDate: '2027-01-02',
      referenceNo: 'INV-01',
      description: 'Test',
      lines: [
        { accountCode: '1102', debit: 100, credit: 0 },
        { accountCode: '4101', debit: 0, credit: 100 },
      ],
      lineItems: [{ qty: 1, unitPrice: 100 }],
    },
    nowMs: Date.parse('2027-01-02T09:00:00.000Z'),
  });
  assert.ok(issues.some((i) => i.startsWith('subscription_expired(')));
  assert.ok(issues.includes('locked_month(M-2027-01)'));
  assert.ok(issues.some((i) => i.startsWith('batch_extra_keys(bch-1:legacyExtra)')));
  assert.ok(issues.some((i) => i.startsWith('batch_incoming_gt_existing(bch-1:6>5)')));

  const clean = inspectSaleBatchRuleMismatch({
    uid: 'uid-1',
    companyId: 'co-1',
    entryDate: '2027-01-02',
    companyExists: true,
    companyData: {
      ownerUid: 'uid-1',
      subscription: { status: 'TRIAL' },
    },
    companyExpiresAtMs: Date.parse('2027-01-04T00:00:00.000Z'),
    yearLocked: false,
    monthLocked: false,
    batchChecks: [
      {
        batchId: 'bch-1',
        exists: true,
        data: {
          ownerUid: 'uid-1',
          companyId: 'co-1',
          itemId: 'itm-1',
          batchCode: 'BCH-1',
          receivedDate: '2027-01-02',
          qtyReceived: 10,
          qtyRemaining: 10,
          unitCost: 1000,
          referenceNo: 'PO-01',
          createdAt: {},
        },
        incomingQtyRemaining: 8,
      },
    ],
    journalDoc: {
      entryDate: '2027-01-02',
      referenceNo: 'INV-01',
      description: 'Test',
      lines: [
        { accountCode: '1102', debit: 100, credit: 0 },
        { accountCode: '4101', debit: 0, credit: 100 },
      ],
      lineItems: [{ qty: 2, unitPrice: 50 }],
    },
    nowMs: Date.parse('2027-01-02T09:00:00.000Z'),
  });
  assert.deepEqual(clean, []);
});
