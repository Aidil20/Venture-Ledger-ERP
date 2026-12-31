import React, { useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { navigateToPath } from '../lib/legal-navigation';
import type { AccountingStandard, EntityType, OwnerTaxType, TaxRegime } from '../shared/erp-types';

interface OwnerDraft {
  ownerName: string;
  ownerTaxType: OwnerTaxType;
  role: string;
  profitSharePercentage: number;
  capitalContribution: number;
}

interface CompanySetupModalProps {
  open: boolean;
  onClose?: () => void;
  closable?: boolean;
  onBackToLanding?: () => void;
}

export const CompanySetupModal: React.FC<CompanySetupModalProps> = ({
  open,
  onClose,
  closable = true,
  onBackToLanding,
}) => {
  const { createCompany, notify } = useErp();
  const [name, setName] = useState('');
  const [entityType, setEntityType] = useState<EntityType>('PT_UMUM');
  const [accountingStandard, setAccountingStandard] = useState<AccountingStandard>('SAK_EMKM');
  const [taxRegime, setTaxRegime] = useState<TaxRegime>('UMKM_FINAL_05');
  const [npwp, setNpwp] = useState('');
  const [address, setAddress] = useState('');
  const [openingCash, setOpeningCash] = useState<string>('');
  const [openingBank, setOpeningBank] = useState<string>('');
  const [seedSampleItems, setSeedSampleItems] = useState(true);
  const [owners, setOwners] = useState<OwnerDraft[]>([
    {
      ownerName: 'Pemilik Utama',
      ownerTaxType: 'WP_OP',
      role: 'Direktur Utama',
      profitSharePercentage: 60,
      capitalContribution: 0,
    },
    {
      ownerName: 'Sekutu / Investor',
      ownerTaxType: 'WP_OP',
      role: 'Komisaris',
      profitSharePercentage: 40,
      capitalContribution: 0,
    },
  ]);
  const [submitting, setSubmitting] = useState(false);
  const [legalAccepted, setLegalAccepted] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  if (!open) return null;

  const totalPct = owners.reduce((s, o) => s + Number(o.profitSharePercentage || 0), 0);

  const handleEntityChange = (next: EntityType) => {
    setEntityType(next);
    if (next === 'PT_PERORANGAN') {
      setOwners([
        {
          ownerName: owners[0]?.ownerName || 'Pemilik Tunggal',
          ownerTaxType: 'WP_OP',
          role: 'Pemilik Tunggal',
          profitSharePercentage: 100,
          capitalContribution: (Number(openingCash) || 0) + (Number(openingBank) || 0),
        },
      ]);
    } else if (owners.length === 1) {
      setOwners([
        { ...owners[0], profitSharePercentage: 60 },
        {
          ownerName: 'Sekutu Pendamping',
          ownerTaxType: 'WP_OP',
          role: next === 'CV' ? 'Sekutu Komanditer' : 'Sekutu',
          profitSharePercentage: 40,
          capitalContribution: 0,
        },
      ]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (name.trim().length < 2) {
      setFormError('Nama badan usaha wajib diisi minimal 2 karakter.');
      return;
    }
    if (Math.abs(totalPct - 100) > 0.05) {
      setFormError(`Total porsi bagi hasil pemilik harus tepat 100% (saat ini ${totalPct}%).`);
      return;
    }
    if (!legalAccepted) {
      setFormError(
        'Anda wajib menyetujui Syarat & Ketentuan serta Kebijakan Privasi VentureLedger ERP sebelum mendaftar.',
      );
      return;
    }
    setSubmitting(true);
    try {
      await createCompany({
        name: name.trim(),
        entityType,
        accountingStandard,
        taxRegime,
        npwp,
        address,
        openingCash: Number(openingCash) || 0,
        openingBank: Number(openingBank) || 0,
        seedSampleItems,
        owners: owners.map((o) => ({
          ownerName: o.ownerName.trim() || 'Pemilik',
          ownerTaxType: o.ownerTaxType,
          role: o.role.trim() || 'Pemilik',
          profitSharePercentage: Number(o.profitSharePercentage) || 0,
          capitalContribution: Number(o.capitalContribution) || 0,
        })),
      });
      setName('');
      setLegalAccepted(false);
      onClose?.();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mendaftarkan entitas.';
      setFormError(msg);
      notify('error', msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 overflow-y-auto">
      <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-lg shadow-xl my-8">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Pendaftaran Entitas Usaha UMKM
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              COA otomatis (1101–6201) & aturan pajak Coretax dimuat sesuai bentuk badan usaha.
            </p>
          </div>
          {closable && onClose ? (
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup dialog pendaftaran entitas"
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
            >
              <X className="w-5 h-5" />
            </button>
          ) : (
            onBackToLanding && (
              <button
                type="button"
                onClick={onBackToLanding}
                className="text-xs font-semibold text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                ← Kembali ke Beranda
              </button>
            )
          )}
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
          {formError && (
            <div className="px-3.5 py-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="setup-company-name" className="block text-xs font-medium text-slate-700 mb-1">
                Nama Badan Usaha
              </label>
              <input
                id="setup-company-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Contoh: PT Karya Nusantara Sejahtera"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>

            <div>
              <label htmlFor="setup-entity-type" className="block text-xs font-medium text-slate-700 mb-1">
                Bentuk Entitas
              </label>
              <select
                id="setup-entity-type"
                value={entityType}
                onChange={(e) => handleEntityChange(e.target.value as EntityType)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                <option value="PT_UMUM">PT Umum</option>
                <option value="PT_PERORANGAN">PT Perorangan</option>
                <option value="CV">CV (Persekutuan Komanditer)</option>
                <option value="FIRMA">Firma (Fa)</option>
              </select>
            </div>

            <div>
              <label htmlFor="setup-std" className="block text-xs font-medium text-slate-700 mb-1">
                Standar Akuntansi
              </label>
              <select
                id="setup-std"
                value={accountingStandard}
                onChange={(e) => setAccountingStandard(e.target.value as AccountingStandard)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                <option value="SAK_EMKM">SAK EMKM (Ringkas UMKM)</option>
                <option value="SAK_EP">SAK EP (eks SAK ETAP, Rinci)</option>
              </select>
            </div>

            <div>
              <label htmlFor="setup-tax" className="block text-xs font-medium text-slate-700 mb-1">
                Rezim Pajak Utama
              </label>
              <select
                id="setup-tax"
                value={taxRegime}
                onChange={(e) => setTaxRegime(e.target.value as TaxRegime)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                <option value="UMKM_FINAL_05">PPh Final UMKM 0,5% (PP 55/2022)</option>
                <option value="PPH_BADAN_UMUM">PPh Badan Umum (Pasal 31E / 17)</option>
              </select>
            </div>

            <div>
              <label htmlFor="setup-npwp" className="block text-xs font-medium text-slate-700 mb-1">
                NPWP / NITKU (Opsional)
              </label>
              <input
                id="setup-npwp"
                type="text"
                value={npwp}
                onChange={(e) => setNpwp(e.target.value)}
                placeholder="00.000.000.0-000.000"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="setup-address" className="block text-xs font-medium text-slate-700 mb-1">
                Alamat Usaha (Opsional)
              </label>
              <input
                id="setup-address"
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Contoh: Jl. Sudirman No. 12, Jakarta Selatan"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>

            <div>
              <label htmlFor="setup-cash" className="block text-xs font-medium text-slate-700 mb-1">
                Saldo Awal Kas (Rp) — Opsional
              </label>
              <input
                id="setup-cash"
                type="number"
                min={0}
                placeholder="0"
                value={openingCash}
                onChange={(e) => setOpeningCash(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>

            <div>
              <label htmlFor="setup-bank" className="block text-xs font-medium text-slate-700 mb-1">
                Saldo Awal Bank (Rp) — Opsional
              </label>
              <input
                id="setup-bank"
                type="number"
                min={0}
                placeholder="0"
                value={openingBank}
                onChange={(e) => setOpeningBank(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>

            <p className="sm:col-span-2 text-[11px] text-slate-500 leading-relaxed -mt-1">
              Biarkan kosong jika saldo awal atau setoran modal pemegang saham akan diinput nanti. Jika diisi, sistem otomatis memposting jurnal seimbang (D) Kas/Bank dan (K) Modal Disetor (3101).
            </p>
          </div>

          <div className="pt-2 border-t border-slate-200">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Pemilik / Sekutu</h3>
                <p className="text-xs text-slate-500">
                  Total porsi saat ini:{' '}
                  <span
                    className={`font-mono font-semibold ${
                      Math.abs(totalPct - 100) < 0.05 ? 'text-emerald-700' : 'text-red-600'
                    }`}
                  >
                    {totalPct.toFixed(0)}%
                  </span>{' '}
                  (wajib 100%)
                </p>
              </div>
              {entityType !== 'PT_PERORANGAN' && (
                <button
                  type="button"
                  onClick={() =>
                    setOwners((prev) => [
                      ...prev,
                      {
                        ownerName: '',
                        ownerTaxType: 'WP_OP',
                        role: entityType === 'CV' ? 'Sekutu Komanditer' : 'Pemegang Saham',
                        profitSharePercentage: 0,
                        capitalContribution: 0,
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-700 bg-sky-50 hover:bg-sky-100 rounded-md"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Tambah Pemilik
                </button>
              )}
            </div>

            <div className="space-y-2.5">
              {owners.map((owner, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <input
                    type="text"
                    required
                    placeholder="Nama pemilik"
                    value={owner.ownerName}
                    onChange={(e) =>
                      setOwners((prev) =>
                        prev.map((o, i) => (i === idx ? { ...o, ownerName: e.target.value } : o)),
                      )
                    }
                    className="col-span-4 px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                  />
                  <select
                    aria-label={`Status pajak pemilik ${idx + 1}`}
                    value={owner.ownerTaxType}
                    onChange={(e) =>
                      setOwners((prev) =>
                        prev.map((o, i) =>
                          i === idx ? { ...o, ownerTaxType: e.target.value as OwnerTaxType } : o,
                        ),
                      )
                    }
                    className="col-span-3 px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                  >
                    <option value="WP_OP">WP OP</option>
                    <option value="WP_BADAN">WP Badan DN</option>
                  </select>
                  <input
                    type="text"
                    placeholder="Peran"
                    value={owner.role}
                    onChange={(e) =>
                      setOwners((prev) =>
                        prev.map((o, i) => (i === idx ? { ...o, role: e.target.value } : o)),
                      )
                    }
                    className="col-span-2 px-2 py-1.5 text-xs border border-slate-300 rounded-md"
                  />
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="0.01"
                    aria-label={`Porsi pemilik ${idx + 1} dalam persen`}
                    value={owner.profitSharePercentage}
                    onChange={(e) =>
                      setOwners((prev) =>
                        prev.map((o, i) =>
                          i === idx ? { ...o, profitSharePercentage: Number(e.target.value) } : o,
                        ),
                      )
                    }
                    className="col-span-2 px-2 py-1.5 text-xs font-mono tabular-nums border border-slate-300 rounded-md"
                  />
                  <button
                    type="button"
                    disabled={owners.length <= 1}
                    aria-label={`Hapus pemilik ${idx + 1}`}
                    onClick={() => setOwners((prev) => prev.filter((_, i) => i !== idx))}
                    className="col-span-1 flex justify-center p-1.5 text-slate-400 hover:text-red-600 disabled:opacity-30"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={seedSampleItems}
              onChange={(e) => setSeedSampleItems(e.target.checked)}
              className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
            />
            Tambahkan 2 SKU contoh (SKU-001 & SKU-002) untuk mulai mencatat stok FIFO dengan cepat
          </label>

          <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer pt-2 border-t border-slate-200">
            <input
              type="checkbox"
              required
              checked={legalAccepted}
              onChange={(e) => setLegalAccepted(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
            />
            <span className="leading-relaxed">
              Saya telah membaca dan menyetujui{' '}
              <a
                href="/syarat-ketentuan"
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    navigateToPath('/syarat-ketentuan');
                  }
                }}
                className="font-semibold text-sky-700 hover:text-sky-900 underline underline-offset-2"
              >
                Syarat &amp; Ketentuan
              </a>{' '}
              serta{' '}
              <a
                href="/kebijakan-privasi"
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    navigateToPath('/kebijakan-privasi');
                  }
                }}
                className="font-semibold text-sky-700 hover:text-sky-900 underline underline-offset-2"
              >
                Kebijakan Privasi
              </a>{' '}
              VentureLedger ERP.
            </span>
          </label>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
            {closable && onClose && (
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md"
              >
                Batal
              </button>
            )}
            <button
              type="submit"
              disabled={submitting || !legalAccepted}
              className="px-5 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-md"
            >
              {submitting ? 'Mendaftarkan...' : 'Simpan & Aktifkan Entitas'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
