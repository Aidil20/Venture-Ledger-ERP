import React from 'react';
import { ArrowRight, BookOpen, Calculator, Layers, Split } from 'lucide-react';
import { useErp } from '../context/ErpContext';

export const LandingGate: React.FC = () => {
  const { enterDemoMode, handleSignIn } = useErp();

  const modules = [
    {
      icon: Layers,
      title: '01. Kartu Stok & HPP FIFO Otomatis',
      desc: 'Setiap pembelian menambah layer biaya FIFO dan setiap faktur penjualan langsung memotong batch tertua serta menghitung HPP tanpa hitung manual.',
    },
    {
      icon: BookOpen,
      title: '02. Auto-Journal SAK EMKM & SAK EP',
      desc: 'Buku besar double-entry tervalidasi otomatis (Debit = Kredit) dengan tampilan Laporan Laba Rugi dan Neraca ringkas (EMKM) atau rinci (EP).',
    },
    {
      icon: Calculator,
      title: '03. V-Tax Auto-Fiscal (Coretax Ready)',
      desc: 'Koreksi fiskal positif, negatif, dan proporsional dipetakan otomatis ke pasal UU PPh, termasuk fasilitas Pasal 31E (11%) dan PPh Final UMKM 0,5%.',
    },
    {
      icon: Split,
      title: '04. V-Equity & Dividen Multi-Owner',
      desc: 'Mendukung PT Umum, PT Perorangan, CV, dan Firma dengan perhitungan laba ditahan, PPh Final 10% WP OP, dan pembebasan reinvestasi UU HPP.',
    },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <header className="w-full border-b border-slate-200 bg-white">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#beranda"
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            VentureLedger ERP
          </a>
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a href="#modul" className="hover:text-slate-900 whitespace-nowrap shrink-0">
              Modul Utama
            </a>
            <a href="#entitas" className="hover:text-slate-900 whitespace-nowrap shrink-0">
              Dukungan Entitas
            </a>
          </nav>
          <button
            type="button"
            onClick={handleSignIn}
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            Masuk dengan Google
          </button>
        </div>
      </header>

      <main id="beranda" className="flex-1">
        <section className="max-w-6xl mx-auto px-6 pt-16 pb-14 lg:pt-24 lg:pb-16">
          <div className="max-w-3xl">
            <p className="text-xs font-medium text-slate-500 mb-4">
              VentureAM Group · Platform Akuntansi &amp; Pajak Multi-Entitas untuk UMKM Indonesia
            </p>
            <h1 className="text-4xl lg:text-5xl font-bold tracking-tight text-slate-900 leading-[1.12] [text-wrap:balance]">
              Input stok sekali, buku besar, pajak Coretax, dan dividen beres otomatis.
            </h1>
            <p className="mt-5 text-base lg:text-lg text-slate-600 leading-relaxed max-w-2xl">
              Dirancang khusus untuk pelaku UMKM, CV, Firma, PT Perorangan, dan PT Umum agar
              pengelolaan keuangan harian langsung tersaji sesuai SAK EMKM maupun SAK EP tanpa
              perlu memahami penjurnalan rumit.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={enterDemoMode}
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md transition-colors whitespace-nowrap"
              >
                Coba Demo Interaktif
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleSignIn}
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap"
              >
                Masuk &amp; Simpan di Cloud
              </button>
            </div>
          </div>

          <div
            id="entitas"
            className="mt-14 pt-8 border-t border-slate-200 grid grid-cols-2 md:grid-cols-4 gap-6"
          >
            {[
              { title: 'PT Umum', note: 'Dividen RUPS · PPh Final 10% atau 0% Reinvestasi' },
              { title: 'PT Perorangan', note: 'Modal tunggal · Laba ditahan atau dividen' },
              { title: 'CV (Komanditer)', note: 'Rasio akta · Bukan objek PPh bagian sekutu' },
              { title: 'Firma (Fa)', note: 'Bagi hasil sekutu · Bukan objek PPh' },
            ].map((item) => (
              <div key={item.title}>
                <div className="text-sm font-semibold text-slate-900">{item.title}</div>
                <div className="mt-1 text-xs text-slate-600 leading-relaxed">{item.note}</div>
              </div>
            ))}
          </div>
        </section>

        <section id="modul" className="bg-white border-t border-slate-200 py-16">
          <div className="max-w-6xl mx-auto px-6">
            <h2 className="text-2xl font-bold tracking-tight text-slate-900">
              Alur Terintegrasi dari Faktur hingga Tutup Buku
            </h2>
            <p className="mt-2 text-sm text-slate-600 max-w-2xl">
              Setiap transaksi operasional langsung mengalir melalui mesin akuntansi double-entry,
              rekonsiliasi fiskal otomatis, dan kalkulator pembagian hasil pemilik.
            </p>

            <div className="mt-10 grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-8">
              {modules.map((m) => {
                const Icon = m.icon;
                return (
                  <div key={m.title} className="pb-6 border-b border-slate-200">
                    <div className="flex items-center gap-2.5 text-slate-900">
                      <Icon className="w-4 h-4 text-sky-600 shrink-0" />
                      <h3 className="text-base font-semibold">{m.title}</h3>
                    </div>
                    <p className="mt-2 text-sm text-slate-600 leading-relaxed">{m.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-slate-50 py-6">
        <div className="max-w-6xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span>VentureLedger ERP by VentureAM Group</span>
          <span>SAK EMKM · SAK EP · Coretax DJP Ready</span>
        </div>
      </footer>
    </div>
  );
};
