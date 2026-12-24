import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  verifyFirebaseIdToken,
  type VerifiedFirebaseTokenUser,
} from '../src/lib/firebase-jwt.js';
import {
  createMidtransSnapTransaction,
  fetchMidtransTransactionStatus,
  getMidtransClientConfig,
  isMidtransPaymentSuccess,
  validateMidtransConfig,
  verifyMidtransSignature,
} from '../src/lib/midtrans-service.js';
import {
  buildMidtransOrderId,
  buildPreCommercialMidtransOrder,
} from '../src/shared/erp-engine.js';
import {
  PRO_MONTHLY_PRICE_IDR,
  computeExtendedExpiresAt,
} from '../src/shared/subscription.js';

const MAX_BODY_BYTES = 1_048_576; // 1MB

type VercelRequest = IncomingMessage & {
  body?: unknown;
  query?: Record<string, string | string[] | undefined>;
};

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  if (res.headersSent) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req: VercelRequest): Promise<Record<string, unknown>> {
  if (req.body !== undefined) {
    if (typeof req.body === 'object' && req.body !== null && !Array.isArray(req.body)) {
      return req.body as Record<string, unknown>;
    }
    if (typeof req.body === 'string') {
      const parsed = JSON.parse(req.body || '{}') as unknown;
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
      throw new Error('VALIDATION:Format JSON body harus berupa objek.');
    }
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;

  await new Promise<void>((resolve, reject) => {
    req.on('data', (chunk: Buffer | string) => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      totalBytes += buf.length;
      if (totalBytes > MAX_BODY_BYTES) {
        reject(new Error('PAYLOAD_TOO_LARGE:Ukuran body melebihi batas 1MB.'));
        return;
      }
      chunks.push(buf);
    });
    req.on('end', () => resolve());
    req.on('error', (err) => reject(err));
  });

  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('VALIDATION:Body JSON tidak valid.');
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('VALIDATION:Format JSON body harus berupa objek.');
  }
  return parsed as Record<string, unknown>;
}

async function authenticateRequest(req: VercelRequest): Promise<VerifiedFirebaseTokenUser | null> {
  const rawAuth = req.headers.authorization;
  const authHeader = Array.isArray(rawAuth) ? rawAuth[0] : rawAuth;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return null;
  return verifyFirebaseIdToken(token);
}

function handleApiError(res: ServerResponse, error: unknown, fallback: string): void {
  const msg = error instanceof Error ? error.message : String(error ?? '');
  if (msg.startsWith('PAYLOAD_TOO_LARGE:')) {
    sendJson(res, 413, { error: msg.slice('PAYLOAD_TOO_LARGE:'.length) });
    return;
  }
  if (msg.startsWith('VALIDATION:')) {
    sendJson(res, 400, { error: msg.slice('VALIDATION:'.length) });
    return;
  }
  if (msg.startsWith('MIDTRANS_NOT_CONFIGURED:')) {
    sendJson(res, 503, {
      code: 'MIDTRANS_NOT_CONFIGURED',
      error: msg.slice('MIDTRANS_NOT_CONFIGURED:'.length),
    });
    return;
  }
  if (msg.startsWith('MIDTRANS_API_ERROR:')) {
    sendJson(res, 502, { error: msg.slice('MIDTRANS_API_ERROR:'.length) });
    return;
  }
  if (msg.startsWith('AMOUNT_MISMATCH:')) {
    sendJson(res, 400, { error: msg.slice('AMOUNT_MISMATCH:'.length) });
    return;
  }
  if (msg.startsWith('INVALID_TOKEN:') || msg.startsWith('UNKNOWN_KID:')) {
    sendJson(res, 401, { error: 'Akses ditolak: sesi tidak valid atau kedaluwarsa.' });
    return;
  }

  console.error(fallback, error);
  sendJson(res, 500, { error: fallback });
}

function getNormalizedPathname(req: VercelRequest): string {
  const url = new URL(req.url || '/', 'http://localhost');
  const trimmed = url.pathname.replace(/\/+$/, '');
  return trimmed || '/';
}

export default async function handler(req: VercelRequest, res: ServerResponse): Promise<void> {
  try {
    const method = (req.method || 'GET').toUpperCase();
    const pathname = getNormalizedPathname(req);

    if (method === 'OPTIONS') {
      res.statusCode = 204;
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
      res.end();
      return;
    }

    if (method === 'GET' && (pathname === '/api/health' || pathname === '/api')) {
      sendJson(res, 200, {
        ok: true,
        service: 'VentureLedger ERP API',
        runtime: 'vercel-serverless',
      });
      return;
    }

    if (method === 'GET' && pathname === '/api/v1/billing/config') {
      const cfg = getMidtransClientConfig();
      sendJson(res, 200, {
        ...cfg,
        starterTierMode: true,
        preCommercialMode: cfg.preCommercialMode,
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/v1/billing/create-transaction') {
      let user: VerifiedFirebaseTokenUser | null;
      try {
        user = await authenticateRequest(req);
      } catch {
        sendJson(res, 401, { error: 'Akses ditolak: sesi tidak valid atau kedaluwarsa.' });
        return;
      }
      if (!user) {
        sendJson(res, 401, { error: 'Akses ditolak: token autentikasi tidak ditemukan.' });
        return;
      }

      const body = await readJsonBody(req);
      const companyId = typeof body.companyId === 'string' ? body.companyId.trim() : '';
      if (!companyId || companyId.length > 128) {
        sendJson(res, 400, { error: 'ID entitas perusahaan wajib diisi.' });
        return;
      }
      const companyNameRaw = typeof body.companyName === 'string' ? body.companyName.trim() : '';
      const companyName = (companyNameRaw || 'Entitas VentureLedger ERP').slice(0, 180);

      const cfg = getMidtransClientConfig();
      const customerEmail = user.email || 'merchant@ventuream.id';
      const customerName = user.name || 'Pengguna VentureLedger';

      if (!cfg.preCommercialMode) {
        validateMidtransConfig();
        const orderId = buildMidtransOrderId({
          companyId,
          isProduction: cfg.isProduction,
        });
        const snap = await createMidtransSnapTransaction({
          orderId,
          companyId,
          companyName,
          uid: user.uid,
          customerEmail,
          customerName,
        });
        sendJson(res, 200, {
          mode: cfg.isProduction ? 'MIDTRANS_PRODUCTION' : 'MIDTRANS_SANDBOX',
          orderId,
          snapToken: snap.token,
          redirectUrl: snap.redirectUrl,
          clientKey: cfg.clientKey,
          snapJsUrl: cfg.snapJsUrl,
          amount: PRO_MONTHLY_PRICE_IDR,
          companyName,
          customerEmail,
          customerName,
        });
        return;
      }

      const order = buildPreCommercialMidtransOrder({
        companyId,
        companyName,
        customerEmail,
        customerName,
        grossAmount: PRO_MONTHLY_PRICE_IDR,
      });

      sendJson(res, 200, {
        mode: 'PRE_COMMERCIAL_SIMULATION',
        orderId: order.orderId,
        amount: order.grossAmount,
        companyName: order.companyName,
        customerEmail: order.customerEmail,
        customerName: order.customerName,
        createdAtIso: order.createdAtIso,
        vaNumberByChannel: order.vaNumberByChannel,
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/v1/billing/verify-transaction') {
      let user: VerifiedFirebaseTokenUser | null;
      try {
        user = await authenticateRequest(req);
      } catch {
        sendJson(res, 401, { error: 'Akses ditolak: sesi tidak valid atau kedaluwarsa.' });
        return;
      }
      if (!user) {
        sendJson(res, 401, { error: 'Akses ditolak: token autentikasi tidak ditemukan.' });
        return;
      }

      const body = await readJsonBody(req);
      const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
      if (orderId.length < 4 || orderId.length > 128) {
        sendJson(res, 400, { error: 'Order ID Midtrans tidak valid.' });
        return;
      }
      const simulatedMethod =
        typeof body.simulatedMethod === 'string' ? body.simulatedMethod.slice(0, 64) : undefined;
      const currentExpiresAtIso =
        typeof body.currentExpiresAtIso === 'string'
          ? body.currentExpiresAtIso.slice(0, 64)
          : undefined;

      const cfg = getMidtransClientConfig();
      if (!cfg.preCommercialMode) {
        validateMidtransConfig();
        const status = await fetchMidtransTransactionStatus(orderId);
        const parsedAmount = Math.round(Number(status.grossAmount));
        if (!Number.isFinite(parsedAmount) || parsedAmount !== PRO_MONTHLY_PRICE_IDR) {
          throw new Error(
            'AMOUNT_MISMATCH:Nominal transaksi Midtrans tidak sesuai dengan tarif Paket Pro.',
          );
        }
        const paid = isMidtransPaymentSuccess(status.transactionStatus, status.fraudStatus);
        sendJson(res, 200, {
          processed: paid,
          alreadyPaid: false,
          preCommercialSimulated: false,
          transactionStatus: status.transactionStatus,
          subscription: paid
            ? {
                plan: 'PRO' as const,
                status: 'ACTIVE' as const,
                expiresAt: computeExtendedExpiresAt(currentExpiresAtIso).toISOString(),
                lastOrderId: orderId,
              }
            : null,
        });
        return;
      }

      const nextExpiry = computeExtendedExpiresAt(currentExpiresAtIso);
      sendJson(res, 200, {
        processed: true,
        alreadyPaid: false,
        preCommercialSimulated: true,
        transactionStatus: 'settlement',
        paymentMethod: simulatedMethod || 'QRIS / Virtual Account (Pra-Komersial)',
        subscription: {
          plan: 'PRO' as const,
          status: 'ACTIVE' as const,
          expiresAt: nextExpiry.toISOString(),
          lastOrderId: orderId,
        },
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/v1/billing/midtrans-webhook') {
      const body = await readJsonBody(req);
      const orderId = typeof body.order_id === 'string' ? body.order_id : '';
      const statusCode = typeof body.status_code === 'string' ? body.status_code : '';
      const signatureKey = typeof body.signature_key === 'string' ? body.signature_key : '';
      const transactionStatus =
        typeof body.transaction_status === 'string' ? body.transaction_status : '';
      const grossAmountValid =
        typeof body.gross_amount === 'string' || typeof body.gross_amount === 'number';

      if (
        orderId.length < 4 ||
        orderId.length > 128 ||
        statusCode.length < 1 ||
        statusCode.length > 16 ||
        signatureKey.length < 16 ||
        signatureKey.length > 256 ||
        transactionStatus.length < 1 ||
        transactionStatus.length > 64 ||
        !grossAmountValid
      ) {
        sendJson(res, 400, { error: 'Payload notifikasi Midtrans tidak lengkap atau tidak valid.' });
        return;
      }

      const validSignature = verifyMidtransSignature({
        orderId,
        statusCode,
        grossAmount: String(body.gross_amount),
        signatureKey,
      });
      if (!validSignature) {
        sendJson(res, 403, { error: 'Signature Midtrans tidak valid.' });
        return;
      }

      const cfg = getMidtransClientConfig();
      sendJson(res, 200, {
        ok: true,
        preCommercialMode: cfg.preCommercialMode,
        environment: cfg.isProduction ? 'PRODUCTION' : 'SANDBOX',
        orderId,
        transactionStatus,
        note: 'Webhook Midtrans terverifikasi secara kriptografis.',
      });
      return;
    }

    sendJson(res, 404, { error: 'Endpoint API tidak ditemukan.' });
  } catch (error) {
    handleApiError(res, error, 'Gagal memproses permintaan API VentureLedger.');
  }
}
