import { formatIDR } from './erp-engine';

export type ReceiptPaperWidth = '58mm' | '80mm';

export interface DocumentLineItem {
  sku: string;
  itemName: string;
  qty: number;
  unit: string;
  unitPrice: number;
}

export const RECEIPT_WIDTH_STORAGE_KEY = 'vl_receipt_paper_width_v1';

export function normalizeIndonesianPhone(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let digits = trimmed.replace(/[\s\-().+]/g, '');
  if (!/^[0-9]+$/.test(digits)) {
    digits = digits.replace(/\D/g, '');
  }
  if (!digits) return null;

  if (digits.startsWith('0')) {
    digits = `62${digits.slice(1)}`;
  } else if (digits.startsWith('8')) {
    digits = `62${digits}`;
  }

  if (!digits.startsWith('62') || digits.length < 9 || digits.length > 16) {
    return null;
  }
  return digits;
}

export function formatDisplayPhoneID(raw: string): string {
  const normalized = normalizeIndonesianPhone(raw);
  if (!normalized) return raw.trim();
  return `+${normalized}`;
}

export interface WaReminderParams {
  companyName: string;
  customerName: string;
  invoiceNo: string;
  remainingAmount: number;
  dueDate?: string;
  isOverdue?: boolean;
  daysUntilDue?: number | null;
  bankName?: string;
  bankAccountNo?: string;
  bankAccountHolder?: string;
}

export function buildWaReminderMessage(params: WaReminderParams): string {
  const customer = params.customerName.trim() || 'Bapak/Ibu';
  const company = params.companyName.trim() || 'Perusahaan Kami';
  const amountText = formatIDR(params.remainingAmount);

  const duePart = params.isOverdue && typeof params.daysUntilDue === 'number'
    ? `yang telah melewati jatuh tempo ${Math.abs(params.daysUntilDue)} hari (${params.dueDate || '-'})`
    : params.dueDate
    ? `dengan jatuh tempo pada ${params.dueDate}`
    : '';

  const lines = [
    `Halo ${customer},`,
    '',
    `Kami dari *${company}* ingin mengingatkan tagihan faktur *${params.invoiceNo}* sebesar *${amountText}*${duePart ? ` ${duePart}` : ''}.`,
  ];

  if (params.bankName && params.bankAccountNo) {
    lines.push('');
    lines.push('Pembayaran dapat ditransfer melalui rekening:');
    lines.push(
      `• ${params.bankName}: *${params.bankAccountNo}*${params.bankAccountHolder ? ` a.n. ${params.bankAccountHolder}` : ''}`,
    );
  }

  lines.push('');
  lines.push('Mohon konfirmasi bukti transfer jika sudah dilakukan. Terima kasih atas kerja samanya.');
  return lines.join('\n');
}

export function buildWaMeUrl(phone: string, message: string): string | null {
  const normalized = normalizeIndonesianPhone(phone);
  if (!normalized) return null;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

export function computeReceiptPaymentSummary(params: {
  totalAmount: number;
  paymentMethod: 'CASH' | 'BANK' | 'CREDIT';
  cashReceived?: number;
}): {
  paidAmount: number;
  remainingAmount: number;
  changeAmount: number;
  statusLabel: 'LUNAS' | 'BELUM LUNAS';
} {
  const total = Math.max(0, Math.round(params.totalAmount * 100) / 100);
  if (params.paymentMethod === 'CREDIT') {
    return {
      paidAmount: 0,
      remainingAmount: total,
      changeAmount: 0,
      statusLabel: total > 0 ? 'BELUM LUNAS' : 'LUNAS',
    };
  }
  if (params.paymentMethod === 'CASH') {
    const received =
      typeof params.cashReceived === 'number' && params.cashReceived > 0
        ? Math.round(params.cashReceived * 100) / 100
        : total;
    const change = Math.max(0, Math.round((received - total) * 100) / 100);
    return {
      paidAmount: received,
      remainingAmount: Math.max(0, Math.round((total - received) * 100) / 100),
      changeAmount: change,
      statusLabel: received >= total ? 'LUNAS' : 'BELUM LUNAS',
    };
  }
  return {
    paidAmount: total,
    remainingAmount: 0,
    changeAmount: 0,
    statusLabel: 'LUNAS',
  };
}
