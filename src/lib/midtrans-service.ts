import crypto from 'node:crypto';
import {
  PRO_EXTENSION_DAYS,
  PRO_MONTHLY_PRICE_IDR,
  TRIAL_DAYS,
} from '../shared/subscription.js';

export type MidtransKeyKind =
  | 'SANDBOX_SERVER'
  | 'SANDBOX_CLIENT'
  | 'PRODUCTION_SERVER'
  | 'PRODUCTION_CLIENT'
  | 'EMPTY'
  | 'INVALID';

export interface MidtransClientConfig {
  priceIdr: number;
  durationDays: number;
  trialDays: number;
  clientKey: string;
  isProduction: boolean;
  configured: boolean;
  preCommercialMode: boolean;
  configIssue: string | null;
  serverKeyValid: boolean;
  clientKeyValid: boolean;
  serverKeyKind: MidtransKeyKind;
  clientKeyKind: MidtransKeyKind;
  snapJsUrl: string;
}

function classifyMidtransKey(val: string): MidtransKeyKind {
  if (!val) return 'EMPTY';
  if (val.startsWith('SB-Mid-server-')) return 'SANDBOX_SERVER';
  if (val.startsWith('SB-Mid-client-')) return 'SANDBOX_CLIENT';
  if (val.startsWith('Mid-server-')) return 'PRODUCTION_SERVER';
  if (val.startsWith('Mid-client-')) return 'PRODUCTION_CLIENT';
  return 'INVALID';
}

export function getMidtransEnv() {
  const preCommercialMode = process.env.MIDTRANS_PRE_COMMERCIAL === 'true';
  const serverKey = (process.env.MIDTRANS_SERVER_KEY ?? '').trim();
  const clientKey = (process.env.MIDTRANS_CLIENT_KEY ?? '').trim();
  const isProduction = process.env.MIDTRANS_IS_PRODUCTION === 'true';
  return { preCommercialMode, serverKey, clientKey, isProduction };
}

export function getMidtransClientConfig(): MidtransClientConfig {
  const { preCommercialMode, serverKey, clientKey, isProduction } = getMidtransEnv();
  const serverKeyKind = classifyMidtransKey(serverKey);
  const clientKeyKind = classifyMidtransKey(clientKey);
  const serverKeyValid = isProduction
    ? serverKeyKind === 'PRODUCTION_SERVER'
    : serverKeyKind === 'SANDBOX_SERVER';
  const clientKeyValid = isProduction
    ? clientKeyKind === 'PRODUCTION_CLIENT'
    : clientKeyKind === 'SANDBOX_CLIENT';

  if (preCommercialMode) {
    return {
      priceIdr: PRO_MONTHLY_PRICE_IDR,
      durationDays: PRO_EXTENSION_DAYS,
      trialDays: TRIAL_DAYS,
      clientKey: '',
      isProduction: false,
      configured: false,
      preCommercialMode: true,
      configIssue: null,
      serverKeyValid,
      clientKeyValid,
      serverKeyKind,
      clientKeyKind,
      snapJsUrl: 'https://app.sandbox.midtrans.com/snap/snap.js',
    };
  }

  let isValid = false;
  let configIssue: string | null = null;

  try {
    validateMidtransConfig();
    isValid = Boolean(serverKey && clientKey);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    configIssue = msg.startsWith('MIDTRANS_NOT_CONFIGURED:')
      ? msg.slice('MIDTRANS_NOT_CONFIGURED:'.length)
      : msg;
  }

  return {
    priceIdr: PRO_MONTHLY_PRICE_IDR,
    durationDays: PRO_EXTENSION_DAYS,
    trialDays: TRIAL_DAYS,
    clientKey: isValid ? clientKey : '',
    isProduction,
    configured: isValid,
    preCommercialMode: false,
    configIssue,
    serverKeyValid,
    clientKeyValid,
    serverKeyKind,
    clientKeyKind,
    snapJsUrl: isProduction
      ? 'https://app.midtrans.com/snap/snap.js'
      : 'https://app.sandbox.midtrans.com/snap/snap.js',
  };
}

function buildBasicAuthHeader(serverKey: string): string {
  return `Basic ${Buffer.from(`${serverKey}:`).toString('base64')}`;
}

export function validateMidtransConfig(): {
  serverKey: string;
  clientKey: string;
  isProduction: boolean;
} {
  const { serverKey, clientKey, isProduction } = getMidtransEnv();
  if (!serverKey || !clientKey) {
    throw new Error(
      isProduction
        ? 'MIDTRANS_NOT_CONFIGURED:Kredensial Midtrans Production (MIDTRANS_SERVER_KEY dan MIDTRANS_CLIENT_KEY) belum diisi di Secrets server.'
        : 'MIDTRANS_NOT_CONFIGURED:Mode Sandbox aktif, tetapi MIDTRANS_SERVER_KEY (SB-Mid-server-...) dan MIDTRANS_CLIENT_KEY (SB-Mid-client-...) belum diisi pada Secrets server.',
    );
  }
  if (clientKey.startsWith('SB-Mid-server-')) {
    throw new Error(
      'MIDTRANS_NOT_CONFIGURED:MIDTRANS_CLIENT_KEY saat ini terisi Server Key Sandbox (awalan SB-Mid-server-...), bukan Client Key. Di Dashboard Midtrans Sandbox → Settings → Access Keys, salin kolom Client Key (awalan SB-Mid-client-...), bukan Server Key.',
    );
  }
  if (clientKey.startsWith('Mid-server-')) {
    throw new Error(
      'MIDTRANS_NOT_CONFIGURED:MIDTRANS_CLIENT_KEY berisi Server Key Production (awalan Mid-server-...). Ganti dengan Client Key Sandbox (berawalan SB-Mid-client-...).',
    );
  }
  if (serverKey.startsWith('Mid-client-') || serverKey.startsWith('SB-Mid-client-')) {
    throw new Error(
      'MIDTRANS_NOT_CONFIGURED:MIDTRANS_SERVER_KEY berisi Client Key. Ganti dengan Server Key Sandbox (berawalan SB-Mid-server-...).',
    );
  }
  if (!isProduction && (serverKey.startsWith('Mid-') || clientKey.startsWith('Mid-'))) {
    throw new Error(
      'MIDTRANS_NOT_CONFIGURED:Mode Sandbox aktif (MIDTRANS_IS_PRODUCTION=false), tetapi kunci yang diisi berformat Production (tanpa awalan SB-). Gunakan Client & Server Key Sandbox (SB-Mid-...) dari dashboard Midtrans Sandbox.',
    );
  }
  if (!isProduction && (!serverKey.startsWith('SB-Mid-server-') || !clientKey.startsWith('SB-Mid-client-'))) {
    throw new Error(
      'MIDTRANS_NOT_CONFIGURED:Format kunci Midtrans Sandbox tidak valid. Pastikan MIDTRANS_SERVER_KEY diawali SB-Mid-server- dan MIDTRANS_CLIENT_KEY diawali SB-Mid-client-.',
    );
  }
  if (isProduction && (serverKey.startsWith('SB-') || clientKey.startsWith('SB-'))) {
    throw new Error(
      'MIDTRANS_NOT_CONFIGURED:Mode Production aktif (MIDTRANS_IS_PRODUCTION=true), tetapi kunci yang diisi masih kunci Sandbox (SB-Mid-...).',
    );
  }
  if (isProduction && (!serverKey.startsWith('Mid-server-') || !clientKey.startsWith('Mid-client-'))) {
    throw new Error(
      'MIDTRANS_NOT_CONFIGURED:Format kunci Midtrans Production tidak valid. Pastikan MIDTRANS_SERVER_KEY diawali Mid-server- dan MIDTRANS_CLIENT_KEY diawali Mid-client-.',
    );
  }
  return { serverKey, clientKey, isProduction };
}

async function parseMidtransJson<T>(resp: Response): Promise<T> {
  const raw = await resp.text();
  if (!raw) return {} as T;
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new Error(
      `MIDTRANS_API_ERROR:Respons Midtrans tidak valid (HTTP ${resp.status}). Periksa kesesuaian Server Key & mode Sandbox/Production.`,
    );
  }
}

export async function createMidtransSnapTransaction(params: {
  orderId: string;
  companyId: string;
  companyName: string;
  uid: string;
  customerEmail: string;
  customerName: string;
}): Promise<{ token: string; redirectUrl: string }> {
  const { serverKey, isProduction } = validateMidtransConfig();

  const endpoint = isProduction
    ? 'https://app.midtrans.com/snap/v1/transactions'
    : 'https://app.sandbox.midtrans.com/snap/v1/transactions';

  const body = {
    transaction_details: {
      order_id: params.orderId,
      gross_amount: PRO_MONTHLY_PRICE_IDR,
    },
    item_details: [
      {
        id: 'VENTURELEDGER-PRO-30D',
        price: PRO_MONTHLY_PRICE_IDR,
        quantity: 1,
        name: `VentureLedger Pro 30 Hari (${params.companyName.slice(0, 24)})`,
      },
    ],
    customer_details: {
      first_name: params.customerName || 'Pengguna VentureLedger',
      email: params.customerEmail || 'billing@ventureledger.id',
    },
    custom_field1: params.uid,
    custom_field2: params.companyId,
  };

  let resp: Response;
  try {
    resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: buildBasicAuthHeader(serverKey),
      },
      body: JSON.stringify(body),
    });
  } catch (err) {
    throw new Error(
      `MIDTRANS_API_ERROR:Gagal menghubungi server Midtrans Snap (${err instanceof Error ? err.message : 'network error'}).`,
    );
  }

  const data = await parseMidtransJson<{
    token?: string;
    redirect_url?: string;
    error_messages?: string[];
    status_message?: string;
    message?: string;
  }>(resp);

  if (!resp.ok || !data.token) {
    const detail =
      data.error_messages?.join(', ') ||
      data.status_message ||
      data.message ||
      `HTTP ${resp.status}`;
    const authHint =
      resp.status === 401
        ? ` — Pastikan MIDTRANS_SERVER_KEY ${isProduction ? 'Production' : 'Sandbox'} di Settings → Secrets aktif, tidak ter-reset, sesuai merchant, dan IP server diizinkan Midtrans.`
        : '';
    throw new Error(`MIDTRANS_API_ERROR:Gagal membuat transaksi Snap Midtrans (${detail})${authHint}`);
  }

  return {
    token: data.token,
    redirectUrl: data.redirect_url ?? '',
  };
}

export async function fetchMidtransTransactionStatus(orderId: string): Promise<{
  orderId: string;
  transactionStatus: string;
  fraudStatus?: string;
  grossAmount: string;
  statusCode: string;
}> {
  const { serverKey, isProduction } = getMidtransEnv();
  if (!serverKey) {
    throw new Error('MIDTRANS_NOT_CONFIGURED:MIDTRANS_SERVER_KEY belum dikonfigurasi di server.');
  }

  const endpoint = isProduction
    ? `https://api.midtrans.com/v2/${encodeURIComponent(orderId)}/status`
    : `https://api.sandbox.midtrans.com/v2/${encodeURIComponent(orderId)}/status`;

  let resp: Response;
  try {
    resp = await fetch(endpoint, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: buildBasicAuthHeader(serverKey),
      },
    });
  } catch (err) {
    throw new Error(
      `MIDTRANS_API_ERROR:Gagal menghubungi API status Midtrans (${err instanceof Error ? err.message : 'network error'}).`,
    );
  }

  const data = await parseMidtransJson<{
    order_id?: string;
    transaction_status?: string;
    fraud_status?: string;
    gross_amount?: string;
    status_code?: string;
    status_message?: string;
  }>(resp);

  if (!resp.ok || !data.transaction_status) {
    throw new Error(
      `MIDTRANS_API_ERROR:${data.status_message || `Status transaksi Midtrans gagal diambil (HTTP ${resp.status})`}`,
    );
  }

  return {
    orderId: data.order_id ?? orderId,
    transactionStatus: data.transaction_status,
    fraudStatus: data.fraud_status,
    grossAmount: String(data.gross_amount ?? PRO_MONTHLY_PRICE_IDR),
    statusCode: String(data.status_code ?? '200'),
  };
}

export function verifyMidtransSignature(params: {
  orderId: string;
  statusCode: string;
  grossAmount: string;
  signatureKey: string;
}): boolean {
  const { serverKey } = getMidtransEnv();
  const signatureSecretKey = (
    process.env.MIDTRANS_SIGNATURE_SECRET_KEY || serverKey || ''
  ).trim();
  if (!signatureSecretKey || !params.signatureKey) return false;

  const expectedHex = crypto
    .createHash('sha512')
    .update(`${params.orderId}${params.statusCode}${params.grossAmount}${signatureSecretKey}`)
    .digest('hex');

  const expectedBuf = Buffer.from(expectedHex, 'utf8');
  const providedBuf = Buffer.from(params.signatureKey.trim().toLowerCase(), 'utf8');
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

export function isMidtransPaymentSuccess(
  transactionStatus: string,
  fraudStatus?: string,
): boolean {
  if (transactionStatus === 'settlement') return true;
  if (transactionStatus === 'capture') {
    return !fraudStatus || fraudStatus === 'accept';
  }
  return false;
}
