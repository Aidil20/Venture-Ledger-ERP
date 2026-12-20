import {
  boolean,
  integer,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const fiscalRules = pgTable('fiscal_rules', {
  ruleCode: text('rule_code').primaryKey(),
  adjustmentType: text('adjustment_type').notNull(), // NONE | POSITIVE | NEGATIVE | PROPORTIONAL
  legalCitation: text('legal_citation').notNull(),
  description: text('description').notNull(),
});

export const companies = pgTable('companies', {
  id: uuid('id').defaultRandom().primaryKey(),
  ownerUserId: integer('owner_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  entityType: text('entity_type').notNull(), // PT_UMUM | PT_PERORANGAN | CV | FIRMA
  accountingStandard: text('accounting_standard').notNull().default('SAK_EMKM'), // SAK_EMKM | SAK_EP
  inventoryMethod: text('inventory_method').notNull().default('FIFO'),
  taxRegime: text('tax_regime').notNull().default('UMKM_FINAL_05'), // UMKM_FINAL_05 | PPH_BADAN_UMUM
  npwp: text('npwp').notNull().default(''),
  address: text('address').notNull().default(''),
  fiscalYearStartMonth: integer('fiscal_year_start_month').notNull().default(1),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const chartOfAccounts = pgTable(
  'chart_of_accounts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    category: text('category').notNull(), // ASSET | LIABILITY | EQUITY | REVENUE | COGS | EXPENSE
    normalBalance: text('normal_balance').notNull(), // DEBIT | CREDIT
    fiscalRuleCode: text('fiscal_rule_code')
      .references(() => fiscalRules.ruleCode)
      .notNull(),
  },
  (table) => [uniqueIndex('coa_company_code_idx').on(table.companyId, table.code)],
);

export const companyOwners = pgTable('company_owners', {
  id: uuid('id').defaultRandom().primaryKey(),
  companyId: uuid('company_id')
    .references(() => companies.id, { onDelete: 'cascade' })
    .notNull(),
  ownerName: text('owner_name').notNull(),
  ownerTaxType: text('owner_tax_type').notNull().default('WP_OP'), // WP_OP | WP_BADAN
  role: text('role').notNull().default('Pemegang Saham'),
  profitSharePercentage: numeric('profit_share_percentage', { precision: 7, scale: 2 }).notNull(),
  capitalContribution: numeric('capital_contribution', { precision: 18, scale: 2 }).notNull().default('0'),
});

export const inventoryItems = pgTable(
  'inventory_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyId: uuid('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    sku: text('sku').notNull(),
    name: text('name').notNull(),
    unit: text('unit').notNull().default('Pcs'),
    defaultSellingPrice: numeric('default_selling_price', { precision: 18, scale: 2 }).notNull().default('0'),
    reorderPoint: numeric('reorder_point', { precision: 14, scale: 2 }).notNull().default('10'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('inv_item_company_sku_idx').on(table.companyId, table.sku)],
);

export const inventoryBatches = pgTable('inventory_batches', {
  id: uuid('id').defaultRandom().primaryKey(),
  companyId: uuid('company_id')
    .references(() => companies.id, { onDelete: 'cascade' })
    .notNull(),
  itemId: uuid('item_id')
    .references(() => inventoryItems.id, { onDelete: 'cascade' })
    .notNull(),
  batchCode: text('batch_code').notNull(),
  receivedDate: text('received_date').notNull(), // YYYY-MM-DD
  qtyReceived: numeric('qty_received', { precision: 14, scale: 2 }).notNull(),
  qtyRemaining: numeric('qty_remaining', { precision: 14, scale: 2 }).notNull(),
  unitCost: numeric('unit_cost', { precision: 18, scale: 2 }).notNull(),
  referenceNo: text('reference_no').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const journalEntries = pgTable('journal_entries', {
  id: uuid('id').defaultRandom().primaryKey(),
  companyId: uuid('company_id')
    .references(() => companies.id, { onDelete: 'cascade' })
    .notNull(),
  entryDate: text('entry_date').notNull(), // YYYY-MM-DD
  referenceType: text('reference_type').notNull(), // OPENING | PURCHASE | SALE | EXPENSE | OTHER_INCOME | CLOSING | MANUAL
  referenceNo: text('reference_no').notNull(),
  description: text('description').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const journalLines = pgTable('journal_lines', {
  id: uuid('id').defaultRandom().primaryKey(),
  journalId: uuid('journal_id')
    .references(() => journalEntries.id, { onDelete: 'cascade' })
    .notNull(),
  accountId: uuid('account_id')
    .references(() => chartOfAccounts.id, { onDelete: 'restrict' })
    .notNull(),
  debit: numeric('debit', { precision: 18, scale: 2 }).notNull().default('0'),
  credit: numeric('credit', { precision: 18, scale: 2 }).notNull().default('0'),
});

export const closingDistributions = pgTable('closing_distributions', {
  id: uuid('id').defaultRandom().primaryKey(),
  companyId: uuid('company_id')
    .references(() => companies.id, { onDelete: 'cascade' })
    .notNull(),
  fiscalYear: integer('fiscal_year').notNull(),
  closingDate: text('closing_date').notNull(),
  netProfitAfterTax: numeric('net_profit_after_tax', { precision: 18, scale: 2 }).notNull(),
  retainedEarningsPct: numeric('retained_earnings_pct', { precision: 7, scale: 2 }).notNull(),
  retainedEarningsAmount: numeric('retained_earnings_amount', { precision: 18, scale: 2 }).notNull(),
  distributableProfit: numeric('distributable_profit', { precision: 18, scale: 2 }).notNull(),
  reinvestDividendInId: boolean('reinvest_dividend_in_id').notNull().default(true),
  totalPphWithheld: numeric('total_pph_withheld', { precision: 18, scale: 2 }).notNull().default('0'),
  journalReferenceNo: text('journal_reference_no').notNull(),
  allocationsJson: text('allocations_json').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const stockMovements = pgTable('stock_movements', {
  id: uuid('id').defaultRandom().primaryKey(),
  companyId: uuid('company_id')
    .references(() => companies.id, { onDelete: 'cascade' })
    .notNull(),
  itemId: uuid('item_id')
    .references(() => inventoryItems.id, { onDelete: 'cascade' })
    .notNull(),
  movementDate: text('movement_date').notNull(), // YYYY-MM-DD
  direction: text('direction').notNull(), // IN | OUT
  reason: text('reason').notNull(), // PURCHASE | SALE | INTERNAL_USAGE | DAMAGED | RETURN_IN | RETURN_OUT | PRODUCTION_IN | ADJUSTMENT_IN | ADJUSTMENT_OUT
  referenceNo: text('reference_no').notNull(),
  qty: numeric('qty', { precision: 14, scale: 2 }).notNull(),
  unitCost: numeric('unit_cost', { precision: 18, scale: 2 }).notNull().default('0'),
  totalValue: numeric('total_value', { precision: 18, scale: 2 }).notNull().default('0'),
  balanceAfter: numeric('balance_after', { precision: 14, scale: 2 }).notNull().default('0'),
  notes: text('notes').notNull().default(''),
  journalEntryId: uuid('journal_entry_id').references(() => journalEntries.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

