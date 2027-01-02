import type {
  AccountingStandard,
  ItemStockSummary,
  JournalEntry,
  SubLedgerReport,
} from './erp-types.js';

export type AiPlanTier = 'trial' | 'pro' | 'expired';

export const AI_DAILY_QUOTA_BY_TIER: Record<AiPlanTier, number> = {
  trial: 3,
  pro: 10,
  expired: 0,
};

export const AI_QUESTION_MAX_LENGTH = 250;

export const AI_DISCLAIMER_TEXT =
  'Analisis AI disusun otomatis dari ringkasan angka periode terpilih dan bersifat informatif sebagai bahan pertimbangan manajemen—bukan nasihat pajak, hukum, atau audit resmi.';

export const AI_UNCONFIGURED_MESSAGE =
  'Layanan Asisten Analisis AI belum diaktifkan oleh administrator.';

export const AI_SYSTEM_INSTRUCTION_ID = [
  'Anda adalah analis keuangan bisnis UMKM, CV, dan PT di Indonesia yang objektif, ringkas, dan praktis.',
  'Gunakan HANYA angka agregat yang diberikan dalam data pengguna. Dilarang keras mengarang, menebak, atau menambahkan angka transaksi baru yang tidak ada di data.',
  'Selalu gunakan format mata uang Rupiah (contoh: Rp 12.500.000) dan persentase yang rapi.',
  'Jika nilai omzet atau saldo masih Rp 0, sampaikan dengan jujur bahwa data periode tersebut belum memadai dan beri saran pencatatan awal yang relevan.',
  'Susun jawaban Anda SELALU dalam tepat 3 bagian singkat dengan judul tebal persis seperti ini:',
  '**Temuan Utama**',
  '(2-3 poin singkat)',
  '**Potensi Risiko**',
  '(1-2 poin singkat)',
  '**Saran Langkah Praktis**',
  '(2-3 langkah konkret yang dapat langsung dilakukan minggu ini)',
  'Jangan menambahkan paragraf pembuka/penutup panjang agar ringkas, padat, dan hemat token.',
].join('\n');

export interface AiQuickPreset {
  id: 'performance' | 'cash_margin' | 'ar_stock' | 'cost_efficiency';
  label: string;
  question: string;
}

export const AI_QUICK_PRESETS: readonly AiQuickPreset[] = [
  {
    id: 'performance',
    label: 'Ringkasan Performa',
    question:
      'Berikan ringkasan performa keuangan periode ini mencakup omzet, laba kotor, beban operasional, dan laba bersih.',
  },
  {
    id: 'cash_margin',
    label: 'Evaluasi Kas & Margin',
    question:
      'Evaluasi posisi kas & bank terhadap utang usaha serta kesehatan margin laba kotor saat ini.',
  },
  {
    id: 'ar_stock',
    label: 'Prioritas Piutang & Stok',
    question:
      'Apa prioritas utama terkait piutang usaha jatuh tempo dan pengelolaan stok menipis (nilai persediaan FIFO)?',
  },
  {
    id: 'cost_efficiency',
    label: 'Efisiensi Biaya',
    question:
      'Evaluasi rasio beban operasional dan HPP terhadap omzet serta langkah efisiensi biaya yang paling praktis.',
  },
] as const;

/**
 * Strictly anonymous aggregate payload complying with UU PDP.
 * Contains NO company name, email, phone, NPWP, bank account, counterparty name, or raw transaction rows.
 */
export interface AnonymousFinancialSummaryPayload {
  periodYear: number;
  accountingStandard: 'SAK EMKM' | 'SAK EP';
  cashAndBank: number;
  receivablesTotal: number;
  overdueReceivablesCount: number;
  inventoryValue: number;
  skuCount: number;
  totalUnits: number;
  lowStockCount: number;
  payablesTotal: number;
  overduePayablesCount: number;
  fixedAssetsNet: number;
  equityTotal: number;
  revenue: number;
  cogs: number;
  operatingExpenses: number;
  netProfit: number;
  grossMarginPct: number;
  question: string;
}

export interface AiQuotaSnapshot {
  dateKey: string; // YYYY-MM-DD in Asia/Jakarta (WIB)
  planTier: AiPlanTier;
  used: number;
  limit: number;
  remaining: number;
  isExhausted: boolean;
}

export function getJakartaDateKey(now: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(now);
}

export function resolveAiPlanTier(params: {
  isProActive: boolean;
  isTrial: boolean;
}): AiPlanTier {
  if (!params.isProActive) return 'expired';
  if (params.isTrial) return 'trial';
  return 'pro';
}

export function getAiDailyLimit(planTier: AiPlanTier): number {
  return AI_DAILY_QUOTA_BY_TIER[planTier] ?? 0;
}

export function buildAiQuotaSnapshot(params: {
  planTier: AiPlanTier;
  used: number;
  dateKey?: string;
}): AiQuotaSnapshot {
  const dateKey = params.dateKey ?? getJakartaDateKey();
  const limit = getAiDailyLimit(params.planTier);
  const safeUsed = Math.max(0, Math.floor(Number.isFinite(params.used) ? params.used : 0));
  const remaining = Math.max(0, limit - safeUsed);
  return {
    dateKey,
    planTier: params.planTier,
    used: safeUsed,
    limit,
    remaining,
    isExhausted: limit <= 0 || safeUsed >= limit,
  };
}

function roundRupiahSafe(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val);
}

function round1(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 10) / 10;
}

function formatStandardLabel(std: AccountingStandard | string): 'SAK EMKM' | 'SAK EP' {
  return std === 'SAK_EMKM' || std === 'SAK EMKM' ? 'SAK EMKM' : 'SAK EP';
}

export function sanitizeAiQuestion(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, AI_QUESTION_MAX_LENGTH);
}

/**
 * Deterministically builds an anonymous financial summary from GL journals, inventory summaries,
 * and sub-ledger reports. No PII or transaction details are included.
 */
export function buildAnonymousFinancialSummary(params: {
  periodYear: number;
  accountingStandard: AccountingStandard;
  journals: readonly JournalEntry[];
  stockSummaries: readonly ItemStockSummary[];
  receivablesReport?: Pick<SubLedgerReport, 'overdueCount'> | null;
  payablesReport?: Pick<SubLedgerReport, 'overdueCount'> | null;
  question: string;
}): AnonymousFinancialSummaryPayload {
  const {
    periodYear,
    accountingStandard,
    journals,
    stockSummaries,
    receivablesReport,
    payablesReport,
    question,
  } = params;

  const yearStart = `${periodYear}-01-01`;
  const yearEnd = `${periodYear}-12-31`;

  let cashDebitMinusCredit = 0;
  let arDebitMinusCredit = 0;
  let invDebitMinusCredit = 0;
  let apCreditMinusDebit = 0;
  let fixedAssetGross = 0;
  let fixedAssetAccumDep = 0;
  let equityCreditMinusDebit = 0;

  let revenue = 0;
  let cogs = 0;
  let operatingExpenses = 0;

  for (const entry of journals) {
    if (entry.entryDate > yearEnd) continue;
    const inPeriodYear = entry.entryDate >= yearStart && entry.entryDate <= yearEnd;

    for (const line of entry.lines) {
      const code = line.accountCode;
      const d = Number(line.debit) || 0;
      const c = Number(line.credit) || 0;

      // Balance Sheet (cumulative up to end of periodYear)
      if (code === '1101' || code === '1102') cashDebitMinusCredit += d - c;
      else if (code === '1201') arDebitMinusCredit += d - c;
      else if (code === '1301') invDebitMinusCredit += d - c;
      else if (code === '2101') apCreditMinusDebit += c - d;
      else if (code === '1501') fixedAssetGross += d - c;
      else if (code === '1502') fixedAssetAccumDep += c - d;
      else if (code === '3101') equityCreditMinusDebit += c - d;

      // Income Statement (strictly inside periodYear)
      if (inPeriodYear) {
        if (code === '4101' || code === '4102') revenue += c - d;
        else if (code === '5101') cogs += d - c;
        else if (/^61\d{2}$/.test(code)) operatingExpenses += d - c;
      }
    }
  }

  const roundedRevenue = roundRupiahSafe(revenue);
  const roundedCogs = roundRupiahSafe(cogs);
  const roundedOpex = roundRupiahSafe(operatingExpenses);
  const netProfit = roundRupiahSafe(roundedRevenue - roundedCogs - roundedOpex);
  const grossMarginPct =
    roundedRevenue > 0 ? round1(((roundedRevenue - roundedCogs) / roundedRevenue) * 100) : 0;

  const skuCount = stockSummaries.length;
  const totalUnits = Math.round(
    stockSummaries.reduce((sum, s) => sum + (Number(s.currentStock) || 0), 0) * 100,
  ) / 100;
  const lowStockCount = stockSummaries.filter(
    (s) => s.status === 'LOW_STOCK' || s.status === 'OUT_OF_STOCK',
  ).length;

  return {
    periodYear: Math.round(periodYear),
    accountingStandard: formatStandardLabel(accountingStandard),
    cashAndBank: roundRupiahSafe(cashDebitMinusCredit),
    receivablesTotal: roundRupiahSafe(arDebitMinusCredit),
    overdueReceivablesCount: Math.max(0, Math.floor(receivablesReport?.overdueCount ?? 0)),
    inventoryValue: roundRupiahSafe(invDebitMinusCredit),
    skuCount,
    totalUnits,
    lowStockCount,
    payablesTotal: roundRupiahSafe(apCreditMinusDebit),
    overduePayablesCount: Math.max(0, Math.floor(payablesReport?.overdueCount ?? 0)),
    fixedAssetsNet: roundRupiahSafe(fixedAssetGross - fixedAssetAccumDep),
    equityTotal: roundRupiahSafe(equityCreditMinusDebit),
    revenue: roundedRevenue,
    cogs: roundedCogs,
    operatingExpenses: roundedOpex,
    netProfit,
    grossMarginPct,
    question: sanitizeAiQuestion(question) || AI_QUICK_PRESETS[0].question,
  };
}

function toFiniteNumber(value: unknown, fallback = 0): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(-1e15, Math.min(1e15, value));
}

function toNonNegInt(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1_000_000, Math.floor(value)));
}

/**
 * Strictly whitelists ONLY the allowed anonymous aggregate fields on the server
 * so no PII or unexpected keys are ever forwarded to Gemini.
 */
export function sanitizeAnonymousAiRequestBody(
  body: Record<string, unknown>,
): AnonymousFinancialSummaryPayload {
  const rawYear = typeof body.periodYear === 'number' ? Math.floor(body.periodYear) : NaN;
  if (!Number.isFinite(rawYear) || rawYear < 2000 || rawYear > 2100) {
    throw new Error('VALIDATION:Tahun periode analisis tidak valid (2000–2100).');
  }

  const rawStd = body.accountingStandard;
  const accountingStandard: 'SAK EMKM' | 'SAK EP' =
    rawStd === 'SAK EMKM' || rawStd === 'SAK_EMKM' ? 'SAK EMKM' : 'SAK EP';

  const question = sanitizeAiQuestion(body.question) || AI_QUICK_PRESETS[0].question;

  const revenue = Math.round(toFiniteNumber(body.revenue));
  const cogs = Math.round(toFiniteNumber(body.cogs));
  const operatingExpenses = Math.round(toFiniteNumber(body.operatingExpenses));
  const netProfit = Math.round(toFiniteNumber(body.netProfit, revenue - cogs - operatingExpenses));
  const grossMarginPct = round1(
    typeof body.grossMarginPct === 'number' && Number.isFinite(body.grossMarginPct)
      ? Math.max(-1000, Math.min(1000, body.grossMarginPct))
      : revenue > 0
      ? ((revenue - cogs) / revenue) * 100
      : 0,
  );

  return {
    periodYear: rawYear,
    accountingStandard,
    cashAndBank: Math.round(toFiniteNumber(body.cashAndBank)),
    receivablesTotal: Math.round(toFiniteNumber(body.receivablesTotal)),
    overdueReceivablesCount: toNonNegInt(body.overdueReceivablesCount),
    inventoryValue: Math.round(toFiniteNumber(body.inventoryValue)),
    skuCount: toNonNegInt(body.skuCount),
    totalUnits: Math.max(0, Math.min(1e9, Math.round(toFiniteNumber(body.totalUnits) * 100) / 100)),
    lowStockCount: toNonNegInt(body.lowStockCount),
    payablesTotal: Math.round(toFiniteNumber(body.payablesTotal)),
    overduePayablesCount: toNonNegInt(body.overduePayablesCount),
    fixedAssetsNet: Math.round(toFiniteNumber(body.fixedAssetsNet)),
    equityTotal: Math.round(toFiniteNumber(body.equityTotal)),
    revenue,
    cogs,
    operatingExpenses,
    netProfit,
    grossMarginPct,
    question,
  };
}

function formatRpPlain(amount: number): string {
  const abs = Math.round(Math.abs(amount));
  const formatted = new Intl.NumberFormat('id-ID').format(abs);
  return amount < 0 ? `-Rp ${formatted}` : `Rp ${formatted}`;
}

export function buildAnonymousAiUserPrompt(payload: AnonymousFinancialSummaryPayload): string {
  const grossProfit = payload.revenue - payload.cogs;
  return [
    `Data Ringkasan Keuangan Anonim (Periode Tahun ${payload.periodYear}, Standar ${payload.accountingStandard}):`,
    `- Kas & Bank (1101 + 1102): ${formatRpPlain(payload.cashAndBank)}`,
    `- Piutang Usaha (1201): ${formatRpPlain(payload.receivablesTotal)} (Jatuh tempo/overdue: ${payload.overdueReceivablesCount} faktur)`,
    `- Persediaan FIFO (1301): ${formatRpPlain(payload.inventoryValue)} (${payload.skuCount} SKU, ${payload.totalUnits} unit, stok menipis/habis: ${payload.lowStockCount} SKU)`,
    `- Utang Usaha (2101): ${formatRpPlain(payload.payablesTotal)} (Jatuh tempo/overdue: ${payload.overduePayablesCount} tagihan)`,
    `- Aset Tetap Bersih (1501 - 1502): ${formatRpPlain(payload.fixedAssetsNet)}`,
    `- Modal / Ekuitas (3101): ${formatRpPlain(payload.equityTotal)}`,
    `- Omzet / Pendapatan (4101): ${formatRpPlain(payload.revenue)}`,
    `- HPP FIFO (5101): ${formatRpPlain(payload.cogs)}`,
    `- Laba Kotor (Omzet - HPP): ${formatRpPlain(grossProfit)} (Gross Margin: ${payload.grossMarginPct}%)`,
    `- Beban Operasional (6101+): ${formatRpPlain(payload.operatingExpenses)}`,
    `- Laba Bersih Operasional: ${formatRpPlain(payload.netProfit)}`,
    '',
    `Pertanyaan Fokus: ${payload.question}`,
  ].join('\n');
}
