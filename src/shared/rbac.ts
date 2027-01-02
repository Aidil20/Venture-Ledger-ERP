export type UserRole = 'owner' | 'akuntan' | 'kasir';
export type MemberStatus = 'active' | 'invited' | 'disabled';

export type ErpNavModule =
  | 'dashboard'
  | 'inventory'
  | 'sales'
  | 'purchases'
  | 'expenses'
  | 'payables_receivables'
  | 'journals'
  | 'fixed_assets'
  | 'bank_reconciliation'
  | 'reports'
  | 'tax'
  | 'equity'
  | 'settings'
  | 'team';

export type AppModule = ErpNavModule | 'billing';

export type ModuleAction =
  | 'view'
  | 'create'
  | 'edit'
  | 'delete'
  | 'stock_out'
  | 'stock_in'
  | 'edit_min_stock'
  | 'opname'
  | 'return'
  | 'view_payable'
  | 'settle_payable'
  | 'settle_receivable'
  | 'print'
  | 'export'
  | 'remind_wa'
  | 'lock_period'
  | 'unlock_period'
  | 'backup'
  | 'manage';

export interface TenantMember {
  id: string;
  companyId: string;
  tenantOwnerUid: string;
  uid: string | null;
  email: string;
  displayName: string;
  role: UserRole;
  status: MemberStatus;
  invitedBy: string;
  invitedAt?: string;
  joinedAt?: string | null;
  updatedAt?: string;
}

export interface UserMembershipIndex {
  id: string; // normalized lowercase email
  email: string;
  tenantOwnerUid: string;
  companyId: string;
  companyName: string;
  memberDocId: string;
  uid: string | null;
  role: UserRole;
  status: MemberStatus;
  invitedBy: string;
  invitedAt?: string;
  joinedAt?: string | null;
  updatedAt?: string;
}

export const ROLE_LABELS: Record<UserRole, string> = {
  owner: 'Owner',
  akuntan: 'Akuntan',
  kasir: 'Kasir',
};

export const ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  owner:
    'Akses penuh ke seluruh modul, pengaturan entitas, manajemen tim, V-Equity dividen, dan langganan Midtrans.',
  akuntan:
    'Akses penuh akuntansi, inventori, pembelian FIFO, biaya, utang/piutang, laporan SAK, dan V-Tax. Read-only pada POS; tanpa akses V-Equity & Billing.',
  kasir:
    'Fokus operasional kasir: Penjualan Stok (POS), lihat stok & barang keluar, serta tagihan Piutang Pelanggan (1201), cetak struk/invoice & reminder WA.',
};

export const TRIAL_MAX_MEMBERS = 1;
export const PRO_MAX_ACTIVE_MEMBERS = 5;

export function hasPermission(
  role: UserRole | null | undefined,
  module: AppModule,
  action: ModuleAction = 'view',
): boolean {
  if (!role) return false;
  if (role === 'owner') return true;

  if (role === 'akuntan') {
    switch (module) {
      case 'dashboard':
      case 'inventory':
      case 'purchases':
      case 'expenses':
      case 'payables_receivables':
      case 'journals':
      case 'fixed_assets':
      case 'bank_reconciliation':
      case 'tax':
        return action !== 'manage' && action !== 'unlock_period' && action !== 'backup';
      case 'reports':
        return action !== 'manage' && action !== 'unlock_period' && action !== 'backup';
      case 'sales':
        return action === 'view' || action === 'print' || action === 'return';
      case 'equity':
      case 'settings':
      case 'team':
      case 'billing':
        return false;
      default:
        return false;
    }
  }

  // Kasir
  switch (module) {
    case 'sales':
      return action === 'view' || action === 'create' || action === 'print';
    case 'inventory':
      return action === 'view' || action === 'stock_out';
    case 'payables_receivables':
      return (
        action === 'view' ||
        action === 'settle_receivable' ||
        action === 'print' ||
        action === 'remind_wa'
      );
    case 'dashboard':
    case 'purchases':
    case 'expenses':
    case 'journals':
    case 'fixed_assets':
    case 'bank_reconciliation':
    case 'reports':
    case 'tax':
    case 'equity':
    case 'settings':
    case 'team':
    case 'billing':
      return false;
    default:
      return false;
  }
}

export function getDefaultNavForRole(role: UserRole): ErpNavModule {
  return role === 'kasir' ? 'sales' : 'dashboard';
}

export function getMemberQuotaForPlan(options: {
  isProActive: boolean;
  isTrial: boolean;
}): {
  maxActiveMembers: number;
  planLabel: string;
} {
  if (!options.isProActive || options.isTrial) {
    return {
      maxActiveMembers: TRIAL_MAX_MEMBERS,
      planLabel: options.isTrial ? 'Uji Coba Gratis' : 'Paket Tidak Aktif',
    };
  }
  return {
    maxActiveMembers: PRO_MAX_ACTIVE_MEMBERS,
    planLabel: 'Paket Pro',
  };
}

export function canAddActiveMember(
  members: Array<Pick<TenantMember, 'status'>>,
  options: { isProActive: boolean; isTrial: boolean },
): {
  allowed: boolean;
  usedSeats: number;
  maxSeats: number;
  remainingSeats: number;
  reason?: string;
} {
  const { maxActiveMembers, planLabel } = getMemberQuotaForPlan(options);
  const usedSeats = members.filter((m) => m.status !== 'disabled').length;
  const remainingSeats = Math.max(0, maxActiveMembers - usedSeats);
  if (usedSeats >= maxActiveMembers) {
    const reason =
      maxActiveMembers <= 1
        ? `${planLabel} hanya mendukung 1 pengguna (Owner). Aktifkan Paket Pro (Rp150.000/bulan) untuk mengundang hingga ${PRO_MAX_ACTIVE_MEMBERS} anggota tim.`
        : `Kuota ${planLabel} sudah penuh (${usedSeats}/${maxActiveMembers} anggota aktif/menunggu). Nonaktifkan atau hapus anggota lain terlebih dahulu.`;
    return {
      allowed: false,
      usedSeats,
      maxSeats: maxActiveMembers,
      remainingSeats: 0,
      reason,
    };
  }
  return {
    allowed: true,
    usedSeats,
    maxSeats: maxActiveMembers,
    remainingSeats,
  };
}

export function canModifyTargetMember(
  actorUid: string,
  targetMember: Pick<TenantMember, 'uid' | 'role'>,
  action: 'change_role' | 'toggle_status' | 'remove',
): { allowed: boolean; reason?: string } {
  if (targetMember.role === 'owner' || (targetMember.uid && targetMember.uid === actorUid)) {
    const labels: Record<typeof action, string> = {
      change_role: 'Owner utama tidak dapat mengubah peran dirinya sendiri.',
      toggle_status: 'Owner utama tidak dapat menonaktifkan akunnya sendiri.',
      remove: 'Owner utama tidak dapat menghapus akunnya sendiri dari perusahaan.',
    };
    return { allowed: false, reason: labels[action] };
  }
  return { allowed: true };
}
