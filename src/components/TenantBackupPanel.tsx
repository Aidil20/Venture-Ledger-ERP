import React, { useState } from 'react';
import { DatabaseBackup, Download, FileSpreadsheet, FileText } from 'lucide-react';
import { useErp } from '../context/ErpContext';

export const TenantBackupPanel: React.FC = () => {
  const {
    can,
    activeCompany,
    owners,
    items,
    batches,
    journals,
    lockedPeriods,
    exportTenantBackup,
    notify,
  } = useErp();

  const [busyFormat, setBusyFormat] = useState<'json' | 'xlsx' | 'csv' | null>(null);

  if (!can('settings', 'backup') || !activeCompany) return null;

  const handleExport = async (format: 'json' | 'xlsx' | 'csv') => {
    setBusyFormat(format);
    try {
      await exportTenantBackup(format);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal mengekspor backup data.');
    } finally {
      setBusyFormat(null);
    }
  };

  return (
    <section
      aria-label="Backup dan Arsip Data Tenant"
      className="bg-white border border-slate-200 rounded-lg overflow-hidden"
    >
      <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex items-start gap-2.5">
        <DatabaseBackup className="w-5 h-5 text-sky-600 shrink-0 mt-0.5" />
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Unduh Backup Data (JSON &amp; CSV/Excel)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Ekspor seluruh salinan arsip entitas <strong>{activeCompany.name}</strong> ke perangkat Anda
            (Profil, COA, Pemilik Modal, SKU &amp; Layer FIFO, Mutasi Stok, Penjualan/Pembelian/Biaya,
            Utang/Piutang, Jurnal, Aset Neraca, Tutup Buku &amp; Periode Terkunci).
          </p>
        </div>
      </div>

      <div className="p-4 sm:p-6 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
            <div className="text-slate-500">SKU &amp; Layer FIFO</div>
            <div className="mt-1 font-mono font-semibold text-slate-900">
              {items.length} / {batches.length}
            </div>
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
            <div className="text-slate-500">Jurnal Terkini</div>
            <div className="mt-1 font-mono font-semibold text-slate-900">
              {journals.length} entri
            </div>
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
            <div className="text-slate-500">Pemilik Modal</div>
            <div className="mt-1 font-mono font-semibold text-slate-900">
              {owners.length} pemilik
            </div>
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
            <div className="text-slate-500">Periode Terkunci</div>
            <div className="mt-1 font-mono font-semibold text-slate-900">
              {lockedPeriods.length} periode
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            disabled={busyFormat !== null}
            onClick={() => handleExport('json')}
            className="inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-md"
          >
            <Download className="w-4 h-4" />
            {busyFormat === 'json' ? 'Menyiapkan JSON...' : 'Unduh Backup (.JSON)'}
          </button>

          <button
            type="button"
            disabled={busyFormat !== null}
            onClick={() => handleExport('xlsx')}
            className="inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-md"
          >
            <FileSpreadsheet className="w-4 h-4" />
            {busyFormat === 'xlsx' ? 'Menyiapkan Excel...' : 'Unduh Backup Excel (.XLSX Multi-Sheet)'}
          </button>

          <button
            type="button"
            disabled={busyFormat !== null}
            onClick={() => handleExport('csv')}
            className="inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 disabled:opacity-60 rounded-md"
          >
            <FileText className="w-4 h-4" />
            {busyFormat === 'csv' ? 'Menyiapkan CSV...' : 'Ekspor Jurnal (.CSV)'}
          </button>
        </div>

        <p className="text-[11px] text-slate-500">
          Nama file ber-timestamp otomatis (mis.{' '}
          <span className="font-mono text-slate-700">
            backup-ventureledger-{new Date().toISOString().slice(0, 10)}.json
          </span>
          ). Khusus peran Owner; menyimpan seluruh riwayat penuh dari database saat tombol ditekan.
        </p>
      </div>
    </section>
  );
};
