import React, { useEffect, useState } from 'react';
import { Menu, X } from 'lucide-react';
import { ErpProvider, type NavSection, useErp } from './context/ErpContext';
import { Sidebar } from './components/Sidebar';
import { LandingGate } from './components/LandingGate';
import { AuthModal } from './components/AuthModal';
import { EmailVerificationGate } from './components/EmailVerificationGate';
import { DisabledAccessGate } from './components/DisabledAccessGate';
import { CompanySetupModal } from './components/CompanySetupModal';
import { ProPaywallModal } from './components/ProPaywallModal';
import { MidtransFlowDocModal } from './components/MidtransFlowDocModal';
import { SubscriptionBanner } from './components/SubscriptionBanner';
import { LegalDocumentPage } from './components/LegalDocumentPage';
import { getLegalRouteFromPath } from './lib/legal-navigation';
import { DashboardView } from './components/views/DashboardView';
import { InventoryManagementView } from './components/views/InventoryManagementView';
import { PurchasesView, SalesView } from './components/views/InventoryViews';
import { ExpensesView } from './components/views/ExpensesView';
import { FinancialReportsView, JournalLedgerView } from './components/views/LedgerReportsViews';
import { FixedAssetsView } from './components/views/FixedAssetsView';
import { BankReconciliationView } from './components/views/BankReconciliationView';
import { PayablesReceivablesView } from './components/views/PayablesReceivablesView';
import { VEquityView, VTaxView } from './components/views/TaxAndEquityViews';
import { CompanySettingsView } from './components/views/CompanySettingsView';
import { TeamManagementView } from './components/views/TeamManagementView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SupportAutobotWidget } from './components/SupportAutobotWidget';
import type { AccountingStandard } from './shared/erp-types';

const SECTION_TITLES: Record<NavSection, string> = {
  dashboard: 'Dasbor Ringkasan',
  inventory: 'Manajemen Inventori',
  sales: 'Penjualan Stok (POS / Faktur)',
  purchases: 'Pembelian Stok (FIFO)',
  expenses: 'Catat Biaya & Pendapatan Lainnya',
  payables_receivables: 'Buku Utang & Piutang',
  journals: 'Jurnal Otomatis & Buku Besar',
  fixed_assets: 'Aset Tetap & Penyusutan',
  bank_reconciliation: 'Rekonsiliasi Mutasi Bank (CSV)',
  reports: 'Laporan Keuangan (SAK)',
  tax: 'V-Tax Auto-Fiscal (Coretax)',
  equity: 'V-Equity Bagi Hasil Dividen',
  team: 'Manajemen Tim',
  settings: 'Profil & Entitas UMKM',
};

const WorkspaceShell: React.FC = () => {
  const {
    mode,
    loading,
    error,
    activeNav,
    isCompanyOwner,
    disabledMembership,
    companies,
    activeCompany,
    switchCompany,
    standardOverride,
    setStandardOverride,
    fiscalYear,
    setFiscalYear,
    availableFiscalYears,
    returnToLanding,
    toasts,
    dismissToast,
  } = useErp();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [setupModalOpen, setSetupModalOpen] = useState(false);

  if (mode === 'auth-unverified') {
    return (
      <>
        <EmailVerificationGate />
        <SupportAutobotWidget />
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  if (mode === 'landing') {
    return (
      <>
        <LandingGate />
        <SupportAutobotWidget />
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  if (mode === 'auth' && disabledMembership) {
    return (
      <>
        <DisabledAccessGate />
        <SupportAutobotWidget />
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  // Signed-in owner with zero companies yet -> force onboarding modal
  const needsOnboarding =
    mode === 'auth' && !loading && isCompanyOwner && !disabledMembership && companies.length === 0;

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      <Sidebar mobileOpen={mobileMenuOpen} onCloseMobile={() => setMobileMenuOpen(false)} />

      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-16 bg-white border-b border-slate-200 px-4 lg:px-8 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Buka menu navigasi"
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-md"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-base lg:text-lg font-semibold text-slate-900 truncate">
              {SECTION_TITLES[activeNav]}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {companies.length > 0 && activeCompany && (
              isCompanyOwner ? (
                <select
                  aria-label="Pilih entitas aktif"
                  value={activeCompany.id}
                  onChange={(e) => switchCompany(e.target.value)}
                  className="hidden sm:block max-w-[200px] truncate px-2.5 py-1.5 text-xs font-medium bg-slate-100 text-slate-800 border border-slate-200 rounded-md"
                >
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="hidden sm:inline-block max-w-[200px] truncate px-2.5 py-1.5 text-xs font-medium bg-slate-100 text-slate-800 border border-slate-200 rounded-md">
                  {activeCompany.name}
                </span>
              )
            )}

            <select
              aria-label="Pilih standar akuntansi"
              disabled={!isCompanyOwner}
              value={standardOverride ?? activeCompany?.accountingStandard ?? 'SAK_EP'}
              onChange={(e) => setStandardOverride(e.target.value as AccountingStandard)}
              className="px-3 py-1.5 text-xs font-semibold bg-sky-600 text-white rounded-md border border-sky-600 whitespace-nowrap disabled:opacity-90"
            >
              <option value="SAK_EP">SAK EP</option>
              <option value="SAK_EMKM">SAK EMKM</option>
            </select>

            <select
              aria-label="Pilih tahun buku"
              value={fiscalYear}
              onChange={(e) => setFiscalYear(Number(e.target.value))}
              className="px-2 sm:px-3 py-1.5 text-xs font-mono font-medium bg-white text-slate-800 border border-slate-300 rounded-md"
            >
              {availableFiscalYears.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          </div>
        </header>

        <main className="flex-1 p-4 pb-20 sm:pb-8 lg:p-8 lg:pb-10 max-w-[1400px] w-full mx-auto">
          <SubscriptionBanner />
          {error && (
            <div className="mb-5 px-4 py-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md">
              {error}
            </div>
          )}

          {loading && !activeCompany ? (
            <div className="space-y-4">
              <div className="h-28 bg-white border border-slate-200 rounded-lg animate-pulse" />
              <div className="h-64 bg-white border border-slate-200 rounded-lg animate-pulse" />
            </div>
          ) : (
            <>
              {activeNav === 'dashboard' && <DashboardView />}
              {activeNav === 'inventory' && <InventoryManagementView />}
              {activeNav === 'sales' && <SalesView />}
              {activeNav === 'purchases' && <PurchasesView />}
              {activeNav === 'expenses' && <ExpensesView />}
              {activeNav === 'payables_receivables' && <PayablesReceivablesView />}
              {activeNav === 'journals' && <JournalLedgerView />}
              {activeNav === 'fixed_assets' && <FixedAssetsView />}
              {activeNav === 'bank_reconciliation' && <BankReconciliationView />}
              {activeNav === 'reports' && <FinancialReportsView />}
              {activeNav === 'tax' && <VTaxView />}
              {activeNav === 'equity' && <VEquityView />}
              {activeNav === 'team' && <TeamManagementView />}
              {activeNav === 'settings' && (
                <CompanySettingsView onOpenNewCompany={() => setSetupModalOpen(true)} />
              )}
            </>
          )}
        </main>
      </div>

      <CompanySetupModal
        open={needsOnboarding || setupModalOpen}
        closable={!needsOnboarding}
        onClose={() => setSetupModalOpen(false)}
        onBackToLanding={needsOnboarding ? returnToLanding : undefined}
      />

      <AuthModal />
      <ProPaywallModal />
      <MidtransFlowDocModal />

      <SupportAutobotWidget />
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
};

interface ToastStackProps {
  toasts: Array<{ id: string; type: 'success' | 'error' | 'info'; text: string }>;
  onDismiss: (id: string) => void;
}

const ToastStack: React.FC<ToastStackProps> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;
  return (
    <div
      className="fixed bottom-20 right-4 z-[60] flex flex-col gap-2 max-w-sm w-full px-4 sm:px-0 no-print print:hidden"
      aria-live="polite"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`px-4 py-3 text-xs rounded-md shadow-lg border flex items-start justify-between gap-3 ${
            t.type === 'success'
              ? 'bg-emerald-950 text-emerald-50 border-emerald-800'
              : t.type === 'error'
              ? 'bg-red-950 text-red-50 border-red-800'
              : 'bg-slate-900 text-white border-slate-700'
          }`}
        >
          <span className="leading-relaxed">{t.text}</span>
          <button
            type="button"
            onClick={() => onDismiss(t.id)}
            aria-label="Tutup notifikasi"
            className="text-white/70 hover:text-white shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
};

export default function App() {
  const [legalRoute, setLegalRoute] = useState(() =>
    typeof window !== 'undefined' ? getLegalRouteFromPath(window.location.pathname) : null,
  );

  useEffect(() => {
    const syncRoute = () => {
      setLegalRoute(getLegalRouteFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', syncRoute);
    return () => window.removeEventListener('popstate', syncRoute);
  }, []);

  if (legalRoute) {
    return (
      <ErrorBoundary>
        <LegalDocumentPage route={legalRoute} />
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <ErpProvider>
        <WorkspaceShell />
      </ErpProvider>
    </ErrorBoundary>
  );
}
