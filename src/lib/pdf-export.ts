import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { STOCK_REASON_LABELS, formatIDR } from '../shared/erp-engine';
import type {
  BalanceSheetReport,
  CompanyProfile,
  DailyStockMutationReport,
  FiscalReconciliationResult,
  IncomeStatementReport,
  PaymentMethod,
  ResolvedReportPeriod,
} from '../shared/erp-types';

type JsPdfWithAutoTable = jsPDF & {
  lastAutoTable?: { finalY: number };
};

const BRAND_SLATE: [number, number, number] = [15, 23, 42];
const BRAND_SKY: [number, number, number] = [2, 132, 199];
const TEXT_MUTED: [number, number, number] = [100, 116, 139];
const SURFACE_ALT: [number, number, number] = [248, 250, 252];
const BORDER_COLOR: [number, number, number] = [226, 232, 240];
const TOTAL_BG: [number, number, number] = [241, 245, 249];
const SUCCESS_TEXT: [number, number, number] = [4, 120, 87];
const DANGER_TEXT: [number, number, number] = [185, 28, 28];

function safeSlug(text: string): string {
  return text
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'VentureLedger';
}

function formatPrintDate(): string {
  return new Date().toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
}

function drawReportHeader(
  doc: jsPDF,
  title: string,
  subtitle: string,
  metaLines: string[],
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;

  // Top slate brand bar
  doc.setFillColor(...BRAND_SLATE);
  doc.rect(0, 0, pageWidth, 24, 'F');

  // Accent sky underline
  doc.setFillColor(...BRAND_SKY);
  doc.rect(0, 24, pageWidth, 1.5, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('VentureLedger ERP', margin, 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text('by VentureAM Group', margin, 16.5);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(8.5);
  doc.text(`Dicetak: ${formatPrintDate()}`, pageWidth - margin, 11, { align: 'right' });
  doc.setTextColor(186, 230, 253);
  doc.text('SAK EMKM · SAK EP · Coretax Ready', pageWidth - margin, 16.5, { align: 'right' });

  // Report title block
  let y = 34;
  doc.setTextColor(...BRAND_SLATE);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(title, margin, y);

  y += 5.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(...TEXT_MUTED);
  doc.text(subtitle, margin, y);

  if (metaLines.length > 0) {
    y += 5;
    doc.setFontSize(8.5);
    doc.text(metaLines.join('   |   '), margin, y);
  }

  y += 4;
  doc.setDrawColor(...BORDER_COLOR);
  doc.setLineWidth(0.3);
  doc.line(margin, y, pageWidth - margin, y);

  return y + 6;
}

function drawCompanyIdentityBlock(
  doc: jsPDF,
  company: CompanyProfile,
  startY: number,
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  const npwpText = company.npwp?.trim() ? company.npwp.trim() : 'Belum diisi';
  const addressText = company.address?.trim() ? company.address.trim() : 'Belum diisi';
  const entityLabel = company.entityType.replace('_', ' ');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const addressLines = doc.splitTextToSize(`Alamat: ${addressText}`, contentWidth - 8) as string[];
  const boxHeight = 14 + addressLines.length * 4.2;

  doc.setFillColor(...SURFACE_ALT);
  doc.setDrawColor(...BORDER_COLOR);
  doc.setLineWidth(0.25);
  doc.roundedRect(margin, startY - 1, contentWidth, boxHeight, 1.5, 1.5, 'FD');

  doc.setTextColor(...BRAND_SLATE);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(`Nama Bisnis: ${company.name}`, margin + 4, startY + 4.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...TEXT_MUTED);
  doc.text(`NPWP: ${npwpText}   |   Bentuk Usaha: ${entityLabel}`, margin + 4, startY + 9.5);
  doc.text(addressLines, margin + 4, startY + 14);

  return startY + boxHeight + 4;
}

function drawPageFooters(doc: jsPDF, footerLeft: string): void {
  const totalPages = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;

  for (let i = 1; i <= totalPages; i += 1) {
    doc.setPage(i);
    doc.setDrawColor(...BORDER_COLOR);
    doc.setLineWidth(0.25);
    doc.line(margin, pageHeight - 12, pageWidth - margin, pageHeight - 12);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...TEXT_MUTED);
    doc.text(footerLeft, margin, pageHeight - 7);
    doc.text(`Halaman ${i} dari ${totalPages}`, pageWidth - margin, pageHeight - 7, {
      align: 'right',
    });
  }
}

function triggerPdfDownload(doc: jsPDF, fileName: string): void {
  // Using jsPDF save() triggers a direct Blob download on desktop & mobile browsers
  // without opening window.print() or popup dialogs.
  doc.save(fileName);
}

export function downloadIncomeStatementPdf(
  company: CompanyProfile,
  report: IncomeStatementReport,
  fiscalYear: number,
  periodInfo?: Pick<ResolvedReportPeriod, 'label' | 'startDate' | 'endDate' | 'periodSlug'>,
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' }) as JsPdfWithAutoTable;
  const standardLabel = report.standard.replace('_', ' ');
  const periodLabel = periodInfo?.label ?? `Tahun Buku ${fiscalYear}`;
  const periodRange = `${periodInfo?.startDate ?? report.startDate} s.d. ${periodInfo?.endDate ?? report.endDate}`;
  const periodSlug = periodInfo?.periodSlug ?? String(fiscalYear);

  const meta = [
    `Periode: ${periodLabel} (${periodRange})`,
    `Standar: ${standardLabel}`,
  ];

  let startY = drawReportHeader(
    doc,
    `Laporan Laba Rugi - ${periodLabel}`,
    company.name,
    meta,
  );
  startY = drawCompanyIdentityBlock(doc, company, startY);

  const bodyRows = report.lines.map((line) => [
    line.reportCode,
    line.lineItem,
    line.category,
    line.category === 'REVENUE' ? formatIDR(line.amount) : formatIDR(-Math.abs(line.amount)),
  ]);

  autoTable(doc, {
    startY,
    head: [['Kode', 'Pos Laporan Keuangan', 'Kategori', 'Nominal (Rp)']],
    body: bodyRows,
    foot: [
      ['', 'Laba Kotor (Pendapatan - HPP)', '', formatIDR(report.grossProfit)],
      ['', 'Laba Bersih Komersial Sebelum Pajak', '', formatIDR(report.netProfitBeforeTax)],
    ],
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 9,
      cellPadding: 3,
      lineColor: BORDER_COLOR,
      lineWidth: 0.2,
      textColor: BRAND_SLATE,
    },
    headStyles: {
      fillColor: BRAND_SLATE,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    footStyles: {
      fillColor: TOTAL_BG,
      textColor: BRAND_SLATE,
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: SURFACE_ALT,
    },
    columnStyles: {
      0: { cellWidth: 22 },
      2: { cellWidth: 28 },
      3: { cellWidth: 46, halign: 'right' },
    },
    didParseCell(data) {
      if (data.section === 'foot' && data.column.index === 3) {
        data.cell.styles.halign = 'right';
      }
      if (data.section === 'foot' && data.row.index === 1) {
        data.cell.styles.fontSize = 9.5;
      }
    },
  });

  drawPageFooters(doc, `${company.name} | Laporan Laba Rugi ${periodLabel} (${standardLabel})`);
  triggerPdfDownload(
    doc,
    `Laporan_Laba_Rugi_${safeSlug(company.name)}_${safeSlug(periodSlug)}.pdf`,
  );
}

export function downloadBalanceSheetPdf(
  company: CompanyProfile,
  report: BalanceSheetReport,
  periodInfo?: Pick<ResolvedReportPeriod, 'label' | 'startDate' | 'endDate' | 'periodSlug'>,
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' }) as JsPdfWithAutoTable;
  const standardLabel = report.standard.replace('_', ' ');
  const periodLabel = periodInfo?.label ?? `Per ${report.asOfDate}`;
  const periodSlug = periodInfo?.periodSlug ?? report.asOfDate;

  const meta = [
    `Periode: ${periodLabel}`,
    `Posisi Per: ${report.asOfDate}`,
    `Standar: ${standardLabel}`,
  ];

  let y = drawReportHeader(
    doc,
    `Laporan Posisi Keuangan (Neraca) - ${periodLabel}`,
    company.name,
    meta,
  );
  y = drawCompanyIdentityBlock(doc, company, y);

  // Status badge text line
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...(report.isBalanced ? SUCCESS_TEXT : DANGER_TEXT));
  doc.text(
    report.isBalanced
      ? 'Status Neraca: Seimbang (Total Aset = Total Liabilitas + Ekuitas)'
      : `Perhatian: Neraca memiliki selisih ${formatIDR(report.difference)}`,
    14,
    y,
  );
  y += 5;

  // Aset Table
  autoTable(doc, {
    startY: y,
    head: [['Kode', 'ASET', 'Saldo (Rp)']],
    body: report.assets.map((r) => [r.reportCode, r.lineItem, formatIDR(r.amount)]),
    foot: [['', 'TOTAL ASET', formatIDR(report.totalAssets)]],
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 9,
      cellPadding: 2.8,
      lineColor: BORDER_COLOR,
      lineWidth: 0.2,
      textColor: BRAND_SLATE,
    },
    headStyles: { fillColor: BRAND_SLATE, textColor: [255, 255, 255], fontStyle: 'bold' },
    footStyles: { fillColor: TOTAL_BG, textColor: BRAND_SLATE, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: SURFACE_ALT },
    columnStyles: {
      0: { cellWidth: 24 },
      2: { cellWidth: 48, halign: 'right' },
    },
    didParseCell(data) {
      if (data.section === 'foot' && data.column.index === 2) {
        data.cell.styles.halign = 'right';
      }
    },
  });

  y = (doc.lastAutoTable?.finalY ?? y) + 7;

  // Liabilitas Table
  const liabBody =
    report.liabilities.length > 0
      ? report.liabilities.map((r) => [r.reportCode, r.lineItem, formatIDR(r.amount)])
      : [['-', 'Tidak ada saldo liabilitas', formatIDR(0)]];

  autoTable(doc, {
    startY: y,
    head: [['Kode', 'LIABILITAS', 'Saldo (Rp)']],
    body: liabBody,
    foot: [['', 'Total Liabilitas', formatIDR(report.totalLiabilities)]],
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 9,
      cellPadding: 2.8,
      lineColor: BORDER_COLOR,
      lineWidth: 0.2,
      textColor: BRAND_SLATE,
    },
    headStyles: { fillColor: BRAND_SLATE, textColor: [255, 255, 255], fontStyle: 'bold' },
    footStyles: { fillColor: TOTAL_BG, textColor: BRAND_SLATE, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: SURFACE_ALT },
    columnStyles: {
      0: { cellWidth: 24 },
      2: { cellWidth: 48, halign: 'right' },
    },
    didParseCell(data) {
      if (data.section === 'foot' && data.column.index === 2) {
        data.cell.styles.halign = 'right';
      }
    },
  });

  y = (doc.lastAutoTable?.finalY ?? y) + 7;

  // Ekuitas Table
  autoTable(doc, {
    startY: y,
    head: [['Kode', 'EKUITAS', 'Saldo (Rp)']],
    body: report.equity.map((r) => [r.reportCode, r.lineItem, formatIDR(r.amount)]),
    foot: [
      ['', 'Total Ekuitas', formatIDR(report.totalEquity)],
      ['', 'TOTAL LIABILITAS & EKUITAS', formatIDR(report.totalLiabilitiesAndEquity)],
    ],
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 9,
      cellPadding: 2.8,
      lineColor: BORDER_COLOR,
      lineWidth: 0.2,
      textColor: BRAND_SLATE,
    },
    headStyles: { fillColor: BRAND_SLATE, textColor: [255, 255, 255], fontStyle: 'bold' },
    footStyles: { fillColor: TOTAL_BG, textColor: BRAND_SLATE, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: SURFACE_ALT },
    columnStyles: {
      0: { cellWidth: 24 },
      2: { cellWidth: 48, halign: 'right' },
    },
    didParseCell(data) {
      if (data.section === 'foot' && data.column.index === 2) {
        data.cell.styles.halign = 'right';
      }
    },
  });

  drawPageFooters(doc, `${company.name} | Neraca ${periodLabel} per ${report.asOfDate} (${standardLabel})`);
  triggerPdfDownload(
    doc,
    `Neraca_${safeSlug(company.name)}_${safeSlug(periodSlug)}.pdf`,
  );
}

export function downloadCoretaxPdf(
  company: CompanyProfile,
  recon: FiscalReconciliationResult,
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' }) as JsPdfWithAutoTable;
  const meta = [
    `Tahun Pajak: ${recon.fiscalYear}`,
    `Dasar Tarif: ${recon.appliedRule}`,
  ];
  if (company.npwp) meta.push(`NPWP: ${company.npwp}`);

  const startY = drawReportHeader(
    doc,
    'Kertas Kerja Rekonsiliasi Fiskal Otomatis (Coretax Ready)',
    company.name,
    meta,
  );

  const totalNetCorr = recon.totalPositiveCorrection - recon.totalNegativeCorrection;

  autoTable(doc, {
    startY,
    head: [['Kode', 'Akun Laporan Keuangan', 'Komersial (Rp)', 'Koreksi (+/-)', 'Fiskal (Rp)', 'Dasar Pasal Otomatis']],
    body: recon.worksheet.map((row) => {
      const net = row.positiveCorrection - row.negativeCorrection;
      return [
        row.code,
        row.accountName,
        formatIDR(row.commercial),
        net === 0 ? '0' : formatIDR(net, true),
        formatIDR(row.fiscal),
        row.legalCitation,
      ];
    }),
    foot: [
      [
        '',
        'Penghasilan Neto Fiskal -> PPh Terutang',
        formatIDR(recon.commercialNetProfit),
        formatIDR(totalNetCorr, true),
        formatIDR(recon.fiscalNetProfit),
        `PPh Terutang: ${formatIDR(recon.taxPayable)}`,
      ],
    ],
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8.5,
      cellPadding: 2.6,
      lineColor: BORDER_COLOR,
      lineWidth: 0.2,
      textColor: BRAND_SLATE,
    },
    headStyles: { fillColor: BRAND_SLATE, textColor: [255, 255, 255], fontStyle: 'bold' },
    footStyles: { fillColor: TOTAL_BG, textColor: BRAND_SLATE, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: SURFACE_ALT },
    columnStyles: {
      0: { cellWidth: 18 },
      2: { cellWidth: 34, halign: 'right' },
      3: { cellWidth: 32, halign: 'right' },
      4: { cellWidth: 34, halign: 'right' },
      5: { cellWidth: 72 },
    },
    didParseCell(data) {
      if (data.section === 'foot' && (data.column.index === 2 || data.column.index === 3 || data.column.index === 4)) {
        data.cell.styles.halign = 'right';
      }
      if (data.section === 'body' && data.column.index === 3) {
        const raw = String(data.cell.raw ?? '');
        if (raw.startsWith('+')) data.cell.styles.textColor = DANGER_TEXT;
        if (raw.startsWith('-')) data.cell.styles.textColor = SUCCESS_TEXT;
      }
    },
  });

  const afterTableY = (doc.lastAutoTable?.finalY ?? startY) + 7;
  autoTable(doc, {
    startY: afterTableY,
    head: [['Ringkasan Kewajiban Pajak & Basis Dividen', 'Nominal (Rp)']],
    body: [
      ['PPh Terutang Tahun Berjalan', formatIDR(recon.taxPayable)],
      ['PPh Pasal 29 Kurang Bayar', formatIDR(recon.pph29Underpayment)],
      ['Laba Bersih Setelah Pajak (Basis Dividen V-Equity)', formatIDR(recon.netProfitAfterTaxForDividend)],
    ],
    theme: 'grid',
    tableWidth: 145,
    styles: {
      font: 'helvetica',
      fontSize: 8.5,
      cellPadding: 2.5,
      lineColor: BORDER_COLOR,
      lineWidth: 0.2,
      textColor: BRAND_SLATE,
    },
    headStyles: { fillColor: BRAND_SKY, textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: { 1: { cellWidth: 48, halign: 'right', fontStyle: 'bold' } },
  });

  drawPageFooters(doc, `${company.name} · V-Tax Auto-Fiscal Engine · Tahun Pajak ${recon.fiscalYear}`);
  triggerPdfDownload(
    doc,
    `Kertas_Kerja_Coretax_${safeSlug(company.name)}_${recon.fiscalYear}.pdf`,
  );
}

export function downloadStockMutationPdf(
  company: CompanyProfile,
  report: DailyStockMutationReport,
  startDate: string,
  endDate: string,
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' }) as JsPdfWithAutoTable;
  const startY = drawReportHeader(
    doc,
    'Laporan Mutasi Stok Harian',
    company.name,
    [
      `Periode: ${startDate} s.d. ${endDate}`,
      `Total Masuk: +${report.totalQtyIn.toLocaleString('id-ID')} unit (${formatIDR(report.totalValueIn)})`,
      `Total Keluar: -${report.totalQtyOut.toLocaleString('id-ID')} unit (${formatIDR(report.totalValueOut)})`,
      `Frekuensi: ${report.totalTransactions} transaksi`,
    ],
  );

  let y = startY;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...BRAND_SLATE);
  doc.text('1. Rekap Mutasi Stok Harian', 14, y);
  y += 3;

  autoTable(doc, {
    startY: y,
    head: [[
      'Tanggal',
      'SKU',
      'Nama Barang',
      'Stok Awal',
      'Masuk (+)',
      'Keluar (-)',
      'Stok Akhir',
      'Nilai Masuk',
      'Nilai Keluar',
    ]],
    body:
      report.rows.length > 0
        ? report.rows.map((r) => [
            r.date,
            r.sku,
            r.itemName,
            `${r.openingStock} ${r.unit}`,
            r.qtyIn > 0 ? `+${r.qtyIn}` : '0',
            r.qtyOut > 0 ? `-${r.qtyOut}` : '0',
            `${r.closingStock} ${r.unit}`,
            r.valueIn > 0 ? formatIDR(r.valueIn) : '-',
            r.valueOut > 0 ? formatIDR(r.valueOut) : '-',
          ])
        : [['-', '-', 'Tidak ada pergerakan stok pada periode ini', '-', '-', '-', '-', '-', '-']],
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8,
      cellPadding: 2.3,
      lineColor: BORDER_COLOR,
      lineWidth: 0.2,
      textColor: BRAND_SLATE,
    },
    headStyles: { fillColor: BRAND_SLATE, textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: SURFACE_ALT },
    columnStyles: {
      0: { cellWidth: 22 },
      1: { cellWidth: 20 },
      3: { cellWidth: 22, halign: 'right' },
      4: { cellWidth: 18, halign: 'right' },
      5: { cellWidth: 18, halign: 'right' },
      6: { cellWidth: 22, halign: 'right', fontStyle: 'bold' },
      7: { cellWidth: 32, halign: 'right' },
      8: { cellWidth: 32, halign: 'right' },
    },
  });

  y = (doc.lastAutoTable?.finalY ?? y) + 8;
  if (y > doc.internal.pageSize.getHeight() - 35) {
    doc.addPage();
    y = 18;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...BRAND_SLATE);
  doc.text('2. Rincian Transaksi Mutasi Stok', 14, y);
  y += 3;

  autoTable(doc, {
    startY: y,
    head: [[
      'Tanggal',
      'No. Bukti',
      'SKU',
      'Barang',
      'Arah / Jenis',
      'Qty',
      'Harga Pokok',
      'Total Nilai',
      'Saldo Akhir',
    ]],
    body:
      report.movements.length > 0
        ? report.movements.map((m) => [
            m.movementDate,
            m.referenceNo,
            m.sku,
            m.itemName,
            `${m.direction === 'IN' ? 'Masuk' : 'Keluar'} (${STOCK_REASON_LABELS[m.reason] ?? m.reason})`,
            `${m.direction === 'IN' ? '+' : '-'}${m.qty} ${m.unit}`,
            formatIDR(m.unitCost),
            formatIDR(m.totalValue),
            `${m.balanceAfter} ${m.unit}`,
          ])
        : [['-', '-', '-', 'Belum ada rincian transaksi mutasi', '-', '-', '-', '-', '-']],
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.8,
      cellPadding: 2.2,
      lineColor: BORDER_COLOR,
      lineWidth: 0.2,
      textColor: BRAND_SLATE,
    },
    headStyles: { fillColor: BRAND_SKY, textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: SURFACE_ALT },
    columnStyles: {
      0: { cellWidth: 21 },
      1: { cellWidth: 26 },
      2: { cellWidth: 19 },
      5: { cellWidth: 20, halign: 'right' },
      6: { cellWidth: 27, halign: 'right' },
      7: { cellWidth: 28, halign: 'right' },
      8: { cellWidth: 22, halign: 'right', fontStyle: 'bold' },
    },
  });

  drawPageFooters(doc, `${company.name} · Laporan Mutasi Stok (${startDate} s.d. ${endDate})`);
  triggerPdfDownload(
    doc,
    `Mutasi_Stok_${safeSlug(company.name)}_${startDate}_${endDate}.pdf`,
  );
}

export interface SalesInvoicePdfLine {
  sku: string;
  itemName: string;
  qty: number;
  unit: string;
  unitPrice: number;
}

export interface SalesInvoicePdfData {
  invoiceNo: string;
  entryDate: string;
  paymentMethod: PaymentMethod;
  customerNote?: string;
  lines: SalesInvoicePdfLine[];
  totalAmount?: number;
}

const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  BANK: 'Transfer Bank',
  CASH: 'Kas Tunai',
  CREDIT: 'Kredit / Piutang',
};

export function downloadSalesInvoicePdf(
  company: CompanyProfile,
  invoice: SalesInvoicePdfData,
): string {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' }) as JsPdfWithAutoTable;
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;

  // Top business banner
  doc.setFillColor(...BRAND_SLATE);
  doc.rect(0, 0, pageWidth, 28, 'F');
  doc.setFillColor(...BRAND_SKY);
  doc.rect(0, 28, pageWidth, 1.5, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(company.name || 'VentureLedger ERP', margin, 11.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(203, 213, 225);
  const companyDetails = [company.entityType.replace('_', ' ')];
  if (company.npwp) companyDetails.push(`NPWP: ${company.npwp}`);
  doc.text(companyDetails.join('  ·  '), margin, 17);
  if (company.address) {
    const addr = doc.splitTextToSize(company.address, 115) as string[];
    doc.text(addr[0], margin, 22);
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('INVOICE PENJUALAN', pageWidth - margin, 12, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(186, 230, 253);
  doc.text(invoice.invoiceNo, pageWidth - margin, 17.5, { align: 'right' });
  doc.setTextColor(226, 232, 240);
  doc.setFontSize(8);
  doc.text(`Tanggal: ${invoice.entryDate}`, pageWidth - margin, 22.5, { align: 'right' });

  // Meta info box
  const isPaid = invoice.paymentMethod !== 'CREDIT';
  let y = 37;
  doc.setFillColor(...SURFACE_ALT);
  doc.setDrawColor(...BORDER_COLOR);
  doc.setLineWidth(0.25);
  doc.roundedRect(margin, y, pageWidth - margin * 2, 22, 1.5, 1.5, 'FD');

  doc.setTextColor(...TEXT_MUTED);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text('KEPADA / PELANGGAN', margin + 4, y + 6);
  doc.setTextColor(...BRAND_SLATE);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  const custText = (invoice.customerNote || '').trim() || 'Pelanggan Umum';
  const custLines = doc.splitTextToSize(custText, 95) as string[];
  doc.text(custLines.slice(0, 2), margin + 4, y + 11.5);

  const rightColX = pageWidth / 2 + 12;
  doc.setTextColor(...TEXT_MUTED);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text('METODE PEMBAYARAN', rightColX, y + 6);
  doc.setTextColor(...BRAND_SLATE);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(PAYMENT_METHOD_LABELS[invoice.paymentMethod], rightColX, y + 11.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...(isPaid ? SUCCESS_TEXT : DANGER_TEXT));
  doc.text(isPaid ? 'STATUS: LUNAS' : 'STATUS: BELUM LUNAS (PIUTANG)', rightColX, y + 17);

  y += 28;

  const computedTotal = invoice.lines.reduce((s, l) => s + l.qty * l.unitPrice, 0);
  const finalTotal = typeof invoice.totalAmount === 'number' && invoice.totalAmount > 0
    ? invoice.totalAmount
    : computedTotal;

  const bodyRows = invoice.lines.map((line, idx) => [
    String(idx + 1),
    line.sku || '-',
    line.itemName || '-',
    line.qty.toLocaleString('id-ID'),
    line.unit || 'Pcs',
    formatIDR(line.unitPrice),
    formatIDR(line.qty * line.unitPrice),
  ]);

  autoTable(doc, {
    startY: y,
    head: [['No', 'SKU', 'Deskripsi Barang', 'Qty', 'Satuan', 'Harga Satuan', 'Subtotal (Rp)']],
    body: bodyRows,
    foot: [['', '', '', '', '', 'TOTAL TAGIHAN', formatIDR(finalTotal)]],
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 9,
      cellPadding: 3,
      lineColor: BORDER_COLOR,
      lineWidth: 0.2,
      textColor: BRAND_SLATE,
    },
    headStyles: {
      fillColor: BRAND_SLATE,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    footStyles: {
      fillColor: TOTAL_BG,
      textColor: BRAND_SLATE,
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: SURFACE_ALT,
    },
    columnStyles: {
      0: { cellWidth: 11, halign: 'center' },
      1: { cellWidth: 24 },
      3: { cellWidth: 16, halign: 'right' },
      4: { cellWidth: 18 },
      5: { cellWidth: 32, halign: 'right' },
      6: { cellWidth: 34, halign: 'right' },
    },
    didParseCell(data) {
      if (data.section === 'foot' && data.column.index >= 5) {
        data.cell.styles.halign = 'right';
        data.cell.styles.fontSize = 9.5;
      }
      if (data.section === 'head' && (data.column.index === 3 || data.column.index >= 5)) {
        data.cell.styles.halign = 'right';
      }
    },
  });

  let afterY = (doc.lastAutoTable?.finalY ?? y) + 12;
  if (afterY > doc.internal.pageSize.getHeight() - 48) {
    doc.addPage();
    afterY = 20;
  }

  // Note + signature block
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...TEXT_MUTED);
  doc.text('Catatan Bukti Penjualan:', margin, afterY);
  const proofLines = doc.splitTextToSize(
    `Dokumen ini merupakan bukti penjualan sah yang diterbitkan secara otomatis oleh ${company.name}. Terima kasih atas kepercayaan Anda.`,
    102,
  ) as string[];
  doc.text(proofLines, margin, afterY + 4.5);

  const sigX = pageWidth - margin - 26;
  doc.setTextColor(...BRAND_SLATE);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text('Hormat kami,', sigX, afterY, { align: 'center' });
  doc.setDrawColor(...BORDER_COLOR);
  doc.line(sigX - 24, afterY + 20, sigX + 24, afterY + 20);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  const sigName = doc.splitTextToSize(company.name || 'VentureLedger ERP', 52) as string[];
  doc.text(sigName[0], sigX, afterY + 24.5, { align: 'center' });

  drawPageFooters(doc, `${company.name} · Invoice ${invoice.invoiceNo} · Dicetak via VentureLedger ERP`);

  const fileName = `Invoice_${safeSlug(company.name)}_${safeSlug(invoice.invoiceNo)}.pdf`;
  triggerPdfDownload(doc, fileName);
  return fileName;
}
