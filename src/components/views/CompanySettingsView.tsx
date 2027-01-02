import React, { useEffect, useState } from 'react';
import { CreditCard, ExternalLink, FileText, Mail, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { useErp } from '../../context/ErpContext';
import { COMPANY_LEGAL_IDENTITY, LEGAL_ROUTE_LINKS } from '../../data/legal-documents';
import { navigateToPath } from '../../lib/legal-navigation';
import { TenantBackupPanel } from '../TenantBackupPanel';
import { PRO_MONTHLY_PRICE_IDR, formatSubscriptionExpiryID } from '../../shared/subscription';
import {
  UNMAPPED_CAPITAL_OWNER_LABEL,
  computeAutoOwnershipPercentages,
  deriveCoretaxNitku22,
  formatIDR,
  normalizeCoretaxTin16,
  type OwnerDraftInput,
} from '../../shared/erp-engine';
import type {
  AccountingStandard,
  EntityType,
  EquityRatioMode,
  OwnerTaxType,
  TaxRegime,
} from '../../shared/erp-types';

interface CompanySettingsViewProps {
  onOpenNewCompany: () => void;
}

export const CompanySettingsView: React.FC<CompanySettingsViewProps> = ({ onOpenNewCompany }) => {
  const {
    mode,
    isCompanyOwner,
    companies,
    activeCompany,
    switchCompany,
    owners,
    effectiveOwners,
    equityRatioMode,
    capitalSummary,
    accounts,
    loadingOwners,
    updateCompany,
    saveOwners,
    submitCapitalContribution,
    subscription,
    openPaywall,
    guardProAction,
    notify,
  } = useErp();

  const [name, setName] = useState(activeCompany?.name ?? '');
  const [entityType, setEntityType] = useState<EntityType>(activeCompany?.entityType ?? 'PT_UMUM');
  const [accountingStandard, setAccountingStandard] = useState<AccountingStandard>(
    activeCompany?.accountingStandard ?? 'SAK_EP',
  );
  const [taxRegime, setTaxRegime] = useState<TaxRegime>(
    activeCompany?.taxRegime ?? 'PPH_BADAN_UMUM',
  );
  const [npwp, setNpwp] = useState(activeCompany?.npwp ?? '');
  const [nitku, setNitku] = useState(activeCompany?.nitku ?? '');
  const [address, setAddress] = useState(activeCompany?.address ?? '');
  const [phone, setPhone] = useState(activeCompany?.phone ?? '');
  const [email, setEmail] = useState(activeCompany?.email ?? '');
  const [bankName, setBankName] = useState(activeCompany?.bankName ?? '');
  const [bankAccountNo, setBankAccountNo] = useState(activeCompany?.bankAccountNo ?? '');
  const [bankAccountHolder, setBankAccountHolder] = useState(activeCompany?.bankAccountHolder ?? '');
  const [invoiceFooter, setInvoiceFooter] = useState(activeCompany?.invoiceFooter ?? '');
  const [ownerDrafts, setOwnerDrafts] = useState<OwnerDraftInput[]>(
    owners.map((o) => ({
      id: o.id,
      ownerName: o.ownerName,
      ownerTaxType: o.ownerTaxType,
      npwpOrNik: o.npwpOrNik ?? '',
      role: o.role,
      profitSharePercentage: o.profitSharePercentage,
      capitalContribution: o.capitalContribution,
    })),
  );

  const [capType, setCapType] = useState<'OPENING' | 'MANUAL'>('OPENING');
  const [capOwnerId, setCapOwnerId] = useState<string>(() => owners[0]?.id ?? '');
  const [capDate, setCapDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [capRefNo, setCapRefNo] = useState(
    () => `MOD-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Date.now().toString().slice(-3)}`,
  );
  const [capCash, setCapCash] = useState('');
  const [capBank, setCapBank] = useState('');
  const [capDesc, setCapDesc] = useState('');
  const [capSubmitting, setCapSubmitting] = useState(false);
  const [togglingRatioMode, setTogglingRatioMode] = useState(false);

  const isAutoRatioMode = equityRatioMode === 'AUTO_FROM_CAPITAL';

  const capCashNum = Math.max(0, Number(capCash) || 0);
  const capBankNum = Math.max(0, Number(capBank) || 0);
  const capTotalNum = capCashNum + capBankNum;
  const capitalAccountName =
    accounts.find((a) => a.code === '3101')?.name ?? 'Modal Disetor Pemegang Saham';

  useEffect(() => {
    if (owners.length === 0) {
      setCapOwnerId('');
      return;
    }
    if (!capOwnerId || !owners.some((o) => o.id === capOwnerId)) {
      setCapOwnerId(owners[0].id);
    }
  }, [owners, capOwnerId]);

  const handleToggleRatioMode = async (nextMode: EquityRatioMode) => {
    if (nextMode === equityRatioMode) return;
    if (!guardProAction('Ubah Metode Perhitungan Rasio Pemilik')) return;
    setTogglingRatioMode(true);
    try {
      await updateCompany({ equityRatioMode: nextMode });
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal mengubah mode rasio kepemilikan.');
    } finally {
      setTogglingRatioMode(false);
    }
  };

  const handlePostCapital = async (e: React.FormEvent) => {
    e.preventDefault();
    const selectedOwner = owners.find((o) => o.id === capOwnerId);
    if (!selectedOwner) {
      notify('error', 'Pilih Pemilik / Pemegang Saham dari Komposisi Pemilik terlebih dahulu.');
      return;
    }
    if (capTotalNum <= 0) {
      notify('error', 'Masukkan nominal setoran Kas (1101) atau Bank (1102) lebih dari Rp 0.');
      return;
    }
    const cleanRef = capRefNo.trim();
    if (cleanRef && cleanRef.length < 2) {
      notify('error', 'No. Bukti minimal 2 karakter.');
      return;
    }
    if (!guardProAction('Catat Saldo Awal & Setoran Modal')) return;
    setCapSubmitting(true);
    try {
      const defaultDesc =
        capType === 'OPENING'
          ? `Saldo awal kas/bank dari modal disetor — ${selectedOwner.ownerName}`
          : `Tambahan setoran modal — ${selectedOwner.ownerName}`;
      await submitCapitalContribution({
        entryDate: capDate,
        referenceNo: capRefNo.trim() || `MOD-${capDate.replace(/-/g, '')}-${Math.floor(100 + Math.random() * 899)}`,
        referenceType: capType,
        cashAmount: capCashNum,
        bankAmount: capBankNum,
        description: capDesc.trim() || defaultDesc,
        ownerId: selectedOwner.id,
        ownerName: selectedOwner.ownerName,
      });
      setCapCash('');
      setCapBank('');
      setCapDesc('');
      setCapRefNo(`MOD-${capDate.replace(/-/g, '')}-${Math.floor(100 + Math.random() * 899)}`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal mencatat setoran modal.');
    } finally {
      setCapSubmitting(false);
    }
  };

  useEffect(() => {
    if (activeCompany) {
      setName(activeCompany.name);
      setEntityType(activeCompany.entityType);
      setAccountingStandard(activeCompany.accountingStandard);
      setTaxRegime(activeCompany.taxRegime);
      setNpwp(activeCompany.npwp);
      setNitku(activeCompany.nitku ?? '');
      setAddress(activeCompany.address);
      setPhone(activeCompany.phone ?? '');
      setEmail(activeCompany.email ?? '');
      setBankName(activeCompany.bankName ?? '');
      setBankAccountNo(activeCompany.bankAccountNo ?? '');
      setBankAccountHolder(activeCompany.bankAccountHolder ?? '');
      setInvoiceFooter(activeCompany.invoiceFooter ?? '');
    }
  }, [activeCompany]);

  useEffect(() => {
    setOwnerDrafts(
      owners.map((o) => ({
        id: o.id,
        ownerName: o.ownerName,
        ownerTaxType: o.ownerTaxType,
        npwpOrNik: o.npwpOrNik ?? '',
        role: o.role,
        profitSharePercentage: o.profitSharePercentage,
        capitalContribution: o.capitalContribution,
      })),
    );
  }, [owners]);

  const draftCapitalAmounts = ownerDrafts.map((o) =>
    o.id ? Number(capitalSummary.byOwnerId[o.id] ?? 0) : 0,
  );
  const autoDraftBreakdown = computeAutoOwnershipPercentages(draftCapitalAmounts);
  const totalDraftPct = isAutoRatioMode
    ? autoDraftBreakdown.percentages.reduce((s, p) => s + p, 0)
    : ownerDrafts.reduce((s, o) => s + (Number(o.profitSharePercentage) || 0), 0);

  const tinPreview = normalizeCoretaxTin16(npwp);
  const nitkuPreview = deriveCoretaxNitku22(tinPreview.tin16, nitku);
  const effectivePctValid = isAutoRatioMode || Math.abs(totalDraftPct - 100) <= 0.05;

  const handleSaveCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isCompanyOwner) return;
    if (!guardProAction('Ubah Profil Badan Usaha')) return;
    try {
      await updateCompany({
        name,
        entityType,
        accountingStandard,
        taxRegime,
        npwp,
        nitku,
        address,
        phone: phone.trim(),
        email: email.trim(),
        bankName: bankName.trim(),
        bankAccountNo: bankAccountNo.trim(),
        bankAccountHolder: bankAccountHolder.trim(),
        invoiceFooter: invoiceFooter.trim(),
      });
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal memperbarui profil.');
    }
  };

  const handleSaveOwners = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guardProAction('Ubah Komposisi Pemilik / Sekutu')) return;
    try {
      const payloadToSave = isAutoRatioMode
        ? ownerDrafts.map((draft, idx) => ({
            ...draft,
            capitalContribution: draftCapitalAmounts[idx] ?? 0,
            profitSharePercentage:
              autoDraftBreakdown.totalCapital > 0
                ? autoDraftBreakdown.percentages[idx] ?? 0
                : Number(draft.profitSharePercentage) || 0,
          }))
        : ownerDrafts.map((draft, idx) => ({
            ...draft,
            capitalContribution: draftCapitalAmounts[idx] ?? 0,
          }));
      await saveOwners(payloadToSave);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal menyimpan daftar pemilik.');
    }
  };

  const effectiveTotalCapitalMapped = effectiveOwners.reduce(
    (s, o) => s + (Number(o.capitalContribution) || 0),
    0,
  );

  return (
    <div className="space-y-6">
      {!isCompanyOwner && (
        <div className="px-4 py-3 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg">
          Profil entitas, manajemen komposisi pemilik, dan penagihan Paket Pro hanya dapat diubah oleh Owner perusahaan.
        </div>
      )}
      {mode === 'auth' && isCompanyOwner && activeCompany && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-6 py-4 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-5 h-5 text-sky-400 shrink-0" />
              <div>
                <h2 className="text-sm font-semibold">Langganan Paket Pro &amp; Penagihan</h2>
                <p className="text-xs text-slate-300 mt-0.5">
                  Paket Pro tunggal Rp150.000 / 30 hari per entitas usaha · Pembayaran via Midtrans
                </p>
              </div>
            </div>
            <span
              className={`px-2.5 py-1 text-[11px] font-semibold rounded ${
                !subscription.isProActive
                  ? 'bg-red-500/20 text-red-200 border border-red-400/40'
                  : subscription.isTrial
                  ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40'
                  : 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/40'
              }`}
            >
              {!subscription.isProActive
                ? 'Expired (Read-Only)'
                : subscription.isTrial
                ? `Uji Coba Gratis · ${subscription.daysLeft} hari tersisa`
                : `Paket Pro Aktif · ${subscription.daysLeft} hari tersisa`}
            </span>
          </div>
          <div className="p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="space-y-1 text-xs text-slate-600">
              <div>
                Entitas Aktif: <strong className="text-slate-900">{activeCompany.name}</strong>
              </div>
              <div>
                Berlaku s.d.:{' '}
                <strong className="font-mono text-slate-900">
                  {formatSubscriptionExpiryID(subscription.expiresAtIso)}
                </strong>
                {subscription.lastOrderId ? (
                  <span className="ml-2 text-slate-500 font-mono">
                    (Ref: {subscription.lastOrderId})
                  </span>
                ) : null}
              </div>
              <p className="text-[11px] text-slate-500">
                Perpanjangan lebih awal otomatis menambahkan +30 hari di atas tanggal berakhir
                saat ini tanpa memotong sisa hari aktif.
              </p>
            </div>
            <button
              type="button"
              onClick={() => openPaywall('Langganan Paket Pro')}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md whitespace-nowrap shrink-0"
            >
              <CreditCard className="w-4 h-4" />
              {subscription.isProActive
                ? `Perpanjang +30 Hari (${formatIDR(PRO_MONTHLY_PRICE_IDR)})`
                : `Aktifkan Paket Pro (${formatIDR(PRO_MONTHLY_PRICE_IDR)})`}
            </button>
          </div>
        </section>
      )}

      <section className="bg-white border border-slate-200 rounded-lg p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Multi-Entitas UMKM Terdaftar
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Kelola beberapa badan usaha sekaligus dalam satu akun (terpisah penuh per perusahaan).
            </p>
          </div>
          {isCompanyOwner && (
            <button
              type="button"
              onClick={onOpenNewCompany}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Daftarkan Entitas Baru
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {companies.map((c) => {
            const active = c.id === activeCompany?.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => switchCompany(c.id)}
                className={`p-4 text-left border rounded-md transition-colors ${
                  active
                    ? 'border-sky-600 bg-sky-50/60'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <div className="text-sm font-semibold text-slate-900 truncate">{c.name}</div>
                <div className="mt-1 text-xs text-slate-600">
                  {c.entityType.replace('_', ' ')} · {c.accountingStandard.replace('_', ' ')}
                </div>
                {active && (
                  <div className="mt-2 text-[11px] font-semibold text-sky-700">Entitas Aktif</div>
                )}
              </button>
            );
          })}
        </div>
      </section>

      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h3 className="text-sm font-semibold text-slate-900">Profil Badan Usaha &amp; Pajak</h3>
        </div>
        <form onSubmit={handleSaveCompany} className="p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="cfg-name" className="block text-xs font-medium text-slate-700 mb-1">
                Nama Entitas
              </label>
              <input
                id="cfg-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="cfg-entity" className="block text-xs font-medium text-slate-700 mb-1">
                Bentuk Badan Usaha
              </label>
              <select
                id="cfg-entity"
                value={entityType}
                onChange={(e) => setEntityType(e.target.value as EntityType)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
              >
                <option value="PT_UMUM">PT Umum</option>
                <option value="PT_PERORANGAN">PT Perorangan</option>
                <option value="CV">CV (Komanditer)</option>
                <option value="FIRMA">Firma (Fa)</option>
              </select>
            </div>
            <div>
              <label htmlFor="cfg-std" className="block text-xs font-medium text-slate-700 mb-1">
                Standar Akuntansi Default
              </label>
              <select
                id="cfg-std"
                value={accountingStandard}
                onChange={(e) => setAccountingStandard(e.target.value as AccountingStandard)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
              >
                <option value="SAK_EMKM">SAK EMKM (Ringkas)</option>
                <option value="SAK_EP">SAK EP (Rinci eks SAK ETAP)</option>
              </select>
            </div>
            <div>
              <label htmlFor="cfg-tax" className="block text-xs font-medium text-slate-700 mb-1">
                Rezim Perpajakan
              </label>
              <select
                id="cfg-tax"
                value={taxRegime}
                onChange={(e) => setTaxRegime(e.target.value as TaxRegime)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
              >
                <option value="UMKM_FINAL_05">PPh Final UMKM 0,5% (PP 55/2022)</option>
                <option value="PPH_BADAN_UMUM">PPh Badan Umum (Pasal 31E / 17)</option>
              </select>
            </div>
            <div>
              <label htmlFor="cfg-npwp" className="block text-xs font-medium text-slate-700 mb-1">
                NPWP Badan (15 atau 16 Digit Coretax)
              </label>
              <input
                id="cfg-npwp"
                type="text"
                value={npwp}
                onChange={(e) => setNpwp(e.target.value)}
                placeholder="Contoh: 09.452.810.3-014.000 atau 16 digit"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
              />
              <p className="mt-1 text-[11px] font-mono text-slate-500">
                TIN Coretax: <strong className="text-slate-800">{tinPreview.tin16}</strong> ·{' '}
                {tinPreview.formattedNote}
              </p>
            </div>
            <div>
              <label htmlFor="cfg-nitku" className="block text-xs font-medium text-slate-700 mb-1">
                NITKU / ID TKU (22 Digit atau 6 Digit Cabang)
              </label>
              <input
                id="cfg-nitku"
                type="text"
                value={nitku}
                onChange={(e) => setNitku(e.target.value)}
                placeholder="Kosongkan untuk Pusat (000000)"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
              />
              <p className="mt-1 text-[11px] font-mono text-slate-500">
                ID TKU XML: <strong className="text-slate-800">{nitkuPreview.nitku22}</strong>
                {nitkuPreview.isDefaultHq ? ' (Kantor Pusat)' : ''}
              </p>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="cfg-addr" className="block text-xs font-medium text-slate-700 mb-1">
                Alamat Kantor / Operasional
              </label>
              <input
                id="cfg-addr"
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>

            <div className="sm:col-span-2 pt-3 border-t border-slate-200">
              <h4 className="text-xs font-semibold text-slate-900">
                Informasi Kontak, Pembayaran &amp; Dokumen Cetak (Invoice A4 &amp; Struk)
              </h4>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Ditampilkan pada kop dokumen cetak dan template pesan tagihan WhatsApp. Kolom kosong
                tidak akan tercetak di dokumen.
              </p>
            </div>

            <div>
              <label htmlFor="cfg-phone" className="block text-xs font-medium text-slate-700 mb-1">
                Telepon / WhatsApp Perusahaan (Opsional)
              </label>
              <input
                id="cfg-phone"
                type="text"
                placeholder="Mis. 081234567890"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="cfg-email" className="block text-xs font-medium text-slate-700 mb-1">
                Email Perusahaan (Opsional)
              </label>
              <input
                id="cfg-email"
                type="email"
                placeholder="finance@perusahaan.co.id"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="cfg-bank-name" className="block text-xs font-medium text-slate-700 mb-1">
                Nama Bank Pembayaran (Opsional)
              </label>
              <input
                id="cfg-bank-name"
                type="text"
                placeholder="Mis. Bank BCA / Mandiri"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="cfg-bank-no" className="block text-xs font-medium text-slate-700 mb-1">
                Nomor Rekening Pembayaran (Opsional)
              </label>
              <input
                id="cfg-bank-no"
                type="text"
                placeholder="Mis. 1234567890"
                value={bankAccountNo}
                onChange={(e) => setBankAccountNo(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="cfg-bank-holder" className="block text-xs font-medium text-slate-700 mb-1">
                Atas Nama Rekening (Opsional)
              </label>
              <input
                id="cfg-bank-holder"
                type="text"
                placeholder="Sesuai nama entitas / pemilik"
                value={bankAccountHolder}
                onChange={(e) => setBankAccountHolder(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="cfg-inv-footer" className="block text-xs font-medium text-slate-700 mb-1">
                Catatan Kaki Struk / Invoice (Opsional)
              </label>
              <input
                id="cfg-inv-footer"
                type="text"
                placeholder="Mis. Barang yang sudah dibeli tidak dapat ditukar."
                value={invoiceFooter}
                onChange={(e) => setInvoiceFooter(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
          </div>
          {isCompanyOwner && (
            <button
              type="submit"
              className="px-5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md"
            >
              Simpan Perubahan Profil
            </button>
          )}
        </form>
      </section>

      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-slate-900">Komposisi Pemilik / Sekutu</h3>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                <span>
                  Total modal terpetakan:{' '}
                  <strong className="font-mono tabular-nums text-slate-900">
                    {formatIDR(effectiveTotalCapitalMapped)}
                  </strong>
                </span>
                <span>
                  Total rasio bagi hasil:{' '}
                  <strong
                    className={`font-mono tabular-nums ${
                      Math.abs(totalDraftPct - 100) <= 0.05
                        ? 'text-emerald-700'
                        : isAutoRatioMode && totalDraftPct === 0
                        ? 'text-amber-700'
                        : 'text-red-600'
                    }`}
                  >
                    {totalDraftPct.toFixed(2)}%
                  </strong>
                </span>
              </div>
            </div>
            <button
              type="button"
              disabled={loadingOwners && ownerDrafts.length === 0}
              onClick={() =>
                setOwnerDrafts((prev) => [
                  ...prev,
                  {
                    ownerName: '',
                    ownerTaxType: 'WP_OP',
                    npwpOrNik: '',
                    role: 'Pemegang Saham',
                    profitSharePercentage: 0,
                    capitalContribution: 0,
                  },
                ])
              }
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 text-sm font-medium text-sky-700 bg-sky-50 hover:bg-sky-100 disabled:opacity-50 rounded-md whitespace-nowrap self-start sm:self-auto"
            >
              <Plus className="w-4 h-4" />
              Tambah Pemilik
            </button>
          </div>

          <div
            role="group"
            aria-label="Metode perhitungan persentase kepemilikan"
            className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-1 bg-slate-100 border border-slate-200 rounded-md"
          >
            <button
              type="button"
              disabled={togglingRatioMode}
              onClick={() => handleToggleRatioMode('AUTO_FROM_CAPITAL')}
              className={`min-h-[40px] px-3 py-2 text-sm font-medium rounded transition-colors text-left sm:text-center ${
                isAutoRatioMode
                  ? 'bg-white text-sky-800 border border-sky-200 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 border border-transparent'
              }`}
            >
              Hitung otomatis dari modal disetor (Rp)
            </button>
            <button
              type="button"
              disabled={togglingRatioMode}
              onClick={() => handleToggleRatioMode('CUSTOM_PERCENT')}
              className={`min-h-[40px] px-3 py-2 text-sm font-medium rounded transition-colors text-left sm:text-center ${
                !isAutoRatioMode
                  ? 'bg-white text-sky-800 border border-sky-200 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 border border-transparent'
              }`}
            >
              Rasio bagi hasil kustom (%)
            </button>
          </div>

          {capitalSummary.totalUnmapped > 0 && (
            <div className="p-3 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-900">
              Terdapat{' '}
              <strong className="font-mono tabular-nums">
                {formatIDR(capitalSummary.totalUnmapped)}
              </strong>{' '}
              setoran modal lama (3101) dengan label{' '}
              <strong>{UNMAPPED_CAPITAL_OWNER_LABEL}</strong> yang belum terpetakan ke pemilik
              tertentu. Nominal tersebut tidak dimasukkan ke perhitungan persentase otomatis hingga
              ada setoran yang dipetakan.
            </div>
          )}
        </div>

        {loadingOwners && ownerDrafts.length === 0 ? (
          <div className="p-6 text-sm text-slate-500">
            Memuat data komposisi pemilik / sekutu...
          </div>
        ) : (
          <form onSubmit={handleSaveOwners} className="p-4 sm:p-6 space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {ownerDrafts.map((o, idx) => {
                const ownerCapital = draftCapitalAmounts[idx] ?? 0;
                const autoPct = autoDraftBreakdown.percentages[idx] ?? 0;
                const effectiveDisplayPct = isAutoRatioMode
                  ? autoPct
                  : Number(o.profitSharePercentage) || 0;

                return (
                  <article
                    key={o.id ?? `draft-${idx}`}
                    className="p-4 border border-slate-200 rounded-lg bg-slate-50/50 space-y-3"
                  >
                    {/* Baris 1: Nama Pemilik (full width) + tombol hapus kanan atas */}
                    <div className="flex items-end gap-2">
                      <div className="flex-1 min-w-0">
                        <label
                          htmlFor={`owner-name-${idx}`}
                          className="block text-sm font-medium text-slate-700 mb-1"
                        >
                          Nama Pemilik
                        </label>
                        <input
                          id={`owner-name-${idx}`}
                          type="text"
                          required
                          placeholder="Nama lengkap pemilik / badan"
                          value={o.ownerName}
                          onChange={(e) =>
                            setOwnerDrafts((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, ownerName: e.target.value } : row,
                              ),
                            )
                          }
                          className="w-full min-h-[40px] px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-md"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={ownerDrafts.length <= 1}
                        aria-label={`Hapus pemilik ${idx + 1}`}
                        onClick={() => setOwnerDrafts((prev) => prev.filter((_, i) => i !== idx))}
                        className="shrink-0 w-10 h-10 flex items-center justify-center text-slate-500 hover:text-red-600 hover:bg-red-50 border border-slate-200 bg-white rounded-md disabled:opacity-35"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Baris 2: Jenis (Orang/Badan) + NIK/NPWP (grid 2 kolom) */}
                    <div className="grid grid-cols-2 gap-3">
                      <div className="min-w-0">
                        <label
                          htmlFor={`owner-type-${idx}`}
                          className="block text-sm font-medium text-slate-700 mb-1"
                        >
                          Jenis
                        </label>
                        <select
                          id={`owner-type-${idx}`}
                          aria-label={`Status pajak ${idx + 1}`}
                          value={o.ownerTaxType}
                          onChange={(e) =>
                            setOwnerDrafts((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? { ...row, ownerTaxType: e.target.value as OwnerTaxType }
                                  : row,
                              ),
                            )
                          }
                          className="w-full min-h-[40px] px-2.5 py-2 text-sm text-slate-900 border border-slate-300 rounded-md bg-white"
                        >
                          <option value="WP_OP">Orang Pribadi</option>
                          <option value="WP_BADAN">Badan DN</option>
                        </select>
                      </div>
                      <div className="min-w-0">
                        <label
                          htmlFor={`owner-nik-${idx}`}
                          className="block text-sm font-medium text-slate-700 mb-1"
                        >
                          NIK / NPWP
                        </label>
                        <input
                          id={`owner-nik-${idx}`}
                          type="text"
                          placeholder="16 digit"
                          aria-label={`NIK atau NPWP pemilik ${idx + 1}`}
                          value={o.npwpOrNik}
                          onChange={(e) =>
                            setOwnerDrafts((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, npwpOrNik: e.target.value } : row,
                              ),
                            )
                          }
                          className="w-full min-h-[40px] px-3 py-2 text-sm font-mono text-slate-900 bg-white border border-slate-300 rounded-md"
                        />
                      </div>
                    </div>

                    {/* Baris 3: Jabatan/Peran + Modal Disetor (Rp) & badge % */}
                    <div className="space-y-3 pt-1">
                      <div>
                        <label
                          htmlFor={`owner-role-${idx}`}
                          className="block text-sm font-medium text-slate-700 mb-1"
                        >
                          Jabatan / Peran
                        </label>
                        <input
                          id={`owner-role-${idx}`}
                          type="text"
                          placeholder="Mis. Direktur / Pemegang Saham"
                          value={o.role}
                          onChange={(e) =>
                            setOwnerDrafts((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, role: e.target.value } : row,
                              ),
                            )
                          }
                          className="w-full min-h-[40px] px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-md"
                        />
                      </div>

                      <div className="p-3 bg-white border border-slate-200 rounded-md flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                        <div className="min-w-0">
                          <span className="block text-xs font-medium text-slate-500">
                            Modal Disetor (Rp)
                          </span>
                          <span className="block text-sm font-semibold font-mono tabular-nums text-slate-900 break-words">
                            {formatIDR(ownerCapital)}
                          </span>
                        </div>

                        {isAutoRatioMode ? (
                          <div className="sm:text-right shrink-0">
                            <span className="block text-xs font-medium text-slate-500">
                              Otomatis
                            </span>
                            <span
                              data-testid={`owner-auto-pct-${idx}`}
                              className="inline-flex items-center px-2.5 py-1 mt-0.5 text-sm font-semibold font-mono tabular-nums text-sky-800 bg-sky-50 border border-sky-200 rounded"
                            >
                              {effectiveDisplayPct.toFixed(2)}%
                            </span>
                          </div>
                        ) : (
                          <div className="sm:w-32 shrink-0">
                            <label
                              htmlFor={`owner-pct-${idx}`}
                              className="block text-xs font-medium text-slate-600 mb-1"
                            >
                              Rasio Kustom (%)
                            </label>
                            <div className="flex items-center gap-1.5">
                              <input
                                id={`owner-pct-${idx}`}
                                type="number"
                                min={0}
                                max={100}
                                step="0.01"
                                aria-label={`Persentase bagi hasil ${idx + 1}`}
                                value={o.profitSharePercentage}
                                onChange={(e) =>
                                  setOwnerDrafts((prev) =>
                                    prev.map((row, i) =>
                                      i === idx
                                        ? { ...row, profitSharePercentage: Number(e.target.value) }
                                        : row,
                                    ),
                                  )
                                }
                                className="w-full min-h-[40px] px-2.5 py-2 text-sm font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-md"
                              />
                              <span className="text-sm font-medium text-slate-600">%</span>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            {!isAutoRatioMode && !effectivePctValid && (
              <p className="text-sm text-red-600">
                Total rasio bagi hasil kustom wajib tepat 100.00% (saat ini{' '}
                {totalDraftPct.toFixed(2)}%).
              </p>
            )}

            <div className="pt-1">
              <button
                type="submit"
                disabled={loadingOwners || !effectivePctValid}
                className="w-full sm:w-auto min-h-[42px] px-5 py-2.5 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-md"
              >
                Simpan Komposisi Pemilik
              </button>
            </div>
          </form>
        )}
      </section>

      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200">
          <h3 className="text-sm font-semibold text-slate-900">
            Saldo Awal &amp; Setoran Modal Pemegang Saham (3101)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Catat saldo awal kas/bank berdasarkan modal disetor atau tambahan modal sesuai prinsip akuntansi double-entry.
          </p>
        </div>

        <form onSubmit={handlePostCapital} className="p-4 sm:p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label htmlFor="cap-type" className="block text-sm font-medium text-slate-700 mb-1">
                Jenis Pencatatan
              </label>
              <select
                id="cap-type"
                value={capType}
                onChange={(e) => setCapType(e.target.value as 'OPENING' | 'MANUAL')}
                className="w-full min-h-[40px] px-3 py-2 text-sm text-slate-900 border border-slate-300 rounded-md bg-white"
              >
                <option value="OPENING">Saldo Awal (Modal Disetor)</option>
                <option value="MANUAL">Tambahan Modal Disetor (Pendanaan)</option>
              </select>
            </div>
            <div>
              <label htmlFor="cap-owner" className="block text-sm font-medium text-slate-700 mb-1">
                Pemilik / Pemegang Saham <span className="text-red-600">*</span>
              </label>
              <select
                id="cap-owner"
                required
                value={capOwnerId}
                onChange={(e) => setCapOwnerId(e.target.value)}
                disabled={owners.length === 0}
                className="w-full min-h-[40px] px-3 py-2 text-sm text-slate-900 border border-slate-300 rounded-md bg-white disabled:bg-slate-100"
              >
                {owners.length === 0 ? (
                  <option value="">Belum ada pemilik tersimpan</option>
                ) : (
                  owners.map((owner) => (
                    <option key={owner.id} value={owner.id}>
                      {owner.ownerName} ({owner.role})
                    </option>
                  ))
                )}
              </select>
            </div>
            <div>
              <label htmlFor="cap-date" className="block text-sm font-medium text-slate-700 mb-1">
                Tanggal
              </label>
              <input
                id="cap-date"
                type="date"
                required
                value={capDate}
                onChange={(e) => setCapDate(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 text-sm font-mono text-slate-900 border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="cap-ref" className="block text-sm font-medium text-slate-700 mb-1">
                No. Bukti
              </label>
              <input
                id="cap-ref"
                type="text"
                required
                minLength={2}
                maxLength={60}
                value={capRefNo}
                onChange={(e) => setCapRefNo(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 text-sm font-mono text-slate-900 border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="cap-cash" className="block text-sm font-medium text-slate-700 mb-1">
                Kas Tunai — 1101 (Rp)
              </label>
              <input
                id="cap-cash"
                type="number"
                min={0}
                placeholder="0"
                value={capCash}
                onChange={(e) => setCapCash(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 text-sm font-mono tabular-nums text-slate-900 border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="cap-bank" className="block text-sm font-medium text-slate-700 mb-1">
                Bank Operasional — 1102 (Rp)
              </label>
              <input
                id="cap-bank"
                type="number"
                min={0}
                placeholder="0"
                value={capBank}
                onChange={(e) => setCapBank(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 text-sm font-mono tabular-nums text-slate-900 border border-slate-300 rounded-md"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <label htmlFor="cap-desc" className="block text-sm font-medium text-slate-700 mb-1">
                Keterangan / Sumber Modal
              </label>
              <input
                id="cap-desc"
                type="text"
                placeholder="Mis. Setoran modal awal pemegang saham"
                value={capDesc}
                onChange={(e) => setCapDesc(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 text-sm text-slate-900 border border-slate-300 rounded-md"
              />
            </div>
          </div>

          {capTotalNum > 0 && (
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md text-xs font-mono tabular-nums text-slate-700 flex flex-wrap gap-x-4 gap-y-1">
              {capCashNum > 0 && <span>(D) 1101 Kas Operasional {formatIDR(capCashNum)}</span>}
              {capBankNum > 0 && <span>(D) 1102 Bank Operasional {formatIDR(capBankNum)}</span>}
              <span className="text-sky-800 font-semibold">
                (K) 3101 {capitalAccountName} {formatIDR(capTotalNum)}
              </span>
            </div>
          )}

          <button
            type="submit"
            disabled={capSubmitting || capTotalNum <= 0 || !capOwnerId}
            className="w-full sm:w-auto min-h-[42px] px-5 py-2.5 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-md"
          >
            {capSubmitting
              ? 'Memposting Jurnal...'
              : capType === 'OPENING'
              ? 'Posting Saldo Awal Modal'
              : 'Posting Tambahan Modal'}
          </button>
        </form>

        <div className="border-t border-slate-200 px-4 sm:px-6 py-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
              Riwayat Setoran Modal Tercatat (3101)
            </h4>
            <span className="text-xs font-mono tabular-nums text-slate-700">
              Total: <strong>{formatIDR(capitalSummary.totalAll)}</strong>
            </span>
          </div>

          {capitalSummary.entries.length === 0 ? (
            <p className="text-xs text-slate-500">
              Belum ada transaksi saldo awal atau tambahan modal disetor (3101).
            </p>
          ) : (
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-md overflow-hidden">
              {capitalSummary.entries.slice(0, 10).map((item) => (
                <div
                  key={item.journalId}
                  className="p-3 bg-white flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-slate-500">{item.entryDate}</span>
                      <span className="font-mono font-semibold text-slate-800">
                        {item.referenceNo}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded border text-[11px] font-medium ${
                          item.isMapped
                            ? 'bg-sky-50 border-sky-200 text-sky-800'
                            : 'bg-amber-50 border-amber-200 text-amber-800'
                        }`}
                      >
                        {item.ownerName}
                      </span>
                    </div>
                    <p className="text-slate-600 break-words">{item.description}</p>
                  </div>
                  <div className="sm:text-right shrink-0">
                    <div className="text-sm font-semibold font-mono tabular-nums text-slate-900">
                      {formatIDR(item.totalAmount)}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                      {item.referenceType === 'OPENING' ? 'Saldo Awal' : 'Tambahan Modal'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <TenantBackupPanel />

      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center gap-2">
          <FileText className="w-4 h-4 text-sky-600 shrink-0" />
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Legalitas Layanan, Privasi &amp; Penghapusan Data (UU PDP)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Dikelola oleh {COMPANY_LEGAL_IDENTITY.companyLegalName} · {COMPANY_LEGAL_IDENTITY.address}
            </p>
          </div>
        </div>
        <div className="p-6 space-y-5">
          <div className="flex flex-wrap gap-2.5">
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
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md whitespace-nowrap"
              >
                <span>{link.shortLabel}</span>
                <ExternalLink className="w-3 h-3 text-slate-500" />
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
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-md whitespace-nowrap"
            >
              <span>Dokumen Legalitas Lengkap (PDF)</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>

          <div className="p-4 rounded-md bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="space-y-1 text-xs text-slate-700 leading-relaxed">
              <div className="font-semibold text-slate-900">
                Hak Subjek Data &amp; Penghapusan Akun (UU PDP No. 27 Tahun 2022)
              </div>
              <p>
                Anda berhak mengakses, mengunduh salinan laporan pembukuan, menarik persetujuan, atau
                mengajukan penghapusan akun beserta seluruh data pembukuan kapan saja melalui email ke{' '}
                <strong className="text-slate-900">{COMPANY_LEGAL_IDENTITY.email}</strong> atau
                WhatsApp{' '}
                <strong className="text-slate-900">{COMPANY_LEGAL_IDENTITY.whatsappRaw}</strong>.
              </p>
            </div>
            <a
              href={`mailto:${COMPANY_LEGAL_IDENTITY.email}?subject=${encodeURIComponent(
                `Permohonan Penghapusan Akun & Data UU PDP — ${activeCompany?.name ?? 'VentureLedger ERP'}`,
              )}`}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-900 bg-white hover:bg-slate-100 border border-slate-300 rounded-md whitespace-nowrap shrink-0"
            >
              <Mail className="w-3.5 h-3.5" />
              Ajukan Penghapusan Data
            </a>
          </div>
        </div>
      </section>
    </div>
  );
};
