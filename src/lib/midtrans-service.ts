import crypto from 'crypto';
import {
  PRO_EXTENSION_DAYS,
  PRO_MONTHLY_PRICE_IDR,
  TRIAL_DAYS,
} from '../shared/subscription.ts';

export interface MidtransClientConfig {
  priceIdr: number;
  durationDays: number;
  trialDays: number;
  clientKey: string;
  isProduction: boolean;
  configured: boolean;
  snapJsUrl: string;
}

export function getMidtransEnv() {
  const serverKey = (process.env.MIDTRANS_SERVER_KEY ?? '').trim();
  const clientKey = (process.env.MIDTRANS_CLIENT_KEY ?? '').trim();
  const isProduction = process.env.MIDTRANS_IS_PRODUCTION === 'true';
  return { serverKey, clientKey, isProduction };
}

export function getMidtransClientConfig(): MidtransClientConfig {
  const { serverKey, clientKey, isProduction } = getMidtransEnv();
  return {
    priceIdr: PRO_MONTHLY_PRICE_IDR,
    durationDays: PRO_EXTENSION_DAYS,
    trialDays: TRIAL_DAYS,
    clientKey,
    isProduction,
    configured: Boolean(serverKey && clientKey),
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
      'MIDTRANS_NOT_CONFIGURED:Kredensial Midtrans (MIDTRANS_SERVER_KEY dan MIDTRANS_CLIENT_KEY) belum dikonfigurasi pada environment server.',
    );
  }
  if (clientKey.startsWith('Mid-server-') || clientKey.startsWith('SB-Mid-server-')) {
    throw new Error(
      'MIDTRANS_NOT_CONFIGURED:MIDTRANS_CLIENT_KEY berisi Server Key (berawalan Mid-server-). Ganti dengan Client Key (SB-Mid-client-... untuk Sandbox atau Mid-client-... untuk Production).',
    );
  }
  if (serverKey.startsWith('Mid-client-') || serverKey.startsWith('SB-Mid-client-')) {
    throw new Error(
      'MIDTRANS_NOT_CONFIGURED:MIDTRANS_SERVER_KEY berisi Client Key. Ganti dengan Server Key (SB-Mid-server-... untuk Sandbox atau Mid-server-... untuk Production).',
    );
  }
  if (!isProduction && (serverKey.startsWith('Mid-') || clientKey.startsWith('Mid-'))) {
    throw new Error(
      'MIDTRANS_NOT_CONFIGURED:Mode Sandbox aktif (MIDTRANS_IS_PRODUCTION=false), tetapi kunci yang diisi berformat Production (tanpa awalan SB-). Gunakan kunci Sandbox (SB-Mid-...) atau set MIDTRANS_IS_PRODUCTION=true.',
    );
  }
  if (isProduction && (serverKey.startsWith('SB-') || clientKey.startsWith('SB-'))) {
    throw new Error(
      'MIDTRANS_NOT_CONFIGURED:Mode Production aktif (MIDTRANS_IS_PRODUCTION=true), tetapi kunci yang diisi masih kunci Sandbox (SB-Mid-...).',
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
  }>(resp);

  if (!resp.ok || !data.token) {
    const errMsg = data.error_messages?.join(', ') || `HTTP ${resp.status}`;
    throw new Error(`MIDTRANS_API_ERROR:Gagal membuat transaksi Snap Midtrans (${errMsg}).`);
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
  if (!serverKey || !params.signatureKey) return false;

  const expectedHex = crypto
    .createHash('sha512')
    .update(`${params.orderId}${params.statusCode}${params.grossAmount}${serverKey}`)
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
