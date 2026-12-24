import express from 'express';
import dotenv from 'dotenv';
import { z } from 'zod';
import { requireAuth, type AuthRequest } from './middleware/auth.ts';
import {
  createInventoryItem,
  executeProfitDistribution,
  getCompanyReports,
  getDailyStockMutations,
  getOrCreateUser,
  listUserCompanies,
  recordExpenseOrOtherIncome,
  recordInventoryPurchase,
  recordInventorySale,
  recordStockMovement,
  replaceCompanyOwners,
  setupCompany,
  updateCompanySettings,
  updateInventoryItem,
} from './db/erp-service.ts';
import { buildCoretaxCsv, buildMidtransOrderId, buildPreCommercialMidtransOrder, buildStockMutationCsv } from './shared/erp-engine.ts';
import type { AccountingStandard, StockMovementDirection, TaxRegime } from './shared/erp-types.ts';
import { PRO_MONTHLY_PRICE_IDR, computeExtendedExpiresAt } from './shared/subscription.ts';
import {
  createMidtransSnapTransaction,
  fetchMidtransTransactionStatus,
  getMidtransClientConfig,
  isMidtransPaymentSuccess,
  validateMidtransConfig,
  verifyMidtransSignature,
} from './lib/midtrans-service.ts';

dotenv.config();

export const app = express();
app.use(express.json({ limit: '1mb' }));

// Security headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Keep internal developer documentation private from HTTP clients
app.use('/docs', (_req, res) => {
  res.status(404).json({ error: 'Not Found' });
});

const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

const ownerInputSchema = z.object({
  ownerName: z.string().min(1).max(120),
  ownerTaxType: z.enum(['WP_OP', 'WP_BADAN']),
  role: z.string().max(80).default('Pemilik'),
  profitSharePercentage: z.number().min(0).max(100),
  capitalContribution: z.number().min(0).default(0),
});

const companySetupSchema = z.object({
  name: z.string().min(2).max(180),
  entityType: z.enum(['PT_UMUM', 'PT_PERORANGAN', 'CV', 'FIRMA']),
  accountingStandard: z.enum(['SAK_EMKM', 'SAK_EP']).default('SAK_EMKM'),
  taxRegime: z.enum(['UMKM_FINAL_05', 'PPH_BADAN_UMUM']).default('UMKM_FINAL_05'),
  npwp: z.string().max(40).optional(),
  address: z.string().max(300).optional(),
  openingCash: z.number().min(0).default(0),
  openingBank: z.number().min(0).default(0),
  seedSampleItems: z.boolean().default(true),
  owners: z.array(ownerInputSchema).min(1).max(20),
});

const companyUpdateSchema = z.object({
  name: z.string().min(2).max(180).optional(),
  entityType: z.enum(['PT_UMUM', 'PT_PERORANGAN', 'CV', 'FIRMA']).optional(),
  accountingStandard: z.enum(['SAK_EMKM', 'SAK_EP']).optional(),
  taxRegime: z.enum(['UMKM_FINAL_05', 'PPH_BADAN_UMUM']).optional(),
  npwp: z.string().max(40).optional(),
  address: z.string().max(300).optional(),
});

const itemCreateSchema = z.object({
  sku: z.string().min(2).max(40),
  name: z.string().min(2).max(160),
  unit: z.string().min(1).max(24).default('Pcs'),
  defaultSellingPrice: z.number().min(0),
  reorderPoint: z.number().min(0).default(10),
});

const itemUpdateSchema = z.object({
  name: z.string().min(2).max(160).optional(),
  unit: z.string().min(1).max(24).optional(),
  defaultSellingPrice: z.number().min(0).optional(),
  reorderPoint: z.number().min(0).optional(),
});

const stockMovementSchema = z.object({
  itemId: z.string().uuid(),
  movementDate: z.string().regex(dateRegex),
  direction: z.enum(['IN', 'OUT']),
  reason: z.enum([
    'PURCHASE',
    'SALE',
    'INTERNAL_USAGE',
    'DAMAGED',
    'RETURN_IN',
    'RETURN_OUT',
    'PRODUCTION_IN',
    'ADJUSTMENT_IN',
    'ADJUSTMENT_OUT',
  ]),
  referenceNo: z.string().min(2).max(60),
  qty: z.number().positive(),
  unitCost: z.number().min(0).optional(),
  paymentMethod: z.enum(['CASH', 'BANK', 'CREDIT']).optional(),
  notes: z.string().max(300).optional(),
  postJournal: z.boolean().default(true),
});

const purchaseSchema = z.object({
  itemId: z.string().uuid(),
  entryDate: z.string().regex(dateRegex),
  referenceNo: z.string().min(2).max(60),
  qty: z.number().positive(),
  unitCost: z.number().positive(),
  paymentMethod: z.enum(['CASH', 'BANK', 'CREDIT']),
  description: z.string().max(300).optional(),
});

const saleSchema = z.object({
  invoiceNo: z.string().min(2).max(60),
  entryDate: z.string().regex(dateRegex),
  paymentMethod: z.enum(['CASH', 'BANK', 'CREDIT']),
  description: z.string().max(300).optional(),
  items: z
    .array(
      z.object({
        sku: z.string().min(1).max(40),
        qty: z.number().positive(),
        unitPrice: z.number().positive(),
      }),
    )
    .min(1)
    .max(50),
});

const expenseSchema = z.object({
  entryDate: z.string().regex(dateRegex),
  referenceNo: z.string().min(2).max(60),
  accountCode: z.string().min(4).max(10),
  amount: z.number().positive(),
  paymentMethod: z.enum(['CASH', 'BANK', 'CREDIT']),
  description: z.string().min(2).max(300),
});

const closingSchema = z.object({
  fiscalYear: z.number().int().min(2020).max(2100),
  retainedEarningsPct: z.number().min(0).max(100),
  reinvestDividendInId: z.boolean().default(true),
  foreignTaxCreditPph24: z.number().min(0).default(0),
  installmentPph25Paid: z.number().min(0).default(0),
  taxRegimeOverride: z.enum(['UMKM_FINAL_05', 'PPH_BADAN_UMUM']).optional(),
});

function getCompanyIdHeader(req: express.Request): string | null {
  const val = req.header('X-Company-ID');
  if (!val || !z.string().uuid().safeParse(val).success) {
    return null;
  }
  return val;
}

function handleRouteError(res: express.Response, error: unknown, fallback: string) {
  if (error instanceof z.ZodError) {
    res.status(400).json({ error: 'Input tidak valid.', details: error.flatten() });
    return;
  }
  if (error instanceof Error && error.message.startsWith('VALIDATION:')) {
    res.status(400).json({ error: error.message.slice('VALIDATION:'.length) });
    return;
  }
  if (error instanceof Error && error.message.includes('Stok FIFO tidak mencukupi')) {
    res.status(400).json({ error: error.message });
    return;
  }
  if (error instanceof Error && error.message.startsWith('MIDTRANS_NOT_CONFIGURED:')) {
    res.status(503).json({
      code: 'MIDTRANS_NOT_CONFIGURED',
      error: error.message.slice('MIDTRANS_NOT_CONFIGURED:'.length),
    });
    return;
  }
  if (error instanceof Error && error.message.startsWith('MIDTRANS_API_ERROR:')) {
    res.status(502).json({ error: error.message.slice('MIDTRANS_API_ERROR:'.length) });
    return;
  }
  if (error instanceof Error && error.message.startsWith('ORDER_NOT_FOUND:')) {
    res.status(404).json({ error: error.message.slice('ORDER_NOT_FOUND:'.length) });
    return;
  }
  if (error instanceof Error && error.message.startsWith('COMPANY_NOT_FOUND:')) {
    res.status(404).json({ error: error.message.slice('COMPANY_NOT_FOUND:'.length) });
    return;
  }
  if (error instanceof Error && error.message.startsWith('AMOUNT_MISMATCH:')) {
    res.status(400).json({ error: error.message.slice('AMOUNT_MISMATCH:'.length) });
    return;
  }
  if (error instanceof Error && error.message.startsWith('NOT_FOUND:')) {
    res.status(404).json({ error: error.message.slice('NOT_FOUND:'.length) });
    return;
  }
  if (error instanceof Error && error.message.startsWith('FORBIDDEN:')) {
    res.status(403).json({ error: error.message.slice('FORBIDDEN:'.length) });
    return;
  }

  const errCode = (error as { code?: unknown })?.code;
  const errMsg = error instanceof Error ? error.message : String(error ?? '');
  if (
    errCode === 7 ||
    errCode === 'permission-denied' ||
    errMsg.includes('PERMISSION_DENIED') ||
    errMsg.includes('Missing or insufficient permissions')
  ) {
    console.error('Firebase Admin Firestore PERMISSION_DENIED:', error);
    res.status(503).json({
      code: 'FIREBASE_ADMIN_PERMISSION_DENIED',
      error:
        'Akses server ke Firestore ditolak (PERMISSION_DENIED). Pastikan akun layanan server memiliki izin Cloud Datastore User (roles/datastore.user) pada proyek Firebase Anda (memerlukan proyek Google Cloud berakun billing / non-Starter Tier).',
    });
    return;
  }
  if (
    errMsg.includes('Could not load the default credentials') ||
    errMsg.includes('default credentials')
  ) {
    console.error('Firebase Admin credentials unavailable:', error);
    res.status(503).json({
      code: 'FIREBASE_ADMIN_NO_CREDENTIALS',
      error:
        'Kredensial server Google Cloud (Application Default Credentials) tidak tersedia pada environment hosting ini untuk membaca status langganan Firestore.',
    });
    return;
  }

  console.error(fallback, error);
  res.status(500).json({ error: fallback });
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'VentureLedger ERP API' });
});

// ---- Billing & Midtrans Pro Subscription API (Sandbox / Pra-Komersial: Stateless, Zero adminDb) ----
app.get('/api/v1/billing/config', (_req, res) => {
  const cfg = getMidtransClientConfig();
  res.json({
    ...cfg,
    starterTierMode: true,
    preCommercialMode: cfg.preCommercialMode,
  });
});

app.post('/api/v1/billing/create-transaction', requireAuth, async (req: AuthRequest, res) => {
  try {
    const body = z
      .object({
        companyId: z.string().min(1).max(128),
        companyName: z.string().max(180).optional(),
      })
      .parse(req.body);

    const cfg = getMidtransClientConfig();
    const companyName = (body.companyName || 'Entitas VentureLedger ERP').trim();
    const customerEmail = req.user?.email || 'merchant@ventuream.id';
    const customerName = req.user?.name || 'Pengguna VentureLedger';

    if (!cfg.preCommercialMode) {
      validateMidtransConfig();
      const orderId = buildMidtransOrderId({
        companyId: body.companyId,
        isProduction: cfg.isProduction,
      });
      const snap = await createMidtransSnapTransaction({
        orderId,
        companyId: body.companyId,
        companyName,
        uid: req.user!.uid,
        customerEmail,
        customerName,
      });
      res.json({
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
      companyId: body.companyId,
      companyName,
      customerEmail,
      customerName,
      grossAmount: PRO_MONTHLY_PRICE_IDR,
    });

    res.json({
      mode: 'PRE_COMMERCIAL_SIMULATION',
      orderId: order.orderId,
      amount: order.grossAmount,
      companyName: order.companyName,
      customerEmail: order.customerEmail,
      customerName: order.customerName,
      createdAtIso: order.createdAtIso,
      vaNumberByChannel: order.vaNumberByChannel,
    });
  } catch (error) {
    handleRouteError(res, error, 'Gagal membuat transaksi checkout Midtrans.');
  }
});

app.post('/api/v1/billing/verify-transaction', requireAuth, async (req: AuthRequest, res) => {
  try {
    const body = z
      .object({
        orderId: z.string().min(4).max(128),
        simulatedMethod: z.string().max(64).optional(),
        currentExpiresAtIso: z.string().max(64).optional(),
      })
      .parse(req.body);

    const cfg = getMidtransClientConfig();
    if (!cfg.preCommercialMode) {
      validateMidtransConfig();
      const status = await fetchMidtransTransactionStatus(body.orderId);
      const parsedAmount = Math.round(Number(status.grossAmount));
      if (!Number.isFinite(parsedAmount) || parsedAmount !== PRO_MONTHLY_PRICE_IDR) {
        throw new Error(
          'AMOUNT_MISMATCH:Nominal transaksi Midtrans tidak sesuai dengan tarif Paket Pro.',
        );
      }
      const paid = isMidtransPaymentSuccess(status.transactionStatus, status.fraudStatus);
      res.json({
        processed: paid,
        alreadyPaid: false,
        preCommercialSimulated: false,
        transactionStatus: status.transactionStatus,
        subscription: paid
          ? {
              plan: 'PRO' as const,
              status: 'ACTIVE' as const,
              expiresAt: computeExtendedExpiresAt(body.currentExpiresAtIso).toISOString(),
              lastOrderId: body.orderId,
            }
          : null,
      });
      return;
    }

    const nextExpiry = computeExtendedExpiresAt(body.currentExpiresAtIso);
    res.json({
      processed: true,
      alreadyPaid: false,
      preCommercialSimulated: true,
      transactionStatus: 'settlement',
      paymentMethod: body.simulatedMethod || 'QRIS / Virtual Account (Pra-Komersial)',
      subscription: {
        plan: 'PRO' as const,
        status: 'ACTIVE' as const,
        expiresAt: nextExpiry.toISOString(),
        lastOrderId: body.orderId,
      },
    });
  } catch (error) {
    handleRouteError(res, error, 'Gagal memverifikasi status pembayaran Midtrans.');
  }
});

app.post('/api/v1/billing/midtrans-webhook', (req, res) => {
  try {
    const notification = z
      .object({
        order_id: z.string().min(4).max(128),
        status_code: z.string().min(1).max(16),
        gross_amount: z.union([z.string(), z.number()]),
        signature_key: z.string().min(16).max(256),
        transaction_status: z.string().min(1).max(64),
        fraud_status: z.string().max(64).optional(),
      })
      .parse(req.body);

    const validSignature = verifyMidtransSignature({
      orderId: notification.order_id,
      statusCode: notification.status_code,
      grossAmount: String(notification.gross_amount),
      signatureKey: notification.signature_key,
    });

    if (!validSignature) {
      res.status(403).json({ error: 'Signature Midtrans tidak valid.' });
      return;
    }

    const cfg = getMidtransClientConfig();
    res.json({
      ok: true,
      preCommercialMode: cfg.preCommercialMode,
      environment: cfg.isProduction ? 'PRODUCTION' : 'SANDBOX',
      orderId: notification.order_id,
      transactionStatus: notification.transaction_status,
      note: 'Webhook Midtrans terverifikasi secara kriptografis.',
    });
  } catch (error) {
    handleRouteError(res, error, 'Gagal memproses notifikasi webhook Midtrans.');
  }
});

// Auth & User bootstrap
app.get('/api/v1/auth/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = await getOrCreateUser(
      req.user!.uid,
      req.user!.email ?? '',
      req.user!.name ?? '',
    );
    const userCompanies = await listUserCompanies(dbUser.id);
    res.json({ user: dbUser, companies: userCompanies });
  } catch (error) {
    handleRouteError(res, error, 'Gagal memuat profil pengguna.');
  }
});

// Companies
app.get('/api/v1/companies', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name ?? '');
    const userCompanies = await listUserCompanies(dbUser.id);
    res.json({ companies: userCompanies });
  } catch (error) {
    handleRouteError(res, error, 'Gagal memuat daftar entitas.');
  }
});

app.post('/api/v1/companies/setup', requireAuth, async (req: AuthRequest, res) => {
  try {
    const payload = companySetupSchema.parse(req.body);
    const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name ?? '');
    const result = await setupCompany({
      ownerUserId: dbUser.id,
      ...payload,
    });
    res.status(201).json(result);
  } catch (error) {
    handleRouteError(res, error, 'Gagal mendaftarkan entitas perusahaan baru.');
  }
});

app.patch('/api/v1/companies/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const companyId = req.params.id;
    if (!z.string().uuid().safeParse(companyId).success) {
      res.status(400).json({ error: 'ID perusahaan tidak valid.' });
      return;
    }
    const payload = companyUpdateSchema.parse(req.body);
    const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name ?? '');
    const updated = await updateCompanySettings(companyId, dbUser.id, payload);
    res.json({ company: updated });
  } catch (error) {
    handleRouteError(res, error, 'Gagal memperbarui pengaturan entitas.');
  }
});

app.put('/api/v1/companies/:id/owners', requireAuth, async (req: AuthRequest, res) => {
  try {
    const companyId = req.params.id;
    if (!z.string().uuid().safeParse(companyId).success) {
      res.status(400).json({ error: 'ID perusahaan tidak valid.' });
      return;
    }
    const payload = z.object({ owners: z.array(ownerInputSchema).min(1).max(20) }).parse(req.body);
    const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name ?? '');
    const updatedOwners = await replaceCompanyOwners(companyId, dbUser.id, payload.owners);
    res.json({ owners: updatedOwners });
  } catch (error) {
    handleRouteError(res, error, 'Gagal menyimpan daftar pemilik / sekutu.');
  }
});

// Unified workspace snapshot (reduces DB round-trips)
app.get('/api/v1/workspace', requireAuth, async (req: AuthRequest, res) => {
  try {
    const companyId = getCompanyIdHeader(req);
    if (!companyId) {
      res.status(400).json({ error: 'Header X-Company-ID wajib diisi UUID valid.' });
      return;
    }
    const fiscalYear = Number(req.query.fiscalYear ?? 2026);
    const standardParam = req.query.standard as string | undefined;
    const standard: AccountingStandard | undefined =
      standardParam === 'SAK_EMKM' || standardParam === 'SAK_EP' ? standardParam : undefined;
    const pph24 = Number(req.query.pph24 ?? 0);
    const pph25 = Number(req.query.pph25 ?? 0);

    const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name ?? '');
    const data = await getCompanyReports(companyId, dbUser.id, {
      fiscalYear: Number.isFinite(fiscalYear) ? fiscalYear : 2026,
      standard,
      foreignTaxCreditPph24: Number.isFinite(pph24) && pph24 >= 0 ? pph24 : 0,
      installmentPph25Paid: Number.isFinite(pph25) && pph25 >= 0 ? pph25 : 0,
    });
    res.json(data);
  } catch (error) {
    handleRouteError(res, error, 'Gagal memuat data ruang kerja perusahaan.');
  }
});

// Inventory & FIFO
app.post('/api/v1/inventory/items', requireAuth, async (req: AuthRequest, res) => {
  try {
    const companyId = getCompanyIdHeader(req);
    if (!companyId) {
      res.status(400).json({ error: 'Header X-Company-ID wajib diisi UUID valid.' });
      return;
    }
    const payload = itemCreateSchema.parse(req.body);
    const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name ?? '');
    const item = await createInventoryItem(companyId, dbUser.id, payload);
    res.status(201).json({ item });
  } catch (error) {
    handleRouteError(res, error, 'Gagal menambahkan SKU barang.');
  }
});

app.post('/api/v1/inventory/purchases', requireAuth, async (req: AuthRequest, res) => {
  try {
    const companyId = getCompanyIdHeader(req);
    if (!companyId) {
      res.status(400).json({ error: 'Header X-Company-ID wajib diisi UUID valid.' });
      return;
    }
    const payload = purchaseSchema.parse(req.body);
    const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name ?? '');
    const result = await recordInventoryPurchase(companyId, dbUser.id, payload);
    res.status(201).json(result);
  } catch (error) {
    handleRouteError(res, error, 'Gagal mencatat pembelian stok FIFO.');
  }
});

app.post('/api/v1/inventory/sales', requireAuth, async (req: AuthRequest, res) => {
  try {
    const companyId = getCompanyIdHeader(req);
    if (!companyId) {
      res.status(400).json({ error: 'Header X-Company-ID wajib diisi UUID valid.' });
      return;
    }
    const payload = saleSchema.parse(req.body);
    const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name ?? '');
    const result = await recordInventorySale(companyId, dbUser.id, payload);
    res.status(201).json(result);
  } catch (error) {
    handleRouteError(res, error, 'Gagal memproses penjualan & HPP FIFO.');
  }
});

app.patch('/api/v1/inventory/items/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const companyId = getCompanyIdHeader(req);
    if (!companyId) {
      res.status(400).json({ error: 'Header X-Company-ID wajib diisi UUID valid.' });
      return;
    }
    const itemId = req.params.id;
    if (!z.string().uuid().safeParse(itemId).success) {
      res.status(400).json({ error: 'ID barang tidak valid.' });
      return;
    }
    const payload = itemUpdateSchema.parse(req.body);
    const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name ?? '');
    const item = await updateInventoryItem(companyId, dbUser.id, itemId, payload);
    res.json({ item });
  } catch (error) {
    handleRouteError(res, error, 'Gagal memperbarui pengaturan barang & stok minimum.');
  }
});

app.post('/api/v1/inventory/movements', requireAuth, async (req: AuthRequest, res) => {
  try {
    const companyId = getCompanyIdHeader(req);
    if (!companyId) {
      res.status(400).json({ error: 'Header X-Company-ID wajib diisi UUID valid.' });
      return;
    }
    const payload = stockMovementSchema.parse(req.body);
    const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name ?? '');
    const result = await recordStockMovement(companyId, dbUser.id, payload);
    res.status(201).json(result);
  } catch (error) {
    handleRouteError(res, error, 'Gagal mencatat mutasi barang masuk / keluar.');
  }
});

app.get('/api/v1/inventory/mutations', requireAuth, async (req: AuthRequest, res) => {
  try {
    const companyId = getCompanyIdHeader(req);
    if (!companyId) {
      res.status(400).json({ error: 'Header X-Company-ID wajib diisi UUID valid.' });
      return;
    }
    const startDate = String(req.query.startDate ?? '2026-01-01');
    const endDate = String(req.query.endDate ?? '2026-12-31');
    if (!dateRegex.test(startDate) || !dateRegex.test(endDate)) {
      res.status(400).json({ error: 'Format tanggal harus YYYY-MM-DD.' });
      return;
    }
    const itemIdRaw = String(req.query.itemId ?? 'ALL');
    const dirRaw = String(req.query.direction ?? 'ALL');
    const direction: 'ALL' | StockMovementDirection =
      dirRaw === 'IN' || dirRaw === 'OUT' ? dirRaw : 'ALL';
    const itemId = itemIdRaw !== 'ALL' && z.string().uuid().safeParse(itemIdRaw).success ? itemIdRaw : 'ALL';

    const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name ?? '');
    const { report } = await getDailyStockMutations(companyId, dbUser.id, {
      startDate,
      endDate,
      itemId,
      direction,
    });
    res.json(report);
  } catch (error) {
    handleRouteError(res, error, 'Gagal memuat laporan mutasi stok harian.');
  }
});

app.get('/api/v1/export/stock-mutations-csv', requireAuth, async (req: AuthRequest, res) => {
  try {
    const companyId = getCompanyIdHeader(req);
    if (!companyId) {
      res.status(400).json({ error: 'Header X-Company-ID wajib diisi UUID valid.' });
      return;
    }
    const startDate = String(req.query.startDate ?? '2026-01-01');
    const endDate = String(req.query.endDate ?? '2026-12-31');
    if (!dateRegex.test(startDate) || !dateRegex.test(endDate)) {
      res.status(400).json({ error: 'Format tanggal harus YYYY-MM-DD.' });
      return;
    }
    const itemIdRaw = String(req.query.itemId ?? 'ALL');
    const dirRaw = String(req.query.direction ?? 'ALL');
    const direction: 'ALL' | StockMovementDirection =
      dirRaw === 'IN' || dirRaw === 'OUT' ? dirRaw : 'ALL';
    const itemId = itemIdRaw !== 'ALL' && z.string().uuid().safeParse(itemIdRaw).success ? itemIdRaw : 'ALL';

    const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name ?? '');
    const { company, report } = await getDailyStockMutations(companyId, dbUser.id, {
      startDate,
      endDate,
      itemId,
      direction,
    });
    const csv = buildStockMutationCsv(report, company.name);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="Mutasi_Stok_${startDate}_${endDate}.csv"`,
    );
    res.send(csv);
  } catch (error) {
    handleRouteError(res, error, 'Gagal mengekspor laporan mutasi stok.');
  }
});

// Expenses & Other Income
app.post('/api/v1/journals/expenses', requireAuth, async (req: AuthRequest, res) => {
  try {
    const companyId = getCompanyIdHeader(req);
    if (!companyId) {
      res.status(400).json({ error: 'Header X-Company-ID wajib diisi UUID valid.' });
      return;
    }
    const payload = expenseSchema.parse(req.body);
    const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name ?? '');
    const result = await recordExpenseOrOtherIncome(companyId, dbUser.id, payload);
    res.status(201).json(result);
  } catch (error) {
    handleRouteError(res, error, 'Gagal mencatat transaksi jurnal.');
  }
});

// Reports endpoints matching blueprint spec
app.get('/api/v1/reports/income-statement', requireAuth, async (req: AuthRequest, res) => {
  try {
    const companyId = getCompanyIdHeader(req);
    if (!companyId) {
      res.status(400).json({ error: 'Header X-Company-ID wajib diisi UUID valid.' });
      return;
    }
    const fiscalYear = Number(req.query.fiscalYear ?? 2026);
    const standardParam = req.query.standard as string | undefined;
    const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name ?? '');
    const data = await getCompanyReports(companyId, dbUser.id, {
      fiscalYear,
      standard: standardParam === 'SAK_EMKM' || standardParam === 'SAK_EP' ? standardParam : undefined,
    });
    res.json(data.incomeStatement);
  } catch (error) {
    handleRouteError(res, error, 'Gagal menarik Laporan Laba Rugi.');
  }
});

app.get('/api/v1/reports/balance-sheet', requireAuth, async (req: AuthRequest, res) => {
  try {
    const companyId = getCompanyIdHeader(req);
    if (!companyId) {
      res.status(400).json({ error: 'Header X-Company-ID wajib diisi UUID valid.' });
      return;
    }
    const fiscalYear = Number(req.query.fiscalYear ?? 2026);
    const standardParam = req.query.standard as string | undefined;
    const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name ?? '');
    const data = await getCompanyReports(companyId, dbUser.id, {
      fiscalYear,
      standard: standardParam === 'SAK_EMKM' || standardParam === 'SAK_EP' ? standardParam : undefined,
    });
    res.json(data.balanceSheet);
  } catch (error) {
    handleRouteError(res, error, 'Gagal menarik Neraca.');
  }
});

// V-Tax Auto-Fiscal Engine
app.get('/api/v1/tax/fiscal-reconciliation', requireAuth, async (req: AuthRequest, res) => {
  try {
    const companyId = getCompanyIdHeader(req);
    if (!companyId) {
      res.status(400).json({ error: 'Header X-Company-ID wajib diisi UUID valid.' });
      return;
    }
    const fiscalYear = Number(req.query.fiscalYear ?? 2026);
    const pph24 = Number(req.query.pph24 ?? 0);
    const pph25 = Number(req.query.pph25 ?? 0);
    const taxRegimeRaw = req.query.taxRegime as string | undefined;
    const taxRegimeOverride: TaxRegime | undefined =
      taxRegimeRaw === 'UMKM_FINAL_05' || taxRegimeRaw === 'PPH_BADAN_UMUM' ? taxRegimeRaw : undefined;
    const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name ?? '');
    const data = await getCompanyReports(companyId, dbUser.id, {
      fiscalYear,
      foreignTaxCreditPph24: Number.isFinite(pph24) && pph24 >= 0 ? pph24 : 0,
      installmentPph25Paid: Number.isFinite(pph25) && pph25 >= 0 ? pph25 : 0,
      taxRegimeOverride,
    });
    res.json(data.fiscalReconciliation);
  } catch (error) {
    handleRouteError(res, error, 'Gagal menghitung rekonsiliasi fiskal.');
  }
});

app.get('/api/v1/export/coretax-csv', requireAuth, async (req: AuthRequest, res) => {
  try {
    const companyId = getCompanyIdHeader(req);
    if (!companyId) {
      res.status(400).json({ error: 'Header X-Company-ID wajib diisi UUID valid.' });
      return;
    }
    const fiscalYear = Number(req.query.fiscalYear ?? 2026);
    const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name ?? '');
    const data = await getCompanyReports(companyId, dbUser.id, { fiscalYear });
    const csv = buildCoretaxCsv(data.fiscalReconciliation, data.company.name);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="Kertas_Kerja_Coretax_${fiscalYear}.csv"`,
    );
    res.send(csv);
  } catch (error) {
    handleRouteError(res, error, 'Gagal mengekspor kertas kerja Coretax.');
  }
});

// V-Equity & Dividend Splitter
app.post('/api/v1/closing/distribute-profit', requireAuth, async (req: AuthRequest, res) => {
  try {
    const companyId = getCompanyIdHeader(req);
    if (!companyId) {
      res.status(400).json({ error: 'Header X-Company-ID wajib diisi UUID valid.' });
      return;
    }
    const payload = closingSchema.parse(req.body);
    const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name ?? '');
    const result = await executeProfitDistribution(companyId, dbUser.id, payload);
    res.status(201).json(result);
  } catch (error) {
    handleRouteError(res, error, 'Gagal menjalankan tutup buku & distribusi dividen.');
  }
});
