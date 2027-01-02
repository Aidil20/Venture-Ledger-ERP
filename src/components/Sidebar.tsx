import React from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  Boxes,
  Building2,
  Calculator,
  Clock,
  FileBarChart2,
  Landmark,
  LayoutDashboard,
  Lock,
  LogOut,
  PackagePlus,
  Receipt,
  RotateCcw,
  ShieldCheck,
  ShoppingCart,
  Split,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { VentureLedgerLogo } from './VentureLedgerLogo';
import { type NavSection, useErp } from '../context/ErpContext';
import { navigateToPath } from '../lib/legal-navigation';
import { ROLE_LABELS, type UserRole, hasPermission } from '../shared/rbac';

interface NavGroup {
  label: string;
  items: Array<{
    id: NavSection;
    title: string;
    icon: React.FC<{ className?: string }>;
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Operasional (V-Core)',
    items: [
      { id: 'dashboard', title: 'Dasbor Ringkasan', icon: LayoutDashboard },
      { id: 'inventory', title: 'Manajemen Inventori', icon: Boxes },
      { id: 'sales', title: 'Penjualan Stok (POS)', icon: ShoppingCart },
      { id: 'purchases', title: 'Pembelian Stok (FIFO)', icon: PackagePlus },
      { id: 'expenses', title: 'Catat Biaya & Lainnya', icon: Receipt },
      { id: 'payables_receivables', title: 'Buku Utang & Piutang', icon: Wallet },
    ],
  },
  {
    label: 'Akuntansi (Auto-GL)',
    items: [
      { id: 'journals', title: 'Jurnal & Buku Besar', icon: BookOpen },
      { id: 'fixed_assets', title: 'Aset Tetap & Penyusutan', icon: Landmark },
      { id: 'bank_reconciliation', title: 'Rekonsiliasi Bank (CSV)', icon: ArrowLeftRight },
      { id: 'reports', title: 'Laporan Keuangan (SAK)', icon: FileBarChart2 },
    ],
  },
  {
    label: 'Pajak & Pemilik',
    items: [
      { id: 'tax', title: 'V-Tax Auto-Fiscal', icon: Calculator },
      { id: 'equity', title: 'V-Equity Bagi Dividen', icon: Split },
    ],
  },
  {
    label: 'Pengaturan',
    items: [
      { id: 'team', title: 'Manajemen Tim', icon: Users },
      { id: 'settings', title: 'Profil & Entitas UMKM', icon: Building2 },
    ],
  },
];

interface SidebarProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ mobileOpen, onCloseMobile }) => {
  const {
    activeNav,
    setActiveNav,
    lowStockCount,
    payablesReport,
    receivablesReport,
    mode,
    user,
    userRole,
    isCompanyOwner,
    demoPreviewRole,
    setDemoPreviewRole,
    activeCompany,
    subscription,
    openPaywall,
    openAuthModal,
    handleSignOut,
    resetDemoData,
  } = useErp();

  const openSubLedgerCount = hasPermission(userRole, 'payables_receivables', 'view_payable')
    ? payablesReport.openCount + receivablesReport.openCount
    : receivablesReport.openCount;

  const visibleNavGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => hasPermission(userRole, item.id, 'view')),
  })).filter((group) => group.items.length > 0);

  const handleSelect = (id: NavSection) => {
    setActiveNav(id);
    onCloseMobile();
  };

  const content = (
    <div className="flex h-full flex-col bg-slate-900 text-slate-200">
      <div className="flex items-center justify-between px-4 py-4 border-b border-slate-800">
        <VentureLedgerLogo compact />
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Tutup menu navigasi"
          className="lg:hidden p-1.5 text-slate-400 hover:text-white rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6" aria-label="Menu utama ERP">
        {visibleNavGroups.map((group) => (
          <div key={group.label}>
            <div className="px-3 mb-2 text-[11px] font-medium tracking-wide text-slate-400">
              {group.label}
            </div>
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeNav === item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => handleSelect(item.id)}
                      className={`w-full flex items-center gap-3 px-3 py-2 text-sm rounded-md transition-colors whitespace-nowrap text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                        active
                          ? 'bg-sky-600 text-white font-medium'
                          : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate flex-1">{item.title}</span>
                      {item.id === 'inventory' && lowStockCount > 0 && (
                        <span
                          aria-label={`${lowStockCount} stok di bawah minimum`}
                          className={`text-[11px] font-mono tabular-nums font-semibold shrink-0 ${
                            active ? 'text-amber-200' : 'text-amber-400'
                          }`}
                        >
                          {lowStockCount}!
                        </span>
                      )}
                      {item.id === 'payables_receivables' && openSubLedgerCount > 0 && (
                        <span
                          aria-label={`${openSubLedgerCount} faktur utang dan piutang aktif`}
                          className={`text-[11px] font-mono tabular-nums font-semibold shrink-0 ${
                            active ? 'text-sky-100' : 'text-sky-300'
                          }`}
                        >
                          {openSubLedgerCount}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="px-4 py-4 border-t border-slate-800 space-y-2.5">
        {mode === 'demo' ? (
          <>
            <div className="text-xs text-slate-400 leading-relaxed">
              Mode simulasi lokal · Data tidak dikirim ke server.
            </div>
            <div className="flex items-center justify-between gap-2 text-xs">
              <label htmlFor="demo-role-select" className="text-slate-400 shrink-0">
                Peran Demo:
              </label>
              <select
                id="demo-role-select"
                aria-label="Pilih peran simulasi demo"
                value={demoPreviewRole}
                onChange={(e) => setDemoPreviewRole(e.target.value as UserRole)}
                className="px-2 py-1 text-xs font-medium bg-slate-800 text-slate-100 border border-slate-700 rounded"
              >
                <option value="owner">Owner</option>
                <option value="akuntan">Akuntan</option>
                <option value="kasir">Kasir</option>
              </select>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => openAuthModal('login')}
                className="flex-1 px-3 py-2 text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white rounded-md transition-colors whitespace-nowrap"
              >
                Masuk / Daftar
              </button>
              <button
                type="button"
                onClick={resetDemoData}
                aria-label="Reset data simulasi demo"
                title="Reset data simulasi"
                className="px-2.5 py-2 text-xs text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 rounded-md transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </>
        ) : (
          <div className="space-y-3">
            {isCompanyOwner && activeCompany && !subscription.loading && (
              <button
                type="button"
                onClick={() => {
                  openPaywall('Kelola Langganan Paket Pro');
                  onCloseMobile();
                }}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-md border text-left transition-colors ${
                  !subscription.isProActive
                    ? 'bg-red-950/70 border-red-800/80 text-red-100 hover:bg-red-900/80'
                    : subscription.isExpiringSoon
                    ? 'bg-amber-950/70 border-amber-700/80 text-amber-100 hover:bg-amber-900/80'
                    : 'bg-slate-800/80 border-slate-700 text-slate-200 hover:bg-slate-800'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0 text-[11px] font-medium truncate">
                  {!subscription.isProActive ? (
                    <Lock className="w-3.5 h-3.5 text-red-400 shrink-0" />
                  ) : subscription.isTrial ? (
                    <Clock className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  ) : (
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  )}
                  <span className="truncate">
                    {!subscription.isProActive
                      ? 'Read-Only · Kedaluwarsa'
                      : subscription.isTrial
                      ? `Uji Coba Pro · ${subscription.daysLeft} hari`
                      : `Paket Pro · ${subscription.daysLeft} hari`}
                  </span>
                </span>
                <span className="text-[10px] font-semibold text-sky-300 shrink-0">
                  {subscription.isProActive ? 'Kelola' : 'Aktifkan'}
                </span>
              </button>
            )}
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-medium text-white truncate">
                    {user?.displayName || 'Pengguna ERP'}
                  </span>
                  <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-slate-800 border border-slate-700 text-sky-300 rounded shrink-0">
                    {ROLE_LABELS[userRole]}
                  </span>
                </div>
                <div className="text-[11px] text-slate-400 truncate">{user?.email}</div>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                aria-label="Keluar dari akun"
                title="Keluar"
                className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-md transition-colors shrink-0"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
        <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
          <a
            href="/syarat-ketentuan"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                onCloseMobile();
                navigateToPath('/syarat-ketentuan');
              }
            }}
            className="hover:text-white underline-offset-2 hover:underline"
          >
            Syarat
          </a>
          <span aria-hidden="true">·</span>
          <a
            href="/kebijakan-refund"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                onCloseMobile();
                navigateToPath('/kebijakan-refund');
              }
            }}
            className="hover:text-white underline-offset-2 hover:underline"
          >
            Refund
          </a>
          <span aria-hidden="true">·</span>
          <a
            href="/kebijakan-privasi"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                onCloseMobile();
                navigateToPath('/kebijakan-privasi');
              }
            }}
            className="hover:text-white underline-offset-2 hover:underline"
          >
            Privasi (UU PDP)
          </a>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen no-print">
        {content}
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden no-print flex">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[82vw] h-full shadow-xl">{content}</aside>
        </div>
      )}
    </>
  );
};
