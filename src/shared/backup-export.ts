import type {
  BalanceSheetReport,
  ChartOfAccount,
  ClosingHistoryRecord,
  CompanyOwner,
  CompanyProfile,
  FixedAssetRecord,
  InventoryBatch,
  InventoryItem,
  JournalEntry,
  LockedPeriodRecord,
  StockMovementRecord,
  SubLedgerReport,
  TenantBackupPayload,
} from './erp-types';
import { buildSubLedgerReport, generateBalanceSheet } from './erp-engine';
import { computeFixedAssetSnapshot, FIXED_ASSET_CATEGORY_LABELS } from './fixed-assets';

export interface BackupExcelSheet {
  sheetName: string;
  rows: Array<Record<string, string | number | boolean | null>>;
}

export function buildBackupFilename(
  ext: 'json' | 'xlsx' | 'csv',
  date: Date = new Date(),
): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `backup-ventureledger-${yyyy}-${mm}-${dd}.${ext}`;
}

export function buildTenantBackupPayload(params: {
  company: CompanyProfile;
  accounts: ChartOfAccount[];
  owners: CompanyOwner[];
  items: InventoryItem[];
  batches: InventoryBatch[];
  stockMovements: StockMovementRecord[];
  fixedAssets?: FixedAssetRecord[];
  journals: JournalEntry[];
  closings: ClosingHistoryRecord[];
  lockedPeriods: LockedPeriodRecord[];
  exportedBy?: string;
  exportedAt?: Date;
}): TenantBackupPayload {
  const exportedAtDate = params.exportedAt ?? new Date();
  const exportedAtIso = exportedAtDate.toISOString();
  const refDateStr = exportedAtIso.slice(0, 10);

  const sortedJournals = [...params.journals].sort((a, b) => {
    const cmp = b.entryDate.localeCompare(a.entryDate);
    return cmp !== 0 ? cmp : a.referenceNo.localeCompare(b.referenceNo);
  });

  const sales = sortedJournals.filter((j) => j.referenceType === 'SALE' || j.referenceType === 'SALES_RETURN');
  const purchases = sortedJournals.filter((j) => j.referenceType === 'PURCHASE' || j.referenceType === 'PURCHASE_RETURN');
  const expensesAndOtherIncome = sortedJournals.filter(
    (j) => j.referenceType === 'EXPENSE' || j.referenceType === 'OTHER_INCOME',
  );

  const payables: SubLedgerReport = buildSubLedgerReport(params.journals, 'PAYABLE', refDateStr);
  const receivables: SubLedgerReport = buildSubLedgerReport(params.journals, 'RECEIVABLE', refDateStr);

  const latestYear = sortedJournals.reduce((maxYr, j) => {
    const y = Number(j.entryDate.slice(0, 4));
    return Number.isInteger(y) && y > maxYr ? y : maxYr;
  }, exportedAtDate.getFullYear());

  const bs: BalanceSheetReport = generateBalanceSheet(
    params.accounts,
    params.journals,
    params.company.accountingStandard,
    `${Math.min(latestYear, 2000)}-01-01`,
    `${latestYear}-12-31`,
  );

  return {
    schemaVersion: '1.0.0',
    appName: 'VentureLedger ERP',
    exportedAt: exportedAtIso,
    exportedBy: params.exportedBy,
    company: params.company,
    accounts: params.accounts,
    owners: params.owners,
    items: params.items,
    batches: params.batches,
    stockMovements: params.stockMovements,
    fixedAssets: params.fixedAssets ?? [],
    journals: sortedJournals,
    closings: params.closings,
    lockedPeriods: params.lockedPeriods,
    summary: {
      totalAccounts: params.accounts.length,
      totalOwners: params.owners.length,
      totalItems: params.items.length,
      totalBatches: params.batches.length,
      totalStockMovements: params.stockMovements.length,
      totalFixedAssets: (params.fixedAssets ?? []).length,
      totalJournals: sortedJournals.length,
      totalSalesInvoices: sales.length,
      totalPurchases: purchases.length,
      totalExpenses: expensesAndOtherIncome.length,
      totalPayableOpen: payables.totalRemaining,
      totalReceivableOpen: receivables.totalRemaining,
      totalAssetsBalanceSheet: bs.totalAssets,
      totalClosings: params.closings.length,
      totalLockedPeriods: params.lockedPeriods.length,
    },
    derived: {
      sales,
      purchases,
      expensesAndOtherIncome,
      payables,
      receivables,
      assetsSnapshot: bs.assets,
    },
  };
}

function csvCell(value: string | number | boolean | null | undefined): string {
  const s = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildBackupSummaryCsv(payload: TenantBackupPayload): string {
  const headers = [
    'Tanggal',
    'No_Referensi',
    'Jenis_Transaksi',
    'Keterangan',
    'Rekanan',
    'Kode_Akun',
    'Nama_Akun',
    'Debit_Rp',
    'Kredit_Rp',
    'Dicatat_Oleh',
    'Peran',
  ];
  const rows: string[] = [headers.join(',')];
  for (const j of payload.journals) {
    for (const line of j.lines) {
      rows.push(
        [
          csvCell(j.entryDate),
          csvCell(j.referenceNo),
          csvCell(j.referenceType),
          csvCell(j.description),
          csvCell(j.counterpartyName ?? ''),
          csvCell(line.accountCode),
          csvCell(line.accountName),
          csvCell(line.debit),
          csvCell(line.credit),
          csvCell(j.createdByName ?? j.createdByEmail ?? ''),
          csvCell(j.createdByRole ?? ''),
        ].join(','),
      );
    }
  }
  return `\uFEFF${rows.join('\r\n')}`;
}

function sumJournalDebit(j: JournalEntry): number {
  return j.lines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
}

export function buildBackupExcelSheets(payload: TenantBackupPayload): BackupExcelSheet[] {
  const profileRows: Array<Record<string, string | number | boolean | null>> = [
    { Field: 'Aplikasi', Nilai: payload.appName },
    { Field: 'Versi Skema Backup', Nilai: payload.schemaVersion },
    { Field: 'Waktu Ekspor (ISO)', Nilai: payload.exportedAt },
    { Field: 'Diekspor Oleh', Nilai: payload.exportedBy ?? '-' },
    { Field: 'ID Entitas', Nilai: payload.company.id },
    { Field: 'Nama Perusahaan', Nilai: payload.company.name },
    { Field: 'Bentuk Badan Usaha', Nilai: payload.company.entityType },
    { Field: 'Standar Akuntansi', Nilai: payload.company.accountingStandard },
    { Field: 'Rezim Pajak', Nilai: payload.company.taxRegime },
    { Field: 'NPWP', Nilai: payload.company.npwp },
    { Field: 'NITKU', Nilai: payload.company.nitku ?? '' },
    { Field: 'Alamat', Nilai: payload.company.address },
    { Field: 'Telepon', Nilai: payload.company.phone ?? '' },
    { Field: 'Email', Nilai: payload.company.email ?? '' },
    { Field: 'Bank', Nilai: payload.company.bankName ?? '' },
    { Field: 'No. Rekening', Nilai: payload.company.bankAccountNo ?? '' },
    { Field: 'Total Akun COA', Nilai: payload.summary.totalAccounts },
    { Field: 'Total Pemilik Modal', Nilai: payload.summary.totalOwners },
    { Field: 'Total SKU Produk', Nilai: payload.summary.totalItems },
    { Field: 'Total Layer FIFO', Nilai: payload.summary.totalBatches },
    { Field: 'Total Mutasi Stok', Nilai: payload.summary.totalStockMovements },
    { Field: 'Total Aset Tetap', Nilai: payload.summary.totalFixedAssets },
    { Field: 'Total Jurnal', Nilai: payload.summary.totalJournals },
    { Field: 'Sisa Utang Usaha (2101)', Nilai: payload.summary.totalPayableOpen },
    { Field: 'Sisa Piutang Usaha (1201)', Nilai: payload.summary.totalReceivableOpen },
    { Field: 'Total Aset (Neraca)', Nilai: payload.summary.totalAssetsBalanceSheet },
    { Field: 'Total Periode Terkunci', Nilai: payload.summary.totalLockedPeriods },
  ];

  const journalRows = payload.journals.map((j) => ({
    ID: j.id,
    Tanggal: j.entryDate,
    No_Referensi: j.referenceNo,
    Jenis: j.referenceType,
    Keterangan: j.description,
    Rekanan: j.counterpartyName ?? '',
    Jatuh_Tempo: j.dueDate ?? '',
    Total_Nominal_Rp: sumJournalDebit(j),
    Dicatat_Oleh: j.createdByName ?? j.createdByEmail ?? '',
    Peran: j.createdByRole ?? '',
  }));

  const journalLineRows: Array<Record<string, string | number | boolean | null>> = [];
  for (const j of payload.journals) {
    for (const l of j.lines) {
      journalLineRows.push({
        Tanggal: j.entryDate,
        No_Referensi: j.referenceNo,
        Jenis: j.referenceType,
        Kode_Akun: l.accountCode,
        Nama_Akun: l.accountName,
        Debit_Rp: l.debit,
        Kredit_Rp: l.credit,
      });
    }
  }

  const subLedgerRows: Array<Record<string, string | number | boolean | null>> = [
    ...payload.derived.payables.items.map((item) => ({
      Kategori: 'UTANG_USAHA_2101',
      Tanggal: item.entryDate,
      Jatuh_Tempo: item.dueDate,
      No_Referensi: item.referenceNo,
      Rekanan: item.counterpartyName,
      Nilai_Awal_Rp: item.originalAmount,
      Dibayar_Rp: item.paidAmount,
      Sisa_Rp: item.remainingAmount,
      Status: item.status,
    })),
    ...payload.derived.receivables.items.map((item) => ({
      Kategori: 'PIUTANG_USAHA_1201',
      Tanggal: item.entryDate,
      Jatuh_Tempo: item.dueDate,
      No_Referensi: item.referenceNo,
      Rekanan: item.counterpartyName,
      Nilai_Awal_Rp: item.originalAmount,
      Dibayar_Rp: item.paidAmount,
      Sisa_Rp: item.remainingAmount,
      Status: item.status,
    })),
  ];

  const txSummaryRow = (j: JournalEntry) => ({
    Tanggal: j.entryDate,
    No_Referensi: j.referenceNo,
    Jenis: j.referenceType,
    Keterangan: j.description,
    Rekanan: j.counterpartyName ?? '',
    Nominal_Rp: sumJournalDebit(j),
    Jatuh_Tempo: j.dueDate ?? '',
  });

  return [
    { sheetName: 'Ringkasan_Profil', rows: profileRows },
    {
      sheetName: 'Akun_COA',
      rows: payload.accounts.map((a) => ({
        Kode: a.code,
        Nama_Akun: a.name,
        Kategori: a.category,
        Saldo_Normal: a.normalBalance,
        Kode_Fiskal: a.fiscalRuleCode,
      })),
    },
    {
      sheetName: 'Pemilik_Modal',
      rows: payload.owners.map((o) => ({
        Nama_Pemilik: o.ownerName,
        Jenis_Pajak: o.ownerTaxType,
        NPWP_NIK: o.npwpOrNik ?? '',
        Peran: o.role,
        Persentase_Bagi_Hasil: o.profitSharePercentage,
        Modal_Disetor_Rp: o.capitalContribution,
      })),
    },
    {
      sheetName: 'SKU_Produk',
      rows: payload.items.map((i) => ({
        ID: i.id,
        SKU: i.sku,
        Nama_Barang: i.name,
        Satuan: i.unit,
        Harga_Jual_Rp: i.defaultSellingPrice,
        Batas_Minimum: i.reorderPoint,
        Aktif: i.isActive !== false,
      })),
    },
    {
      sheetName: 'Layer_FIFO',
      rows: payload.batches.map((b) => ({
        Kode_Batch: b.batchCode,
        ID_Item: b.itemId,
        Tgl_Masuk: b.receivedDate,
        No_Referensi: b.referenceNo,
        Qty_Masuk: b.qtyReceived,
        Qty_Sisa: b.qtyRemaining,
        HPP_Satuan_Rp: b.unitCost,
        Nilai_Sisa_Rp: Math.round(b.qtyRemaining * b.unitCost),
      })),
    },
    {
      sheetName: 'Mutasi_Stok',
      rows: payload.stockMovements.map((m) => ({
        Tanggal: m.movementDate,
        SKU: m.sku,
        Nama_Barang: m.itemName,
        Arah: m.direction,
        Alasan: m.reason,
        No_Referensi: m.referenceNo,
        Qty: m.qty,
        Satuan: m.unit,
        HPP_Satuan_Rp: m.unitCost,
        Total_Nilai_Rp: m.totalValue,
        Saldo_Akhir: m.balanceAfter,
        Catatan: m.notes,
        Dicatat_Oleh: m.createdByName ?? m.createdByEmail ?? '',
      })),
    },
    { sheetName: 'Jurnal_Umum', rows: journalRows },
    { sheetName: 'Detail_Baris_Jurnal', rows: journalLineRows },
    { sheetName: 'Penjualan', rows: payload.derived.sales.map(txSummaryRow) },
    { sheetName: 'Pembelian', rows: payload.derived.purchases.map(txSummaryRow) },
    {
      sheetName: 'Biaya_Pendapatan',
      rows: payload.derived.expensesAndOtherIncome.map(txSummaryRow),
    },
    { sheetName: 'Utang_Piutang', rows: subLedgerRows },
    {
      sheetName: 'Aset_Tetap',
      rows: (payload.fixedAssets ?? []).map((asset) => {
        const snap = computeFixedAssetSnapshot(asset);
        return {
          ID: asset.id,
          Nama_Aset: asset.assetName,
          Kategori: FIXED_ASSET_CATEGORY_LABELS[asset.category] ?? asset.category,
          Tgl_Perolehan: asset.acquisitionDate,
          Harga_Perolehan_Rp: asset.acquisitionCost,
          Nilai_Residu_Rp: asset.residualValue,
          Umur_Manfaat_Bulan: asset.usefulLifeMonths,
          Penyusutan_Per_Bulan_Rp: snap.monthlyDepreciation,
          Akumulasi_Penyusutan_Rp: asset.accumulatedDepreciation,
          Nilai_Buku_Bersih_Rp: snap.netBookValue,
          Penyusutan_Terakhir: asset.lastDepreciatedPeriod ?? '',
          Sumber_Pembelian: asset.purchaseSource,
        };
      }),
    },
    {
      sheetName: 'Aset_Neraca',
      rows: payload.derived.assetsSnapshot.map((a) => ({
        Kode_Akun: a.reportCode,
        Nama_Pos_Aset: a.lineItem,
        Saldo_Rp: a.amount,
      })),
    },
    {
      sheetName: 'Tutup_Buku_Dividen',
      rows: payload.closings.map((c) => ({
        Tahun_Buku: c.fiscalYear,
        Tgl_Tutup_Buku: c.closingDate,
        No_Referensi: c.journalReferenceNo,
        Laba_Bersih_Rp: c.netProfitAfterTax,
        Laba_Ditahan_Pct: c.retainedEarningsPct,
        Laba_Ditahan_Rp: c.retainedEarningsAmount,
        Dividen_Bruto_Rp: c.distributableProfit,
        PPh_Final_Rp: c.totalPphWithheld,
        Status_Dividen: c.dividendPayoutStatus ?? '',
        Status_Pajak: c.taxPaymentStatus ?? '',
      })),
    },
    {
      sheetName: 'Periode_Terkunci',
      rows: payload.lockedPeriods.map((p) => ({
        ID: p.id,
        Cakupan: p.scope,
        Tahun: p.year,
        Bulan: p.month,
        Periode: p.label,
        Catatan: p.reason ?? '',
        Dikunci_Oleh: p.lockedByName ?? p.lockedByUid,
        Peran: p.lockedByRole ?? '',
        Waktu_Kunci: p.lockedAt ?? '',
      })),
    },
  ];
}
