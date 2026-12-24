import React, { useEffect, useState } from 'react';
import { CreditCard, ExternalLink, FileDown, FileText, Mail, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { useErp } from '../../context/ErpContext';
import { COMPANY_LEGAL_IDENTITY, LEGAL_ROUTE_LINKS } from '../../data/legal-documents';
import { navigateToPath } from '../../lib/legal-navigation';
import { PRO_MONTHLY_PRICE_IDR, formatSubscriptionExpiryID } from '../../shared/subscription';
import { deriveCoretaxNitku22, formatIDR, normalizeCoretaxTin16 } from '../../shared/erp-engine';
import type { AccountingStandard, EntityType, OwnerTaxType, TaxRegime } from '../../shared/erp-types';

interface CompanySettingsViewProps {
  onOpenNewCompany: () => void;
}

export const CompanySettingsView: React.FC<CompanySettingsViewProps> = ({ onOpenNewCompany }) => {
  const {
    mode,
    companies,
    activeCompany,
    switchCompany,
    owners,
    updateCompany,
    saveOwners,
    subscription,
    openPaywall,
    openMidtransFlowDoc,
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
  const [ownerDrafts, setOwnerDrafts] = useState(
    owners.map((o) => ({
      ownerName: o.ownerName,
      ownerTaxType: o.ownerTaxType,
      npwpOrNik: o.npwpOrNik ?? '',
      role: o.role,
      profitSharePercentage: o.profitSharePercentage,
      capitalContribution: o.capitalContribution,
    })),
  );

  useEffect(() => {
    if (activeCompany) {
      setName(activeCompany.name);
      setEntityType(activeCompany.entityType);
      setAccountingStandard(activeCompany.accountingStandard);
      setTaxRegime(activeCompany.taxRegime);
      setNpwp(activeCompany.npwp);
      setNitku(activeCompany.nitku ?? '');
      setAddress(activeCompany.address);
    }
  }, [activeCompany]);

  useEffect(() => {
    setOwnerDrafts(
      owners.map((o) => ({
        ownerName: o.ownerName,
        ownerTaxType: o.ownerTaxType,
        npwpOrNik: o.npwpOrNik ?? '',
        role: o.role,
        profitSharePercentage: o.profitSharePercentage,
        capitalContribution: o.capitalContribution,
      })),
    );
  }, [owners]);

  const [billingCfg, setBillingCfg] = useState<{
    configured: boolean;
    isProduction: boolean;
    preCommercialMode: boolean;
    configIssue: string | null;
    clientKeyPrefix: string;
    serverKeyValid: boolean;
    clientKeyValid: boolean;
    clientKeyKind: string;
  } | null>(null);

  const [billingFetchError, setBillingFetchError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetch('/api/v1/billing/config')
      .then(async (r) => {
        const raw = await r.text();
        if (!r.ok) {
          throw new Error(`Endpoint /api/v1/billing/config mengembalikan HTTP ${r.status}.`);
        }
        return JSON.parse(raw) as {
          configured?: boolean;
          isProduction?: boolean;
          preCommercialMode?: boolean;
          configIssue?: string | null;
          clientKey?: string;
          serverKeyValid?: boolean;
          clientKeyValid?: boolean;
          clientKeyKind?: string;
        };
      })
      .then((cfg) => {
        if (!cancelled && cfg) {
          const ck = (cfg.clientKey ?? '').trim();
          setBillingCfg({
            configured: Boolean(cfg.configured),
            isProduction: Boolean(cfg.isProduction),
            preCommercialMode: cfg.preCommercialMode === true,
            configIssue: cfg.configIssue ?? null,
            clientKeyPrefix: ck ? `${ck.slice(0, 14)}••••${ck.slice(-4)}` : '',
            serverKeyValid: Boolean(cfg.serverKeyValid),
            clientKeyValid: Boolean(cfg.clientKeyValid),
            clientKeyKind: cfg.clientKeyKind ?? 'EMPTY',
          });
          setBillingFetchError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setBillingFetchError(
            err instanceof Error
              ? err.message
              : 'Endpoint /api/v1/billing/config gagal dijangkau.',
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const tinPreview = normalizeCoretaxTin16(npwp);
  const nitkuPreview = deriveCoretaxNitku22(tinPreview.tin16, nitku);
  const totalPct = ownerDrafts.reduce((s, o) => s + Number(o.profitSharePercentage || 0), 0);

  const handleSaveCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guardProAction('Ubah Profil Badan Usaha')) return;
    try {
      await updateCompany({ name, entityType, accountingStandard, taxRegime, npwp, nitku, address });
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal memperbarui profil.');
    }
  };

  const handleSaveOwners = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guardProAction('Ubah Komposisi Pemilik / Sekutu')) return;
    try {
      await saveOwners(ownerDrafts);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal menyimpan daftar pemilik.');
    }
  };

  return (
    <div className="space-y-6">
      {mode === 'auth' && activeCompany && (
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

      {activeCompany && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
              <FileDown className="w-4 h-4 text-sky-600 shrink-0 mt-0.5 sm:mt-0" />
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-slate-900">
                  Integrasi Pembayaran Midtrans &amp; Dokumen Onboarding
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {billingCfg?.preCommercialMode
                    ? 'Simulasikan alur checkout Midtrans Snap step-by-step dan ekspor dokumen PDF flow transaksi.'
                    : billingCfg?.configured
                    ? `Terhubung ke Midtrans ${billingCfg.isProduction ? 'Production' : 'Sandbox'} Snap menggunakan Server Key & Client Key server.`
                    : 'Mode Midtrans Sandbox aktif — membutuhkan MIDTRANS_SERVER_KEY (SB-Mid-server-...) & MIDTRANS_CLIENT_KEY (SB-Mid-client-...) di Secrets server.'}
                </p>
              </div>
            </div>
            <span
              className={`px-2.5 py-1 text-[11px] font-semibold border rounded whitespace-nowrap shrink-0 self-start sm:self-center ${
                billingCfg?.configured
                  ? 'bg-emerald-100 text-emerald-900 border-emerald-200'
                  : 'bg-amber-100 text-amber-900 border-amber-200'
              }`}
            >
              {billingCfg?.preCommercialMode
                ? 'Mode Pra-Komersial Aktif'
                : billingCfg?.configured
                ? billingCfg.isProduction
                  ? 'Midtrans Production Aktif'
                  : 'Mode Sandbox Aktif'
                : 'Sandbox · Menunggu Kunci'}
            </span>
          </div>
          <div className="p-6 space-y-4">
            {billingFetchError && (
              <div className="p-3.5 rounded-md bg-red-50 border border-red-200 text-xs text-red-900 leading-relaxed">
                <strong>Gangguan API Server Billing:</strong> {billingFetchError} Pastikan fungsi serverless <code className="font-mono">/api</code> dan Environment Variables hosting sudah aktif.
              </div>
            )}
            {billingCfg && !billingCfg.preCommercialMode && billingCfg.configIssue && (
              <div className="p-3.5 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-950 leading-relaxed space-y-2">
                <div>
                  <strong>Status Kredensial Midtrans Sandbox:</strong> {billingCfg.configIssue}
                </div>
                <div className="flex flex-wrap gap-3 text-[11px] pt-1">
                  <span className={billingCfg.serverKeyValid ? 'text-emerald-800 font-semibold' : 'text-red-700 font-semibold'}>
                    MIDTRANS_SERVER_KEY: {billingCfg.serverKeyValid ? '✓ Valid (SB-Mid-server-...)' : '✕ Wajib SB-Mid-server-...'}
                  </span>
                  <span className={billingCfg.clientKeyValid ? 'text-emerald-800 font-semibold' : 'text-red-700 font-semibold'}>
                    MIDTRANS_CLIENT_KEY:{' '}
                    {billingCfg.clientKeyValid
                      ? '✓ Valid (SB-Mid-client-...)'
                      : billingCfg.clientKeyKind === 'SANDBOX_SERVER' || billingCfg.clientKeyKind === 'PRODUCTION_SERVER'
                      ? '✕ Masih berisi Server Key (wajib SB-Mid-client-...)'
                      : '✕ Wajib SB-Mid-client-...'}
                  </span>
                </div>
              </div>
            )}
            {billingCfg && !billingCfg.preCommercialMode && billingCfg.configured && (
              <div className="p-3.5 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong>Client Key Terpasang:</strong>{' '}
                  <code className="font-mono">{billingCfg.clientKeyPrefix}</code>
                </span>
                <span className="font-mono text-[11px] text-emerald-800">
                  Endpoint: {billingCfg.isProduction ? 'app.midtrans.com' : 'app.sandbox.midtrans.com'}
                </span>
              </div>
            )}
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <p className="text-xs text-slate-600 leading-relaxed max-w-2xl">
                {billingCfg?.configured
                  ? 'Klik tombol checkout di samping untuk menguji pembayaran Midtrans Sandbox Snap nyata (QRIS, VA BCA/Mandiri, GoPay, Kartu) setelah masuk dengan Google, atau ekspor dokumen PDF flow transaksi.'
                  : 'Setelah masuk dengan Google dan mengisi Client Key & Server Key Sandbox (SB-Mid-...) di Secrets server, tombol checkout akan membuka popup Midtrans Sandbox Snap secara langsung.'}
              </p>
              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => openPaywall('Checkout Midtrans Sandbox')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md whitespace-nowrap shrink-0"
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  {billingCfg?.configured
                    ? billingCfg.isProduction
                      ? 'Buka Checkout Midtrans Live'
                      : 'Uji Checkout Midtrans Sandbox'
                    : 'Buka Checkout Midtrans'}
                </button>
                <button
                  type="button"
                  onClick={openMidtransFlowDoc}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  Buat Dokumen Flow Transaksi (PDF)
                </button>
              </div>
            </div>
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
          <button
            type="button"
            onClick={onOpenNewCompany}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Daftarkan Entitas Baru
          </button>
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
          </div>
          <button
            type="submit"
            className="px-5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md"
          >
            Simpan Perubahan Profil
          </button>
        </form>
      </section>

      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Komposisi Pemilik / Sekutu</h3>
            <p className="text-xs text-slate-500">
              Total rasio bagi hasil:{' '}
              <span
                className={`font-mono font-semibold ${
                  Math.abs(totalPct - 100) < 0.05 ? 'text-emerald-700' : 'text-red-600'
                }`}
              >
                {totalPct.toFixed(2)}%
              </span>
            </p>
          </div>
          <button
            type="button"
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
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-sky-700 bg-sky-50 hover:bg-sky-100 rounded-md"
          >
            <Plus className="w-3.5 h-3.5" />
            Tambah Pemilik
          </button>
        </div>

        <form onSubmit={handleSaveOwners} className="p-6 space-y-3">
          {ownerDrafts.map((o, idx) => (
            <div key={idx} className="grid grid-cols-12 gap-2.5 items-center">
              <input
                type="text"
                required
                placeholder="Nama pemilik"
                value={o.ownerName}
                onChange={(e) =>
                  setOwnerDrafts((prev) =>
                    prev.map((row, i) => (i === idx ? { ...row, ownerName: e.target.value } : row)),
                  )
                }
                className="col-span-3 px-2.5 py-2 text-xs border border-slate-300 rounded-md"
              />
              <select
                aria-label={`Status pajak ${idx + 1}`}
                value={o.ownerTaxType}
                onChange={(e) =>
                  setOwnerDrafts((prev) =>
                    prev.map((row, i) =>
                      i === idx ? { ...row, ownerTaxType: e.target.value as OwnerTaxType } : row,
                    ),
                  )
                }
                className="col-span-2 px-2 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="WP_OP">WP Orang Pribadi</option>
                <option value="WP_BADAN">WP Badan DN</option>
              </select>
              <input
                type="text"
                placeholder="NIK / NPWP 16 Digit"
                aria-label={`NIK atau NPWP pemilik ${idx + 1}`}
                value={o.npwpOrNik}
                onChange={(e) =>
                  setOwnerDrafts((prev) =>
                    prev.map((row, i) => (i === idx ? { ...row, npwpOrNik: e.target.value } : row)),
                  )
                }
                className="col-span-3 px-2 py-2 text-xs font-mono border border-slate-300 rounded-md"
              />
              <input
                type="text"
                placeholder="Peran"
                value={o.role}
                onChange={(e) =>
                  setOwnerDrafts((prev) =>
                    prev.map((row, i) => (i === idx ? { ...row, role: e.target.value } : row)),
                  )
                }
                className="col-span-2 px-2 py-2 text-xs border border-slate-300 rounded-md"
              />
              <input
                type="number"
                min={0}
                max={100}
                step="0.01"
                aria-label={`Persentase bagi hasil ${idx + 1}`}
                value={o.profitSharePercentage}
                onChange={(e) =>
                  setOwnerDrafts((prev) =>
                    prev.map((row, i) =>
                      i === idx ? { ...row, profitSharePercentage: Number(e.target.value) } : row,
                    ),
                  )
                }
                className="col-span-1 px-2 py-2 text-xs font-mono tabular-nums border border-slate-300 rounded-md"
              />
              <button
                type="button"
                disabled={ownerDrafts.length <= 1}
                aria-label={`Hapus pemilik ${idx + 1}`}
                onClick={() => setOwnerDrafts((prev) => prev.filter((_, i) => i !== idx))}
                className="col-span-1 flex justify-center p-1.5 text-slate-400 hover:text-red-600 disabled:opacity-30"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
          <div className="pt-2">
            <button
              type="submit"
              disabled={Math.abs(totalPct - 100) > 0.05}
              className="px-5 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-md"
            >
              Simpan Komposisi Pemilik
            </button>
          </div>
        </form>
      </section>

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
