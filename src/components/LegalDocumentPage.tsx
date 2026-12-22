import React from 'react';
import { ArrowLeft, Download, Mail, MessageCircle, Printer } from 'lucide-react';
import {
  COMPANY_LEGAL_IDENTITY,
  LEGAL_ROUTE_LINKS,
  PRIVACY_SECTIONS,
  REFUND_SECTIONS,
  TERMS_SECTIONS,
  type LegalRoutePath,
  type LegalSectionItem,
} from '../data/legal-documents';
import { navigateToPath } from '../lib/legal-navigation';
import { VentureLedgerLogo } from './VentureLedgerLogo';

interface LegalDocumentPageProps {
  route: LegalRoutePath;
}

const DocumentSectionBlock: React.FC<{
  title: string;
  subtitle?: string;
  sections: LegalSectionItem[];
}> = ({ title, subtitle, sections }) => (
  <section className="space-y-6">
    <div className="pb-4 border-b border-slate-200">
      <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">{title}</h2>
      {subtitle && <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">{subtitle}</p>}
    </div>

    <div className="space-y-6">
      {sections.map((sec) => (
        <article key={sec.heading} className="space-y-2.5">
          <h3 className="text-base font-semibold text-slate-900">{sec.heading}</h3>
          {sec.paragraphs?.map((p, idx) => (
            <p key={idx} className="text-sm text-slate-700 leading-relaxed max-w-[74ch]">
              {p}
            </p>
          ))}
          {sec.bullets && sec.bullets.length > 0 && (
            <ul className="list-disc pl-5 space-y-2 text-sm text-slate-700 leading-relaxed max-w-[74ch]">
              {sec.bullets.map((b, idx) => (
                <li key={idx}>
                  {b.lead && <strong className="font-semibold text-slate-900">{b.lead} </strong>}
                  <span>{b.text}</span>
                </li>
              ))}
            </ul>
          )}
        </article>
      ))}
    </div>
  </section>
);

export const LegalDocumentPage: React.FC<LegalDocumentPageProps> = ({ route }) => {
  const pageTitle =
    route === '/syarat-ketentuan'
      ? 'Syarat dan Ketentuan Layanan'
      : route === '/kebijakan-refund'
      ? 'Kebijakan Pengembalian Dana (Refund Policy)'
      : route === '/kebijakan-privasi'
      ? 'Kebijakan Privasi (UU PDP No. 27 Tahun 2022)'
      : 'Dokumen Legalitas Layanan VentureLedger ERP';

  const handleNavClick = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      navigateToPath(path);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Bar Contract: 3 zones */}
      <header className="sticky top-0 z-20 bg-[#0F172A] text-white border-b border-slate-800 no-print">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="/"
            onClick={(e) => handleNavClick(e, '/')}
            className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded-md whitespace-nowrap shrink-0"
          >
            <VentureLedgerLogo compact />
          </a>

          <nav
            aria-label="Navigasi dokumen legalitas"
            className="hidden md:flex items-center gap-6 text-xs font-medium text-slate-300"
          >
            {LEGAL_ROUTE_LINKS.map((item) => {
              const active = route === item.path;
              return (
                <a
                  key={item.path}
                  href={item.path}
                  onClick={(e) => handleNavClick(e, item.path)}
                  className={`transition-colors whitespace-nowrap shrink-0 pb-0.5 border-b ${
                    active
                      ? 'text-white border-sky-400'
                      : 'border-transparent hover:text-white hover:border-slate-500'
                  }`}
                >
                  {item.shortLabel}
                </a>
              );
            })}
            <a
              href="/legal"
              onClick={(e) => handleNavClick(e, '/legal')}
              className={`transition-colors whitespace-nowrap shrink-0 pb-0.5 border-b ${
                route === '/legal'
                  ? 'text-white border-sky-400'
                  : 'border-transparent hover:text-white hover:border-slate-500'
              }`}
            >
              Dokumen Lengkap
            </a>
          </nav>

          <a
            href="/"
            onClick={(e) => handleNavClick(e, '/')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-sky-500 hover:bg-sky-400 text-slate-950 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Kembali ke Portal</span>
          </a>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-8">
        {/* Document Header */}
        <div className="bg-white border border-slate-200 rounded-lg p-6 sm:p-8 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
              <span className="font-semibold text-slate-800">
                {COMPANY_LEGAL_IDENTITY.companyLegalName}
              </span>
              <span aria-hidden="true">·</span>
              <span>Dokumen Resmi Portal Web</span>
              <span aria-hidden="true">·</span>
              <span>{COMPANY_LEGAL_IDENTITY.locationSigned}</span>
            </div>

            <div className="flex items-center gap-2 no-print">
              <a
                href={COMPANY_LEGAL_IDENTITY.pdfAssetUrl}
                download="Dokumen_Legalitas_VentureLedger_ERP.pdf"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Unduh PDF Resmi
              </a>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                Cetak
              </button>
            </div>
          </div>

          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 [text-wrap:balance]">
            {pageTitle}
          </h1>

          {/* Mobile/Quick Document Switcher */}
          <div className="pt-2 flex flex-wrap gap-2 text-xs no-print">
            {LEGAL_ROUTE_LINKS.map((item) => {
              const active = route === item.path;
              return (
                <a
                  key={item.path}
                  href={item.path}
                  onClick={(e) => handleNavClick(e, item.path)}
                  className={`px-3 py-1.5 rounded-md border font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {item.shortLabel}
                </a>
              );
            })}
            <a
              href="/legal"
              onClick={(e) => handleNavClick(e, '/legal')}
              className={`px-3 py-1.5 rounded-md border font-medium transition-colors whitespace-nowrap ${
                route === '/legal'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              Lihat Gabungan (I–III)
            </a>
          </div>
        </div>

        {/* Legal Content Body */}
        <div className="bg-white border border-slate-200 rounded-lg p-6 sm:p-8 space-y-12">
          {(route === '/syarat-ketentuan' || route === '/legal') && (
            <DocumentSectionBlock
              title="Bagian I: Syarat dan Ketentuan Layanan (Terms & Conditions)"
              sections={TERMS_SECTIONS}
            />
          )}

          {(route === '/kebijakan-refund' || route === '/legal') && (
            <DocumentSectionBlock
              title="Bagian II: Kebijakan Pengembalian Dana (Refund Policy)"
              sections={REFUND_SECTIONS}
            />
          )}

          {(route === '/kebijakan-privasi' || route === '/legal') && (
            <DocumentSectionBlock
              title="Bagian III: Kebijakan Privasi (Privacy Policy — UU PDP)"
              subtitle="PT Venture Asset Management (VentureAM Group) berkomitmen melindungi data pribadi dan data keuangan Pengguna sesuai Undang-Undang Nomor 27 Tahun 2022 tentang Pelindungan Data Pribadi (UU PDP)."
              sections={PRIVACY_SECTIONS}
            />
          )}

          {/* Official Sign-Off */}
          <div className="pt-8 border-t border-slate-200 flex flex-col sm:flex-row sm:items-end justify-between gap-6 text-sm text-slate-700">
            <div className="space-y-1">
              <div className="text-xs text-slate-500">Disahkan Oleh,</div>
              <div className="font-bold text-slate-900">{COMPANY_LEGAL_IDENTITY.directorName}</div>
              <div>{COMPANY_LEGAL_IDENTITY.directorTitle}</div>
              <div className="font-medium text-slate-800">
                {COMPANY_LEGAL_IDENTITY.companyLegalName}
              </div>
              <div className="text-xs text-slate-500">{COMPANY_LEGAL_IDENTITY.locationSigned}</div>
            </div>

            <div className="text-xs text-slate-600 space-y-1.5">
              <div className="font-semibold text-slate-900">Kontak Resmi &amp; Permintaan Data (UU PDP)</div>
              <div>{COMPANY_LEGAL_IDENTITY.address}</div>
              <div className="flex flex-wrap items-center gap-4 pt-1">
                <a
                  href={`mailto:${COMPANY_LEGAL_IDENTITY.email}`}
                  className="inline-flex items-center gap-1.5 text-sky-700 hover:text-sky-900 underline underline-offset-2"
                >
                  <Mail className="w-3.5 h-3.5" />
                  {COMPANY_LEGAL_IDENTITY.email}
                </a>
                <a
                  href={COMPANY_LEGAL_IDENTITY.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-emerald-700 hover:text-emerald-900 underline underline-offset-2"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  WhatsApp {COMPANY_LEGAL_IDENTITY.whatsappRaw}
                </a>
              </div>
            </div>
          </div>
        </div>
      </main>

      <footer className="border-t border-slate-200 bg-white py-6 text-xs text-slate-500 no-print">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>
            &copy; 2026 {COMPANY_LEGAL_IDENTITY.companyLegalName} · {COMPANY_LEGAL_IDENTITY.address}
          </span>
          <div className="flex flex-wrap items-center gap-4">
            {LEGAL_ROUTE_LINKS.map((l) => (
              <a
                key={l.path}
                href={l.path}
                onClick={(e) => handleNavClick(e, l.path)}
                className="hover:text-slate-900 underline-offset-2 hover:underline whitespace-nowrap"
              >
                {l.shortLabel}
              </a>
            ))}
          </div>
        </div>
      </footer>
    </div>
  );
};
