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
