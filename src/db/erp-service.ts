import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { db } from './index.ts';
import {
  chartOfAccounts,
  closingDistributions,
  companies,
  companyOwners,
  fiscalRules,
  inventoryBatches,
  inventoryItems,
  journalEntries,
  journalLines,
  stockMovements,
  users,
} from './schema.ts';
import {
  FISCAL_RULES,
  assertBalancedJournal,
  buildAccountActivityMap,
  buildCoaTemplate,
  buildPurchaseJournalLines,
  buildSaleJournalLines,
  buildStockInJournalLines,
  buildStockOutJournalLines,
  computeDailyStockMutationReport,
  computeFifoConsumption,
  computeVEquityDistribution,
  generateBalanceSheet,
  generateIncomeStatement,
  getSettlementAccount,
  round2,
  roundRupiah,
  runVTaxFiscalReconciliation,
} from '../shared/erp-engine.ts';
import type {
  AccountCategory,
  AccountingStandard,
  ChartOfAccount,
  ClosingHistoryRecord,
  CompanyOwner,
  CompanyProfile,
  EntityType,
  InventoryBatch,
  InventoryItem,
  JournalEntry,
  JournalLine,
  NormalBalance,
  OwnerTaxType,
  PaymentMethod,
  StockMovementDirection,
  StockMovementReason,
  StockMovementRecord,
  TaxRegime,
} from '../shared/erp-types.ts';

function dbError(label: string, error: unknown): never {
  console.error(`${label}:`, error);
  if (error instanceof Error && error.message.startsWith('VALIDATION:')) {
    throw error;
  }
  throw new Error('Terjadi gangguan pada basis data. Silakan coba beberapa saat lagi.', {
    cause: error,
  });
}

function num(val: string | number | null | undefined): number {
  const n = Number(val ?? 0);
  return Number.isFinite(n) ? n : 0;
}

export async function getOrCreateUser(uid: string, email: string, displayName = '') {
  try {
    const rows = await db
      .insert(users)
      .values({ uid, email, displayName })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email, displayName: displayName || email.split('@')[0] },
      })
      .returning();
    return rows[0];
  } catch (error) {
    dbError('getOrCreateUser failed', error);
  }
}

export async function ensureFiscalRulesSeeded() {
  try {
    for (const rule of FISCAL_RULES) {
      await db
        .insert(fiscalRules)
        .values({
          ruleCode: rule.ruleCode,
          adjustmentType: rule.adjustmentType,
          legalCitation: rule.legalCitation,
          description: rule.description,
        })
        .onConflictDoNothing({ target: fiscalRules.ruleCode });
    }
  } catch (error) {
    dbError('ensureFiscalRulesSeeded failed', error);
  }
}

function mapCompany(row: typeof companies.$inferSelect): CompanyProfile {
  return {
    id: row.id,
    name: row.name,
    entityType: row.entityType as EntityType,
    accountingStandard: row.accountingStandard as AccountingStandard,
    inventoryMethod: 'FIFO',
    taxRegime: row.taxRegime as TaxRegime,
    npwp: row.npwp,
    address: row.address,
    fiscalYearStartMonth: row.fiscalYearStartMonth,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapCoa(row: typeof chartOfAccounts.$inferSelect): ChartOfAccount {
  return {
    id: row.id,
    companyId: row.companyId,
    code: row.code,
    name: row.name,
    category: row.category as AccountCategory,
    normalBalance: row.normalBalance as NormalBalance,
    fiscalRuleCode: row.fiscalRuleCode,
  };
}

function mapOwner(row: typeof companyOwners.$inferSelect): CompanyOwner {
  return {
    id: row.id,
    companyId: row.companyId,
    ownerName: row.ownerName,
    ownerTaxType: row.ownerTaxType as OwnerTaxType,
    role: row.role,
    profitSharePercentage: num(row.profitSharePercentage),
    capitalContribution: num(row.capitalContribution),
  };
}

function mapItem(row: typeof inventoryItems.$inferSelect): InventoryItem {
  return {
    id: row.id,
    companyId: row.companyId,
    sku: row.sku,
    name: row.name,
    unit: row.unit,
    defaultSellingPrice: num(row.defaultSellingPrice),
    reorderPoint: num(row.reorderPoint),
  };
}

function mapBatch(row: typeof inventoryBatches.$inferSelect): InventoryBatch {
  return {
    id: row.id,
    companyId: row.companyId,
    itemId: row.itemId,
    batchCode: row.batchCode,
    receivedDate: row.receivedDate,
    qtyReceived: num(row.qtyReceived),
    qtyRemaining: num(row.qtyRemaining),
    unitCost: num(row.unitCost),
    referenceNo: row.referenceNo,
  };
}

export async function assertCompanyOwnership(companyId: string, ownerUserId: number): Promise<CompanyProfile> {
  try {
    const rows = await db
      .select()
      .from(companies)
      .where(and(eq(companies.id, companyId), eq(companies.ownerUserId, ownerUserId)))
      .limit(1);
    if (!rows[0]) {
      throw new Error('VALIDATION:Perusahaan tidak ditemukan atau Anda tidak memiliki akses.');
    }
    return mapCompany(rows[0]);
  } catch (error) {
    dbError('assertCompanyOwnership failed', error);
  }
}

export async function listUserCompanies(ownerUserId: number): Promise<CompanyProfile[]> {
  try {
    const rows = await db
      .select()
      .from(companies)
      .where(eq(companies.ownerUserId, ownerUserId))
      .orderBy(asc(companies.createdAt));
    return rows.map(mapCompany);
  } catch (error) {
    dbError('listUserCompanies failed', error);
  }
}

export interface SetupCompanyInput {
  ownerUserId: number;
  name: string;
  entityType: EntityType;
  accountingStandard: AccountingStandard;
  taxRegime: TaxRegime;
  npwp?: string;
  address?: string;
  openingCash?: number;
  openingBank?: number;
  seedSampleItems?: boolean;
  owners: Array<{
    ownerName: string;
    ownerTaxType: OwnerTaxType;
    role: string;
    profitSharePercentage: number;
    capitalContribution: number;
  }>;
}

export async function setupCompany(input: SetupCompanyInput) {
  await ensureFiscalRulesSeeded();

  const totalPct = round2(input.owners.reduce((s, o) => s + o.profitSharePercentage, 0));
  if (input.owners.length === 0 || Math.abs(totalPct - 100) > 0.05) {
    throw new Error(`VALIDATION:Total persentase bagi hasil pemilik wajib 100% (saat ini ${totalPct}%).`);
  }

  try {
    return await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(companies)
        .values({
          ownerUserId: input.ownerUserId,
          name: input.name.trim(),
          entityType: input.entityType,
          accountingStandard: input.accountingStandard,
          inventoryMethod: 'FIFO',
          taxRegime: input.taxRegime,
          npwp: (input.npwp ?? '').trim(),
          address: (input.address ?? '').trim(),
          fiscalYearStartMonth: 1,
        })
        .returning();

      const coaTpl = buildCoaTemplate(input.entityType);
      const insertedCoa = await tx
        .insert(chartOfAccounts)
        .values(
          coaTpl.map((item) => ({
            companyId: created.id,
            code: item.code,
            name: item.name,
            category: item.category,
            normalBalance: item.normalBalance,
            fiscalRuleCode: item.fiscalRuleCode,
          })),
        )
        .returning();

      const accountByCode = new Map(insertedCoa.map((a) => [a.code, a]));

      const insertedOwners = await tx
        .insert(companyOwners)
        .values(
          input.owners.map((o) => ({
            companyId: created.id,
            ownerName: o.ownerName.trim(),
            ownerTaxType: o.ownerTaxType,
            role: o.role.trim() || 'Pemilik',
            profitSharePercentage: o.profitSharePercentage.toFixed(2),
            capitalContribution: round2(o.capitalContribution).toFixed(2),
          })),
        )
        .returning();

      const openingCash = round2(Math.max(0, input.openingCash ?? 0));
      const openingBank = round2(Math.max(0, input.openingBank ?? 0));
      const totalOpening = round2(openingCash + openingBank);
      if (totalOpening > 0) {
        const lines: Array<{ accountCode: string; debit: number; credit: number }> = [];
        if (openingCash > 0) lines.push({ accountCode: '1101', debit: openingCash, credit: 0 });
        if (openingBank > 0) lines.push({ accountCode: '1102', debit: openingBank, credit: 0 });
        lines.push({ accountCode: '3101', debit: 0, credit: totalOpening });
        assertBalancedJournal(lines);

        const today = new Date().toISOString().slice(0, 10);
        const [entry] = await tx
          .insert(journalEntries)
          .values({
            companyId: created.id,
            entryDate: today,
            referenceType: 'OPENING',
            referenceNo: `OPN-${today.replace(/-/g, '')}-001`,
            description: 'Saldo awal kas & bank operasional saat pendaftaran entitas',
          })
          .returning();

        await tx.insert(journalLines).values(
          lines.map((l) => ({
            journalId: entry.id,
            accountId: accountByCode.get(l.accountCode)!.id,
            debit: l.debit.toFixed(2),
            credit: l.credit.toFixed(2),
          })),
        );
      }

      if (input.seedSampleItems) {
        await tx.insert(inventoryItems).values([
          {
            companyId: created.id,
            sku: 'SKU-001',
            name: 'Produk Unggulan Utama',
            unit: 'Pcs',
            defaultSellingPrice: '140000.00',
            reorderPoint: '20.00',
          },
          {
            companyId: created.id,
            sku: 'SKU-002',
            name: 'Paket Bundling Grosir',
            unit: 'Box',
            defaultSellingPrice: '320000.00',
            reorderPoint: '10.00',
          },
        ]);
      }

      return {
        company: mapCompany(created),
        owners: insertedOwners.map(mapOwner),
        coaCount: insertedCoa.length,
      };
    });
  } catch (error) {
    dbError('setupCompany failed', error);
  }
}

export async function updateCompanySettings(
  companyId: string,
  ownerUserId: number,
  updates: {
    name?: string;
    entityType?: EntityType;
    accountingStandard?: AccountingStandard;
    taxRegime?: TaxRegime;
    npwp?: string;
    address?: string;
  },
) {
  await assertCompanyOwnership(companyId, ownerUserId);
  try {
    const patch: Partial<typeof companies.$inferInsert> = {};
    if (updates.name !== undefined) patch.name = updates.name.trim();
    if (updates.entityType !== undefined) patch.entityType = updates.entityType;
    if (updates.accountingStandard !== undefined) patch.accountingStandard = updates.accountingStandard;
    if (updates.taxRegime !== undefined) patch.taxRegime = updates.taxRegime;
    if (updates.npwp !== undefined) patch.npwp = updates.npwp.trim();
    if (updates.address !== undefined) patch.address = updates.address.trim();

    const [updated] = await db
      .update(companies)
      .set(patch)
      .where(and(eq(companies.id, companyId), eq(companies.ownerUserId, ownerUserId)))
      .returning();
    return mapCompany(updated);
  } catch (error) {
    dbError('updateCompanySettings failed', error);
  }
}

export async function getCompanyOwners(companyId: string, ownerUserId: number): Promise<CompanyOwner[]> {
  await assertCompanyOwnership(companyId, ownerUserId);
  try {
    const rows = await db
      .select()
      .from(companyOwners)
      .where(eq(companyOwners.companyId, companyId));
    return rows.map(mapOwner);
  } catch (error) {
    dbError('getCompanyOwners failed', error);
  }
}

export async function replaceCompanyOwners(
  companyId: string,
  ownerUserId: number,
  owners: Array<{
    ownerName: string;
    ownerTaxType: OwnerTaxType;
    role: string;
    profitSharePercentage: number;
    capitalContribution: number;
  }>,
): Promise<CompanyOwner[]> {
  await assertCompanyOwnership(companyId, ownerUserId);
  const totalPct = round2(owners.reduce((s, o) => s + o.profitSharePercentage, 0));
  if (owners.length === 0 || Math.abs(totalPct - 100) > 0.05) {
    throw new Error(`VALIDATION:Total persentase bagi hasil wajib 100% (saat ini ${totalPct}%).`);
  }
  try {
    return await db.transaction(async (tx) => {
      await tx.delete(companyOwners).where(eq(companyOwners.companyId, companyId));
      const inserted = await tx
        .insert(companyOwners)
        .values(
          owners.map((o) => ({
            companyId,
            ownerName: o.ownerName.trim(),
            ownerTaxType: o.ownerTaxType,
            role: o.role.trim() || 'Pemilik',
            profitSharePercentage: o.profitSharePercentage.toFixed(2),
            capitalContribution: round2(o.capitalContribution).toFixed(2),
          })),
        )
        .returning();
      return inserted.map(mapOwner);
    });
  } catch (error) {
    dbError('replaceCompanyOwners failed', error);
  }
}

export async function getCompanyCoa(companyId: string, ownerUserId: number): Promise<ChartOfAccount[]> {
  await assertCompanyOwnership(companyId, ownerUserId);
  try {
    const rows = await db
      .select()
      .from(chartOfAccounts)
      .where(eq(chartOfAccounts.companyId, companyId))
      .orderBy(asc(chartOfAccounts.code));
    return rows.map(mapCoa);
  } catch (error) {
    dbError('getCompanyCoa failed', error);
  }
}

export async function getCompanyStockMovements(
  companyId: string,
  ownerUserId: number,
  limitCount = 500,
): Promise<StockMovementRecord[]> {
  await assertCompanyOwnership(companyId, ownerUserId);
  try {
    const [movRows, itemRows] = await Promise.all([
      db
        .select()
        .from(stockMovements)
        .where(eq(stockMovements.companyId, companyId))
        .orderBy(desc(stockMovements.movementDate), desc(stockMovements.createdAt))
        .limit(limitCount),
      db
        .select()
        .from(inventoryItems)
        .where(eq(inventoryItems.companyId, companyId)),
    ]);
    const itemById = new Map(itemRows.map((i) => [i.id, i]));
    return movRows.map((r) => {
      const item = itemById.get(r.itemId);
      return {
        id: r.id,
        companyId: r.companyId,
        itemId: r.itemId,
        sku: item?.sku ?? '-',
        itemName: item?.name ?? 'Barang Dihapus',
        unit: item?.unit ?? 'Pcs',
        movementDate: r.movementDate,
        direction: r.direction as StockMovementDirection,
        reason: r.reason as StockMovementReason,
        referenceNo: r.referenceNo,
        qty: num(r.qty),
        unitCost: num(r.unitCost),
        totalValue: num(r.totalValue),
        balanceAfter: num(r.balanceAfter),
        notes: r.notes,
        journalEntryId: r.journalEntryId,
        createdAt: r.createdAt.toISOString(),
      };
    });
  } catch (error) {
    dbError('getCompanyStockMovements failed', error);
  }
}

export async function getCompanyInventory(companyId: string, ownerUserId: number) {
  await assertCompanyOwnership(companyId, ownerUserId);
  try {
    const [itemsRows, batchRows, movRows] = await Promise.all([
      db
        .select()
        .from(inventoryItems)
        .where(eq(inventoryItems.companyId, companyId))
        .orderBy(asc(inventoryItems.sku)),
      db
        .select()
        .from(inventoryBatches)
        .where(eq(inventoryBatches.companyId, companyId))
        .orderBy(asc(inventoryBatches.receivedDate), asc(inventoryBatches.batchCode)),
      db
        .select()
        .from(stockMovements)
        .where(eq(stockMovements.companyId, companyId))
        .orderBy(desc(stockMovements.movementDate), desc(stockMovements.createdAt))
        .limit(500),
    ]);
    const itemById = new Map(itemsRows.map((i) => [i.id, i]));
    return {
      items: itemsRows.map(mapItem),
      batches: batchRows.map(mapBatch),
      stockMovements: movRows.map((r) => {
        const item = itemById.get(r.itemId);
        return {
          id: r.id,
          companyId: r.companyId,
          itemId: r.itemId,
          sku: item?.sku ?? '-',
          itemName: item?.name ?? 'Barang Dihapus',
          unit: item?.unit ?? 'Pcs',
          movementDate: r.movementDate,
          direction: r.direction as StockMovementDirection,
          reason: r.reason as StockMovementReason,
          referenceNo: r.referenceNo,
          qty: num(r.qty),
          unitCost: num(r.unitCost),
          totalValue: num(r.totalValue),
          balanceAfter: num(r.balanceAfter),
          notes: r.notes,
          journalEntryId: r.journalEntryId,
          createdAt: r.createdAt.toISOString(),
        };
      }),
    };
  } catch (error) {
    dbError('getCompanyInventory failed', error);
  }
}

export async function createInventoryItem(
  companyId: string,
  ownerUserId: number,
  input: {
    sku: string;
    name: string;
    unit: string;
    defaultSellingPrice: number;
    reorderPoint: number;
  },
): Promise<InventoryItem> {
  await assertCompanyOwnership(companyId, ownerUserId);
  try {
    const [row] = await db
      .insert(inventoryItems)
      .values({
        companyId,
        sku: input.sku.trim().toUpperCase(),
        name: input.name.trim(),
        unit: input.unit.trim() || 'Pcs',
        defaultSellingPrice: round2(input.defaultSellingPrice).toFixed(2),
        reorderPoint: round2(input.reorderPoint).toFixed(2),
      })
      .returning();
    return mapItem(row);
  } catch (error) {
    dbError('createInventoryItem failed', error);
  }
}

export async function updateInventoryItem(
  companyId: string,
  ownerUserId: number,
  itemId: string,
  updates: {
    name?: string;
    unit?: string;
    defaultSellingPrice?: number;
    reorderPoint?: number;
  },
): Promise<InventoryItem> {
  await assertCompanyOwnership(companyId, ownerUserId);
  try {
    const patch: Partial<typeof inventoryItems.$inferInsert> = {};
    if (updates.name !== undefined) patch.name = updates.name.trim();
    if (updates.unit !== undefined) patch.unit = updates.unit.trim();
    if (updates.defaultSellingPrice !== undefined) {
      patch.defaultSellingPrice = round2(updates.defaultSellingPrice).toFixed(2);
    }
    if (updates.reorderPoint !== undefined) {
      patch.reorderPoint = round2(updates.reorderPoint).toFixed(2);
    }
    const [row] = await db
      .update(inventoryItems)
      .set(patch)
      .where(and(eq(inventoryItems.id, itemId), eq(inventoryItems.companyId, companyId)))
      .returning();
    if (!row) {
      throw new Error('VALIDATION:SKU barang tidak ditemukan.');
    }
    return mapItem(row);
  } catch (error) {
    dbError('updateInventoryItem failed', error);
  }
}

export async function recordInventoryPurchase(
  companyId: string,
  ownerUserId: number,
  input: {
    itemId: string;
    entryDate: string;
    referenceNo: string;
    qty: number;
    unitCost: number;
    paymentMethod: PaymentMethod;
    description?: string;
  },
) {
  await assertCompanyOwnership(companyId, ownerUserId);
  if (input.qty <= 0 || input.unitCost <= 0) {
    throw new Error('VALIDATION:Kuantitas dan harga beli satuan wajib lebih besar dari 0.');
  }

  try {
    return await db.transaction(async (tx) => {
      const [item] = await tx
        .select()
        .from(inventoryItems)
        .where(and(eq(inventoryItems.id, input.itemId), eq(inventoryItems.companyId, companyId)))
        .limit(1);
      if (!item) {
        throw new Error('VALIDATION:SKU barang tidak ditemukan.');
      }

      const coaRows = await tx
        .select()
        .from(chartOfAccounts)
        .where(eq(chartOfAccounts.companyId, companyId));
      const accountByCode = new Map(coaRows.map((a) => [a.code, a]));

      const totalCost = round2(input.qty * input.unitCost);
      const batchCode = `BCH-${item.sku.replace(/[^A-Z0-9]/g, '').slice(-4)}-${Date.now().toString().slice(-4)}`;

      const [batch] = await tx
        .insert(inventoryBatches)
        .values({
          companyId,
          itemId: item.id,
          batchCode,
          receivedDate: input.entryDate,
          qtyReceived: round2(input.qty).toFixed(2),
          qtyRemaining: round2(input.qty).toFixed(2),
          unitCost: round2(input.unitCost).toFixed(2),
          referenceNo: input.referenceNo.trim(),
        })
        .returning();

      const lines = buildPurchaseJournalLines(totalCost, input.paymentMethod);
      const [entry] = await tx
        .insert(journalEntries)
        .values({
          companyId,
          entryDate: input.entryDate,
          referenceType: 'PURCHASE',
          referenceNo: input.referenceNo.trim(),
          description:
            input.description?.trim() ||
            `Pembelian stok ${item.name} (${input.qty} ${item.unit} @ Rp ${Math.round(input.unitCost).toLocaleString('id-ID')})`,
        })
        .returning();

      await tx.insert(journalLines).values(
        lines.map((l) => ({
          journalId: entry.id,
          accountId: accountByCode.get(l.accountCode)!.id,
          debit: l.debit.toFixed(2),
          credit: l.credit.toFixed(2),
        })),
      );

      const allItemBatches = await tx
        .select({ qtyRemaining: inventoryBatches.qtyRemaining })
        .from(inventoryBatches)
        .where(and(eq(inventoryBatches.companyId, companyId), eq(inventoryBatches.itemId, item.id)));
      const balanceAfter = round2(allItemBatches.reduce((s, b) => s + num(b.qtyRemaining), 0));

      await tx.insert(stockMovements).values({
        companyId,
        itemId: item.id,
        movementDate: input.entryDate,
        direction: 'IN',
        reason: 'PURCHASE',
        referenceNo: input.referenceNo.trim(),
        qty: round2(input.qty).toFixed(2),
        unitCost: round2(input.unitCost).toFixed(2),
        totalValue: totalCost.toFixed(2),
        balanceAfter: balanceAfter.toFixed(2),
        notes: input.description?.trim() || `Pembelian stok ${item.name}`,
        journalEntryId: entry.id,
      });

      return {
        batch: mapBatch(batch),
        journalEntryId: entry.id,
        referenceNo: entry.referenceNo,
        totalCost,
        autoJournalPosted: true,
      };
    });
  } catch (error) {
    dbError('recordInventoryPurchase failed', error);
  }
}

export async function recordInventorySale(
  companyId: string,
  ownerUserId: number,
  input: {
    invoiceNo: string;
    entryDate: string;
    paymentMethod: PaymentMethod;
    description?: string;
    items: Array<{ sku: string; qty: number; unitPrice: number }>;
  },
) {
  await assertCompanyOwnership(companyId, ownerUserId);
  if (input.items.length === 0) {
    throw new Error('VALIDATION:Daftar barang penjualan tidak boleh kosong.');
  }

  try {
    return await db.transaction(async (tx) => {
      const coaRows = await tx
        .select()
        .from(chartOfAccounts)
        .where(eq(chartOfAccounts.companyId, companyId));
      const accountByCode = new Map(coaRows.map((a) => [a.code, a]));

      let totalRevenue = 0;
      let totalCogs = 0;
      const summaryParts: string[] = [];
      const allAllocations = [];

      const pendingMovements: Array<{
        itemId: string;
        qty: number;
        unitCost: number;
        totalValue: number;
        balanceAfter: number;
      }> = [];

      for (const reqItem of input.items) {
        const sku = reqItem.sku.trim().toUpperCase();
        const [item] = await tx
          .select()
          .from(inventoryItems)
          .where(and(eq(inventoryItems.companyId, companyId), eq(inventoryItems.sku, sku)))
          .limit(1);
        if (!item) {
          throw new Error(`VALIDATION:SKU ${sku} tidak ditemukan.`);
        }

        const batchesRaw = await tx
          .select()
          .from(inventoryBatches)
          .where(and(eq(inventoryBatches.companyId, companyId), eq(inventoryBatches.itemId, item.id)))
          .orderBy(asc(inventoryBatches.receivedDate), asc(inventoryBatches.batchCode));

        const beforeQty = batchesRaw.reduce((s, b) => s + num(b.qtyRemaining), 0);
        const fifo = computeFifoConsumption(batchesRaw.map(mapBatch), reqItem.qty);
        for (const upd of fifo.updatedBatches) {
          await tx
            .update(inventoryBatches)
            .set({ qtyRemaining: upd.qtyRemaining.toFixed(2) })
            .where(eq(inventoryBatches.id, upd.id));
        }

        const lineRevenue = round2(reqItem.qty * reqItem.unitPrice);
        totalRevenue += lineRevenue;
        totalCogs += fifo.totalCogs;
        allAllocations.push({ sku, itemName: item.name, ...fifo });
        summaryParts.push(`${item.name} (${reqItem.qty} ${item.unit})`);
        pendingMovements.push({
          itemId: item.id,
          qty: round2(reqItem.qty),
          unitCost: reqItem.qty > 0 ? round2(fifo.totalCogs / reqItem.qty) : 0,
          totalValue: round2(fifo.totalCogs),
          balanceAfter: round2(Math.max(0, beforeQty - reqItem.qty)),
        });
      }

      const lines = buildSaleJournalLines(totalRevenue, totalCogs, input.paymentMethod);
      const [entry] = await tx
        .insert(journalEntries)
        .values({
          companyId,
          entryDate: input.entryDate,
          referenceType: 'SALE',
          referenceNo: input.invoiceNo.trim(),
          description: input.description?.trim() || `Penjualan stok ${summaryParts.join(', ')}`,
        })
        .returning();

      await tx.insert(journalLines).values(
        lines.map((l) => ({
          journalId: entry.id,
          accountId: accountByCode.get(l.accountCode)!.id,
          debit: l.debit.toFixed(2),
          credit: l.credit.toFixed(2),
        })),
      );

      for (const mv of pendingMovements) {
        await tx.insert(stockMovements).values({
          companyId,
          itemId: mv.itemId,
          movementDate: input.entryDate,
          direction: 'OUT',
          reason: 'SALE',
          referenceNo: input.invoiceNo.trim(),
          qty: mv.qty.toFixed(2),
          unitCost: mv.unitCost.toFixed(2),
          totalValue: mv.totalValue.toFixed(2),
          balanceAfter: mv.balanceAfter.toFixed(2),
          notes: input.description?.trim() || 'Penjualan stok (POS / Faktur)',
          journalEntryId: entry.id,
        });
      }

      return {
        status: 'success',
        system: 'VentureLedger ERP by VentureAM Group',
        invoiceNo: input.invoiceNo.trim(),
        journalEntryId: entry.id,
        totalRevenue: round2(totalRevenue),
        totalCogs: round2(totalCogs),
        grossProfit: round2(totalRevenue - totalCogs),
        fifoAllocations: allAllocations,
        autoJournalPosted: true,
        message: 'Penjualan & HPP FIFO berhasil diposting ke Buku Besar secara otomatis.',
      };
    });
  } catch (error) {
    dbError('recordInventorySale failed', error);
  }
}

export async function recordStockMovement(
  companyId: string,
  ownerUserId: number,
  input: {
    itemId: string;
    movementDate: string;
    direction: StockMovementDirection;
    reason: StockMovementReason;
    referenceNo: string;
    qty: number;
    unitCost?: number;
    paymentMethod?: PaymentMethod;
    notes?: string;
    postJournal?: boolean;
  },
) {
  await assertCompanyOwnership(companyId, ownerUserId);
  if (input.qty <= 0) {
    throw new Error('VALIDATION:Kuantitas mutasi stok wajib lebih besar dari 0.');
  }

  try {
    return await db.transaction(async (tx) => {
      const [item] = await tx
        .select()
        .from(inventoryItems)
        .where(and(eq(inventoryItems.id, input.itemId), eq(inventoryItems.companyId, companyId)))
        .limit(1);
      if (!item) {
        throw new Error('VALIDATION:SKU barang tidak ditemukan.');
      }

      const coaRows = await tx
        .select()
        .from(chartOfAccounts)
        .where(eq(chartOfAccounts.companyId, companyId));
      const accountByCode = new Map(coaRows.map((a) => [a.code, a]));

      const batchesRaw = await tx
        .select()
        .from(inventoryBatches)
        .where(and(eq(inventoryBatches.companyId, companyId), eq(inventoryBatches.itemId, item.id)))
        .orderBy(asc(inventoryBatches.receivedDate), asc(inventoryBatches.batchCode));
      const beforeQty = round2(batchesRaw.reduce((s, b) => s + num(b.qtyRemaining), 0));

      let effectiveUnitCost = round2(input.unitCost ?? 0);
      let totalValue = 0;
      let balanceAfter = beforeQty;
      let journalEntryId: string | null = null;
      const shouldPost = input.postJournal !== false;

      if (input.direction === 'IN') {
        if (effectiveUnitCost <= 0) {
          throw new Error('VALIDATION:Harga pokok satuan barang masuk wajib lebih besar dari 0.');
        }
        totalValue = round2(input.qty * effectiveUnitCost);
        const batchCode = `BCH-${item.sku.replace(/[^A-Z0-9]/g, '').slice(-4)}-${Date.now().toString().slice(-4)}`;
        await tx.insert(inventoryBatches).values({
          companyId,
          itemId: item.id,
          batchCode,
          receivedDate: input.movementDate,
          qtyReceived: round2(input.qty).toFixed(2),
          qtyRemaining: round2(input.qty).toFixed(2),
          unitCost: effectiveUnitCost.toFixed(2),
          referenceNo: input.referenceNo.trim(),
        });
        balanceAfter = round2(beforeQty + input.qty);

        if (shouldPost) {
          const lines = buildStockInJournalLines(totalValue, input.reason, input.paymentMethod ?? 'BANK');
          const [entry] = await tx
            .insert(journalEntries)
            .values({
              companyId,
              entryDate: input.movementDate,
              referenceType: input.reason === 'PURCHASE' ? 'PURCHASE' : 'MANUAL',
              referenceNo: input.referenceNo.trim(),
              description:
                input.notes?.trim() ||
                `Barang masuk (${input.reason}) — ${item.name} (${input.qty} ${item.unit})`,
            })
            .returning();
          await tx.insert(journalLines).values(
            lines.map((l) => ({
              journalId: entry.id,
              accountId: accountByCode.get(l.accountCode)!.id,
              debit: l.debit.toFixed(2),
              credit: l.credit.toFixed(2),
            })),
          );
          journalEntryId = entry.id;
        }
      } else {
        const fifo = computeFifoConsumption(batchesRaw.map(mapBatch), input.qty);
        for (const upd of fifo.updatedBatches) {
          await tx
            .update(inventoryBatches)
            .set({ qtyRemaining: upd.qtyRemaining.toFixed(2) })
            .where(eq(inventoryBatches.id, upd.id));
        }
        totalValue = round2(fifo.totalCogs);
        effectiveUnitCost = input.qty > 0 ? round2(totalValue / input.qty) : 0;
        balanceAfter = round2(Math.max(0, beforeQty - input.qty));

        if (shouldPost && totalValue > 0) {
          const lines = buildStockOutJournalLines(totalValue, input.reason, input.paymentMethod ?? 'CREDIT');
          const [entry] = await tx
            .insert(journalEntries)
            .values({
              companyId,
              entryDate: input.movementDate,
              referenceType: 'MANUAL',
              referenceNo: input.referenceNo.trim(),
              description:
                input.notes?.trim() ||
                `Barang keluar (${input.reason}) — ${item.name} (${input.qty} ${item.unit})`,
            })
            .returning();
          await tx.insert(journalLines).values(
            lines.map((l) => ({
              journalId: entry.id,
              accountId: accountByCode.get(l.accountCode)!.id,
              debit: l.debit.toFixed(2),
              credit: l.credit.toFixed(2),
            })),
          );
          journalEntryId = entry.id;
        }
      }

      const [movementRow] = await tx
        .insert(stockMovements)
        .values({
          companyId,
          itemId: item.id,
          movementDate: input.movementDate,
          direction: input.direction,
          reason: input.reason,
          referenceNo: input.referenceNo.trim(),
          qty: round2(input.qty).toFixed(2),
          unitCost: effectiveUnitCost.toFixed(2),
          totalValue: totalValue.toFixed(2),
          balanceAfter: balanceAfter.toFixed(2),
          notes: input.notes?.trim() || '',
          journalEntryId,
        })
        .returning();

      return {
        movement: {
          id: movementRow.id,
          companyId: movementRow.companyId,
          itemId: movementRow.itemId,
          sku: item.sku,
          itemName: item.name,
          unit: item.unit,
          movementDate: movementRow.movementDate,
          direction: movementRow.direction as StockMovementDirection,
          reason: movementRow.reason as StockMovementReason,
          referenceNo: movementRow.referenceNo,
          qty: num(movementRow.qty),
          unitCost: num(movementRow.unitCost),
          totalValue: num(movementRow.totalValue),
          balanceAfter: num(movementRow.balanceAfter),
          notes: movementRow.notes,
          journalEntryId: movementRow.journalEntryId,
          createdAt: movementRow.createdAt.toISOString(),
        },
        journalEntryId,
        autoJournalPosted: Boolean(journalEntryId),
      };
    });
  } catch (error) {
    dbError('recordStockMovement failed', error);
  }
}

export async function getDailyStockMutations(
  companyId: string,
  ownerUserId: number,
  filters: {
    startDate: string;
    endDate: string;
    itemId?: string | 'ALL';
    direction?: 'ALL' | StockMovementDirection;
  },
) {
  const company = await assertCompanyOwnership(companyId, ownerUserId);
  const inventory = await getCompanyInventory(companyId, ownerUserId);
  const report = computeDailyStockMutationReport(
    inventory.items,
    inventory.batches,
    inventory.stockMovements,
    filters,
  );
  return { company, report };
}

export async function recordExpenseOrOtherIncome(
  companyId: string,
  ownerUserId: number,
  input: {
    entryDate: string;
    referenceNo: string;
    accountCode: string;
    amount: number;
    paymentMethod: PaymentMethod;
    description: string;
  },
) {
  await assertCompanyOwnership(companyId, ownerUserId);
  if (input.amount <= 0) {
    throw new Error('VALIDATION:Nominal transaksi wajib lebih besar dari 0.');
  }

  try {
    return await db.transaction(async (tx) => {
      const coaRows = await tx
        .select()
        .from(chartOfAccounts)
        .where(eq(chartOfAccounts.companyId, companyId));
      const accountByCode = new Map(coaRows.map((a) => [a.code, a]));
      const target = accountByCode.get(input.accountCode);
      if (!target) {
        throw new Error(`VALIDATION:Kode akun ${input.accountCode} tidak ditemukan.`);
      }

      const amount = round2(input.amount);
      const isRevenue = target.category === 'REVENUE';
      const settlement = getSettlementAccount(
        input.paymentMethod,
        isRevenue ? 'SALE' : 'EXPENSE',
      );
      const settlementAcc = accountByCode.get(settlement.code)!;

      const lines = isRevenue
        ? [
            { accountCode: settlementAcc.code, debit: amount, credit: 0 },
            { accountCode: target.code, debit: 0, credit: amount },
          ]
        : [
            { accountCode: target.code, debit: amount, credit: 0 },
            { accountCode: settlementAcc.code, debit: 0, credit: amount },
          ];
      assertBalancedJournal(lines);

      const [entry] = await tx
        .insert(journalEntries)
        .values({
          companyId,
          entryDate: input.entryDate,
          referenceType: isRevenue ? 'OTHER_INCOME' : 'EXPENSE',
          referenceNo: input.referenceNo.trim(),
          description: input.description.trim(),
        })
        .returning();

      await tx.insert(journalLines).values(
        lines.map((l) => ({
          journalId: entry.id,
          accountId: accountByCode.get(l.accountCode)!.id,
          debit: l.debit.toFixed(2),
          credit: l.credit.toFixed(2),
        })),
      );

      return {
        journalEntryId: entry.id,
        referenceNo: entry.referenceNo,
        fiscalRuleCode: target.fiscalRuleCode,
        amount,
        autoJournalPosted: true,
      };
    });
  } catch (error) {
    dbError('recordExpenseOrOtherIncome failed', error);
  }
}

export async function getCompanyJournals(
  companyId: string,
  ownerUserId: number,
  limitCount = 200,
): Promise<JournalEntry[]> {
  await assertCompanyOwnership(companyId, ownerUserId);
  try {
    const entriesRows = await db
      .select()
      .from(journalEntries)
      .where(eq(journalEntries.companyId, companyId))
      .orderBy(desc(journalEntries.entryDate), desc(journalEntries.createdAt))
      .limit(limitCount);

    if (entriesRows.length === 0) return [];

    const entryIds = entriesRows.map((e) => e.id);
    const coaRows = await db
      .select()
      .from(chartOfAccounts)
      .where(eq(chartOfAccounts.companyId, companyId));
    const coaById = new Map(coaRows.map((c) => [c.id, c]));

    const linesRows = await db
      .select()
      .from(journalLines)
      .where(inArray(journalLines.journalId, entryIds));

    const linesByEntry = new Map<string, JournalLine[]>();
    for (const lr of linesRows) {
      const acc = coaById.get(lr.accountId);
      const list = linesByEntry.get(lr.journalId) ?? [];
      list.push({
        id: lr.id,
        accountCode: acc?.code ?? '0000',
        accountName: acc?.name ?? 'Akun Tidak Dikenal',
        debit: num(lr.debit),
        credit: num(lr.credit),
      });
      linesByEntry.set(lr.journalId, list);
    }

    return entriesRows.map((e) => ({
      id: e.id,
      companyId: e.companyId,
      entryDate: e.entryDate,
      referenceType: e.referenceType as JournalEntry['referenceType'],
      referenceNo: e.referenceNo,
      description: e.description,
      lines: linesByEntry.get(e.id) ?? [],
      createdAt: e.createdAt.toISOString(),
    }));
  } catch (error) {
    dbError('getCompanyJournals failed', error);
  }
}

export async function getCompanyClosingHistory(
  companyId: string,
  ownerUserId: number,
): Promise<ClosingHistoryRecord[]> {
  await assertCompanyOwnership(companyId, ownerUserId);
  try {
    const rows = await db
      .select()
      .from(closingDistributions)
      .where(eq(closingDistributions.companyId, companyId))
      .orderBy(desc(closingDistributions.fiscalYear), desc(closingDistributions.createdAt));
    return rows.map((r) => ({
      id: r.id,
      companyId: r.companyId,
      fiscalYear: r.fiscalYear,
      closingDate: r.closingDate,
      netProfitAfterTax: num(r.netProfitAfterTax),
      retainedEarningsPct: num(r.retainedEarningsPct),
      retainedEarningsAmount: num(r.retainedEarningsAmount),
      distributableProfit: num(r.distributableProfit),
      reinvestDividendInId: r.reinvestDividendInId,
      totalPphWithheld: num(r.totalPphWithheld),
      journalReferenceNo: r.journalReferenceNo,
      allocations: JSON.parse(r.allocationsJson),
    }));
  } catch (error) {
    dbError('getCompanyClosingHistory failed', error);
  }
}

export async function getCompanyReports(
  companyId: string,
  ownerUserId: number,
  params: {
    standard?: AccountingStandard;
    fiscalYear: number;
    startDate?: string;
    endDate?: string;
    foreignTaxCreditPph24?: number;
    installmentPph25Paid?: number;
    taxRegimeOverride?: TaxRegime;
  },
) {
  const company = await assertCompanyOwnership(companyId, ownerUserId);
  const [accounts, journals, owners, inventory, closingHistory] = await Promise.all([
    getCompanyCoa(companyId, ownerUserId),
    getCompanyJournals(companyId, ownerUserId, 500),
    getCompanyOwners(companyId, ownerUserId),
    getCompanyInventory(companyId, ownerUserId),
    getCompanyClosingHistory(companyId, ownerUserId),
  ]);

  const standard = params.standard ?? company.accountingStandard;
  const startDate = params.startDate ?? `${params.fiscalYear}-01-01`;
  const endDate = params.endDate ?? `${params.fiscalYear}-12-31`;

  const incomeStatement = generateIncomeStatement(accounts, journals, standard, startDate, endDate);
  const balanceSheet = generateBalanceSheet(accounts, journals, standard, startDate, endDate);

  const activity = buildAccountActivityMap(accounts, journals, startDate, endDate);
  const taxAccounts = accounts
    .filter((a) => a.category === 'REVENUE' || a.category === 'COGS' || a.category === 'EXPENSE')
    .map((a) => ({
      code: a.code,
      name: a.name,
      category: a.category,
      commercialAmount: round2(activity.get(a.code) ?? 0),
      fiscalRuleCode: a.fiscalRuleCode,
    }));

  const fiscalReconciliation = runVTaxFiscalReconciliation({
    fiscalYear: params.fiscalYear,
    accounts: taxAccounts,
    taxRegime: params.taxRegimeOverride ?? company.taxRegime,
    foreignTaxCreditPph24: params.foreignTaxCreditPph24 ?? 0,
    installmentPph25Paid: params.installmentPph25Paid ?? 0,
  });

  const inventoryValueFifo = roundRupiah(
    inventory.batches.reduce((s, b) => s + b.qtyRemaining * b.unitCost, 0),
  );

  return {
    company,
    accounts,
    owners,
    items: inventory.items,
    batches: inventory.batches,
    stockMovements: inventory.stockMovements,
    journals,
    closingHistory,
    incomeStatement,
    balanceSheet,
    fiscalReconciliation,
    inventoryValueFifo,
  };
}

export async function executeProfitDistribution(
  companyId: string,
  ownerUserId: number,
  input: {
    fiscalYear: number;
    retainedEarningsPct: number;
    reinvestDividendInId: boolean;
    foreignTaxCreditPph24?: number;
    installmentPph25Paid?: number;
    taxRegimeOverride?: TaxRegime;
  },
) {
  const reports = await getCompanyReports(companyId, ownerUserId, {
    fiscalYear: input.fiscalYear,
    foreignTaxCreditPph24: input.foreignTaxCreditPph24,
    installmentPph25Paid: input.installmentPph25Paid,
    taxRegimeOverride: input.taxRegimeOverride,
  });

  const dist = computeVEquityDistribution({
    entityType: reports.company.entityType,
    fiscalYear: input.fiscalYear,
    netProfitAfterTax: reports.fiscalReconciliation.netProfitAfterTaxForDividend,
    retainedEarningsPct: input.retainedEarningsPct,
    reinvestDividendInId: input.reinvestDividendInId,
    owners: reports.owners,
  });

  const closingDate = `${input.fiscalYear}-12-31`;
  const referenceNo = `CLS-${input.fiscalYear}-${Date.now().toString().slice(-4)}`;

  try {
    return await db.transaction(async (tx) => {
      const coaRows = await tx
        .select()
        .from(chartOfAccounts)
        .where(eq(chartOfAccounts.companyId, companyId));
      const accountByCode = new Map(coaRows.map((a) => [a.code, a]));

      const lines: Array<{ accountCode: string; debit: number; credit: number }> = [];
      if (dist.distributableProfit > 0) {
        lines.push({ accountCode: '3401', debit: dist.distributableProfit, credit: 0 });
        if (dist.totalNetDistributed > 0) {
          lines.push({ accountCode: '2205', debit: 0, credit: dist.totalNetDistributed });
        }
        if (dist.totalPphWithheld > 0) {
          lines.push({ accountCode: '2202', debit: 0, credit: dist.totalPphWithheld });
        }
      }

      if (lines.length >= 2) {
        assertBalancedJournal(lines);
        const [entry] = await tx
          .insert(journalEntries)
          .values({
            companyId,
            entryDate: closingDate,
            referenceType: 'CLOSING',
            referenceNo,
            description: `Tutup buku & distribusi dividen/bagi hasil Tahun Pajak ${input.fiscalYear} (Laba Ditahan ${input.retainedEarningsPct}%)`,
          })
          .returning();

        await tx.insert(journalLines).values(
          lines.map((l) => ({
            journalId: entry.id,
            accountId: accountByCode.get(l.accountCode)!.id,
            debit: l.debit.toFixed(2),
            credit: l.credit.toFixed(2),
          })),
        );
      }

      const [saved] = await tx
        .insert(closingDistributions)
        .values({
          companyId,
          fiscalYear: input.fiscalYear,
          closingDate,
          netProfitAfterTax: dist.netProfitAfterTax.toFixed(2),
          retainedEarningsPct: dist.retainedEarningsPct.toFixed(2),
          retainedEarningsAmount: dist.retainedEarningsAmount.toFixed(2),
          distributableProfit: dist.distributableProfit.toFixed(2),
          reinvestDividendInId: dist.reinvestDividendInId,
          totalPphWithheld: dist.totalPphWithheld.toFixed(2),
          journalReferenceNo: referenceNo,
          allocationsJson: JSON.stringify(dist.allocations),
        })
        .returning();

      return {
        module: 'V-Equity & Dividend Splitter by VentureAM Group',
        closingJournalStatus: 'POSTED',
        recordId: saved.id,
        journalReferenceNo: referenceNo,
        distribution: dist,
      };
    });
  } catch (error) {
    dbError('executeProfitDistribution failed', error);
  }
}
