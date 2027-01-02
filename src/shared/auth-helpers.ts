export interface PasswordStrengthResult {
  isValidLength: boolean;
  hasLettersAndDigits: boolean;
  hasUpperAndSymbol: boolean;
  score: 0 | 1 | 2 | 3;
  label: 'Terlalu pendek' | 'Lemah' | 'Sedang' | 'Kuat';
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function evaluatePasswordStrength(password: string): PasswordStrengthResult {
  const isValidLength = password.length >= 8;
  const hasLower = /[a-z]/.test(password);
  const hasUpper = /[A-Z]/.test(password);
  const hasDigit = /[0-9]/.test(password);
  const hasSymbol = /[^a-zA-Z0-9]/.test(password);

  const hasLettersAndDigits = (hasLower || hasUpper) && hasDigit;
  const hasUpperAndSymbol = hasUpper && (hasSymbol || password.length >= 12);

  if (!isValidLength) {
    return {
      isValidLength: false,
      hasLettersAndDigits,
      hasUpperAndSymbol,
      score: 0,
      label: 'Terlalu pendek',
    };
  }

  let score: 1 | 2 | 3 = 1;
  if (hasLettersAndDigits && (hasUpper || hasSymbol || password.length >= 10)) {
    score = 2;
  }
  if (hasLower && hasUpper && hasDigit && (hasSymbol || password.length >= 12)) {
    score = 3;
  }

  const label = score === 3 ? 'Kuat' : score === 2 ? 'Sedang' : 'Lemah';

  return {
    isValidLength: true,
    hasLettersAndDigits,
    hasUpperAndSymbol,
    score,
    label,
  };
}

export function extractFirebaseAuthCode(error: unknown): string {
  if (!error) return '';
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string') return code.trim();
  }
  const msg = error instanceof Error ? error.message : String(error);
  const match = msg.match(/\((auth\/[a-z0-9-]+)\)/i) ?? msg.match(/(auth\/[a-z0-9-]+)/i);
  return match ? match[1].toLowerCase() : '';
}

export function mapFirebaseAuthError(error: unknown): string {
  const code = extractFirebaseAuthCode(error);
  switch (code) {
    case 'auth/email-already-in-use':
      return 'Email ini sudah terdaftar. Silakan masuk atau gunakan Lupa Kata Sandi.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Email atau kata sandi tidak sesuai.';
    case 'auth/invalid-email':
      return 'Format email tidak valid.';
    case 'auth/weak-password':
      return 'Kata sandi minimal 8 karakter.';
    case 'auth/too-many-requests':
      return 'Terlalu banyak percobaan. Silakan tunggu beberapa menit lalu coba lagi.';
    case 'auth/network-request-failed':
      return 'Koneksi internet bermasalah. Silakan coba lagi.';
    case 'auth/operation-not-allowed':
      return 'Login email belum diaktifkan pada server.';
    case 'auth/popup-closed-by-user':
      return 'Jendela login Google ditutup sebelum proses selesai.';
    case 'auth/popup-blocked':
      return 'Pop-up login diblokir oleh browser. Izinkan pop-up lalu coba lagi.';
    case 'auth/user-disabled':
      return 'Akun Anda sedang dinonaktifkan.';
    case 'auth/requires-recent-login':
      return 'Sesi login terlalu lama. Silakan keluar dan masuk kembali.';
    default:
      return 'Terjadi kendala saat memproses autentikasi. Silakan coba lagi.';
  }
}

export function needsEmailVerification(
  user: {
    emailVerified?: boolean;
    providerData?: Array<{ providerId?: string | null }> | null;
  } | null,
): boolean {
  if (!user) return false;
  if (user.emailVerified === true) return false;
  const providers = user.providerData ?? [];
  const hasGoogle = providers.some((p) => p?.providerId === 'google.com');
  if (hasGoogle) return false;
  const hasPassword = providers.some((p) => p?.providerId === 'password');
  return hasPassword || !user.emailVerified;
}

export function isPermissionDeniedError(error: unknown): boolean {
  if (!error) return false;
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = String((error as { code?: unknown }).code ?? '').toLowerCase();
    if (code === 'permission-denied' || code.endsWith('/permission-denied')) {
      return true;
    }
  }
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    msg.includes('permission-denied') ||
    msg.includes('missing or insufficient permissions')
  );
}

export function formatFirestoreCloudError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  if (raw.includes('Quota exceeded')) {
    return 'Kuota akses database Firebase Firestore sedang penuh. Silakan coba beberapa saat lagi.';
  }
  const lowerRaw = raw.toLowerCase();
  if (lowerRaw.includes('emailverified = false') || lowerRaw.includes('email akun anda belum terverifikasi')) {
    return 'Email akun Anda belum terverifikasi (emailVerified = false). Periksa kotak masuk atau folder Spam untuk email dari VentureLedger ERP, lalu klik "Sudah Verifikasi".';
  }
  try {
    const parsed = JSON.parse(raw) as {
      error?: string;
      operationType?: string;
      path?: string | null;
      authInfo?: { emailVerified?: boolean | null };
    };
    if (parsed && typeof parsed.error === 'string') {
      if (parsed.authInfo?.emailVerified === false) {
        return 'Email akun Anda belum terverifikasi (emailVerified = false). Periksa kotak masuk atau folder Spam untuk email dari VentureLedger ERP, lalu klik "Sudah Verifikasi".';
      }
      if (parsed.error.toLowerCase().includes('permission')) {
        const detailIdx = parsed.error.indexOf(' | Detail: ');
        const detailSuffix = detailIdx >= 0 ? ` [${parsed.error.slice(detailIdx + 11)}]` : '';
        return `Akses ke Firebase Firestore ditolak (${parsed.operationType ?? 'akses'}${parsed.path ? ` pada ${parsed.path}` : ''})${detailSuffix}. Pastikan email akun sudah terverifikasi, lalu muat ulang halaman atau masuk kembali.`;
      }
      return parsed.error;
    }
  } catch {
    // not JSON-serialized FirestoreErrorInfo
  }
  return raw || fallback;
}

export function sanitizeJournalReferenceNo(
  value: string | undefined | null,
  fallbackPrefix = 'JRN',
): string {
  const trimmed = String(value ?? '').trim().slice(0, 60);
  if (!trimmed) {
    const cleanPrefix = fallbackPrefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 10) || 'JRN';
    return `${cleanPrefix}-${Date.now().toString().slice(-6)}`;
  }
  if (trimmed.length < 2) {
    throw new Error('Nomor bukti / referensi transaksi minimal 2 karakter.');
  }
  return trimmed;
}

const ALLOWED_BATCH_KEYS = [
  'ownerUid',
  'companyId',
  'itemId',
  'batchCode',
  'receivedDate',
  'qtyReceived',
  'qtyRemaining',
  'unitCost',
  'referenceNo',
  'createdAt',
] as const;

export function inspectSaleBatchRuleMismatch(params: {
  uid: string;
  companyId: string;
  entryDate: string;
  companyExists: boolean;
  companyData?: Record<string, unknown> | null;
  companyExpiresAtMs?: number | null;
  yearLocked: boolean;
  monthLocked: boolean;
  batchChecks: Array<{
    batchId: string;
    exists: boolean;
    data?: Record<string, unknown> | null;
    incomingQtyRemaining: number;
  }>;
  journalDoc: Record<string, unknown>;
  nowMs?: number;
}): string[] {
  const issues: string[] = [];
  const nowMs = params.nowMs ?? Date.now();

  if (!params.companyExists || !params.companyData) {
    issues.push('company_missing');
  } else {
    if (params.companyData.ownerUid !== params.uid) {
      issues.push(`company_owner_mismatch(${String(params.companyData.ownerUid)})`);
    }
    const sub = params.companyData.subscription as Record<string, unknown> | undefined;
    if (!sub || typeof sub !== 'object') {
      issues.push('subscription_missing');
    } else {
      const status = String(sub.status ?? '');
      if (status !== 'ACTIVE' && status !== 'TRIAL') {
        issues.push(`subscription_status(${status || 'empty'})`);
      }
      if (typeof params.companyExpiresAtMs !== 'number' || !Number.isFinite(params.companyExpiresAtMs)) {
        issues.push('subscription_expiresAt_invalid');
      } else if (params.companyExpiresAtMs <= nowMs) {
        issues.push(`subscription_expired(${new Date(params.companyExpiresAtMs).toISOString()})`);
      }
    }
  }

  if (params.yearLocked) issues.push(`locked_year(Y-${params.entryDate.slice(0, 4)})`);
  if (params.monthLocked) issues.push(`locked_month(M-${params.entryDate.slice(0, 7)})`);

  for (const bc of params.batchChecks) {
    if (!bc.exists || !bc.data) {
      issues.push(`batch_missing(${bc.batchId})`);
      continue;
    }
    const keys = Object.keys(bc.data);
    const extraKeys = keys.filter((k) => !(ALLOWED_BATCH_KEYS as readonly string[]).includes(k));
    const missingKeys = ALLOWED_BATCH_KEYS.filter((k) => !(k in bc.data!));
    if (extraKeys.length > 0) issues.push(`batch_extra_keys(${bc.batchId}:${extraKeys.join('|')})`);
    if (missingKeys.length > 0) issues.push(`batch_missing_keys(${bc.batchId}:${missingKeys.join('|')})`);
    if (bc.data.ownerUid !== params.uid) issues.push(`batch_owner(${bc.batchId})`);
    if (bc.data.companyId !== params.companyId) issues.push(`batch_company(${bc.batchId})`);
    const qtyRec = Number(bc.data.qtyReceived);
    const qtyRem = Number(bc.data.qtyRemaining);
    const unitCost = Number(bc.data.unitCost);
    if (!Number.isFinite(qtyRec) || qtyRec <= 0) issues.push(`batch_qtyReceived(${bc.batchId}:${qtyRec})`);
    if (!Number.isFinite(unitCost) || unitCost <= 0) issues.push(`batch_unitCost(${bc.batchId}:${unitCost})`);
    if (!Number.isFinite(bc.incomingQtyRemaining) || bc.incomingQtyRemaining < 0) {
      issues.push(`batch_incoming_neg(${bc.batchId}:${bc.incomingQtyRemaining})`);
    }
    if (Number.isFinite(qtyRem) && bc.incomingQtyRemaining > qtyRem) {
      issues.push(`batch_incoming_gt_existing(${bc.batchId}:${bc.incomingQtyRemaining}>${qtyRem})`);
    }
    if (Number.isFinite(qtyRec) && bc.incomingQtyRemaining > qtyRec) {
      issues.push(`batch_incoming_gt_received(${bc.batchId}:${bc.incomingQtyRemaining}>${qtyRec})`);
    }
    if (typeof bc.data.referenceNo !== 'string' || bc.data.referenceNo.length < 2 || bc.data.referenceNo.length > 60) {
      issues.push(`batch_refNo(${bc.batchId})`);
    }
    if (typeof bc.data.batchCode !== 'string' || bc.data.batchCode.length < 2 || bc.data.batchCode.length > 60) {
      issues.push(`batch_code(${bc.batchId})`);
    }
    if (typeof bc.data.receivedDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(bc.data.receivedDate)) {
      issues.push(`batch_receivedDate(${bc.batchId}:${String(bc.data.receivedDate)})`);
    }
  }

  const lines = params.journalDoc.lines;
  if (!Array.isArray(lines) || lines.length < 2 || lines.length > 50) {
    issues.push(`journal_lines_size(${Array.isArray(lines) ? lines.length : 'non-array'})`);
  } else {
    lines.forEach((l, idx) => {
      const line = l as Record<string, unknown>;
      const debit = Number(line.debit);
      const credit = Number(line.credit);
      if (!Number.isFinite(debit) || debit < 0 || !Number.isFinite(credit) || credit < 0) {
        issues.push(`journal_line_num(${idx})`);
      }
      if (debit > 0 && credit > 0) issues.push(`journal_line_both_sides(${idx})`);
      if (typeof line.accountCode !== 'string' || line.accountCode.length < 4 || line.accountCode.length > 10) {
        issues.push(`journal_line_code(${idx}:${String(line.accountCode)})`);
      }
    });
  }

  const lineItems = params.journalDoc.lineItems;
  if (Array.isArray(lineItems) && lineItems.length > 0) {
    const first = lineItems[0] as Record<string, unknown>;
    if (typeof first.qty !== 'number' || !Number.isFinite(first.qty) || first.qty <= 0) {
      issues.push(`journal_lineItem0_qty(${String(first.qty)})`);
    }
    if (typeof first.unitPrice !== 'number' || !Number.isFinite(first.unitPrice) || first.unitPrice < 0) {
      issues.push(`journal_lineItem0_price(${String(first.unitPrice)})`);
    }
  }

  if (typeof params.journalDoc.entryDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(params.journalDoc.entryDate)) {
    issues.push(`journal_entryDate(${String(params.journalDoc.entryDate)})`);
  }
  const desc = params.journalDoc.description;
  if (typeof desc !== 'string' || desc.length < 1 || desc.length > 300) {
    issues.push(`journal_desc_len(${typeof desc === 'string' ? desc.length : 'non-str'})`);
  }
  const refNo = params.journalDoc.referenceNo;
  if (typeof refNo !== 'string' || refNo.length < 2 || refNo.length > 60) {
    issues.push(`journal_refNo_len(${typeof refNo === 'string' ? refNo.length : 'non-str'})`);
  }

  return issues;
}


