import {
  buildAccountActivityMap,
  formatIDR,
  round2,
  roundRupiah,
  summarizeCapitalContributionsByOwner,
} from './erp-engine';
import type {
  AccountingStandard,
  BalanceSheetReport,
  CashFlowStatementReport,
  ChartOfAccount,
  CompanyOwner,
  CompanyProfile,
  EntityType,
  FixedAssetRecord,
  IncomeStatementReport,
  InventoryBatch,
  InventoryItem,
  JournalEntry,
  ResolvedReportPeriod,
  SubLedgerReport,
} from './erp-types';
import { computeFixedAssetSnapshot, FIXED_ASSET_CATEGORY_LABELS } from './fixed-assets';

export const CALK_DEFAULT_ADDITIONAL_NOTES =
  'Tidak terdapat peristiwa penting atau komitmen kontinjensi material lainnya yang dilaporkan pada periode ini.';

export const CALK_DISCLAIMER_TEXT =
  'Draf CALK ini disusun otomatis oleh sistem VentureLedger ERP berdasarkan data transaksi yang diinput pengguna. Mohon tinjau kembali bersama pemilik usaha atau akuntan/konsultan pajak sebelum digunakan untuk keperluan resmi.';

export const CALK_EMPTY_RECEIVABLE_TEXT =
  'Tidak terdapat saldo piutang usaha pada akhir periode.';

export const CALK_EMPTY_PAYABLE_TEXT =
  'Tidak terdapat saldo utang usaha pada akhir periode.';

export const CALK_EMPTY_INVENTORY_TEXT =
  'Tidak terdapat saldo persediaan barang dagang pada akhir periode.';

export const CALK_EMPTY_CASH_TEXT =
  'Tidak terdapat saldo kas atau bank pada akhir periode.';

export const CALK_EMPTY_FIXED_ASSET_TEXT =
  'Tidak terdapat saldo aset tetap pada akhir periode.';

export interface CalkCustomFields {
  businessSector: string;
  calkAdditionalNotes: string;
  calkSignCity: string;
  calkSignName: string;
  calkSignRole: string;
}

export interface CalkEntityRow {
  label: string;
  value: string;
}

export interface CalkPolicyItem {
  title: string;
  description: string;
}

export interface CalkCashBankRow {
  code: string;
  name: string;
  openingBalance: number;
  netChange: number;
  endingBalance: number;
}

export interface CalkOwnerCapitalRow {
  ownerName: string;
  role: string;
  capitalContribution: number;
  ownershipPercentage: number;
  isUnmapped?: boolean;
}

export interface CalkPnlRow {
  reportCode: string;
  lineItem: string;
  category: 'REVENUE' | 'COGS' | 'EXPENSE';
  amount: number;
}

export interface CalkFixedAssetRow {
  assetName: string;
  categoryLabel: string;
  acquisitionDate: string;
  acquisitionCost: number;
  accumulatedDepreciation: number;
  netBookValue: number;
  monthlyDepreciation: number;
  lastDepreciatedPeriod: string;
}

export interface CalkDocumentData {
  companyName: string;
  title: string;
  periodLabel: string;
  periodRange: string;
  asOfDate: string;
  fiscalYear: number;
  standard: AccountingStandard;
  standardLabel: string;
  currencyNote: string;

  // 1. Informasi Umum Entitas
  entityRows: CalkEntityRow[];

  // 2. Dasar Penyusunan & Kebijakan Akuntansi Signifikan
  policies: CalkPolicyItem[];

  // 3. Rincian Kas dan Bank (1101 / 1102)
  cashAndBankRows: CalkCashBankRow[];
  totalCashAndBank: number;
  cashAndBankEmptyNote: string | null;

  // 4. Rincian Piutang Usaha (1201)
  receivablesBalance: number;
  receivablesUnpaidCount: number;
  receivablesEmptyNote: string | null;

  // 5. Rincian Persediaan Barang Dagang (1301)
  inventoryGlBalance: number;
  inventoryCurrentFifoValue: number;
  inventoryRegisteredSkuCount: number;
  inventoryTotalUnits: number;
  inventoryActiveBatchCount: number;
  inventoryIsCurrentSnapshotDifferent: boolean;
  inventoryEmptyNote: string | null;

  // 6. Rincian Aset Tetap & Akumulasi Penyusutan (1501 / 1502)
  fixedAssetGrossBalance: number;
  fixedAssetAccumDepBalance: number;
  fixedAssetNetBookValue: number;
  fixedAssetDepreciationExpensePeriod: number;
  fixedAssetRows: CalkFixedAssetRow[];
  fixedAssetEmptyNote: string | null;

  // 7. Rincian Utang Usaha (2101)
  payablesBalance: number;
  payablesUnpaidCount: number;
  payablesEmptyNote: string | null;

  // 8. Modal & Struktur Kepemilikan (3101)
  capitalGlBalance: number;
  ownerRows: CalkOwnerCapitalRow[];
  totalOwnerCapital: number;
  capitalTotalPct: number;

  // 9. Rincian Pendapatan, HPP, dan Beban Operasional (4101, 5101, 6101 / EMKM 4000, 5000, 6100)
  pnlSectionHeading: string;
  revenueRows: CalkPnlRow[];
  cogsRows: CalkPnlRow[];
  expenseRows: CalkPnlRow[];
  totalRevenue: number;
  totalCogs: number;
  grossProfit: number;
  totalOperatingExpense: number;
  netProfitBeforeTax: number;

  // 10. Catatan Tambahan & Peristiwa Setelah Periode Pelaporan
  additionalNotes: string;
  isDefaultAdditionalNotes: boolean;

  // Penandatanganan & Disclaimer
  signCity: string;
  signDateLabel: string;
  signDateLine: string;
  signName: string;
  signRole: string;
  disclaimer: string;
}

const ENTITY_TYPE_LABELS_ID: Record<EntityType, string> = {
  PT_UMUM: 'Perseroan Terbatas (PT)',
  PT_PERORANGAN: 'PT Perorangan',
  CV: 'Persekutuan Komanditer (CV)',
  FIRMA: 'Firma',
};

export function formatEntityTypeLabel(entityType?: EntityType): string {
  if (!entityType) return '';
  return ENTITY_TYPE_LABELS_ID[entityType] ?? String(entityType).replace(/_/g, ' ');
}

export function extractCalkCustomFields(company: CompanyProfile | null | undefined): CalkCustomFields {
  return {
    businessSector: company?.businessSector?.trim() ?? '',
    calkAdditionalNotes: company?.calkAdditionalNotes?.trim() ?? '',
    calkSignCity: company?.calkSignCity?.trim() ?? '',
    calkSignName: company?.calkSignName?.trim() ?? '',
    calkSignRole: company?.calkSignRole?.trim() ?? '',
  };
}

function getBalanceSheetAmount(
  report: BalanceSheetReport,
  section: 'assets' | 'liabilities' | 'equity',
  accountCode: string,
): number {
  const row = report[section].find((r) => r.reportCode === accountCode);
  return roundRupiah(row?.amount ?? 0);
}

function formatDefaultIndonesianDate(date?: Date): string {
  return (date ?? new Date()).toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
}

export interface BuildCalkInput {
  company: CompanyProfile;
  standard: AccountingStandard;
  period: Pick<ResolvedReportPeriod, 'label' | 'startDate' | 'endDate' | 'fiscalYear'>;
  accounts?: ChartOfAccount[];
  incomeStatement: IncomeStatementReport;
  balanceSheet: BalanceSheetReport;
  cashFlowStatement: CashFlowStatementReport;
  items: InventoryItem[];
  batches: InventoryBatch[];
  fixedAssets?: FixedAssetRecord[];
  owners: CompanyOwner[];
  journals: JournalEntry[];
  payablesReport: SubLedgerReport;
  receivablesReport: SubLedgerReport;
  customOverrides?: Partial<CalkCustomFields>;
  printDateLabel?: string;
}

export function buildCalkDocumentData(input: BuildCalkInput): CalkDocumentData {
  const {
    company,
    standard,
    period,
    accounts,
    incomeStatement,
    balanceSheet,
    cashFlowStatement,
    items,
    batches,
    fixedAssets = [],
    owners,
    journals,
    payablesReport,
    receivablesReport,
    customOverrides,
    printDateLabel,
  } = input;

  // Under SAK_EMKM, balanceSheet aggregates accounts into 1100/2100/3100, so
  // read individual sub-ledger control accounts directly from GL activity up to period.endDate.
  const glActivity =
    accounts && accounts.length > 0
      ? buildAccountActivityMap(accounts, journals, undefined, period.endDate)
      : null;

  const getControlAccountBalance = (
    section: 'assets' | 'liabilities' | 'equity',
    accountCode: string,
  ): number => {
    if (glActivity) {
      return roundRupiah(glActivity.get(accountCode) ?? 0);
    }
    return getBalanceSheetAmount(balanceSheet, section, accountCode);
  };

  const baseCustom = extractCalkCustomFields(company);
  const businessSector = (customOverrides?.businessSector ?? baseCustom.businessSector).trim();
  const rawAdditionalNotes = (
    customOverrides?.calkAdditionalNotes ?? baseCustom.calkAdditionalNotes
  ).trim();
  const signCity = (customOverrides?.calkSignCity ?? baseCustom.calkSignCity).trim();
  const overrideSignName = (customOverrides?.calkSignName ?? baseCustom.calkSignName).trim();
  const overrideSignRole = (customOverrides?.calkSignRole ?? baseCustom.calkSignRole).trim();

  // 1. Informasi Umum Entitas (hide blank optional rows)
  const entityRows: CalkEntityRow[] = [
    { label: 'Nama Entitas', value: company.name.trim() },
  ];
  const entityTypeLabel = formatEntityTypeLabel(company.entityType);
  if (entityTypeLabel) {
    entityRows.push({ label: 'Bentuk Usaha', value: entityTypeLabel });
  }
  if (businessSector) {
    entityRows.push({ label: 'Bidang Usaha', value: businessSector });
  }
  if (company.address?.trim()) {
    entityRows.push({ label: 'Alamat', value: company.address.trim() });
  }
  if (company.email?.trim()) {
    entityRows.push({ label: 'Email', value: company.email.trim() });
  }
  if (company.phone?.trim()) {
    entityRows.push({ label: 'Telepon', value: company.phone.trim() });
  }
  if (company.npwp?.trim()) {
    entityRows.push({ label: 'NPWP', value: company.npwp.trim() });
  }
  if (company.nitku?.trim()) {
    entityRows.push({ label: 'NITKU', value: company.nitku.trim() });
  }

  // 2. Dasar Penyusunan & Kebijakan Akuntansi Signifikan
  const standardLabel = standard === 'SAK_EMKM' ? 'SAK EMKM' : 'SAK EP';
  const policies: CalkPolicyItem[] =
    standard === 'SAK_EMKM'
      ? [
          {
            title: 'Standar Akuntansi yang Digunakan',
            description:
              'Laporan keuangan ini disusun sesuai dengan Standar Akuntansi Keuangan Entitas Mikro, Kecil, dan Menengah (SAK EMKM) yang diterbitkan oleh Dewan Standar Akuntansi Keuangan Ikatan Akuntan Indonesia (DSAK IAI).',
          },
          {
            title: 'Dasar Pengukuran & Basis Pencatatan',
            description:
              'Dasar pengukuran yang digunakan adalah biaya historis (historical cost) dengan basis akrual (accrual basis). Laporan keuangan disajikan dalam mata uang fungsional Rupiah (Rp).',
          },
        ]
      : [
          {
            title: 'Standar Akuntansi yang Digunakan',
            description:
              'Laporan keuangan ini disusun sesuai dengan Standar Akuntansi Keuangan Entitas Privat (SAK EP) yang diterbitkan oleh Dewan Standar Akuntansi Keuangan Ikatan Akuntan Indonesia (DSAK IAI).',
          },
          {
            title: 'Basis Penyusunan & Mata Uang Fungsional',
            description:
              'Laporan keuangan disusun berdasarkan basis akrual (accrual basis), kecuali untuk laporan arus kas yang disusun menggunakan metode langsung. Mata uang fungsional dan pelaporan adalah Rupiah (Rp).',
          },
        ];

  policies.push(
    {
      title: 'Kebijakan Persediaan',
      description:
        'Persediaan barang dagang dicatat sebesar biaya perolehan dan dihitung menggunakan metode arus biaya Masuk Pertama Keluar Pertama / FIFO (First-In, First-Out) sesuai pencatatan lapisan persediaan di VentureLedger ERP.',
    },
    {
      title: 'Pengakuan Pendapatan dan Beban',
      description:
        'Pendapatan diakui pada saat transaksi penjualan terjadi dan beban (termasuk Harga Pokok Penjualan / HPP) diakui pada periode terjadinya transaksi melalui pencatatan jurnal double-entry otomatis.',
    },
    {
      title: 'Aset Tetap dan Penyusutan',
      description:
        'Aset tetap dicatat sebesar harga perolehan (Akun 1501) dan disusutkan menggunakan metode Garis Lurus (Straight-Line) selama taksiran umur manfaatnya dengan kredit pada Akumulasi Penyusutan (Akun 1502) serta beban pada Akun 6105.',
    },
  );

  // 3. Rincian Kas dan Bank (1101 / 1102)
  const rawCashRows = cashFlowStatement.cashEquivalentsBreakdown.filter(
    (acc) => acc.code === '1101' || acc.code === '1102' || acc.endingBalance !== 0 || acc.netChange !== 0,
  );
  const cashAndBankRows: CalkCashBankRow[] = rawCashRows
    .filter(
      (acc) =>
        acc.openingBalance !== 0 || acc.netChange !== 0 || acc.endingBalance !== 0,
    )
    .map((acc) => ({
      code: acc.code,
      name: acc.name,
      openingBalance: roundRupiah(acc.openingBalance),
      netChange: roundRupiah(acc.netChange),
      endingBalance: roundRupiah(acc.endingBalance),
    }));
  const totalCashAndBank = roundRupiah(
    cashFlowStatement.cashEquivalentsBreakdown.reduce((s, acc) => s + acc.endingBalance, 0),
  );
  const cashAndBankEmptyNote =
    cashAndBankRows.length === 0 && totalCashAndBank === 0 ? CALK_EMPTY_CASH_TEXT : null;

  // 4. Rincian Piutang Usaha (1201)
  const receivablesBalance = getControlAccountBalance('assets', '1201');
  const receivablesUnpaidCount = receivablesReport.items.filter(
    (item) => item.entryDate <= period.endDate && item.remainingAmount > 0,
  ).length;
  const receivablesEmptyNote =
    receivablesBalance === 0 ? CALK_EMPTY_RECEIVABLE_TEXT : null;

  // 5. Rincian Persediaan Barang Dagang (1301)
  const inventoryGlBalance = getControlAccountBalance('assets', '1301');
  const activeBatches = batches.filter((b) => Number(b.qtyRemaining) > 0);
  const inventoryTotalUnits = round2(
    activeBatches.reduce((sum, b) => sum + Number(b.qtyRemaining || 0), 0),
  );
  const inventoryCurrentFifoValue = roundRupiah(
    activeBatches.reduce(
      (sum, b) => sum + Number(b.qtyRemaining || 0) * Number(b.unitCost || 0),
      0,
    ),
  );
  const inventoryRegisteredSkuCount = items.filter((i) => i.isActive !== false).length;
  const inventoryActiveBatchCount = activeBatches.length;
  const inventoryIsCurrentSnapshotDifferent =
    Math.abs(inventoryGlBalance - inventoryCurrentFifoValue) > 1;
  const inventoryEmptyNote =
    inventoryGlBalance === 0 && inventoryCurrentFifoValue === 0
      ? CALK_EMPTY_INVENTORY_TEXT
      : null;

  // 6. Rincian Aset Tetap & Akumulasi Penyusutan (1501 / 1502)
  const rawFixedAsset1501 = getControlAccountBalance('assets', '1501');
  const rawFixedAsset1601 = glActivity
    ? roundRupiah(glActivity.get('1601') ?? 0)
    : getBalanceSheetAmount(balanceSheet, 'assets', '1601');
  const fixedAssetGrossBalance = roundRupiah(rawFixedAsset1501 + rawFixedAsset1601);
  const fixedAssetAccumDepBalance = roundRupiah(
    Math.abs(getControlAccountBalance('assets', '1502')),
  );
  const fixedAssetNetBookValue = roundRupiah(fixedAssetGrossBalance - fixedAssetAccumDepBalance);
  const fixedAssetDepreciationExpensePeriod = roundRupiah(
    incomeStatement.lines
      .filter((l) => l.reportCode === '6105' || l.reportCode === '6104' || /penyusutan/i.test(l.lineItem))
      .reduce((sum, l) => sum + Math.abs(l.amount), 0),
  );
  const fixedAssetRows: CalkFixedAssetRow[] = fixedAssets
    .filter((asset) => asset.acquisitionDate <= period.endDate)
    .map((asset) => {
      const snap = computeFixedAssetSnapshot(asset);
      return {
        assetName: asset.assetName,
        categoryLabel: FIXED_ASSET_CATEGORY_LABELS[asset.category] ?? asset.category,
        acquisitionDate: asset.acquisitionDate,
        acquisitionCost: roundRupiah(asset.acquisitionCost),
        accumulatedDepreciation: roundRupiah(asset.accumulatedDepreciation),
        netBookValue: snap.netBookValue,
        monthlyDepreciation: snap.monthlyDepreciation,
        lastDepreciatedPeriod: asset.lastDepreciatedPeriod ?? '-',
      };
    });
  const fixedAssetEmptyNote =
    fixedAssetGrossBalance === 0 && fixedAssetRows.length === 0
      ? CALK_EMPTY_FIXED_ASSET_TEXT
      : null;

  // 7. Rincian Utang Usaha (2101)
  const payablesBalance = getControlAccountBalance('liabilities', '2101');
  const payablesUnpaidCount = payablesReport.items.filter(
    (item) => item.entryDate <= period.endDate && item.remainingAmount > 0,
  ).length;
  const payablesEmptyNote =
    payablesBalance === 0 ? CALK_EMPTY_PAYABLE_TEXT : null;

  // 7. Modal & Struktur Kepemilikan (3101)
  const capitalGlBalance = getControlAccountBalance('equity', '3101');
  const journalsUpToEnd = journals.filter((j) => j.entryDate <= period.endDate);
  const capitalSummary = summarizeCapitalContributionsByOwner(journalsUpToEnd, owners);
  const totalOwnerCapitalFromJournals = capitalSummary.totalAll;

  const ownerRows: CalkOwnerCapitalRow[] = owners.map((owner) => {
    const contribFromJournal = roundRupiah(capitalSummary.byOwnerId[owner.id] ?? 0);
    const effectiveContrib =
      totalOwnerCapitalFromJournals > 0
        ? contribFromJournal
        : roundRupiah(owner.capitalContribution ?? 0);
    return {
      ownerName: owner.ownerName,
      role: owner.role,
      capitalContribution: effectiveContrib,
      ownershipPercentage: round2(owner.profitSharePercentage ?? 0),
    };
  });

  if (capitalSummary.totalUnmapped > 0) {
    const unmappedVal = roundRupiah(capitalSummary.totalUnmapped);
    ownerRows.push({
      ownerName: 'Umum / Belum Dipetakan',
      role: 'Transaksi Modal Tanpa Pemetaan Pemilik',
      capitalContribution: unmappedVal,
      ownershipPercentage:
        totalOwnerCapitalFromJournals > 0
          ? round2((unmappedVal / totalOwnerCapitalFromJournals) * 100)
          : 0,
      isUnmapped: true,
    });
  }

  const totalOwnerCapital = roundRupiah(
    ownerRows.reduce((sum, row) => sum + row.capitalContribution, 0),
  );
  const capitalTotalPct = round2(
    ownerRows.reduce((sum, row) => sum + row.ownershipPercentage, 0),
  );

  // 8. Rincian Pendapatan, HPP, dan Beban Operasional (4101, 5101, 6101)
  const revenueRows: CalkPnlRow[] = [];
  const cogsRows: CalkPnlRow[] = [];
  const expenseRows: CalkPnlRow[] = [];

  for (const line of incomeStatement.lines) {
    if (line.category !== 'REVENUE' && line.category !== 'COGS' && line.category !== 'EXPENSE') {
      continue;
    }
    const row: CalkPnlRow = {
      reportCode: line.reportCode,
      lineItem: line.lineItem,
      category: line.category,
      amount: roundRupiah(Math.abs(line.amount)),
    };
    if (line.category === 'REVENUE') {
      revenueRows.push(row);
    } else if (line.category === 'COGS') {
      cogsRows.push(row);
    } else {
      expenseRows.push(row);
    }
  }

  const totalRevenue = roundRupiah(incomeStatement.totalRevenue);
  const totalCogs = roundRupiah(incomeStatement.totalCogs);
  const grossProfit = roundRupiah(incomeStatement.grossProfit);
  const totalOperatingExpense = roundRupiah(incomeStatement.totalOperatingExpense);
  const netProfitBeforeTax = roundRupiah(incomeStatement.netProfitBeforeTax);

  // 9. Catatan Tambahan
  const isDefaultAdditionalNotes = rawAdditionalNotes.length === 0;
  const additionalNotes = isDefaultAdditionalNotes
    ? CALK_DEFAULT_ADDITIONAL_NOTES
    : rawAdditionalNotes;

  // Penandatanganan
  const primaryOwner = owners[0];
  const signDateLabel = printDateLabel?.trim() || formatDefaultIndonesianDate();
  const signDateLine = signCity ? `${signCity}, ${signDateLabel}` : signDateLabel;
  const signName = overrideSignName || primaryOwner?.ownerName?.trim() || company.name.trim();
  const signRole = overrideSignRole || primaryOwner?.role?.trim() || 'Direktur / Pemilik Usaha';

  return {
    companyName: company.name.trim(),
    title: 'CATATAN ATAS LAPORAN KEUANGAN',
    periodLabel: period.label,
    periodRange: `${period.startDate} s.d. ${period.endDate}`,
    asOfDate: balanceSheet.asOfDate,
    fiscalYear: period.fiscalYear,
    standard,
    standardLabel,
    currencyNote: 'Disajikan dalam Rupiah (Rp), kecuali dinyatakan lain',
    entityRows,
    policies,
    cashAndBankRows,
    totalCashAndBank,
    cashAndBankEmptyNote,
    receivablesBalance,
    receivablesUnpaidCount,
    receivablesEmptyNote,
    inventoryGlBalance,
    inventoryCurrentFifoValue,
    inventoryRegisteredSkuCount,
    inventoryTotalUnits,
    inventoryActiveBatchCount,
    inventoryIsCurrentSnapshotDifferent,
    inventoryEmptyNote,
    fixedAssetGrossBalance,
    fixedAssetAccumDepBalance,
    fixedAssetNetBookValue,
    fixedAssetDepreciationExpensePeriod,
    fixedAssetRows,
    fixedAssetEmptyNote,
    payablesBalance,
    payablesUnpaidCount,
    payablesEmptyNote,
    capitalGlBalance,
    ownerRows,
    totalOwnerCapital,
    capitalTotalPct,
    pnlSectionHeading:
      standard === 'SAK_EMKM'
        ? '9. Rincian Pendapatan, HPP, dan Beban Operasional (Pos 4000, 5000, 6100)'
        : '9. Rincian Pendapatan, HPP, dan Beban Operasional (Akun 4101, 5101, 6101)',
    revenueRows,
    cogsRows,
    expenseRows,
    totalRevenue,
    totalCogs,
    grossProfit,
    totalOperatingExpense,
    netProfitBeforeTax,
    additionalNotes,
    isDefaultAdditionalNotes,
    signCity,
    signDateLabel,
    signDateLine,
    signName,
    signRole,
    disclaimer: CALK_DISCLAIMER_TEXT,
  };
}

export function formatCalkPercentage(pct: number): string {
  const safe = Number.isFinite(pct) ? pct : 0;
  return `${safe.toLocaleString('id-ID', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}%`;
}

export function formatCalkUnits(units: number): string {
  const safe = Number.isFinite(units) ? units : 0;
  return safe.toLocaleString('id-ID', {
    maximumFractionDigits: 2,
  });
}

export { formatIDR };
