import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Building2,
  Calculator,
  CheckCircle2,
  FileSpreadsheet,
  LogIn,
  PieChart,
  Play,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { COMPANY_LEGAL_IDENTITY, LEGAL_ROUTE_LINKS } from '../data/legal-documents';
import { navigateToPath } from '../lib/legal-navigation';
import { AuthModal } from './AuthModal';
import { VentureLedgerLogo } from './VentureLedgerLogo';

interface DemoStep {
  badge: string;
  title: string;
  desc: string;
  debit: string;
  kredit: string;
}

const DEMO_STEPS: DemoStep[] = [
  {
    badge: 'Auto-Journal Ledger',
    title: '1. Input Penjualan & Stok FIFO',
    desc: 'Penjualan Barang Dagang Rp 85.000.000 (PT Umum — SAK EP)',
    debit: '1102 Bank Operasional — Rp 85.000.000',
    kredit: '4101 Penjualan Barang Dagang — Rp 85.000.000',
  },
  {
    badge: 'V-Tax Auto-Fiscal',
    title: '2. Rekonsiliasi Fiskal & Coretax DJP',
    desc: 'Koreksi fiskal & estimasi PPh Final UMKM 0,5% (PP 55/2022)',
    debit: '6201 Beban Pajak Penghasilan — Rp 425.000',
    kredit: '2202 Utang Pajak Penghasilan (PPh) — Rp 425.000',
  },
  {
    badge: 'V-Equity Splitter',
    title: '3. Auto-Hitung Dividen Multi-Pemilik',
    desc: 'Alokasi otomatis sesuai porsi saham (60% / 40%) + PPh 4(2) 10%',
    debit: '3301 Laba Tahun Berjalan — Rp 21.437.000',
    kredit: '2205 Utang Dividen Pemegang Saham — Rp 19.293.300',
  },
];

const FEATURE_PILLARS = [
  {
    icon: Building2,
    title: 'Multi-Badan Usaha',
    desc: 'PT, CV & Firma · COA 1101–6201',
  },
  {
    icon: Calculator,
    title: 'V-Tax Auto-Fiscal',
    desc: 'PP 55/2022 & Pasal 31E',
  },
  {
    icon: FileSpreadsheet,
    title: 'Laporan Instan',
    desc: 'Neraca, Laba Rugi, PDF & Excel',
  },
  {
    icon: PieChart,
    title: 'V-Equity Splitter',
    desc: 'Dividen Otomatis & PPh 4(2)',
  },
];

export const LandingGate: React.FC = () => {
  const { enterDemoMode, openAuthModal } = useErp();
  const [activeStep, setActiveStep] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setActiveStep((prev) => (prev + 1) % DEMO_STEPS.length);
    }, 3500);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="min-h-screen bg-[#0F172A] text-white flex flex-col justify-between selection:bg-sky-500/30">
      {/* Top Navbar */}
      <header className="border-b border-slate-800/80 bg-[#0F172A]/95 backdrop-blur sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <a href="#beranda" className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded-md">
            <VentureLedgerLogo />
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-300">
            <a
              href="#simulasi"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Simulasi Mesin
            </a>
            <a
              href="#fitur"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Fitur Utama
            </a>
            <a
              href="/legal"
              onClick={(e) => {
                if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                  e.preventDefault();
                  navigateToPath('/legal');
                }
              }}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Legalitas
            </a>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => openAuthModal('login')}
              className="inline-flex items-center gap-1.5 text-xs sm:text-sm bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold px-3.5 py-2 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <LogIn className="w-3.5 h-3.5 shrink-0" />
              <span>Masuk / Daftar</span>
            </button>
          </div>
        </div>
      </header>

      {/* Hero & Interactive Engine Simulation */}
      <main
        id="beranda"
        className="max-w-5xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-14 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center"
      >
        {/* Left Column: Headline, CTA & 4 Pillars */}
        <div className="lg:col-span-6 space-y-5">
          <div className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-sky-400 border-b border-sky-500/30 pb-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>SAK EMKM &amp; SAK EP · Siap Coretax DJP</span>
          </div>

          <h1 className="text-3xl sm:text-4xl font-extrabold leading-[1.15] tracking-tight text-white [text-wrap:balance]">
            Sistem Akuntansi Otomatis &amp; Rekonsiliasi Pajak UMKM
          </h1>

          <p className="text-slate-300 text-sm sm:text-base leading-relaxed">
            Kelola pembukuan{' '}
            <strong className="text-white font-semibold">
              PT Umum, PT Perorangan, CV, dan Firma
            </strong>{' '}
            dalam satu dasbor. Jurnal ganda, stok FIFO, laporan keuangan PDF, hingga pembagian
            dividen pemilik terhitung otomatis.
          </p>

          {/* Primary & Secondary CTAs */}
          <div className="pt-2 flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              onClick={() => openAuthModal('register')}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-gradient-to-r from-sky-400 to-blue-600 hover:from-sky-300 hover:to-blue-500 text-white font-bold px-6 py-3.5 rounded-xl transition-all shadow-lg shadow-blue-600/25 whitespace-nowrap shrink-0"
            >
              <span>Mulai Daftarkan Entitas</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>

            <button
              type="button"
              onClick={enterDemoMode}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-slate-900 hover:bg-slate-800 border border-slate-700 hover:border-slate-500 text-slate-200 font-semibold px-5 py-3.5 rounded-xl transition-colors whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span>Coba Demo Interaktif</span>
            </button>
          </div>

          {/* 4 Core Pillars */}
          <div
            id="fitur"
            className="pt-5 border-t border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs"
          >
            {FEATURE_PILLARS.map((pillar) => {
              const Icon = pillar.icon;
              return (
                <div
                  key={pillar.title}
                  className="bg-slate-900/80 border border-slate-800 p-3.5 rounded-xl flex items-start gap-2.5"
                >
                  <Icon className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="font-semibold text-white">{pillar.title}</div>
                    <div className="text-slate-400 mt-0.5 leading-snug">{pillar.desc}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Column: Live Automated Accounting Simulation */}
        <section
          id="simulasi"
          aria-label="Simulasi Mesin VentureLedger"
          className="lg:col-span-6"
        >
          <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-2xl shadow-slate-950/60">
            <div className="flex items-center justify-between gap-3 pb-3.5 mb-3.5 border-b border-slate-800">
              <h2 className="text-sm sm:text-base font-bold text-white tracking-tight">
                Simulasi Mesin VentureLedger
              </h2>
              <span className="text-[11px] font-medium text-sky-400 whitespace-nowrap shrink-0">
                Auto-Journal Engine
              </span>
            </div>

            <div className="space-y-2.5">
              {DEMO_STEPS.map((step, index) => {
                const isActive = index === activeStep;
                return (
                  <button
                    key={step.title}
                    type="button"
                    onClick={() => setActiveStep(index)}
                    aria-pressed={isActive}
                    className={`w-full text-left rounded-xl p-3.5 border transition-all ${
                      isActive
                        ? 'bg-sky-500/10 border-sky-500/50 shadow-sm'
                        : 'bg-slate-950/60 border-slate-800/90 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-xs sm:text-sm font-semibold ${
                          isActive ? 'text-white' : 'text-slate-300'
                        }`}
                      >
                        {step.title}
                      </span>
                      <span
                        className={`text-[10px] font-mono uppercase tracking-wide shrink-0 ${
                          isActive ? 'text-sky-300' : 'text-slate-500'
                        }`}
                      >
                        {step.badge}
                      </span>
                    </div>

                    {isActive && (
                      <div className="mt-2 space-y-2.5">
                        <p className="text-xs text-slate-300 leading-relaxed">{step.desc}</p>
                        <div className="bg-slate-950 border border-slate-800/80 rounded-lg p-2.5 space-y-1 font-mono text-[11px] tabular-nums">
                          <div className="text-sky-400 break-words">Dr. {step.debit}</div>
                          <div className="text-amber-300 break-words">Cr. {step.kredit}</div>
                        </div>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="mt-3.5 pt-3 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-400">
              <span>Klik langkah untuk inspeksi jurnal</span>
              <span className="font-mono tabular-nums text-slate-300">
                Langkah {activeStep + 1} / {DEMO_STEPS.length}
              </span>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer with Official Entity Identity & Public Legal Links (Midtrans Ready) */}
      <footer className="border-t border-slate-800/80 bg-[#0F172A] py-7">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 flex flex-col md:flex-row md:items-center justify-between gap-5 text-xs text-slate-400">
          <div className="space-y-1.5">
            <div className="font-semibold text-slate-200">
              {COMPANY_LEGAL_IDENTITY.companyLegalName}
            </div>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-slate-400">
              <span>{COMPANY_LEGAL_IDENTITY.address}</span>
              <span aria-hidden="true">·</span>
              <a
                href={`mailto:${COMPANY_LEGAL_IDENTITY.email}`}
                className="hover:text-white underline-offset-2 hover:underline"
              >
                {COMPANY_LEGAL_IDENTITY.email}
              </a>
              <span aria-hidden="true">·</span>
              <a
                href={COMPANY_LEGAL_IDENTITY.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-white underline-offset-2 hover:underline whitespace-nowrap"
              >
                WhatsApp {COMPANY_LEGAL_IDENTITY.whatsappRaw}
              </a>
            </div>
          </div>

          <div className="flex flex-col md:items-end gap-1.5">
            <nav aria-label="Tautan dokumen legalitas" className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              {LEGAL_ROUTE_LINKS.map((link) => (
                <a
                  key={link.path}
                  href={link.path}
                  onClick={(e) => {
                    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                      e.preventDefault();
                      navigateToPath(link.path);
                    }
                  }}
                  className="text-slate-300 hover:text-white underline underline-offset-4 decoration-slate-600 hover:decoration-sky-400 transition-colors whitespace-nowrap"
                >
                  {link.shortLabel}
                </a>
              ))}
              <a
                href="/legal"
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    navigateToPath('/legal');
                  }
                }}
                className="text-slate-400 hover:text-white underline-offset-4 hover:underline transition-colors whitespace-nowrap"
              >
                Semua Legalitas
              </a>
            </nav>
            <span className="text-[11px] text-slate-500">
              VentureLedger ERP · SAK EMKM &amp; SAK EP · Terproteksi Firebase Auth
            </span>
          </div>
        </div>
      </footer>

      <AuthModal />
    </div>
  );
};
