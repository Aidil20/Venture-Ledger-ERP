import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluatePasswordStrength,
  mapFirebaseAuthError,
  needsEmailVerification,
  normalizeEmail,
} from './auth-helpers.ts';
import {
  canAddActiveMember,
  canModifyTargetMember,
  getDefaultNavForRole,
  hasPermission,
} from './rbac.ts';
import {
  buildWaMeUrl,
  buildWaReminderMessage,
  computeReceiptPaymentSummary,
  formatDisplayPhoneID,
  normalizeIndonesianPhone,
} from './billing-docs.ts';

test('Auth helpers: Indonesian error mapping never leaks raw Firebase error codes', () => {
  assert.equal(
    mapFirebaseAuthError({ code: 'auth/email-already-in-use' }),
    'Email ini sudah terdaftar. Silakan masuk atau gunakan Lupa Kata Sandi.',
  );
  assert.equal(
    mapFirebaseAuthError({ code: 'auth/invalid-credential' }),
    'Email atau kata sandi tidak sesuai.',
  );
  assert.equal(
    mapFirebaseAuthError({ code: 'auth/wrong-password' }),
    'Email atau kata sandi tidak sesuai.',
  );
  assert.equal(
    mapFirebaseAuthError({ code: 'auth/too-many-requests' }),
    'Terlalu banyak percobaan. Silakan tunggu beberapa menit lalu coba lagi.',
  );
  assert.equal(
    mapFirebaseAuthError(new Error('Firebase: Error (auth/network-request-failed).')),
    'Koneksi internet bermasalah. Silakan coba lagi.',
  );
  assert.equal(normalizeEmail('  Admin@VentureAM.id '), 'admin@ventuream.id');
});

test('Auth helpers: password strength and verification gate behavior', () => {
  assert.equal(evaluatePasswordStrength('abc123').isValidLength, false);
  assert.equal(evaluatePasswordStrength('abcdefgh').score, 1);
  assert.equal(evaluatePasswordStrength('Abcd1234').score, 2);
  assert.equal(evaluatePasswordStrength('Abcd1234!').score, 3);

  assert.equal(
    needsEmailVerification({
      emailVerified: false,
      providerData: [{ providerId: 'password' }],
    }),
    true,
  );
  assert.equal(
    needsEmailVerification({
      emailVerified: true,
      providerData: [{ providerId: 'password' }],
    }),
    false,
  );
  assert.equal(
    needsEmailVerification({
      emailVerified: false,
      providerData: [{ providerId: 'google.com' }],
    }),
    false,
  );
});

test('RBAC: role permissions enforce Owner, Akuntan, and Kasir boundaries', () => {
  // Owner gets everything
  assert.equal(hasPermission('owner', 'team', 'manage'), true);
  assert.equal(hasPermission('owner', 'billing', 'manage'), true);
  assert.equal(hasPermission('owner', 'equity', 'create'), true);

  // Akuntan: accounting full, POS read-only, no equity/billing/settings/team
  assert.equal(hasPermission('akuntan', 'dashboard', 'view'), true);
  assert.equal(hasPermission('akuntan', 'journals', 'create'), true);
  assert.equal(hasPermission('akuntan', 'reports', 'export'), true);
  assert.equal(hasPermission('akuntan', 'tax', 'export'), true);
  assert.equal(hasPermission('akuntan', 'sales', 'view'), true);
  assert.equal(hasPermission('akuntan', 'sales', 'print'), true);
  assert.equal(hasPermission('akuntan', 'sales', 'create'), false);
  assert.equal(hasPermission('akuntan', 'equity', 'view'), false);
  assert.equal(hasPermission('akuntan', 'billing', 'view'), false);
  assert.equal(hasPermission('akuntan', 'settings', 'view'), false);
  assert.equal(hasPermission('akuntan', 'team', 'view'), false);

  // Kasir: POS + stock-out only + receivables 1201 only; blocked from accounting/reports/payables/settings
  assert.equal(getDefaultNavForRole('kasir'), 'sales');
  assert.equal(hasPermission('kasir', 'sales', 'create'), true);
  assert.equal(hasPermission('kasir', 'sales', 'print'), true);
  assert.equal(hasPermission('kasir', 'inventory', 'view'), true);
  assert.equal(hasPermission('kasir', 'inventory', 'stock_out'), true);
  assert.equal(hasPermission('kasir', 'inventory', 'delete'), false);
  assert.equal(hasPermission('kasir', 'inventory', 'edit_min_stock'), false);
  assert.equal(hasPermission('kasir', 'payables_receivables', 'view'), true);
  assert.equal(hasPermission('kasir', 'payables_receivables', 'settle_receivable'), true);
  assert.equal(hasPermission('kasir', 'payables_receivables', 'remind_wa'), true);
  assert.equal(hasPermission('kasir', 'payables_receivables', 'view_payable'), false);
  assert.equal(hasPermission('kasir', 'payables_receivables', 'settle_payable'), false);
  assert.equal(hasPermission('kasir', 'dashboard', 'view'), false);
  assert.equal(hasPermission('kasir', 'journals', 'view'), false);
  assert.equal(hasPermission('kasir', 'reports', 'view'), false);
  assert.equal(hasPermission('kasir', 'equity', 'view'), false);
});

test('RBAC: quota limits and self-protection checks', () => {
  const trialQuota = canAddActiveMember(
    [{ status: 'active' }],
    { isProActive: true, isTrial: true },
  );
  assert.equal(trialQuota.allowed, false);
  assert.equal(trialQuota.maxSeats, 1);

  const proQuotaAvailable = canAddActiveMember(
    [{ status: 'active' }, { status: 'invited' }, { status: 'disabled' }],
    { isProActive: true, isTrial: false },
  );
  assert.equal(proQuotaAvailable.allowed, true);
  assert.equal(proQuotaAvailable.usedSeats, 2);
  assert.equal(proQuotaAvailable.remainingSeats, 3);

  const proQuotaFull = canAddActiveMember(
    [
      { status: 'active' },
      { status: 'active' },
      { status: 'active' },
      { status: 'invited' },
      { status: 'active' },
    ],
    { isProActive: true, isTrial: false },
  );
  assert.equal(proQuotaFull.allowed, false);

  assert.equal(
    canModifyTargetMember('uid-owner', { uid: 'uid-owner', role: 'owner' }, 'remove').allowed,
    false,
  );
  assert.equal(
    canModifyTargetMember('uid-owner', { uid: 'uid-staff', role: 'kasir' }, 'change_role').allowed,
    true,
  );
});

test('Billing docs: Indonesian phone normalization, wa.me URL, and receipt change calculation', () => {
  assert.equal(normalizeIndonesianPhone('0812-3456-7890'), '6281234567890');
  assert.equal(normalizeIndonesianPhone('+62 812.3456.7890'), '6281234567890');
  assert.equal(normalizeIndonesianPhone('81234567890'), '6281234567890');
  assert.equal(normalizeIndonesianPhone('abc'), null);
  assert.equal(formatDisplayPhoneID('081234567890'), '+6281234567890');

  const msg = buildWaReminderMessage({
    companyName: 'PT Nusantara Kopi',
    customerName: 'Bapak Budi',
    invoiceNo: 'INV-20270101-001',
    remainingAmount: 1500000,
    dueDate: '2027-01-10',
    isOverdue: true,
    daysUntilDue: -3,
    bankName: 'BCA',
    bankAccountNo: '1234567890',
    bankAccountHolder: 'PT Nusantara Kopi',
  });
  assert.match(msg, /INV-20270101-001/);
  assert.match(msg, /1\.500\.000/);
  assert.match(msg, /lewat.*3 hari/i);
  assert.match(msg, /BCA: \*1234567890\*/);

  const waUrl = buildWaMeUrl('0812-3456-7890', msg);
  assert.ok(waUrl?.startsWith('https://wa.me/6281234567890?text='));

  const cashSummary = computeReceiptPaymentSummary({
    totalAmount: 135000,
    paymentMethod: 'CASH',
    cashReceived: 150000,
  });
  assert.equal(cashSummary.changeAmount, 15000);
  assert.equal(cashSummary.statusLabel, 'LUNAS');

  const creditSummary = computeReceiptPaymentSummary({
    totalAmount: 135000,
    paymentMethod: 'CREDIT',
  });
  assert.equal(creditSummary.remainingAmount, 135000);
  assert.equal(creditSummary.statusLabel, 'BELUM LUNAS');
});
