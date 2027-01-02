import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CreditCard,
  Loader2,
  Lock,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { fsIncrementAiUsageToday, fsLoadAiUsageToday } from '../lib/firestore-service';
import {
  AI_DISCLAIMER_TEXT,
  AI_QUESTION_MAX_LENGTH,
  AI_QUICK_PRESETS,
  type AiQuickPreset,
  buildAiQuotaSnapshot,
  buildAnonymousFinancialSummary,
  getJakartaDateKey,
  resolveAiPlanTier,
  sanitizeAiQuestion,
} from '../shared/ai-analysis';
import type { AccountingStandard } from '../shared/erp-types';

interface AiFinancialAssistantCardProps {
  /** Override accounting standard (e.g. from Reports view toggle). */
  accountingStandardOverride?: AccountingStandard;
  /** Compact variant for embedding at the top of Reports view. */
  compact?: boolean;
}

function renderInlineBold(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*\n]+\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={idx} className="italic">
          {part.slice(1, -1)}
        </em>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function renderAnalysisBlocks(markdown: string): React.ReactNode {
  const lines = markdown
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  return (
    <div className="space-y-2 text-xs leading-relaxed text-slate-700">
      {lines.map((line, idx) => {
        const isHeading =
          (line.startsWith('**') && line.endsWith('**') && !line.slice(2, -2).includes('**')) ||
          /^#{1,3}\s+/.test(line);

        if (isHeading) {
          const cleanHeading = line.replace(/^#{1,3}\s+/, '').replace(/^\*\*|\*\*$/g, '');
          return (
            <h4
              key={idx}
              className="text-xs font-semibold text-slate-900 pt-2 first:pt-0 border-t border-slate-200/70 first:border-t-0"
            >
              {cleanHeading}
            </h4>
          );
        }

        const bulletMatch = line.match(/^(?:[-*•]|\d+\.)\s+(.+)$/);
        if (bulletMatch) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span
                aria-hidden="true"
                className="w-1.5 h-1.5 rounded-full bg-sky-600 mt-1.5 shrink-0"
              />
              <span>{renderInlineBold(bulletMatch[1])}</span>
            </div>
          );
        }

        return <p key={idx}>{renderInlineBold(line)}</p>;
      })}
    </div>
  );
}

export const AiFinancialAssistantCard: React.FC<AiFinancialAssistantCardProps> = ({
  accountingStandardOverride,
  compact = false,
}) => {
  const {
    mode,
    user,
    tenantOwnerUid,
    userRole,
    activeCompany,
    journals,
    stockSummaries,
    receivablesReport,
    payablesReport,
    fiscalYear,
    standardOverride,
    subscription,
    openPaywall,
    notify,
  } = useErp();

  const [question, setQuestion] = useState<string>(AI_QUICK_PRESETS[0].question);
  const [activePresetId, setActivePresetId] = useState<AiQuickPreset['id'] | null>('performance');
  const [usedToday, setUsedToday] = useState<number>(0);
  const [loadingQuota, setLoadingQuota] = useState<boolean>(false);
  const [analyzing, setAnalyzing] = useState<boolean>(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [analysisText, setAnalysisText] = useState<string | null>(null);
  const [analysisMeta, setAnalysisMeta] = useState<{
    year: number;
    standard: string;
    model: string;
    disclaimer: string;
  } | null>(null);

  const dateKey = useMemo(() => getJakartaDateKey(), []);
  const planTier = resolveAiPlanTier({
    isProActive: subscription.isProActive,
    isTrial: subscription.isTrial,
  });
  const quota = useMemo(
    () => buildAiQuotaSnapshot({ planTier, used: usedToday, dateKey }),
    [planTier, usedToday, dateKey],
  );

  const effectiveStandard: AccountingStandard =
    accountingStandardOverride ??
    standardOverride ??
    activeCompany?.accountingStandard ??
    'SAK_EP';

  const isAuthMode = mode === 'auth' && Boolean(user) && Boolean(activeCompany?.id);

  // Load persisted daily quota from Firestore per tenantId + WIB dateKey
  useEffect(() => {
    if (userRole === 'kasir' || !isAuthMode || !tenantOwnerUid || !activeCompany?.id) {
      setUsedToday(0);
      return;
    }

    let cancelled = false;
    setLoadingQuota(true);
    void fsLoadAiUsageToday(tenantOwnerUid, activeCompany.id, dateKey)
      .then((count) => {
        if (!cancelled) setUsedToday(count);
      })
      .finally(() => {
        if (!cancelled) setLoadingQuota(false);
      });

    return () => {
      cancelled = true;
    };
  }, [userRole, isAuthMode, tenantOwnerUid, activeCompany?.id, dateKey]);

  // Clear previous error when switching company/year
  useEffect(() => {
    setErrorText(null);
  }, [activeCompany?.id, fiscalYear]);

  // Strictly hidden for Kasir
  if (userRole === 'kasir') {
    return null;
  }

  const handleSelectPreset = (preset: AiQuickPreset) => {
    setActivePresetId(preset.id);
    setQuestion(preset.question.slice(0, AI_QUESTION_MAX_LENGTH));
    setErrorText(null);
  };

  const handleAnalyze = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setErrorText(null);

    if (!isAuthMode || !user || !activeCompany) {
      setErrorText(
        'Masuk dengan akun terverifikasi untuk menjalankan Asisten Analisis AI.',
      );
      return;
    }

    if (planTier === 'expired') {
      openPaywall('Asisten Analisis AI');
      return;
    }

    if (quota.isExhausted) {
      return;
    }

    const sanitizedQuestion = sanitizeAiQuestion(question);
    if (!sanitizedQuestion) {
      setErrorText('Silakan pilih tombol analisis cepat atau ketik pertanyaan terlebih dahulu.');
      return;
    }

    // Build strictly anonymous aggregate payload (UU PDP compliant — zero PII)
    const anonymousSummary = buildAnonymousFinancialSummary({
      periodYear: fiscalYear,
      accountingStandard: effectiveStandard,
      journals,
      stockSummaries,
      receivablesReport,
      payablesReport,
      question: sanitizedQuestion,
    });

    setAnalyzing(true);
    try {
      const idToken = await user.getIdToken();
      const response = await fetch('/api/v1/ai/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          ...anonymousSummary,
          tenantId: activeCompany.id,
          planTier,
          usedToday: quota.used,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        analysis?: string;
        model?: string;
        disclaimer?: string;
        error?: string;
        quota?: { used?: number };
      };

      if (!response.ok) {
        if (typeof payload.quota?.used === 'number' && Number.isFinite(payload.quota.used)) {
          setUsedToday(Math.max(usedToday, Math.floor(payload.quota.used)));
        }
        const message =
          payload.error ||
          'Gagal memproses analisis keuangan AI. Silakan coba beberapa saat lagi.';
        setErrorText(message);
        notify('error', message);
        return;
      }

      const text = (payload.analysis ?? '').trim();
      if (!text) {
        setErrorText('Layanan AI tidak mengembalikan teks analisis. Silakan coba lagi.');
        return;
      }

      setAnalysisText(text);
      setAnalysisMeta({
        year: anonymousSummary.periodYear,
        standard: anonymousSummary.accountingStandard,
        model: payload.model || 'gemini-3.5-flash-lite',
        disclaimer: payload.disclaimer || AI_DISCLAIMER_TEXT,
      });

      // Persist usage increment in Firestore only after successful HTTP 200 response
      const serverNextCount =
        typeof payload.quota?.used === 'number' && Number.isFinite(payload.quota.used)
          ? Math.max(usedToday + 1, Math.floor(payload.quota.used))
          : usedToday + 1;

      try {
        const persistedCount = await fsIncrementAiUsageToday(
          tenantOwnerUid,
          activeCompany.id,
          dateKey,
        );
        setUsedToday(Math.max(persistedCount, serverNextCount));
      } catch {
        setUsedToday(serverNextCount);
      }
    } catch {
      const msg = 'Tidak dapat terhubung ke endpoint Asisten Analisis AI.';
      setErrorText(msg);
      notify('error', msg);
    } finally {
      setAnalyzing(false);
    }
  };

  const quotaBadgeLabel =
    planTier === 'pro'
      ? `Pro · Sisa ${quota.remaining}/${quota.limit} hari ini`
      : planTier === 'trial'
      ? `Trial · Sisa ${quota.remaining}/${quota.limit} hari ini`
      : 'Expired · 0/0 hari ini';

  const quotaBadgeClass =
    planTier === 'expired'
      ? 'bg-red-50 text-red-700 border-red-200'
      : quota.isExhausted
      ? 'bg-amber-50 text-amber-800 border-amber-200'
      : planTier === 'pro'
      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
      : 'bg-sky-50 text-sky-800 border-sky-200';

  const analyzeButtonDisabled =
    analyzing || loadingQuota || !isAuthMode || quota.isExhausted || planTier === 'expired';

  return (
    <section
      aria-label="Asisten Analisis AI"
      className="no-print print:hidden bg-white border border-slate-200 rounded-lg overflow-hidden"
    >
      {/* Header */}
      <div
        className={`${
          compact ? 'px-4 py-3.5 sm:px-5' : 'px-5 py-4 sm:px-6'
        } border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5`}
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-md bg-slate-900 text-sky-300 flex items-center justify-center shrink-0 mt-0.5">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-semibold text-slate-900 leading-tight">
              Asisten Analisis AI
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
              Ringkasan &amp; rekomendasi berbasis angka anonim Tahun Buku{' '}
              <span className="font-mono font-semibold text-slate-700">{fiscalYear}</span> (
              {effectiveStandard.replace('_', ' ')})
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold border rounded-md whitespace-nowrap ${quotaBadgeClass}`}
          >
            {planTier === 'expired' && <Lock className="w-3 h-3 shrink-0" />}
            <span>{loadingQuota ? 'Memuat kuota...' : quotaBadgeLabel}</span>
          </span>
          <span
            title="Hanya angka agregat anonim yang dikirim sesuai UU PDP"
            className="inline-flex items-center gap-1 text-[11px] text-slate-500 whitespace-nowrap"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>Anonim (UU PDP)</span>
          </span>
        </div>
      </div>

      {/* Body */}
      <div className={`${compact ? 'p-4 sm:p-5' : 'p-5 sm:p-6'} space-y-4`}>
        {/* Expired state banner */}
        {isAuthMode && planTier === 'expired' && (
          <div className="p-3.5 bg-red-50 border border-red-200 rounded-md flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-2 text-xs text-red-900">
              <Lock className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Akses Asisten Analisis AI tidak aktif (0/0 hari ini).</p>
                <p className="text-red-800 mt-0.5">
                  Aktifkan Paket Pro (Rp150.000/30 hari) untuk membuka kuota 10 analisis/hari.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => openPaywall('Asisten Analisis AI')}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0"
            >
              <CreditCard className="w-3.5 h-3.5" />
              Kelola Langganan
            </button>
          </div>
        )}

        {/* Exhausted quota banner (Trial or Pro) */}
        {isAuthMode && planTier !== 'expired' && quota.isExhausted && (
          <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-md flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-2 text-xs text-amber-900">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <p>
                {planTier === 'trial'
                  ? 'Kuota hari ini habis (3/3). Upgrade ke Paket Pro (Rp150.000/30 hari) untuk mendapatkan 10 analisis/hari.'
                  : 'Kuota hari ini sudah tercapai (10/10). Kuota direset otomatis pukul 00:00 WIB.'}
              </p>
            </div>
            {planTier === 'trial' && (
              <button
                type="button"
                onClick={() => openPaywall('Asisten Analisis AI')}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md whitespace-nowrap shrink-0"
              >
                <CreditCard className="w-3.5 h-3.5" />
                Kelola Langganan
              </button>
            )}
          </div>
        )}

        {/* Demo mode notice */}
        {!isAuthMode && (
          <div className="px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-600">
            Mode pratinjau: masuk dengan akun Google/Email terverifikasi untuk menjalankan analisis
            AI menggunakan kuota harian tenant (Uji Coba 3/hari, Pro 10/hari).
          </div>
        )}

        {/* 4 Quick Analysis Buttons */}
        <div className="flex flex-wrap gap-2">
          {AI_QUICK_PRESETS.map((preset) => {
            const isActive = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectPreset(preset)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-sky-50 border-sky-300 text-sky-900 font-semibold'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        {/* Question Form */}
        <form onSubmit={(e) => void handleAnalyze(e)} className="space-y-2.5">
          <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-start">
            <div className="flex-1 min-w-0">
              <label htmlFor={`ai-question-${compact ? 'rep' : 'dash'}`} className="sr-only">
                Pertanyaan analisis keuangan
              </label>
              <input
                id={`ai-question-${compact ? 'rep' : 'dash'}`}
                type="text"
                maxLength={AI_QUESTION_MAX_LENGTH}
                value={question}
                onChange={(e) => {
                  setActivePresetId(null);
                  setQuestion(e.target.value.slice(0, AI_QUESTION_MAX_LENGTH));
                }}
                placeholder="Tulis pertanyaan fokus analisis (maks. 250 karakter)..."
                className="w-full px-3.5 py-2 text-xs sm:text-sm border border-slate-300 rounded-md bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
              <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                <span>Reset kuota otomatis pukul 00:00 WIB ({dateKey})</span>
                <span className="font-mono tabular-nums">
                  {question.length}/{AI_QUESTION_MAX_LENGTH}
                </span>
              </div>
            </div>

            <button
              type="submit"
              disabled={analyzeButtonDisabled}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-slate-900 hover:bg-sky-700 disabled:bg-slate-300 disabled:text-slate-600 rounded-md transition-colors whitespace-nowrap shrink-0 h-[38px]"
            >
              {analyzing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Menganalisis...
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  Analisis Sekarang
                </>
              )}
            </button>
          </div>
        </form>

        {/* Error Box */}
        {errorText && (
          <div className="px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-md flex items-start gap-2 text-xs text-red-800">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <span>{errorText}</span>
          </div>
        )}

        {/* Analysis Output */}
        {analysisText && (
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-sky-800">
                Hasil Analisis · Tahun {analysisMeta?.year} ({analysisMeta?.standard})
              </span>
              <span className="text-[11px] text-slate-500 font-mono">
                Ringkasan Terstruktur (3 Bagian)
              </span>
            </div>

            {renderAnalysisBlocks(analysisText)}

            <p className="pt-2 border-t border-slate-200 text-[11px] italic text-slate-500 leading-relaxed">
              {analysisMeta?.disclaimer || AI_DISCLAIMER_TEXT}
            </p>
          </div>
        )}
      </div>
    </section>
  );
};
