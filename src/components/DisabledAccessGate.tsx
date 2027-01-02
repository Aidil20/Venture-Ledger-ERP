import React from 'react';
import { LogOut, ShieldAlert } from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { ROLE_LABELS } from '../shared/rbac';
import { VentureLedgerLogo } from './VentureLedgerLogo';

export const DisabledAccessGate: React.FC = () => {
  const { user, disabledMembership, handleSignOut } = useErp();

  return (
    <div className="min-h-screen bg-[#0F172A] text-white flex flex-col justify-center items-center px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="flex justify-center">
          <VentureLedgerLogo />
        </div>

        <section
          aria-labelledby="disabled-access-title"
          className="bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-7 shadow-2xl space-y-5"
        >
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-red-500/15 border border-red-500/30 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5 text-red-400" />
            </div>
            <div>
              <h1 id="disabled-access-title" className="text-lg font-bold text-white">
                Akses Akun Dinonaktifkan
              </h1>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                Akses Anda sebagai{' '}
                <strong className="text-slate-200">
                  {disabledMembership ? ROLE_LABELS[disabledMembership.role] : 'Anggota Tim'}
                </strong>{' '}
                pada entitas{' '}
                <strong className="text-slate-200">
                  {disabledMembership?.companyName || 'perusahaan ini'}
                </strong>{' '}
                sedang dinonaktifkan oleh Owner.
              </p>
            </div>
          </div>

          <div className="p-3.5 bg-slate-950/70 border border-slate-800 rounded-xl text-xs text-slate-300 space-y-1">
            <div>Akun login saat ini:</div>
            <div className="font-mono text-sky-300 break-all">{user?.email || '-'}</div>
          </div>

          <p className="text-xs text-slate-400 leading-relaxed">
            Silakan hubungi Owner entitas untuk mengaktifkan kembali akses tim Anda, atau keluar
            untuk masuk menggunakan akun lain.
          </p>

          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white rounded-lg transition-colors"
          >
            <LogOut className="w-4 h-4" />
            Keluar / Ganti Akun
          </button>
        </section>
      </div>
    </div>
  );
};
