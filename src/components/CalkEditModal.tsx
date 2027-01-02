import React, { useEffect, useState } from 'react';
import { FileText, Save, X } from 'lucide-react';
import { CALK_DEFAULT_ADDITIONAL_NOTES, type CalkCustomFields } from '../shared/calk-builder';

interface CalkEditModalProps {
  open: boolean;
  initialValues: CalkCustomFields;
  defaultSignName: string;
  defaultSignRole: string;
  canPersistToProfile: boolean;
  onClose: () => void;
  onSave: (values: CalkCustomFields) => Promise<void>;
}

export const CalkEditModal: React.FC<CalkEditModalProps> = ({
  open,
  initialValues,
  defaultSignName,
  defaultSignRole,
  canPersistToProfile,
  onClose,
  onSave,
}) => {
  const [form, setForm] = useState<CalkCustomFields>(initialValues);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setForm(initialValues);
      setErrorMsg(null);
    }
  }, [open, initialValues]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    try {
      await onSave({
        businessSector: form.businessSector.trim().slice(0, 160),
        calkAdditionalNotes: form.calkAdditionalNotes.trim().slice(0, 1500),
        calkSignCity: form.calkSignCity.trim().slice(0, 80),
        calkSignName: form.calkSignName.trim().slice(0, 120),
        calkSignRole: form.calkSignRole.trim().slice(0, 100),
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan catatan CALK.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="calk-edit-modal-title"
    >
      <div className="w-full max-w-lg max-h-[90vh] flex flex-col bg-white rounded-xl border border-slate-200 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-sky-500/20 text-sky-300 flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div>
              <h3 id="calk-edit-modal-title" className="text-sm font-semibold leading-tight">
                Sesuaikan Catatan CALK
              </h3>
              <p className="text-[11px] text-slate-300 mt-0.5">
                {canPersistToProfile
                  ? 'Perubahan akan tersimpan ke profil entitas Anda.'
                  : 'Mode Akuntan: perubahan berlaku untuk sesi cetak/ekspor ini.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup form catatan CALK"
            className="p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto p-5 space-y-4">
          {errorMsg && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
              {errorMsg}
            </div>
          )}

          <div>
            <label
              htmlFor="calk-business-sector"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Bidang Usaha Singkat
            </label>
            <input
              id="calk-business-sector"
              type="text"
              maxLength={160}
              value={form.businessSector}
              onChange={(e) => setForm((prev) => ({ ...prev, businessSector: e.target.value }))}
              placeholder="Contoh: Perdagangan Eceran Alat Listrik & Bangunan"
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              Ditampilkan pada Bagian 1 (Informasi Umum Entitas). Kosongkan jika tidak perlu.
            </p>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="calk-additional-notes"
                className="block text-xs font-semibold text-slate-700"
              >
                Catatan Tambahan / Kontinjensi
              </label>
              <span className="text-[10px] font-mono text-slate-400">
                {form.calkAdditionalNotes.length}/1500
              </span>
            </div>
            <textarea
              id="calk-additional-notes"
              rows={4}
              maxLength={1500}
              value={form.calkAdditionalNotes}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, calkAdditionalNotes: e.target.value }))
              }
              placeholder={CALK_DEFAULT_ADDITIONAL_NOTES}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500 resize-y"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              Jika dikosongkan, sistem menampilkan keterangan standar bahwa tidak ada kontinjensi material.
            </p>
          </div>

          <div className="border-t border-slate-200 pt-4 space-y-3">
            <div className="text-xs font-semibold text-slate-800">Blok Penandatanganan</div>

            <div>
              <label
                htmlFor="calk-sign-city"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Kota Penandatanganan
              </label>
              <input
                id="calk-sign-city"
                type="text"
                maxLength={80}
                value={form.calkSignCity}
                onChange={(e) => setForm((prev) => ({ ...prev, calkSignCity: e.target.value }))}
                placeholder="Contoh: Jakarta Selatan"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="calk-sign-name"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Nama Penandatangan
                </label>
                <input
                  id="calk-sign-name"
                  type="text"
                  maxLength={120}
                  value={form.calkSignName}
                  onChange={(e) => setForm((prev) => ({ ...prev, calkSignName: e.target.value }))}
                  placeholder={defaultSignName}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>

              <div>
                <label
                  htmlFor="calk-sign-role"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Jabatan Penandatangan
                </label>
                <input
                  id="calk-sign-role"
                  type="text"
                  maxLength={100}
                  value={form.calkSignRole}
                  onChange={(e) => setForm((prev) => ({ ...prev, calkSignRole: e.target.value }))}
                  placeholder={defaultSignRole}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
            </div>
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors disabled:opacity-60"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md transition-colors disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Menyimpan...' : canPersistToProfile ? 'Simpan Catatan' : 'Terapkan Sementara'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
