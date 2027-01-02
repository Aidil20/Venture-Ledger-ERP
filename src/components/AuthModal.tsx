import React, { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, Loader2, Lock, Mail, User as UserIcon, X } from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { evaluatePasswordStrength } from '../shared/auth-helpers';
import { VentureLedgerLogo } from './VentureLedgerLogo';

type AuthModalView = 'login' | 'register' | 'forgot';

const GoogleMark: React.FC = () => (
  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v2.99h3.87c2.26-2.08 3.57-5.15 3.57-8.63z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.87-2.99c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.96H1.28v3.11A12 12 0 0 0 12 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.28 14.3a7.2 7.2 0 0 1 0-4.6V6.59H1.28a12 12 0 0 0 0 10.82l4-3.11z"
    />
    <path
      fill="#EA4335"
      d="M12 4.74c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0 7.31 0 3.25 2.69 1.28 6.59l4 3.11c.95-2.85 3.6-4.96 6.72-4.96z"
    />
  </svg>
);

export const AuthModal: React.FC = () => {
  const {
    authModalOpen,
    authModalDefaultTab,
    closeAuthModal,
    handleSignIn,
    handleEmailSignIn,
    handleEmailRegister,
    handlePasswordReset,
  } = useErp();

  const [view, setView] = useState<AuthModalView>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [resetSentTo, setResetSentTo] = useState<string | null>(null);

  useEffect(() => {
    if (!authModalOpen) return;
    setView(authModalDefaultTab);
    setFormError(null);
    setResetSentTo(null);
    setShowPassword(false);
    setShowConfirmPassword(false);
  }, [authModalOpen, authModalDefaultTab]);

  useEffect(() => {
    if (!authModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting && !googleSubmitting) {
        closeAuthModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [authModalOpen, submitting, googleSubmitting, closeAuthModal]);

  if (!authModalOpen) return null;

  const strength = evaluatePasswordStrength(password);
  const isBusy = submitting || googleSubmitting;

  const switchTab = (next: 'login' | 'register') => {
    setView(next);
    setFormError(null);
    setResetSentTo(null);
  };

  const onLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!email.trim() || !password) {
      setFormError('Masukkan email dan kata sandi Anda.');
      return;
    }
    setSubmitting(true);
    try {
      await handleEmailSignIn(email.trim(), password);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal masuk ke akun.');
    } finally {
      setSubmitting(false);
    }
  };

  const onRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!displayName.trim()) {
      setFormError('Nama lengkap / nama pemilik wajib diisi.');
      return;
    }
    if (!email.trim()) {
      setFormError('Alamat email wajib diisi.');
      return;
    }
    if (password.length < 8) {
      setFormError('Kata sandi minimal 8 karakter.');
      return;
    }
    if (password !== confirmPassword) {
      setFormError('Konfirmasi kata sandi tidak cocok.');
      return;
    }
    setSubmitting(true);
    try {
      await handleEmailRegister(displayName.trim(), email.trim(), password);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal mendaftarkan akun.');
    } finally {
      setSubmitting(false);
    }
  };

  const onResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!email.trim()) {
      setFormError('Masukkan alamat email terdaftar Anda.');
      return;
    }
    setSubmitting(true);
    try {
      await handlePasswordReset(email.trim());
      setResetSentTo(email.trim());
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal mengirim email reset kata sandi.');
    } finally {
      setSubmitting(false);
    }
  };

  const onGoogleClick = async () => {
    setFormError(null);
    setGoogleSubmitting(true);
    try {
      await handleSignIn();
    } finally {
      setGoogleSubmitting(false);
    }
  };

  const strengthBarColors: Record<0 | 1 | 2 | 3, string> = {
    0: 'bg-red-500',
    1: 'bg-amber-500',
    2: 'bg-sky-400',
    3: 'bg-emerald-400',
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-xs p-4 overflow-y-auto no-print"
    >
      <div
        className="fixed inset-0"
        onClick={() => {
          if (!isBusy) closeAuthModal();
        }}
        aria-hidden="true"
      />

      <div className="relative z-10 w-full max-w-md bg-[#0F172A] border border-slate-800 rounded-2xl shadow-2xl overflow-hidden text-white my-auto">
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between gap-3">
          <VentureLedgerLogo compact />
          <button
            type="button"
            disabled={isBusy}
            onClick={closeAuthModal}
            aria-label="Tutup jendela masuk"
            className="p-1.5 text-slate-400 hover:text-white rounded-md hover:bg-slate-800 disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {view === 'forgot' ? (
            <div className="space-y-4">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  setView('login');
                  setFormError(null);
                  setResetSentTo(null);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-400 hover:text-sky-300"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Kembali ke Masuk
              </button>

              <div>
                <h2 id="auth-modal-title" className="text-lg font-bold text-white">
                  Atur Ulang Kata Sandi
                </h2>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  Masukkan email akun VentureLedger ERP Anda. Kami akan mengirimkan tautan untuk
                  membuat kata sandi baru.
                </p>
              </div>

              {resetSentTo ? (
                <div className="p-4 rounded-xl bg-emerald-950/60 border border-emerald-700/60 space-y-2 text-xs text-emerald-100">
                  <div className="flex items-center gap-2 font-semibold text-emerald-300">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>Tautan Reset Terkirim</span>
                  </div>
                  <p className="leading-relaxed">
                    Tautan pengaturan ulang kata sandi telah dikirim ke{' '}
                    <strong className="text-white">{resetSentTo}</strong>. Periksa kotak masuk atau
                    folder Spam untuk email dari VentureLedger ERP.
                  </p>
                </div>
              ) : (
                <form onSubmit={onResetSubmit} className="space-y-4">
                  {formError && (
                    <div
                      role="alert"
                      className="px-3.5 py-2.5 text-xs text-red-200 bg-red-950/70 border border-red-800/80 rounded-lg"
                    >
                      {formError}
                    </div>
                  )}

                  <div>
                    <label htmlFor="auth-reset-email" className="block text-xs font-medium text-slate-300 mb-1.5">
                      Email Terdaftar
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="auth-reset-email"
                        type="email"
                        autoComplete="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="nama@perusahaan.co.id"
                        className="w-full min-h-[42px] pl-9 pr-3 py-2 text-sm bg-slate-900 border border-slate-700 focus:border-sky-500 focus:outline-none rounded-lg text-white placeholder:text-slate-500"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isBusy}
                    className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold bg-sky-500 hover:bg-sky-400 text-slate-950 rounded-lg transition-colors disabled:opacity-50"
                  >
                    {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                    {submitting ? 'Mengirim Tautan...' : 'Kirim Tautan Reset Kata Sandi'}
                  </button>
                </form>
              )}
            </div>
          ) : (
            <>
              <div>
                <h2 id="auth-modal-title" className="text-lg font-bold text-white">
                  {view === 'login' ? 'Masuk ke VentureLedger ERP' : 'Buat Akun VentureLedger ERP'}
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  {view === 'login'
                    ? 'Akses pembukuan perusahaan atau undangan tim Anda.'
                    : 'Mulai kelola pembukuan PT, CV, atau Firma secara terstruktur.'}
                </p>
              </div>

              <div
                role="tablist"
                aria-label="Pilih mode masuk atau daftar"
                className="grid grid-cols-2 p-1 bg-slate-900 border border-slate-800 rounded-lg"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={view === 'login'}
                  onClick={() => switchTab('login')}
                  className={`min-h-[38px] text-xs font-semibold rounded-md transition-colors ${
                    view === 'login'
                      ? 'bg-sky-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Masuk
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={view === 'register'}
                  onClick={() => switchTab('register')}
                  className={`min-h-[38px] text-xs font-semibold rounded-md transition-colors ${
                    view === 'register'
                      ? 'bg-sky-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Daftar
                </button>
              </div>

              {formError && (
                <div
                  role="alert"
                  className="px-3.5 py-2.5 text-xs text-red-200 bg-red-950/70 border border-red-800/80 rounded-lg"
                >
                  {formError}
                </div>
              )}

              {view === 'login' ? (
                <form onSubmit={onLoginSubmit} className="space-y-4">
                  <div>
                    <label htmlFor="auth-login-email" className="block text-xs font-medium text-slate-300 mb-1.5">
                      Email
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="auth-login-email"
                        type="email"
                        autoComplete="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="nama@perusahaan.co.id"
                        className="w-full min-h-[42px] pl-9 pr-3 py-2 text-sm bg-slate-900 border border-slate-700 focus:border-sky-500 focus:outline-none rounded-lg text-white placeholder:text-slate-500"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="auth-login-password" className="block text-xs font-medium text-slate-300">
                        Kata Sandi
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setView('forgot');
                          setFormError(null);
                          setResetSentTo(null);
                        }}
                        className="text-xs font-medium text-sky-400 hover:text-sky-300"
                      >
                        Lupa kata sandi?
                      </button>
                    </div>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="auth-login-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Masukkan kata sandi"
                        className="w-full min-h-[42px] pl-9 pr-10 py-2 text-sm bg-slate-900 border border-slate-700 focus:border-sky-500 focus:outline-none rounded-lg text-white placeholder:text-slate-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isBusy}
                    className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold bg-sky-500 hover:bg-sky-400 text-slate-950 rounded-lg transition-colors disabled:opacity-50"
                  >
                    {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                    {submitting ? 'Memproses...' : 'Masuk'}
                  </button>
                </form>
              ) : (
                <form onSubmit={onRegisterSubmit} className="space-y-3.5">
                  <div>
                    <label htmlFor="auth-reg-name" className="block text-xs font-medium text-slate-300 mb-1.5">
                      Nama Lengkap / Nama Pemilik
                    </label>
                    <div className="relative">
                      <UserIcon className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="auth-reg-name"
                        type="text"
                        autoComplete="name"
                        required
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="Mis. Budi Santoso"
                        className="w-full min-h-[42px] pl-9 pr-3 py-2 text-sm bg-slate-900 border border-slate-700 focus:border-sky-500 focus:outline-none rounded-lg text-white placeholder:text-slate-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="auth-reg-email" className="block text-xs font-medium text-slate-300 mb-1.5">
                      Email
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="auth-reg-email"
                        type="email"
                        autoComplete="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="nama@perusahaan.co.id"
                        className="w-full min-h-[42px] pl-9 pr-3 py-2 text-sm bg-slate-900 border border-slate-700 focus:border-sky-500 focus:outline-none rounded-lg text-white placeholder:text-slate-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="auth-reg-password" className="block text-xs font-medium text-slate-300 mb-1.5">
                      Kata Sandi (minimal 8 karakter)
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="auth-reg-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        required
                        minLength={8}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Minimal 8 karakter"
                        className="w-full min-h-[42px] pl-9 pr-10 py-2 text-sm bg-slate-900 border border-slate-700 focus:border-sky-500 focus:outline-none rounded-lg text-white placeholder:text-slate-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    {password.length > 0 && (
                      <div className="mt-2 space-y-1" aria-live="polite">
                        <div className="grid grid-cols-3 gap-1.5 h-1.5">
                          {[1, 2, 3].map((step) => (
                            <div
                              key={step}
                              className={`rounded-xs transition-colors ${
                                strength.score >= step
                                  ? strengthBarColors[strength.score]
                                  : 'bg-slate-800'
                              }`}
                            />
                          ))}
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-slate-400">
                          <span>Kekuatan kata sandi:</span>
                          <span className="font-medium text-slate-200">{strength.label}</span>
                        </div>
                      </div>
                    )}
                  </div>

                  <div>
                    <label htmlFor="auth-reg-confirm" className="block text-xs font-medium text-slate-300 mb-1.5">
                      Konfirmasi Kata Sandi
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="auth-reg-confirm"
                        type={showConfirmPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        required
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Ulangi kata sandi"
                        className="w-full min-h-[42px] pl-9 pr-10 py-2 text-sm bg-slate-900 border border-slate-700 focus:border-sky-500 focus:outline-none rounded-lg text-white placeholder:text-slate-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((v) => !v)}
                        aria-label={
                          showConfirmPassword
                            ? 'Sembunyikan konfirmasi kata sandi'
                            : 'Tampilkan konfirmasi kata sandi'
                        }
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white"
                      >
                        {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    {confirmPassword.length > 0 && password !== confirmPassword && (
                      <p className="mt-1 text-[11px] text-red-400">Kata sandi belum cocok.</p>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={isBusy}
                    className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold bg-sky-500 hover:bg-sky-400 text-slate-950 rounded-lg transition-colors disabled:opacity-50"
                  >
                    {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                    {submitting ? 'Mendaftarkan Akun...' : 'Daftar Akun'}
                  </button>
                </form>
              )}

              <div className="relative flex items-center py-0.5">
                <div className="flex-1 border-t border-slate-800" />
                <span className="px-3 text-xs text-slate-400">atau</span>
                <div className="flex-1 border-t border-slate-800" />
              </div>

              <button
                type="button"
                disabled={isBusy}
                onClick={() => void onGoogleClick()}
                className="w-full min-h-[42px] inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-medium bg-slate-900 hover:bg-slate-800 border border-slate-700 hover:border-slate-600 text-white rounded-lg transition-colors disabled:opacity-50"
              >
                {googleSubmitting ? (
                  <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
                ) : (
                  <GoogleMark />
                )}
                <span>Lanjutkan dengan Google</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
