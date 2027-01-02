import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, Compass, X } from 'lucide-react';
import { useErp } from '../context/ErpContext';
import {
  computeQuickStartProgress,
  isQuickStartDismissed,
  setQuickStartDismissed,
} from '../shared/quickstart-guide';

interface QuickStartGuideCardProps {
  onFocusQuickTransaction: () => void;
}

export const QuickStartGuideCard: React.FC<QuickStartGuideCardProps> = ({
  onFocusQuickTransaction,
}) => {
  const {
    activeCompany,
    items,
    journals,
    userRole,
    can,
    setActiveNav,
    notify,
  } = useErp();

  const [dismissed, setDismissed] = useState<boolean>(() =>
    isQuickStartDismissed(activeCompany?.id),
  );

  useEffect(() => {
    setDismissed(isQuickStartDismissed(activeCompany?.id));
  }, [activeCompany?.id]);

  const progress = useMemo(
    () =>
      computeQuickStartProgress({
        company: activeCompany,
        items,
        journals,
        userRole,
        dismissed,
      }),
    [activeCompany, items, journals, userRole, dismissed],
  );

  if (!progress.visible) return null;

  const handleDismiss = () => {
    if (activeCompany?.id) {
      setQuickStartDismissed(activeCompany.id, true);
    }
    setDismissed(true);
    notify('info', 'Panduan mulai cepat disembunyikan untuk perusahaan ini.');
  };

  const handleStepAction = (stepId: string, targetNav: string) => {
    if (targetNav === 'dashboard_quick_tx') {
      onFocusQuickTransaction();
      return;
    }
    if (targetNav === 'settings') {
      if (!can('settings', 'view')) {
        notify('info', 'Hanya Owner yang dapat mengubah Profil & Entitas UMKM.');
        return;
      }
      setActiveNav('settings');
      return;
    }
    if (targetNav === 'inventory') {
      setActiveNav('inventory');
      return;
    }
    if (stepId === 'first_transaction') {
      onFocusQuickTransaction();
    }
  };

  return (
    <section
      aria-label="Panduan Mulai Cepat 3 Langkah"
      className="bg-white border border-slate-200 rounded-lg overflow-hidden"
    >
      <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="p-2 rounded-md bg-sky-50 border border-sky-200 text-sky-700 shrink-0">
            <Compass className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h2 className="text-sm sm:text-base font-semibold text-slate-900">
                Panduan Mulai Cepat (3 Langkah)
              </h2>
              <span className="text-xs font-mono tabular-nums font-semibold text-sky-700">
                {progress.completedCount}/{progress.totalSteps} selesai
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Selesaikan 3 langkah dasar berikut agar pembukuan otomatis dan laporan keuangan Anda siap dipakai.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleDismiss}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap self-start sm:self-auto shrink-0"
        >
          <X className="w-3.5 h-3.5" />
          Tutup Panduan
        </button>
      </div>

      {/* Progress Bar */}
      <div className="px-5 pt-3.5">
        <div
          role="progressbar"
          aria-valuenow={progress.completedCount}
          aria-valuemin={0}
          aria-valuemax={3}
          aria-label={`Progres panduan mulai cepat ${progress.completedCount} dari 3 selesai`}
          className="w-full h-2 bg-slate-100 rounded-full overflow-hidden"
        >
          <div
            className="h-full bg-sky-600 transition-all duration-300"
            style={{ width: `${Math.max(progress.progressPercent, 4)}%` }}
          />
        </div>
      </div>

      {/* 3 Steps Grid */}
      <div className="p-5 grid grid-cols-1 md:grid-cols-3 gap-4">
        {progress.steps.map((step) => {
          const settingsBlocked = step.targetNav === 'settings' && !can('settings', 'view');
          return (
            <div
              key={step.id}
              className={`flex flex-col justify-between p-4 rounded-md border transition-colors ${
                step.completed
                  ? 'bg-emerald-50/40 border-emerald-200'
                  : 'bg-slate-50/70 border-slate-200'
              }`}
            >
              <div>
                <div className="flex items-start gap-2.5">
                  {step.completed ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <span className="w-5 h-5 rounded-full bg-white border border-slate-300 text-[11px] font-mono font-semibold text-slate-700 inline-flex items-center justify-center shrink-0">
                      {step.stepNumber}
                    </span>
                  )}
                  <div className="min-w-0">
                    <h3
                      className={`text-xs font-semibold leading-snug ${
                        step.completed ? 'text-emerald-900 line-through' : 'text-slate-900'
                      }`}
                    >
                      {step.title}
                    </h3>
                    <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                      {step.description}
                    </p>
                  </div>
                </div>
              </div>

              <div className="mt-3 pt-2.5 border-t border-slate-200/70 flex items-center justify-between gap-2">
                {step.completed ? (
                  <span className="text-[11px] font-semibold text-emerald-700">
                    Selesai
                  </span>
                ) : settingsBlocked ? (
                  <span className="text-[11px] text-slate-500">
                    Dilengkapi oleh Owner di Pengaturan
                  </span>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => handleStepAction(step.id, step.targetNav)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:text-sky-900 transition-colors whitespace-nowrap"
                    >
                      {step.actionLabel}
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    {step.id === 'inventory_or_capital' && can('settings', 'view') && (
                      <button
                        type="button"
                        onClick={() => setActiveNav('settings')}
                        className="text-[11px] font-medium text-slate-600 hover:text-slate-900 underline underline-offset-2 whitespace-nowrap"
                      >
                        Setor Modal (3101)
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
