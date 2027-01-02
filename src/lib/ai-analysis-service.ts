import {
  AI_DISCLAIMER_TEXT,
  AI_SYSTEM_INSTRUCTION_ID,
  AI_UNCONFIGURED_MESSAGE,
  type AiPlanTier,
  type AiQuotaSnapshot,
  type AnonymousFinancialSummaryPayload,
  buildAiQuotaSnapshot,
  buildAnonymousAiUserPrompt,
  getAiDailyLimit,
  getJakartaDateKey,
  sanitizeAnonymousAiRequestBody,
} from '../shared/ai-analysis.js';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const GEMINI_TIMEOUT_MS = 20_000;
const TENANT_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

interface QuotaStoreEntry {
  dateKey: string;
  count: number;
}

const quotaUsageStore = new Map<string, QuotaStoreEntry>();

function pruneStaleQuotaEntries(currentDateKey: string): void {
  if (quotaUsageStore.size <= 500) return;
  for (const [key, entry] of quotaUsageStore.entries()) {
    if (entry.dateKey !== currentDateKey) {
      quotaUsageStore.delete(key);
    }
  }
}

export function getServerGeminiConfig(): {
  apiKey: string;
  model: string;
  configured: boolean;
} {
  const rawKey = (process.env.GEMINI_API_KEY || '').trim();
  const configured =
    rawKey.length > 0 && rawKey !== 'MY_GEMINI_API_KEY' && rawKey !== 'YOUR_GEMINI_API_KEY';
  const rawModel = (process.env.GEMINI_MODEL || '').trim();
  const safeModel =
    rawModel && /^[a-zA-Z0-9._-]+$/.test(rawModel) ? rawModel : DEFAULT_GEMINI_MODEL;

  return {
    apiKey: rawKey,
    model: safeModel,
    configured,
  };
}

export function getAiQuotaExceededMessage(planTier: AiPlanTier): string {
  if (planTier === 'trial') {
    return 'Kuota hari ini habis (3/3). Upgrade ke Paket Pro (Rp150.000/30 hari) untuk mendapatkan 10 analisis/hari.';
  }
  if (planTier === 'pro') {
    return 'Kuota hari ini sudah tercapai (10/10). Kuota direset otomatis pukul 00:00 WIB.';
  }
  return 'Paket langganan tidak aktif. Aktifkan Paket Pro (Rp150.000/30 hari) untuk menggunakan Asisten Analisis AI.';
}

export function readServerAiQuotaUsage(params: {
  uid: string;
  tenantId: string;
  dateKey: string;
}): number {
  pruneStaleQuotaEntries(params.dateKey);
  const key = `${params.uid}:${params.tenantId}:${params.dateKey}`;
  const entry = quotaUsageStore.get(key);
  if (!entry || entry.dateKey !== params.dateKey) return 0;
  return entry.count;
}

export function setServerAiQuotaUsage(params: {
  uid: string;
  tenantId: string;
  dateKey: string;
  count: number;
}): number {
  pruneStaleQuotaEntries(params.dateKey);
  const key = `${params.uid}:${params.tenantId}:${params.dateKey}`;
  const safeCount = Math.max(0, Math.floor(Number.isFinite(params.count) ? params.count : 0));
  quotaUsageStore.set(key, { dateKey: params.dateKey, count: safeCount });
  return safeCount;
}

export interface AiAnalyzeServiceResult {
  status: number;
  body:
    | {
        analysis: string;
        model: string;
        quota: AiQuotaSnapshot;
        disclaimer: string;
      }
    | {
        error: string;
        code?: string;
        quota?: AiQuotaSnapshot;
      };
}

interface GeminiGenerateContentResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
    finishReason?: string;
  }>;
  error?: {
    code?: number;
    status?: string;
    message?: string;
  };
}

function normalizePlanTier(raw: unknown): AiPlanTier {
  if (raw === 'pro' || raw === 'ACTIVE') return 'pro';
  if (raw === 'trial' || raw === 'TRIAL') return 'trial';
  return 'expired';
}

export async function executeAiFinancialAnalysis(params: {
  uid: string;
  rawBody: Record<string, unknown>;
  now?: Date;
  fetchImpl?: typeof fetch;
}): Promise<AiAnalyzeServiceResult> {
  const { uid, rawBody, now = new Date(), fetchImpl = fetch } = params;

  const rawTenantId =
    typeof rawBody.tenantId === 'string' && TENANT_ID_RE.test(rawBody.tenantId.trim())
      ? rawBody.tenantId.trim()
      : 'default';
  const planTier = normalizePlanTier(rawBody.planTier);
  const clientUsed =
    typeof rawBody.usedToday === 'number' && Number.isFinite(rawBody.usedToday)
      ? Math.max(0, Math.floor(rawBody.usedToday))
      : 0;

  let summary: AnonymousFinancialSummaryPayload;
  try {
    summary = sanitizeAnonymousAiRequestBody(rawBody);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Data analisis tidak valid.';
    return {
      status: 400,
      body: {
        error: msg.startsWith('VALIDATION:') ? msg.slice('VALIDATION:'.length) : msg,
      },
    };
  }

  const dateKey = getJakartaDateKey(now);
  const limit = getAiDailyLimit(planTier);
  const serverUsed = readServerAiQuotaUsage({ uid, tenantId: rawTenantId, dateKey });
  const currentUsed = Math.max(serverUsed, clientUsed);
  const currentQuota = buildAiQuotaSnapshot({ planTier, used: currentUsed, dateKey });

  if (limit <= 0) {
    return {
      status: 403,
      body: {
        code: 'SUBSCRIPTION_REQUIRED',
        error: getAiQuotaExceededMessage('expired'),
        quota: currentQuota,
      },
    };
  }

  if (currentUsed >= limit) {
    return {
      status: 429,
      body: {
        code: 'DAILY_QUOTA_EXCEEDED',
        error: getAiQuotaExceededMessage(planTier),
        quota: currentQuota,
      },
    };
  }

  const cfg = getServerGeminiConfig();
  if (!cfg.configured) {
    return {
      status: 503,
      body: {
        code: 'AI_NOT_CONFIGURED',
        error: AI_UNCONFIGURED_MESSAGE,
        quota: currentQuota,
      },
    };
  }

  const callGeminiModel = async (modelId: string): Promise<Response> => {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      modelId,
    )}:generateContent`;
    return fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': cfg.apiKey,
      },
      body: JSON.stringify({
        system_instruction: {
          parts: [{ text: AI_SYSTEM_INSTRUCTION_ID }],
        },
        contents: [
          {
            role: 'user',
            parts: [{ text: buildAnonymousAiUserPrompt(summary) }],
          },
        ],
        generationConfig: {
          maxOutputTokens: 500,
          temperature: 0.3,
        },
      }),
      signal: controller.signal,
    });
  };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);

  try {
    let activeModel = cfg.model;
    let response = await callGeminiModel(activeModel);

    // Gracefully fall back to the active lite model if an older model ID returns 404 NOT_FOUND
    if (response.status === 404 && activeModel !== DEFAULT_GEMINI_MODEL) {
      activeModel = DEFAULT_GEMINI_MODEL;
      response = await callGeminiModel(activeModel);
    }

    if (!response.ok) {
      let upstreamCode: string | undefined;
      try {
        const errJson = (await response.json()) as GeminiGenerateContentResponse;
        upstreamCode = errJson.error?.status;
      } catch {
        // ignore non-JSON error bodies
      }
      if (response.status === 429) {
        return {
          status: 429,
          body: {
            code: 'UPSTREAM_RATE_LIMITED',
            error:
              'Layanan analisis AI sedang sibuk. Silakan tunggu beberapa saat lalu coba lagi.',
            quota: currentQuota,
          },
        };
      }
      if (response.status === 401 || response.status === 403) {
        return {
          status: 503,
          body: {
            code: 'AI_AUTH_FAILED',
            error: AI_UNCONFIGURED_MESSAGE,
            quota: currentQuota,
          },
        };
      }
      console.error('[ai-analyze] upstream error', {
        status: response.status,
        upstreamCode: upstreamCode ?? 'UNKNOWN',
        model: activeModel,
      });
      return {
        status: 502,
        body: {
          code: 'AI_UPSTREAM_ERROR',
          error:
            response.status === 404
              ? `Model AI "${activeModel}" tidak tersedia. Periksa konfigurasi GEMINI_MODEL di server.`
              : 'Gagal menghasilkan analisis dari layanan AI. Silakan coba kembali.',
          quota: currentQuota,
        },
      };
    }

    const data = (await response.json()) as GeminiGenerateContentResponse;
    const text = (data.candidates?.[0]?.content?.parts ?? [])
      .map((p) => (typeof p.text === 'string' ? p.text : ''))
      .join('\n')
      .trim();

    if (!text) {
      return {
        status: 502,
        body: {
          code: 'AI_EMPTY_RESPONSE',
          error: 'Layanan AI tidak mengembalikan teks analisis. Silakan coba pertanyaan lain.',
          quota: currentQuota,
        },
      };
    }

    const nextUsed = setServerAiQuotaUsage({
      uid,
      tenantId: rawTenantId,
      dateKey,
      count: currentUsed + 1,
    });

    return {
      status: 200,
      body: {
        analysis: text,
        model: activeModel,
        quota: buildAiQuotaSnapshot({ planTier, used: nextUsed, dateKey }),
        disclaimer: AI_DISCLAIMER_TEXT,
      },
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    console.error('[ai-analyze] request failed', {
      reason: isAbort ? 'TIMEOUT' : 'NETWORK',
      model: cfg.model,
    });
    return {
      status: isAbort ? 504 : 502,
      body: {
        code: isAbort ? 'AI_TIMEOUT' : 'AI_NETWORK_ERROR',
        error: isAbort
          ? 'Permintaan analisis AI melebihi batas waktu. Silakan coba lagi.'
          : 'Tidak dapat menghubungi layanan AI saat ini. Silakan coba beberapa saat lagi.',
        quota: currentQuota,
      },
    };
  } finally {
    clearTimeout(timeout);
  }
}

export function resetServerAiQuotaStoreForTests(): void {
  quotaUsageStore.clear();
}
