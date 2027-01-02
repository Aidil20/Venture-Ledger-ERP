import type {
  ChartOfAccount,
  FixedAssetCategory,
  FixedAssetDepreciationMethod,
  FixedAssetPurchaseSource,
  FixedAssetRecord,
  FixedAssetSnapshot,
  JournalEntry,
  JournalLine,
} from './erp-types';

export const FIXED_ASSET_CATEGORY_LABELS: Record<FixedAssetCategory, string> = {
  PERALATAN: 'Peralatan',
  KENDARAAN: 'Kendaraan',
  MESIN: 'Mesin',
  BANGUNAN: 'Bangunan',
};

export const DEPRECIATION_METHOD_LABELS: Record<FixedAssetDepreciationMethod, string> = {
  STRAIGHT_LINE: 'Garis Lurus (Straight-Line)',
};

export const FIXED_ASSET_SOURCE_LABELS: Record<
  FixedAssetPurchaseSource,
  { label: string; accountCode: string; accountName: string }
> = {
  BANK: {
    label: 'Kas / Bank Operasional (1102)',
    accountCode: '1102',
    accountName: 'Bank Operasional',
  },
  CASH: {
    label: 'Kas Tunai Operasional (1101)',
    accountCode: '1101',
    accountName: 'Kas Operasional',
  },
  PAYABLE: {
    label: 'Utang Usaha / Kredit (2101)',
    accountCode: '2101',
    accountName: 'Utang Usaha',
  },
  OPENING: {
    label: 'Saldo Awal / Modal (Tanpa Jurnal Kas/Utang)',
    accountCode: '3101',
    accountName: 'Saldo Awal / Modal',
  },
};

export interface FixedAssetCreateInput {
  assetName: string;
  category: FixedAssetCategory;
  acquisitionDate: string; // YYYY-MM-DD
  acquisitionCost: number;
  residualValue?: number;
  usefulLifeMonths: number;
  depreciationMethod?: FixedAssetDepreciationMethod;
  purchaseSource: FixedAssetPurchaseSource;
  counterpartyName?: string;
  dueDate?: string;
  notes?: string;
  postOpeningJournal?: boolean;
}

export interface DepreciationAssetItemPlan {
  assetId: string;
  assetName: string;
  category: FixedAssetCategory;
  depreciationAmount: number;
  previousAccumulated: number;
  newAccumulated: number;
  netBookValueAfter: number;
  nextDepreciatedPeriods: string[];
}

export interface MonthlyDepreciationPlan {
  periodKey: string; // YYYY-MM
  postingDate: string; // YYYY-MM-DD (last day of month)
  referenceNo: string; // DEP-YYYYMM
  alreadyPosted: boolean;
  duplicateReason?: string;
  eligibleItems: DepreciationAssetItemPlan[];
  skippedAssetsCount: number;
  totalDepreciation: number;
  journalLines: Omit<JournalLine, 'id'>[];
}

export function roundRupiah(n: number): number {
  return Math.round(Number(n) || 0);
}

export function validateFixedAssetInput(input: FixedAssetCreateInput): string | null {
  const name = input.assetName.trim();
  if (!name) return 'Nama aset tetap wajib diisi.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.acquisitionDate)) {
    return 'Tanggal perolehan wajib berformat YYYY-MM-DD.';
  }
  const cost = roundRupiah(input.acquisitionCost);
  if (!Number.isFinite(cost) || cost <= 0) {
    return 'Harga perolehan aset harus lebih besar dari Rp 0.';
  }
  const residual = roundRupiah(input.residualValue ?? 0);
  if (!Number.isFinite(residual) || residual < 0) {
    return 'Nilai residu tidak boleh negatif.';
  }
  if (residual > cost) {
    return 'Nilai residu tidak boleh lebih besar daripada harga perolehan.';
  }
  const life = Math.round(Number(input.usefulLifeMonths));
  if (!Number.isFinite(life) || life < 1 || life > 600) {
    return 'Umur manfaat harus antara 1 hingga 600 bulan (50 tahun).';
  }
  return null;
}

/**
 * Computes monthly straight-line depreciation in Rupiah:
 * (Harga Perolehan - Nilai Residu) / Umur Manfaat (bulan)
 */
export function computeStraightLineMonthlyDepreciation(
  acquisitionCost: number,
  residualValue: number,
  usefulLifeMonths: number,
): number {
  const cost = Math.max(0, roundRupiah(acquisitionCost));
  const residual = Math.max(0, Math.min(cost, roundRupiah(residualValue)));
  const months = Math.max(1, Math.round(Number(usefulLifeMonths) || 1));
  const depreciableAmount = Math.max(0, cost - residual);
  if (depreciableAmount <= 0) return 0;
  return Math.round(depreciableAmount / months);
}

export function computeFixedAssetSnapshot(asset: FixedAssetRecord): FixedAssetSnapshot {
  const cost = Math.max(0, roundRupiah(asset.acquisitionCost));
  const residual = Math.max(0, Math.min(cost, roundRupiah(asset.residualValue)));
  const depreciableAmount = Math.max(0, cost - residual);
  const accumulated = Math.max(0, Math.min(depreciableAmount, roundRupiah(asset.accumulatedDepreciation)));
  const monthlyDepreciation = computeStraightLineMonthlyDepreciation(
    cost,
    residual,
    asset.usefulLifeMonths,
  );
  const remainingDepreciable = Math.max(0, depreciableAmount - accumulated);
  const netBookValue = Math.max(residual, cost - accumulated);
  const totalMonths = Math.max(1, Math.round(Number(asset.usefulLifeMonths) || 1));
  const depreciatedMonthsCount = Array.isArray(asset.depreciatedPeriods)
    ? asset.depreciatedPeriods.length
    : 0;
  const remainingMonths = Math.max(0, totalMonths - depreciatedMonthsCount);
  const isFullyDepreciated = remainingDepreciable <= 0;
  const progressPct =
    depreciableAmount > 0
      ? Math.min(100, Math.round((accumulated / depreciableAmount) * 100))
      : 100;

  return {
    asset,
    depreciableAmount,
    monthlyDepreciation,
    netBookValue,
    remainingDepreciable,
    depreciatedMonthsCount,
    remainingMonths,
    progressPct,
    isFullyDepreciated,
  };
}

function resolveAccountDisplay(
  accounts: readonly ChartOfAccount[],
  code: string,
  fallbackName: string,
): string {
  const found = accounts.find((a) => a.code === code);
  if (!found) return fallbackName;
  // Normalize old placeholder template names for 1501/1502/6105
  if (code === '1501' && found.name === 'PPN Masukan') return 'Aset Tetap';
  if (code === '1502' && found.name === 'Kredit Pajak (PPh 22/23/24/25)') {
    return 'Akumulasi Penyusutan Aset Tetap';
  }
  if (code === '6105' && found.name === 'Beban Sanksi & Denda Pajak') {
    return 'Beban Penyusutan Aset Tetap';
  }
  return found.name;
}

export function buildFixedAssetAcquisitionJournalLines(params: {
  assetName: string;
  acquisitionCost: number;
  purchaseSource: FixedAssetPurchaseSource;
  postOpeningJournal?: boolean;
  accounts?: readonly ChartOfAccount[];
}): Omit<JournalLine, 'id'>[] {
  const cost = roundRupiah(params.acquisitionCost);
  if (cost <= 0) return [];
  if (params.purchaseSource === 'OPENING' && !params.postOpeningJournal) {
    return [];
  }

  const accounts = params.accounts ?? [];
  const assetAccName = resolveAccountDisplay(accounts, '1501', 'Aset Tetap');
  const sourceMeta = FIXED_ASSET_SOURCE_LABELS[params.purchaseSource];
  const creditAccName = resolveAccountDisplay(
    accounts,
    sourceMeta.accountCode,
    sourceMeta.accountName,
  );

  return [
    {
      accountCode: '1501',
      accountName: assetAccName,
      debit: cost,
      credit: 0,
    },
    {
      accountCode: sourceMeta.accountCode,
      accountName: creditAccName,
      debit: 0,
      credit: cost,
    },
  ];
}

export function formatPeriodKeyFromDate(dateStr: string): string {
  if (/^\d{4}-\d{2}/.test(dateStr)) return dateStr.slice(0, 7);
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function formatMonthPeriodLabelId(periodKey: string): string {
  if (!/^\d{4}-\d{2}$/.test(periodKey)) return periodKey;
  const [yStr, mStr] = periodKey.split('-');
  const monthNames = [
    'Januari',
    'Februari',
    'Maret',
    'April',
    'Mei',
    'Juni',
    'Juli',
    'Agustus',
    'September',
    'Oktober',
    'November',
    'Desember',
  ];
  const idx = Math.max(0, Math.min(11, Number(mStr) - 1));
  return `${monthNames[idx]} ${yStr}`;
}

export function getDepreciationPostingDate(periodKey: string): string {
  if (!/^\d{4}-\d{2}$/.test(periodKey)) {
    return new Date().toISOString().slice(0, 10);
  }
  const [y, m] = periodKey.split('-').map(Number);
  // Day 0 of month m (where month is 1-based, i.e., next 0-based month) gives last day of m
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
}

export function buildDepreciationReferenceNo(periodKey: string): string {
  return `DEP-${periodKey.replace('-', '')}`;
}

export function computeMonthlyDepreciationPlan(params: {
  assets: readonly FixedAssetRecord[];
  journals: readonly JournalEntry[];
  periodKey: string; // YYYY-MM
  accounts?: readonly ChartOfAccount[];
}): MonthlyDepreciationPlan {
  const { assets, journals, periodKey, accounts = [] } = params;
  if (!/^\d{4}-\d{2}$/.test(periodKey)) {
    throw new Error('Periode penyusutan harus berformat YYYY-MM.');
  }

  const postingDate = getDepreciationPostingDate(periodKey);
  const referenceNo = buildDepreciationReferenceNo(periodKey);

  // Strict idempotency check #1: journal already posted for this YYYY-MM period
  const existingPeriodJournal = journals.find(
    (j) =>
      j.referenceType === 'DEPRECIATION' &&
      (j.referenceNo === referenceNo || j.entryDate.slice(0, 7) === periodKey),
  );
  if (existingPeriodJournal) {
    return {
      periodKey,
      postingDate,
      referenceNo,
      alreadyPosted: true,
      duplicateReason: `Penyusutan periode ${formatMonthPeriodLabelId(periodKey)} sudah dijurnal (${existingPeriodJournal.referenceNo}).`,
      eligibleItems: [],
      skippedAssetsCount: assets.length,
      totalDepreciation: 0,
      journalLines: [],
    };
  }

  const eligibleItems: DepreciationAssetItemPlan[] = [];
  let skippedAssetsCount = 0;

  for (const asset of assets) {
    const periods = Array.isArray(asset.depreciatedPeriods) ? asset.depreciatedPeriods : [];
    // Strict idempotency check #2: asset already recorded for periodKey
    if (periods.includes(periodKey)) {
      skippedAssetsCount += 1;
      continue;
    }

    // Only depreciate assets acquired on or before target periodKey
    const acqPeriod = asset.acquisitionDate.slice(0, 7);
    if (acqPeriod > periodKey) {
      skippedAssetsCount += 1;
      continue;
    }

    const snap = computeFixedAssetSnapshot(asset);
    if (snap.isFullyDepreciated || snap.remainingDepreciable <= 0) {
      skippedAssetsCount += 1;
      continue;
    }

    const totalMonths = Math.max(1, Math.round(Number(asset.usefulLifeMonths) || 1));
    const isFinalScheduledMonth = periods.length + 1 >= totalMonths;
    const rawMonthly = snap.monthlyDepreciation;
    const amount = isFinalScheduledMonth
      ? snap.remainingDepreciable
      : Math.min(rawMonthly > 0 ? rawMonthly : snap.remainingDepreciable, snap.remainingDepreciable);

    if (amount <= 0) {
      skippedAssetsCount += 1;
      continue;
    }

    const prevAcc = Math.max(0, roundRupiah(asset.accumulatedDepreciation));
    const newAcc = Math.min(snap.depreciableAmount, prevAcc + amount);
    const actualAmount = newAcc - prevAcc;
    if (actualAmount <= 0) {
      skippedAssetsCount += 1;
      continue;
    }

    const nbvAfter = Math.max(roundRupiah(asset.residualValue), roundRupiah(asset.acquisitionCost) - newAcc);
    const nextPeriods = [...periods, periodKey].sort();

    eligibleItems.push({
      assetId: asset.id,
      assetName: asset.assetName,
      category: asset.category,
      depreciationAmount: actualAmount,
      previousAccumulated: prevAcc,
      newAccumulated: newAcc,
      netBookValueAfter: nbvAfter,
      nextDepreciatedPeriods: nextPeriods,
    });
  }

  const totalDepreciation = eligibleItems.reduce((sum, item) => sum + item.depreciationAmount, 0);
  const expenseAccName = resolveAccountDisplay(accounts, '6105', 'Beban Penyusutan Aset Tetap');
  const accumAccName = resolveAccountDisplay(accounts, '1502', 'Akumulasi Penyusutan Aset Tetap');

  const journalLines: Omit<JournalLine, 'id'>[] =
    totalDepreciation > 0
      ? [
          {
            accountCode: '6105',
            accountName: expenseAccName,
            debit: totalDepreciation,
            credit: 0,
          },
          {
            accountCode: '1502',
            accountName: accumAccName,
            debit: 0,
            credit: totalDepreciation,
          },
        ]
      : [];

  return {
    periodKey,
    postingDate,
    referenceNo,
    alreadyPosted: false,
    eligibleItems,
    skippedAssetsCount,
    totalDepreciation,
    journalLines,
  };
}
