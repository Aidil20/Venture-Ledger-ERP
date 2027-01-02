import type { CompanyProfile, InventoryItem, JournalEntry } from './erp-types';
import { type UserRole } from './rbac';

export interface QuickStartStep {
  id: 'profile' | 'inventory_or_capital' | 'first_transaction';
  stepNumber: 1 | 2 | 3;
  title: string;
  description: string;
  completed: boolean;
  actionLabel: string;
  targetNav: 'settings' | 'inventory' | 'sales' | 'dashboard_quick_tx';
}

export interface QuickStartProgress {
  visible: boolean;
  completedCount: number;
  totalSteps: 3;
  progressPercent: number;
  allCompleted: boolean;
  steps: QuickStartStep[];
}

export const QUICKSTART_STORAGE_PREFIX = 'ventureledger_quickstart_dismissed_v1_';

export function getQuickStartStorageKey(companyId: string): string {
  return `${QUICKSTART_STORAGE_PREFIX}${companyId}`;
}

export function isQuickStartDismissed(companyId: string | undefined | null): boolean {
  if (!companyId || typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(getQuickStartStorageKey(companyId)) === '1';
  } catch {
    return false;
  }
}

export function setQuickStartDismissed(companyId: string | undefined | null, dismissed = true): void {
  if (!companyId || typeof window === 'undefined') return;
  try {
    const key = getQuickStartStorageKey(companyId);
    if (dismissed) {
      window.localStorage.setItem(key, '1');
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // ignore storage errors
  }
}

export function computeQuickStartProgress(params: {
  company: CompanyProfile | null | undefined;
  items: readonly InventoryItem[];
  journals: readonly JournalEntry[];
  userRole: UserRole | null | undefined;
  dismissed?: boolean;
}): QuickStartProgress {
  const { company, items, journals, userRole, dismissed = false } = params;

  const hasCompanyName = Boolean(company?.name?.trim());
  const hasAddressOrPhone = Boolean(company?.address?.trim() || company?.phone?.trim());
  const step1Done = hasCompanyName && hasAddressOrPhone;

  const hasSku = items.length >= 1;
  const hasCapitalJournal = journals.some(
    (j) =>
      j.referenceType === 'OPENING' ||
      j.lines.some((l) => l.accountCode === '3101' && (l.credit > 0 || l.debit > 0)),
  );
  const step2Done = hasSku || hasCapitalJournal;

  const step3Done = journals.some(
    (j) =>
      j.referenceType === 'SALE' ||
      j.referenceType === 'PURCHASE' ||
      j.referenceType === 'EXPENSE' ||
      j.referenceType === 'OTHER_INCOME',
  );

  const steps: QuickStartStep[] = [
    {
      id: 'profile',
      stepNumber: 1,
      title: 'Lengkapi Profil Usaha',
      description: 'Isi nama perusahaan serta alamat usaha atau nomor WhatsApp di Pengaturan.',
      completed: step1Done,
      actionLabel: 'Lengkapi Profil',
      targetNav: 'settings',
    },
    {
      id: 'inventory_or_capital',
      stepNumber: 2,
      title: 'Tambahkan Produk / Modal Awal',
      description: 'Daftarkan minimal 1 SKU barang atau catat setoran modal awal ke akun 3101.',
      completed: step2Done,
      actionLabel: 'Tambah Produk (SKU)',
      targetNav: 'inventory',
    },
    {
      id: 'first_transaction',
      stepNumber: 3,
      title: 'Catat Transaksi Pertama',
      description: 'Simpan transaksi penjualan (POS), pembelian (FIFO), atau biaya operasional pertama.',
      completed: step3Done,
      actionLabel: 'Catat Transaksi',
      targetNav: 'dashboard_quick_tx',
    },
  ];

  const completedCount = steps.filter((s) => s.completed).length;
  const allCompleted = completedCount === 3;
  const isRoleEligible = userRole === 'owner' || userRole === 'akuntan';
  const visible = Boolean(company) && isRoleEligible && !allCompleted && !dismissed;

  return {
    visible,
    completedCount,
    totalSteps: 3,
    progressPercent: Math.round((completedCount / 3) * 100),
    allCompleted,
    steps,
  };
}
