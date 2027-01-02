import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_QUESTION_MAX_LENGTH,
  AI_UNCONFIGURED_MESSAGE,
  buildAiQuotaSnapshot,
  buildAnonymousFinancialSummary,
  getJakartaDateKey,
  resolveAiPlanTier,
  sanitizeAnonymousAiRequestBody,
} from './ai-analysis.ts';
import {
  executeAiFinancialAnalysis,
  resetServerAiQuotaStoreForTests,
} from '../lib/ai-analysis-service.ts';
import type { ItemStockSummary, JournalEntry } from './erp-types.ts';

test('AI quota date key uses Asia/Jakarta (WIB) midnight boundary', () => {
  // 2027-01-01 16:59:59 UTC === 2027-01-01 23:59:59 WIB
  assert.equal(getJakartaDateKey(new Date('2027-01-01T16:59:59.000Z')), '2027-01-01');
  // 2027-01-01 17:00:00 UTC === 2027-01-02 00:00:00 WIB
  assert.equal(getJakartaDateKey(new Date('2027-01-01T17:00:00.000Z')), '2027-01-02');
});

test('AI quota limits match subscription tiers (trial=3, pro=10, expired=0)', () => {
  assert.equal(resolveAiPlanTier({ isProActive: true, isTrial: true }), 'trial');
  assert.equal(resolveAiPlanTier({ isProActive: true, isTrial: false }), 'pro');
  assert.equal(resolveAiPlanTier({ isProActive: false, isTrial: false }), 'expired');

  const trial = buildAiQuotaSnapshot({ planTier: 'trial', used: 2, dateKey: '2027-01-02' });
  assert.equal(trial.limit, 3);
  assert.equal(trial.remaining, 1);
  assert.equal(trial.isExhausted, false);

  const trialDone = buildAiQuotaSnapshot({ planTier: 'trial', used: 3, dateKey: '2027-01-02' });
  assert.equal(trialDone.remaining, 0);
  assert.equal(trialDone.isExhausted, true);

  const pro = buildAiQuotaSnapshot({ planTier: 'pro', used: 4, dateKey: '2027-01-02' });
  assert.equal(pro.limit, 10);
  assert.equal(pro.remaining, 6);
  assert.equal(pro.isExhausted, false);

  const expired = buildAiQuotaSnapshot({ planTier: 'expired', used: 0, dateKey: '2027-01-02' });
  assert.equal(expired.limit, 0);
  assert.equal(expired.remaining, 0);
  assert.equal(expired.isExhausted, true);
});

test('buildAnonymousFinancialSummary computes GL totals deterministically and excludes PII', () => {
  const journals: JournalEntry[] = [
    {
      id: 'j-open',
      companyId: 'co-1',
      entryDate: '2026-12-20',
      referenceType: 'OPENING',
      referenceNo: 'OPN-1',
      description: 'Modal PT Rahasia',
      lines: [
        { id: '1', accountCode: '1102', accountName: 'Bank', debit: 100_000_000, credit: 0 },
        { id: '2', accountCode: '3101', accountName: 'Modal', debit: 0, credit: 100_000_000 },
      ],
    },
    {
      id: 'j-asset',
      companyId: 'co-1',
      entryDate: '2027-01-02',
      referenceType: 'FIXED_ASSET',
      referenceNo: 'FA-1',
      description: 'Beli Mesin',
      lines: [
        { id: '1', accountCode: '1501', accountName: 'Aset Tetap', debit: 20_000_000, credit: 0 },
        { id: '2', accountCode: '1102', accountName: 'Bank', debit: 0, credit: 20_000_000 },
      ],
    },
    {
      id: 'j-dep',
      companyId: 'co-1',
      entryDate: '2027-01-31',
      referenceType: 'DEPRECIATION',
      referenceNo: 'DEP-1',
      description: 'Penyusutan',
      lines: [
        { id: '1', accountCode: '6105', accountName: 'Beban Penyusutan', debit: 1_000_000, credit: 0 },
        { id: '2', accountCode: '1502', accountName: 'Akumulasi Penyusutan', debit: 0, credit: 1_000_000 },
      ],
    },
    {
      id: 'j-sale',
      companyId: 'co-1',
      entryDate: '2027-01-15',
      referenceType: 'SALE',
      referenceNo: 'INV-1',
      counterpartyName: 'PT Pelanggan Sensitif',
      counterpartyPhone: '08123456789',
      description: 'Penjualan kredit',
      lines: [
        { id: '1', accountCode: '1201', accountName: 'Piutang', debit: 50_000_000, credit: 0 },
        { id: '2', accountCode: '4101', accountName: 'Penjualan', debit: 0, credit: 50_000_000 },
        { id: '3', accountCode: '5101', accountName: 'HPP', debit: 30_000_000, credit: 0 },
        { id: '4', accountCode: '1301', accountName: 'Persediaan', debit: 0, credit: 30_000_000 },
      ],
    },
  ];

  const stockSummaries: ItemStockSummary[] = [
    {
      item: {
        id: 'i1',
        companyId: 'co-1',
        sku: 'SKU-A',
        name: 'Produk A',
        unit: 'Pcs',
        defaultSellingPrice: 100_000,
        reorderPoint: 10,
      },
      currentStock: 5,
      fifoValue: 300_000,
      avgUnitCost: 60_000,
      activeBatchCount: 1,
      status: 'LOW_STOCK',
      shortageQty: 5,
    },
    {
      item: {
        id: 'i2',
        companyId: 'co-1',
        sku: 'SKU-B',
        name: 'Produk B',
        unit: 'Pcs',
        defaultSellingPrice: 50_000,
        reorderPoint: 5,
      },
      currentStock: 20,
      fifoValue: 600_000,
      avgUnitCost: 30_000,
      activeBatchCount: 1,
      status: 'SAFE',
      shortageQty: 0,
    },
  ];

  const summary = buildAnonymousFinancialSummary({
    periodYear: 2027,
    accountingStandard: 'SAK_EMKM',
    journals,
    stockSummaries,
    receivablesReport: { overdueCount: 2 },
    payablesReport: { overdueCount: 1 },
    question: 'x'.repeat(300),
  });

  assert.equal(summary.periodYear, 2027);
  assert.equal(summary.accountingStandard, 'SAK EMKM');
  assert.equal(summary.cashAndBank, 80_000_000);
  assert.equal(summary.receivablesTotal, 50_000_000);
  assert.equal(summary.overdueReceivablesCount, 2);
  assert.equal(summary.overduePayablesCount, 1);
  assert.equal(summary.fixedAssetsNet, 19_000_000);
  assert.equal(summary.equityTotal, 100_000_000);
  assert.equal(summary.revenue, 50_000_000);
  assert.equal(summary.cogs, 30_000_000);
  assert.equal(summary.operatingExpenses, 1_000_000);
  assert.equal(summary.netProfit, 19_000_000);
  assert.equal(summary.grossMarginPct, 40);
  assert.equal(summary.skuCount, 2);
  assert.equal(summary.totalUnits, 25);
  assert.equal(summary.lowStockCount, 1);
  assert.equal(summary.question.length, AI_QUESTION_MAX_LENGTH);

  const json = JSON.stringify(summary);
  assert.equal(json.includes('PT Rahasia'), false);
  assert.equal(json.includes('PT Pelanggan Sensitif'), false);
  assert.equal(json.includes('08123456789'), false);
  assert.equal(json.includes('SKU-A'), false);
});

test('sanitizeAnonymousAiRequestBody drops unknown PII fields', () => {
  const sanitized = sanitizeAnonymousAiRequestBody({
    periodYear: 2027,
    accountingStandard: 'SAK EP',
    revenue: 1000000,
    cogs: 600000,
    operatingExpenses: 100000,
    companyName: 'PT Rahasia Negara',
    email: 'owner@secret.id',
    npwp: '01.234.567.8-999.000',
    phone: '08123456789',
    bankAccountNo: '1234567890',
    question: 'Analisis singkat',
  });
  const keys = Object.keys(sanitized);
  assert.equal(keys.includes('companyName'), false);
  assert.equal(keys.includes('email'), false);
  assert.equal(keys.includes('npwp'), false);
  assert.equal(keys.includes('phone'), false);
  assert.equal(keys.includes('bankAccountNo'), false);
});

test('executeAiFinancialAnalysis enforces 503 missing key, 403 expired, 429 quota, and safe Gemini REST call', async () => {
  resetServerAiQuotaStoreForTests();
  const prevKey = process.env.GEMINI_API_KEY;
  const prevModel = process.env.GEMINI_MODEL;

  try {
    // 1. Expired tier -> 403
    const expiredRes = await executeAiFinancialAnalysis({
      uid: 'uid-1',
      rawBody: { tenantId: 'co-1', planTier: 'expired', periodYear: 2027, revenue: 1000 },
    });
    assert.equal(expiredRes.status, 403);

    // 2. Missing GEMINI_API_KEY -> 503
    delete process.env.GEMINI_API_KEY;
    const unconfiguredRes = await executeAiFinancialAnalysis({
      uid: 'uid-1',
      rawBody: { tenantId: 'co-1', planTier: 'trial', periodYear: 2027, revenue: 1000 },
    });
    assert.equal(unconfiguredRes.status, 503);
    assert.ok('error' in unconfiguredRes.body);
    assert.equal(unconfiguredRes.body.error, AI_UNCONFIGURED_MESSAGE);

    // 3. Valid mocked Gemini REST call -> 200 with strict payload & generationConfig
    process.env.GEMINI_API_KEY = 'dummy-test-key-not-real';
    delete process.env.GEMINI_MODEL;

    let capturedUrl = '';
    let capturedHeaders: Record<string, string> = {};
    let capturedBody = '';

    const fakeFetch: typeof fetch = async (input, init) => {
      capturedUrl = String(input);
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
      capturedBody = String(init?.body ?? '');
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: '**Temuan Utama**\n- Margin kotor 40%.\n**Potensi Risiko**\n- Ada 1 SKU menipis.\n**Saran Langkah Praktis**\n- Restok SKU prioritas.',
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const okRes = await executeAiFinancialAnalysis({
      uid: 'uid-1',
      now: new Date('2027-01-02T03:00:00.000Z'),
      rawBody: {
        tenantId: 'co-1',
        planTier: 'trial',
        usedToday: 0,
        periodYear: 2027,
        accountingStandard: 'SAK EP',
        revenue: 50_000_000,
        cogs: 30_000_000,
        operatingExpenses: 5_000_000,
        netProfit: 15_000_000,
        grossMarginPct: 40,
        companyName: 'SHOULD_NOT_LEAK_CO',
        npwp: '99.999.999.9-999.999',
      },
      fetchImpl: fakeFetch,
    });

    assert.equal(okRes.status, 200);
    assert.ok(capturedUrl.includes('gemini-3.5-flash-lite:generateContent'));
    assert.equal(capturedUrl.includes('dummy-test-key'), false);
    assert.equal(capturedHeaders['x-goog-api-key'], 'dummy-test-key-not-real');
    assert.equal(capturedBody.includes('SHOULD_NOT_LEAK_CO'), false);
    assert.equal(capturedBody.includes('99.999.999.9-999.999'), false);
    const parsedReq = JSON.parse(capturedBody) as {
      generationConfig: { maxOutputTokens: number; temperature: number };
    };
    assert.equal(parsedReq.generationConfig.maxOutputTokens, 500);
    assert.equal(parsedReq.generationConfig.temperature, 0.3);
    assert.ok('quota' in okRes.body);
    assert.equal(okRes.body.quota?.used, 1);
    assert.equal(okRes.body.quota?.limit, 3);
    assert.equal(okRes.body.quota?.remaining, 2);

    // 3b. Deprecated GEMINI_MODEL returning 404 automatically falls back to gemini-3.5-flash-lite
    process.env.GEMINI_MODEL = 'gemini-2.5-flash-lite';
    const calledModels: string[] = [];
    const fallbackFetch: typeof fetch = async (input) => {
      const urlStr = String(input);
      calledModels.push(urlStr);
      if (urlStr.includes('gemini-2.5-flash-lite')) {
        return new Response(
          JSON.stringify({ error: { code: 404, status: 'NOT_FOUND', message: 'deprecated' } }),
          { status: 404, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: '**Temuan Utama**\n- Aman.\n**Potensi Risiko**\n- Nihil.\n**Saran Langkah Praktis**\n- Lanjutkan.' }],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };
    const fbRes = await executeAiFinancialAnalysis({
      uid: 'uid-1',
      now: new Date('2027-01-02T03:02:00.000Z'),
      rawBody: { tenantId: 'co-1', planTier: 'trial', usedToday: 1, periodYear: 2027, revenue: 1000 },
      fetchImpl: fallbackFetch,
    });
    assert.equal(fbRes.status, 200);
    assert.equal(calledModels.length, 2);
    assert.ok(calledModels[1].includes('gemini-3.5-flash-lite:generateContent'));

    // 4. Exhausted trial quota -> 429
    const exhaustedRes = await executeAiFinancialAnalysis({
      uid: 'uid-1',
      now: new Date('2027-01-02T03:05:00.000Z'),
      rawBody: {
        tenantId: 'co-1',
        planTier: 'trial',
        usedToday: 3,
        periodYear: 2027,
        revenue: 50_000_000,
      },
      fetchImpl: fakeFetch,
    });
    assert.equal(exhaustedRes.status, 429);
    assert.ok(
      'error' in exhaustedRes.body &&
        exhaustedRes.body.error.includes('Kuota hari ini habis (3/3)'),
    );
  } finally {
    resetServerAiQuotaStoreForTests();
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
    if (prevModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = prevModel;
  }
});
