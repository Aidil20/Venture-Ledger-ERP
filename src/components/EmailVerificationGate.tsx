import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, LogOut, MailCheck, RefreshCw } from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { VentureLedgerLogo } from './VentureLedgerLogo';

export const EmailVerificationGate: React.FC = () => {
  const {
    user,
    handleReloadVerification,
    handleResendVerification,
    handleSignOut,
  } = useErp();

  const [checking, setChecking] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((c) => (c > 0 ? c - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const onCheckVerified = async () => {
    setFeedback(null);
    setChecking(true);
    try {
      await handleReloadVerification();
    } finally {
      setChecking(false);
    }
  };

  const onResend = async () => {
    if (cooldown > 0 || resending) return;
    setFeedback(null);
    setResending(true);
    try {
      await handleResendVerification();
      setCooldown(60);
      setFeedback({
        type: 'success',
        text: 'Tautan verifikasi baru telah dikirim. Periksa kotak masuk atau folder Spam untuk email dari VentureLedger ERP.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengirim ulang email verifikasi.',
      });
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0F172A] text-white flex flex-col justify-center items-center px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="flex justify-center">
          <VentureLedgerLogo />
        </div>

        <section
          aria-labelledby="verify-gate-title"
          className="bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-7 shadow-2xl space-y-5"
        >
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center shrink-0">
              <MailCheck className="w-5 h-5 text-sky-400" />
            </div>
            <div>
              <h1 id="verify-gate-title" className="text-lg font-bold text-white">
                Verifikasi Email Anda
              </h1>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                Untuk menjaga keamanan akun dan mencegah penyalahgunaan uji coba, verifikasi email
                diperlukan sebelum membuka dasbor VentureLedger ERP.
              </p>
            </div>
          </div>

          <div className="p-3.5 bg-slate-950/70 border border-slate-800 rounded-xl text-xs space-y-1.5">
            <div className="text-slate-400">Tautan verifikasi dikirim ke:</div>
            <div className="font-mono font-semibold text-sky-300 break-all">
              {user?.email || '-'}
            </div>
            <p className="text-slate-400 pt-1 leading-relaxed">
              Periksa kotak masuk atau folder Spam untuk email dari VentureLedger ERP.
            </p>
          </div>

          {feedback && (
            <div
              role="status"
              className={`px-3.5 py-2.5 text-xs rounded-lg border ${
                feedback.type === 'success'
                  ? 'bg-emerald-950/70 border-emerald-800 text-emerald-200'
                  : 'bg-red-950/70 border-red-800 text-red-200'
              }`}
            >
              {feedback.text}
            </div>
          )}

          <div className="space-y-2.5">
            <button
              type="button"
              disabled={checking}
              onClick={() => void onCheckVerified()}
              className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold bg-sky-500 hover:bg-sky-400 text-slate-950 rounded-lg transition-colors disabled:opacity-50"
            >
              {checking ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              <span>{checking ? 'Memeriksa Status...' : 'Saya Sudah Verifikasi'}</span>
            </button>

            <button
              type="button"
              disabled={cooldown > 0 || resending}
              onClick={() => void onResend()}
              className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 rounded-lg transition-colors disabled:opacity-50"
            >
              {resending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <RefreshCw className="w-4 h-4" />
              )}
              <span>
                {cooldown > 0
                  ? `Kirim Ulang Email Verifikasi (${cooldown}d)`
                  : 'Kirim Ulang Email Verifikasi'}
              </span>
            </button>
          </div>

          <div className="pt-3 border-t border-slate-800 flex items-center justify-between gap-2 text-xs">
            <span className="text-slate-400">Salah alamat email?</span>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex items-center gap-1.5 font-medium text-slate-300 hover:text-white"
            >
              <LogOut className="w-3.5 h-3.5" />
              Keluar / Ganti Akun
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
