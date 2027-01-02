import React, { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, MessageCircle, Save, X } from 'lucide-react';
import { useErp } from '../context/ErpContext';
import {
  buildWaMeUrl,
  buildWaReminderMessage,
  formatDisplayPhoneID,
  normalizeIndonesianPhone,
} from '../shared/billing-docs';
import { formatIDR } from '../shared/erp-engine';
import type { SubLedgerItem } from '../shared/erp-types';

interface WhatsAppReminderModalProps {
  item: SubLedgerItem | null;
  onClose: () => void;
}

export const WhatsAppReminderModal: React.FC<WhatsAppReminderModalProps> = ({
  item,
  onClose,
}) => {
  const { activeCompany, updateReceivablePhone, notify } = useErp();

  const [phoneInput, setPhoneInput] = useState('');
  const [message, setMessage] = useState('');
  const [savingPhone, setSavingPhone] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!item || !activeCompany) return;
    setPhoneInput(item.counterpartyPhone ?? '');
    setCopied(false);
    setMessage(
      buildWaReminderMessage({
        companyName: activeCompany.name,
        customerName: item.counterpartyName,
        invoiceNo: item.referenceNo,
        remainingAmount: item.remainingAmount,
        dueDate: item.dueDate,
        isOverdue: item.isOverdue,
        daysUntilDue: item.daysUntilDue,
        bankName: activeCompany.bankName,
        bankAccountNo: activeCompany.bankAccountNo,
        bankAccountHolder: activeCompany.bankAccountHolder,
      }),
    );
  }, [item, activeCompany]);

  useEffect(() => {
    if (!item) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !savingPhone) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [item, savingPhone, onClose]);

  if (!item || !activeCompany) return null;

  const normalized = normalizeIndonesianPhone(phoneInput);
  const waUrl = normalized ? buildWaMeUrl(normalized, message) : null;
  const phoneChanged = phoneInput.trim() !== (item.counterpartyPhone ?? '').trim();

  const handleSavePhone = async () => {
    if (!normalized) {
      notify('error', 'Masukkan nomor WhatsApp Indonesia yang valid (contoh: 081234567890).');
      return;
    }
    setSavingPhone(true);
    try {
      const saved = await updateReceivablePhone(item.journalId, normalized);
      setPhoneInput(saved);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal menyimpan nomor WhatsApp.');
    } finally {
      setSavingPhone(false);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      notify('success', 'Pesan pengingat tagihan disalin ke clipboard.');
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      notify('error', 'Browser menolak akses salin otomatis. Silakan salin manual dari kotak pesan.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="wa-reminder-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto no-print"
    >
      <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-lg overflow-hidden my-auto">
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <MessageCircle className="w-5 h-5 text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <h3 id="wa-reminder-title" className="text-sm font-semibold truncate">
                Pengingat Tagihan via WhatsApp
              </h3>
              <p className="text-xs text-slate-300 truncate">
                {item.referenceNo} · {item.counterpartyName} · Sisa {formatIDR(item.remainingAmount)}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={savingPhone}
            onClick={onClose}
            aria-label="Tutup dialog WhatsApp"
            className="p-1.5 text-slate-300 hover:text-white rounded-md"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div>
            <label htmlFor="wa-phone-input" className="block text-xs font-medium text-slate-700 mb-1">
              Nomor WhatsApp Pelanggan
            </label>
            <div className="flex gap-2">
              <input
                id="wa-phone-input"
                type="tel"
                placeholder="Mis. 081234567890"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                className="flex-1 min-h-[40px] px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
              />
              {phoneChanged && (
                <button
                  type="button"
                  disabled={savingPhone || !normalized}
                  onClick={() => void handleSavePhone()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-md whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingPhone ? 'Menyimpan...' : 'Simpan No.'}
                </button>
              )}
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              {normalized ? (
                <>
                  Format internasional siap kirim:{' '}
                  <strong className="font-mono text-emerald-700">
                    {formatDisplayPhoneID(normalized)}
                  </strong>
                </>
              ) : (
                'Masukkan nomor aktif pelanggan (format 08xx atau 628xx) untuk mengaktifkan tautan WhatsApp.'
              )}
            </p>
          </div>

          <div>
            <label htmlFor="wa-msg-preview" className="block text-xs font-medium text-slate-700 mb-1">
              Pratinjau Pesan Tagihan (Dapat Diedit)
            </label>
            <textarea
              id="wa-msg-preview"
              rows={8}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full px-3 py-2.5 text-xs border border-slate-300 rounded-md leading-relaxed bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-emerald-700" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copied ? 'Tersalin' : 'Salin Pesan'}
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                Tutup
              </button>
              {waUrl ? (
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    if (phoneChanged && normalized) {
                      void updateReceivablePhone(item.journalId, normalized).catch(() => undefined);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md whitespace-nowrap"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  Buka WhatsApp
                  <ExternalLink className="w-3 h-3" />
                </a>
              ) : (
                <span className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-semibold text-slate-400 bg-slate-100 border border-slate-200 rounded-md whitespace-nowrap cursor-not-allowed">
                  <MessageCircle className="w-3.5 h-3.5" />
                  Isi No. WA Valid
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
