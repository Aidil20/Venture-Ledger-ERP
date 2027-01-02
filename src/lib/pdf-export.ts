import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { COMPANY_LEGAL_IDENTITY } from '../data/legal-documents';
import {
  MIDTRANS_PRE_COMMERCIAL_STEPS,
  STOCK_REASON_LABELS,
  formatIDR,
  normalizeClosingRecord,
} from '../shared/erp-engine';
import {
  formatCalkPercentage,
  formatCalkUnits,
  type CalkDocumentData,
} from '../shared/calk-builder';
import type {
  BalanceSheetReport,
  CashFlowStatementReport,
  ClosingHistoryRecord,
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

function appendCalkAppendixToPdf(doc: JsPdfWithAutoTable, calk: CalkDocumentData): void {
  doc.addPage();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  let y = 16;

  const ensureSpace = (neededMm: number) => {
    if (y > pageHeight - neededMm) {
      doc.addPage();
      y = 16;
    }
  };

  const drawSectionHeading = (text: string) => {
    ensureSpace(22);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...BRAND_SLATE);
    doc.text(text, margin, y);
    y += 1.8;
    doc.setDrawColor(...BORDER_COLOR);
    doc.setLineWidth(0.3);
    doc.line(margin, y, pageWidth - margin, y);
    y += 4;
  };

  const drawParagraph = (text: string, opts?: { italic?: boolean; size?: number; color?: [number, number, number] }) => {
    const size = opts?.size ?? 8.2;
    doc.setFont('helvetica', opts?.italic ? 'italic' : 'normal');
    doc.setFontSize(size);
    doc.setTextColor(...(opts?.color ?? BRAND_SLATE));
    const lines = doc.splitTextToSize(text, contentWidth) as string[];
    const needed = lines.length * (size * 0.48) + 3;
    ensureSpace(needed);
    doc.text(lines, margin, y);
    y += lines.length * (size * 0.48) + 3;
  };

  // Formal CALK Title Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...TEXT_MUTED);
  doc.text(calk.companyName.toUpperCase(), pageWidth / 2, y, { align: 'center' });
  y += 5;

  doc.setFontSize(12);
  doc.setTextColor(...BRAND_SLATE);
  doc.text(calk.title, pageWidth / 2, y, { align: 'center' });
  y += 4.6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...BRAND_SLATE);
  doc.text(
    `Periode ${calk.periodLabel} (${calk.periodRange}) · Standar ${calk.standardLabel}`,
    pageWidth / 2,
    y,
    { align: 'center' },
  );
  y += 4;

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.6);
  doc.setTextColor(...TEXT_MUTED);
  doc.text(calk.currencyNote, pageWidth / 2, y, { align: 'center' });
  y += 3;

  doc.setDrawColor(...BRAND_SLATE);
  doc.setLineWidth(0.5);
  doc.line(margin, y, pageWidth - margin, y);
  y += 6;

  // 1. Informasi Umum Entitas
  drawSectionHeading('1. Informasi Umum Entitas');
  autoTable(doc, {
    startY: y,
    body: calk.entityRows.map((r) => [r.label, r.value]),
    theme: 'plain',
    styles: {
      font: 'helvetica',
      fontSize: 8.2,
      cellPadding: { top: 1.4, right: 2, bottom: 1.4, left: 2 },
      textColor: BRAND_SLATE,
    },
    columnStyles: {
      0: { cellWidth: 46, fontStyle: 'bold', textColor: TEXT_MUTED },
      1: { cellWidth: contentWidth - 46 },
    },
    margin: { left: margin, right: margin },
  });
  y = (doc.lastAutoTable?.finalY ?? y) + 5;

  // 2. Dasar Penyusunan & Kebijakan Akuntansi Signifikan
  drawSectionHeading('2. Dasar Penyusunan & Kebijakan Akuntansi Signifikan');
  calk.policies.forEach((p, idx) => {
    drawParagraph(`2.${idx + 1} ${p.title}. ${p.description}`, { size: 8 });
  });
  y += 1.5;

  // 3. Rincian Kas dan Bank
  drawSectionHeading('3. Rincian Kas dan Bank (Akun 1101 / 1102)');
  if (calk.cashAndBankEmptyNote) {
    drawParagraph(calk.cashAndBankEmptyNote, { italic: true, color: TEXT_MUTED });
  } else {
    autoTable(doc, {
      startY: y,
      head: [['Kode', 'Akun Kas / Bank', 'Saldo Awal', 'Mutasi Periode', 'Saldo Akhir']],
      body: calk.cashAndBankRows.map((r) => [
        r.code,
        r.name,
        formatIDR(r.openingBalance),
        formatIDR(r.netChange, true),
        formatIDR(r.endingBalance),
      ]),
      foot: [['', `Total Kas dan Bank per ${calk.asOfDate}`, '', '', formatIDR(calk.totalCashAndBank)]],
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 7.8, cellPadding: 2, lineColor: BORDER_COLOR, lineWidth: 0.2, textColor: BRAND_SLATE },
      headStyles: { fillColor: BRAND_SLATE, textColor: [255, 255, 255], fontStyle: 'bold' },
      footStyles: { fillColor: TOTAL_BG, textColor: BRAND_SLATE, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: SURFACE_ALT },
      columnStyles: {
        0: { cellWidth: 16 },
        2: { cellWidth: 34, halign: 'right' },
        3: { cellWidth: 34, halign: 'right' },
        4: { cellWidth: 34, halign: 'right' },
      },
      didParseCell(data) {
        if (data.section === 'foot' && data.column.index === 4) data.cell.styles.halign = 'right';
      },
      margin: { left: margin, right: margin },
    });
    y = (doc.lastAutoTable?.finalY ?? y) + 5;
  }

  // 4. Rincian Piutang Usaha
  drawSectionHeading('4. Rincian Piutang Usaha (Akun 1201)');
  if (calk.receivablesEmptyNote) {
    drawParagraph(calk.receivablesEmptyNote, { italic: true, color: TEXT_MUTED });
  } else {
    autoTable(doc, {
      startY: y,
      body: [
        [`Saldo Piutang Usaha per ${calk.asOfDate}`, formatIDR(calk.receivablesBalance)],
        ['Jumlah Faktur Penjualan Belum Lunas', `${calk.receivablesUnpaidCount} faktur`],
      ],
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 8, cellPadding: 2, lineColor: BORDER_COLOR, lineWidth: 0.2, textColor: BRAND_SLATE },
      columnStyles: { 1: { cellWidth: 48, halign: 'right', fontStyle: 'bold' } },
      margin: { left: margin, right: margin },
    });
    y = (doc.lastAutoTable?.finalY ?? y) + 5;
  }

  // 5. Rincian Persediaan Barang Dagang
  drawSectionHeading('5. Rincian Persediaan Barang Dagang (Akun 1301)');
  if (calk.inventoryEmptyNote) {
    drawParagraph(calk.inventoryEmptyNote, { italic: true, color: TEXT_MUTED });
  } else {
    autoTable(doc, {
      startY: y,
      body: [
        [`Nilai Persediaan Barang Dagang (Metode FIFO) per ${calk.asOfDate}`, formatIDR(calk.inventoryGlBalance)],
        ['Jumlah SKU Aktif Terdaftar', `${calk.inventoryRegisteredSkuCount} SKU`],
        ['Total Unit Fisik Tersedia (Saat Ini)', `${formatCalkUnits(calk.inventoryTotalUnits)} unit`],
        ['Jumlah Lapisan (Layer) FIFO Aktif', `${calk.inventoryActiveBatchCount} lapisan`],
      ],
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 8, cellPadding: 2, lineColor: BORDER_COLOR, lineWidth: 0.2, textColor: BRAND_SLATE },
      columnStyles: { 1: { cellWidth: 48, halign: 'right', fontStyle: 'bold' } },
      margin: { left: margin, right: margin },
    });
    y = (doc.lastAutoTable?.finalY ?? y) + 2;
    if (calk.inventoryIsCurrentSnapshotDifferent) {
      drawParagraph(
        `Nilai buku sesuai Neraca per ${calk.asOfDate}. Valuasi lapisan FIFO aktif saat ini sebesar ${formatIDR(calk.inventoryCurrentFifoValue)} disajikan sebagai informasi stok terkini.`,
        { italic: true, size: 7.4, color: TEXT_MUTED },
      );
    } else {
      y += 3;
    }
  }

  // 6. Rincian Aset Tetap & Akumulasi Penyusutan
  drawSectionHeading('6. Rincian Aset Tetap & Akumulasi Penyusutan (Akun 1501 / 1502)');
  if (calk.fixedAssetEmptyNote) {
    drawParagraph(calk.fixedAssetEmptyNote, { italic: true, color: TEXT_MUTED });
  } else {
    autoTable(doc, {
      startY: y,
      body: [
        [`Harga Perolehan Aset Tetap Bruto (Akun 1501) per ${calk.asOfDate}`, formatIDR(calk.fixedAssetGrossBalance)],
        ['Akumulasi Penyusutan Aset Tetap (Akun 1502)', formatIDR(-calk.fixedAssetAccumDepBalance)],
        ['Nilai Buku Bersih Aset Tetap', formatIDR(calk.fixedAssetNetBookValue)],
        ['Beban Penyusutan Periode Berjalan (Akun 6105)', formatIDR(calk.fixedAssetDepreciationExpensePeriod)],
      ],
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 8, cellPadding: 2, lineColor: BORDER_COLOR, lineWidth: 0.2, textColor: BRAND_SLATE },
      columnStyles: { 1: { cellWidth: 48, halign: 'right', fontStyle: 'bold' } },
      margin: { left: margin, right: margin },
    });
    y = (doc.lastAutoTable?.finalY ?? y) + 3.5;

    if (calk.fixedAssetRows.length > 0) {
      autoTable(doc, {
        startY: y,
        head: [['Nama Aset', 'Kategori', 'Tgl Perolehan', 'Perolehan', 'Akumulasi', 'Nilai Buku']],
        body: calk.fixedAssetRows.map((a) => [
          a.assetName,
          a.categoryLabel,
          a.acquisitionDate,
          formatIDR(a.acquisitionCost),
          formatIDR(a.accumulatedDepreciation),
          formatIDR(a.netBookValue),
        ]),
        theme: 'grid',
        styles: { font: 'helvetica', fontSize: 7.4, cellPadding: 1.8, lineColor: BORDER_COLOR, lineWidth: 0.2, textColor: BRAND_SLATE },
        headStyles: { fillColor: BRAND_SLATE, textColor: [255, 255, 255], fontStyle: 'bold' },
        alternateRowStyles: { fillColor: SURFACE_ALT },
        columnStyles: {
          2: { cellWidth: 22 },
          3: { cellWidth: 28, halign: 'right' },
          4: { cellWidth: 26, halign: 'right' },
          5: { cellWidth: 28, halign: 'right' },
        },
        margin: { left: margin, right: margin },
      });
      y = (doc.lastAutoTable?.finalY ?? y) + 5;
    } else {
      y += 1.5;
    }
  }

  // 7. Rincian Utang Usaha
  drawSectionHeading('7. Rincian Utang Usaha (Akun 2101)');
  if (calk.payablesEmptyNote) {
    drawParagraph(calk.payablesEmptyNote, { italic: true, color: TEXT_MUTED });
  } else {
    autoTable(doc, {
      startY: y,
      body: [
        [`Saldo Utang Usaha Supplier per ${calk.asOfDate}`, formatIDR(calk.payablesBalance)],
        ['Jumlah Tagihan Pembelian Belum Lunas', `${calk.payablesUnpaidCount} tagihan`],
      ],
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 8, cellPadding: 2, lineColor: BORDER_COLOR, lineWidth: 0.2, textColor: BRAND_SLATE },
      columnStyles: { 1: { cellWidth: 48, halign: 'right', fontStyle: 'bold' } },
      margin: { left: margin, right: margin },
    });
    y = (doc.lastAutoTable?.finalY ?? y) + 5;
  }

  // 8. Modal & Struktur Kepemilikan
  drawSectionHeading('8. Modal & Struktur Kepemilikan (Akun 3101)');
  if (calk.ownerRows.length === 0) {
    drawParagraph(
      `Saldo Modal Disetor per ${calk.asOfDate}: ${formatIDR(calk.capitalGlBalance)}. Belum ada rincian pemilik terdaftar.`,
      { italic: true, color: TEXT_MUTED },
    );
  } else {
    autoTable(doc, {
      startY: y,
      head: [['Nama Pemilik / Sekutu', 'Peran', 'Modal Disetor (Rp)', 'Porsi (%)']],
      body: calk.ownerRows.map((o) => [
        o.ownerName,
        o.role,
        formatIDR(o.capitalContribution),
        formatCalkPercentage(o.ownershipPercentage),
      ]),
      foot: [[
        `Total (Neraca 3101: ${formatIDR(calk.capitalGlBalance)})`,
        '',
        formatIDR(calk.totalOwnerCapital),
        formatCalkPercentage(calk.capitalTotalPct),
      ]],
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 7.8, cellPadding: 2, lineColor: BORDER_COLOR, lineWidth: 0.2, textColor: BRAND_SLATE },
      headStyles: { fillColor: BRAND_SLATE, textColor: [255, 255, 255], fontStyle: 'bold' },
      footStyles: { fillColor: TOTAL_BG, textColor: BRAND_SLATE, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: SURFACE_ALT },
      columnStyles: {
        2: { cellWidth: 40, halign: 'right' },
        3: { cellWidth: 24, halign: 'right' },
      },
      didParseCell(data) {
        if (data.section === 'foot' && (data.column.index === 2 || data.column.index === 3)) {
          data.cell.styles.halign = 'right';
        }
      },
      margin: { left: margin, right: margin },
    });
    y = (doc.lastAutoTable?.finalY ?? y) + 5;
  }

  // 8. Rincian Pendapatan, HPP, dan Beban Operasional
  drawSectionHeading(calk.pnlSectionHeading);
  const pnlBody = [
    ...calk.revenueRows.map((r) => [r.reportCode, r.lineItem, 'Pendapatan', formatIDR(r.amount)]),
    ...calk.cogsRows.map((r) => [r.reportCode, r.lineItem, 'HPP', formatIDR(-r.amount)]),
    ...calk.expenseRows.map((r) => [r.reportCode, r.lineItem, 'Beban Ops.', formatIDR(-r.amount)]),
  ];
  autoTable(doc, {
    startY: y,
    head: [['Kode', 'Uraian Pos', 'Kelompok', 'Nominal (Rp)']],
    body:
      pnlBody.length > 0
        ? pnlBody
        : [['-', 'Tidak terdapat mutasi pendapatan, HPP, maupun beban operasional pada periode ini.', '-', formatIDR(0)]],
    foot: [
      ['', `Laba Kotor (Pendapatan ${formatIDR(calk.totalRevenue)} - HPP ${formatIDR(calk.totalCogs)})`, '', formatIDR(calk.grossProfit)],
      ['', 'Laba Bersih Komersial Sebelum Pajak', '', formatIDR(calk.netProfitBeforeTax)],
    ],
    theme: 'grid',
    styles: { font: 'helvetica', fontSize: 7.8, cellPadding: 2, lineColor: BORDER_COLOR, lineWidth: 0.2, textColor: BRAND_SLATE },
    headStyles: { fillColor: BRAND_SLATE, textColor: [255, 255, 255], fontStyle: 'bold' },
    footStyles: { fillColor: TOTAL_BG, textColor: BRAND_SLATE, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: SURFACE_ALT },
    columnStyles: {
      0: { cellWidth: 16 },
      2: { cellWidth: 26 },
      3: { cellWidth: 40, halign: 'right' },
    },
    didParseCell(data) {
      if (data.section === 'foot' && data.column.index === 3) data.cell.styles.halign = 'right';
    },
    margin: { left: margin, right: margin },
  });
  y = (doc.lastAutoTable?.finalY ?? y) + 5;

  // 10. Catatan Tambahan
  drawSectionHeading('10. Catatan Tambahan & Peristiwa Setelah Periode Pelaporan');
  drawParagraph(calk.additionalNotes, { size: 8 });
  y += 2;

  // Blok Penandatanganan & Disclaimer
  ensureSpace(44);
  const sigX = pageWidth - margin - 62;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...BRAND_SLATE);
  doc.text(calk.signDateLine, sigX + 31, y + 3, { align: 'center' });
  doc.setTextColor(...TEXT_MUTED);
  doc.text(calk.companyName, sigX + 31, y + 7.5, { align: 'center' });

  doc.setDrawColor(...TEXT_MUTED);
  doc.setLineWidth(0.3);
  doc.line(sigX, y + 23, sigX + 62, y + 23);

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...BRAND_SLATE);
  doc.text(calk.signName, sigX + 31, y + 27.5, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(...TEXT_MUTED);
  doc.text(calk.signRole, sigX + 31, y + 31.5, { align: 'center' });
  y += 37;

  ensureSpace(16);
  doc.setDrawColor(...BORDER_COLOR);
  doc.setLineWidth(0.25);
  doc.line(margin, y, pageWidth - margin, y);
  y += 3.5;
  drawParagraph(calk.disclaimer, { italic: true, size: 7.2, color: TEXT_MUTED });
}

export function downloadIncomeStatementPdf(
  company: CompanyProfile,
  report: IncomeStatementReport,
  fiscalYear: number,
  periodInfo?: Pick<ResolvedReportPeriod, 'label' | 'startDate' | 'endDate' | 'periodSlug'>,
  calkData?: CalkDocumentData,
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

  if (calkData) {
    appendCalkAppendixToPdf(doc, calkData);
  }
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
  calkData?: CalkDocumentData,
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

  if (calkData) {
    appendCalkAppendixToPdf(doc, calkData);
  }
  drawPageFooters(doc, `${company.name} | Neraca ${periodLabel} per ${report.asOfDate} (${standardLabel})`);
  triggerPdfDownload(
    doc,
    `Neraca_${safeSlug(company.name)}_${safeSlug(periodSlug)}.pdf`,
  );
}

export function downloadCashFlowStatementPdf(
  company: CompanyProfile,
  report: CashFlowStatementReport,
  periodInfo?: Pick<ResolvedReportPeriod, 'label' | 'startDate' | 'endDate' | 'periodSlug'>,
  calkData?: CalkDocumentData,
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' }) as JsPdfWithAutoTable;
  const standardLabel = report.standard.replace('_', ' ');
  const periodLabel = periodInfo?.label ?? `${report.startDate} s.d. ${report.endDate}`;
  const periodRange = `${periodInfo?.startDate ?? report.startDate} s.d. ${periodInfo?.endDate ?? report.endDate}`;
  const periodSlug = periodInfo?.periodSlug ?? `${report.startDate}_${report.endDate}`;

  const meta = [
    `Periode: ${periodLabel} (${periodRange})`,
    `Standar: ${standardLabel}`,
    'Metode: Langsung (Direct Method)',
  ];

  let y = drawReportHeader(
    doc,
    `Laporan Arus Kas & Setara Kas - ${periodLabel}`,
    company.name,
    meta,
  );
  y = drawCompanyIdentityBlock(doc, company, y);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...(report.isReconciled ? SUCCESS_TEXT : DANGER_TEXT));
  doc.text(
    report.isReconciled
      ? `Rekonsiliasi Neraca (1101 + 1102): Cocok (${formatIDR(report.endingCashAndEquivalents)})`
      : `Perhatian: Selisih terhadap saldo Neraca ${formatIDR(report.difference)}`,
    14,
    y,
  );
  y += 5;

  const ensureSpace = (neededMm: number) => {
    if (y > doc.internal.pageSize.getHeight() - neededMm) {
      doc.addPage();
      y = 18;
    }
  };

  const formatSignedFlow = (direction: 'INFLOW' | 'OUTFLOW', amount: number) =>
    direction === 'INFLOW' ? formatIDR(amount) : formatIDR(-Math.abs(amount));

  const renderSectionTable = (
    heading: string,
    lines: CashFlowStatementReport['operatingLines'],
    netLabel: string,
    netAmount: number,
    emptyText: string,
  ) => {
    ensureSpace(45);
    const body =
      lines.length > 0
        ? lines.map((l) => [
            l.reportCode,
            l.lineItem,
            l.direction === 'INFLOW' ? 'Kas Masuk' : 'Kas Keluar',
            formatSignedFlow(l.direction, l.amount),
          ])
        : [['-', emptyText, '-', formatIDR(0)]];

    autoTable(doc, {
      startY: y,
      head: [['Kode', heading, 'Arus', 'Nominal (Rp)']],
      body,
      foot: [['', netLabel, '', formatIDR(netAmount)]],
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 8.8,
        cellPadding: 2.7,
        lineColor: BORDER_COLOR,
        lineWidth: 0.2,
        textColor: BRAND_SLATE,
      },
      headStyles: { fillColor: BRAND_SLATE, textColor: [255, 255, 255], fontStyle: 'bold' },
      footStyles: { fillColor: TOTAL_BG, textColor: BRAND_SLATE, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: SURFACE_ALT },
      columnStyles: {
        0: { cellWidth: 24 },
        2: { cellWidth: 24 },
        3: { cellWidth: 44, halign: 'right' },
      },
      didParseCell(data) {
        if (data.section === 'foot' && data.column.index === 3) {
          data.cell.styles.halign = 'right';
        }
      },
    });
    y = (doc.lastAutoTable?.finalY ?? y) + 6;
  };

  renderSectionTable(
    'I. Arus Kas dari Aktivitas Operasi',
    report.operatingLines,
    'Arus Kas Bersih dari Aktivitas Operasi',
    report.netOperatingCash,
    'Tidak ada arus kas operasi pada periode ini',
  );

  renderSectionTable(
    'II. Arus Kas dari Aktivitas Investasi',
    report.investingLines,
    'Arus Kas Bersih dari Aktivitas Investasi',
    report.netInvestingCash,
    'Tidak ada arus kas investasi pada periode ini',
  );

  renderSectionTable(
    'III. Arus Kas dari Aktivitas Pendanaan',
    report.financingLines,
    'Arus Kas Bersih dari Aktivitas Pendanaan',
    report.netFinancingCash,
    'Tidak ada arus kas pendanaan pada periode ini',
  );

  ensureSpace(55);
  autoTable(doc, {
    startY: y,
    head: [['IV. Ringkasan Kenaikan & Rekonsiliasi Kas & Setara Kas', 'Nominal (Rp)']],
    body: [
      ['Kenaikan (Penurunan) Bersih Kas dan Setara Kas', formatIDR(report.netCashChange, true)],
      ['Saldo Kas dan Setara Kas Awal Periode', formatIDR(report.openingCashAndEquivalents)],
      ['Saldo Kas dan Setara Kas Akhir Periode', formatIDR(report.endingCashAndEquivalents)],
      ['Saldo Kas & Bank di Laporan Posisi Keuangan (1101 + 1102)', formatIDR(report.balanceSheetCashAndEquivalents)],
    ],
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8.8,
      cellPadding: 2.8,
      lineColor: BORDER_COLOR,
      lineWidth: 0.2,
      textColor: BRAND_SLATE,
    },
    headStyles: { fillColor: BRAND_SKY, textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: SURFACE_ALT },
    columnStyles: {
      1: { cellWidth: 52, halign: 'right', fontStyle: 'bold' },
    },
  });

  y = (doc.lastAutoTable?.finalY ?? y) + 6;
  ensureSpace(40);
  autoTable(doc, {
    startY: y,
    head: [['Kode', 'Rincian Komponen Kas & Setara Kas', 'Saldo Awal', 'Mutasi Bersih', 'Saldo Akhir']],
    body: report.cashEquivalentsBreakdown.map((acc) => [
      acc.code,
      acc.name,
      formatIDR(acc.openingBalance),
      formatIDR(acc.netChange, true),
      formatIDR(acc.endingBalance),
    ]),
    foot: [[
      '',
      'Total Kas & Setara Kas',
      formatIDR(report.openingCashAndEquivalents),
      formatIDR(report.netCashChange, true),
      formatIDR(report.endingCashAndEquivalents),
    ]],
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
      2: { cellWidth: 36, halign: 'right' },
      3: { cellWidth: 36, halign: 'right' },
      4: { cellWidth: 36, halign: 'right' },
    },
    didParseCell(data) {
      if (data.section === 'foot' && data.column.index >= 2) {
        data.cell.styles.halign = 'right';
      }
    },
  });

  if (calkData) {
    appendCalkAppendixToPdf(doc, calkData);
  }
  drawPageFooters(
    doc,
    `${company.name} | Laporan Arus Kas & Setara Kas ${periodLabel} (${standardLabel})`,
  );
  triggerPdfDownload(
    doc,
    `Arus_Kas_Setara_Kas_${safeSlug(company.name)}_${safeSlug(periodSlug)}.pdf`,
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

function formatSettlementMethodLabel(method?: string): string {
  if (method === 'BANK') return 'Transfer Bank Operasional (1102)';
  if (method === 'CASH') return 'Kas Tunai Operasional (1101)';
  return '-';
}

export function downloadDividendDistributionPdf(
  company: CompanyProfile,
  record: ClosingHistoryRecord,
): string {
  const norm = normalizeClosingRecord(record);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' }) as JsPdfWithAutoTable;
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;

  const dividendStatusLabel =
    norm.dividendPayoutStatus === 'DIBAYAR'
      ? 'SUDAH DIBAYARKAN'
      : norm.dividendPayoutStatus === 'NIHIL'
      ? 'NIHIL (TIDAK ADA PEMBAGIAN)'
      : 'TERUTANG (AKUN 2205)';

  let y = drawReportHeader(
    doc,
    `Bukti Pembagian Dividen & Bagi Hasil - Tahun Pajak ${norm.fiscalYear}`,
    company.name,
    [
      `Ref. Jurnal Tutup Buku: ${norm.journalReferenceNo}`,
      `Tgl Tutup Buku: ${norm.closingDate}`,
      `Status Pencairan: ${dividendStatusLabel}`,
    ],
  );
  y = drawCompanyIdentityBlock(doc, company, y);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(
    ...(norm.dividendPayoutStatus === 'DIBAYAR'
      ? SUCCESS_TEXT
      : norm.dividendPayoutStatus === 'TERUTANG'
      ? BRAND_SKY
      : TEXT_MUTED),
  );
  doc.text(
    norm.dividendPayoutStatus === 'DIBAYAR'
      ? `Status Pencairan: Lunas dibayarkan pada ${norm.dividendPaidDate || '-'} via ${formatSettlementMethodLabel(norm.dividendPaymentMethod)} (${norm.dividendSettlementRefNo || '-'})`
      : norm.dividendPayoutStatus === 'TERUTANG'
      ? 'Status Pencairan: Diakui sebagai Utang Dividen / Bagi Hasil (Akun 2205) — belum dicairkan'
      : 'Status Pencairan: Nihil (100% dialokasikan ke Laba Ditahan / tidak ada saldo dibagi)',
    margin,
    y,
  );
  y += 5;

  autoTable(doc, {
    startY: y,
    head: [['Ringkasan Alokasi Laba & Pembagian Dividen', 'Nominal / Keterangan']],
    body: [
      ['Laba Bersih Setelah Pajak (Basis Dividen)', formatIDR(norm.netProfitAfterTax)],
      [`Alokasi Laba Ditahan (${norm.retainedEarningsPct}%)`, formatIDR(norm.retainedEarningsAmount)],
      ['Dividen / Bagi Hasil Bruto Dibagikan (Akun 3401)', formatIDR(norm.distributableProfit)],
      ['Total PPh Dividen Dipotong (Akun 2202)', formatIDR(norm.totalPphWithheld)],
      ['Total Dividen Neto Dibayarkan ke Pemilik', formatIDR(norm.totalNetDistributed)],
      [
        'Kebijakan Reinvestasi UU HPP',
        company.entityType === 'CV' || company.entityType === 'FIRMA'
          ? 'Tidak Berlaku (Bentuk Usaha CV / Firma)'
          : norm.reinvestDividendInId
          ? 'Ya — Reinvestasi di Indonesia (PPh 0%)'
          : 'Tidak — Dipotong PPh Final Sesuai Ketentuan',
      ],
    ],
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8.6,
      cellPadding: 2.6,
      lineColor: BORDER_COLOR,
      lineWidth: 0.2,
      textColor: BRAND_SLATE,
    },
    headStyles: { fillColor: BRAND_SLATE, textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: SURFACE_ALT },
    columnStyles: {
      1: { cellWidth: 66, halign: 'right', fontStyle: 'bold' },
    },
  });

  y = (doc.lastAutoTable?.finalY ?? y) + 7;
  if (y > doc.internal.pageSize.getHeight() - 70) {
    doc.addPage();
    y = 18;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...BRAND_SLATE);
  doc.text('Rincian Pembagian Dividen / Bagi Hasil per Pemilik', margin, y);
  y += 3;

  const ownerRows =
    norm.allocations.length > 0
      ? norm.allocations.map((row, idx) => [
          String(idx + 1),
          `${row.ownerName}\n(${row.ownerTaxType === 'WP_OP' ? 'WP OP' : 'WP Badan DN'})`,
          `${row.role}\n${row.profitSharePercentage.toFixed(2)}%`,
          formatIDR(row.grossDividend),
          formatIDR(row.pphFinal10),
          formatIDR(row.netReceived),
          row.taxTreatmentNote,
        ])
      : [['-', 'Tidak ada daftar pemilik pada entitas ini', '-', formatIDR(0), formatIDR(0), formatIDR(0), '-']];

  autoTable(doc, {
    startY: y,
    head: [['No', 'Pemilik / Sekutu', 'Peran & Porsi', 'Bruto (Rp)', 'PPh Dipotong', 'Neto Diterima', 'Perlakuan Pajak']],
    body: ownerRows,
    foot: [
      [
        '',
        'TOTAL DISTRIBUSI',
        '100,00%',
        formatIDR(norm.distributableProfit),
        formatIDR(norm.totalPphWithheld),
        formatIDR(norm.totalNetDistributed),
        '',
      ],
    ],
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8,
      cellPadding: 2.5,
      lineColor: BORDER_COLOR,
      lineWidth: 0.2,
      textColor: BRAND_SLATE,
      valign: 'middle',
    },
    headStyles: { fillColor: BRAND_SKY, textColor: [255, 255, 255], fontStyle: 'bold' },
    footStyles: { fillColor: TOTAL_BG, textColor: BRAND_SLATE, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: SURFACE_ALT },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 34 },
      2: { cellWidth: 24 },
      3: { cellWidth: 27, halign: 'right' },
      4: { cellWidth: 25, halign: 'right' },
      5: { cellWidth: 27, halign: 'right', fontStyle: 'bold' },
      6: { cellWidth: 36 },
    },
    didParseCell(data) {
      if (data.section === 'foot' && (data.column.index >= 3 && data.column.index <= 5)) {
        data.cell.styles.halign = 'right';
      }
    },
  });

  let afterY = (doc.lastAutoTable?.finalY ?? y) + 12;
  if (afterY > doc.internal.pageSize.getHeight() - 45) {
    doc.addPage();
    afterY = 20;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...TEXT_MUTED);
  const noteLines = doc.splitTextToSize(
    `Bukti pembagian dividen/bagi hasil ini diterbitkan berdasarkan pencatatan tutup buku (${norm.journalReferenceNo}) untuk keperluan pertanggungjawaban ekuitas pemilik dan arsip audit perusahaan.`,
    102,
  ) as string[];
  doc.text(noteLines, margin, afterY);

  const sigX = pageWidth - margin - 28;
  doc.setTextColor(...BRAND_SLATE);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text('Disahkan oleh Pimpinan / Direktur,', sigX, afterY, { align: 'center' });
  doc.setDrawColor(...BORDER_COLOR);
  doc.line(sigX - 25, afterY + 19, sigX + 25, afterY + 19);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.6);
  const sigName = doc.splitTextToSize(company.name || 'VentureLedger ERP', 52) as string[];
  doc.text(sigName[0], sigX, afterY + 23.5, { align: 'center' });

  drawPageFooters(
    doc,
    `${company.name} · Bukti Pembagian Dividen ${norm.fiscalYear} (${norm.journalReferenceNo})`,
  );

  const fileName = `Bukti_Pembagian_Dividen_${safeSlug(company.name)}_${norm.fiscalYear}_${safeSlug(norm.journalReferenceNo)}.pdf`;
  triggerPdfDownload(doc, fileName);
  return fileName;
}

export function downloadDividendTaxProofPdf(
  company: CompanyProfile,
  record: ClosingHistoryRecord,
): string {
  const norm = normalizeClosingRecord(record);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' }) as JsPdfWithAutoTable;
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;

  const taxStatusLabel =
    norm.taxPaymentStatus === 'DISETOR'
      ? 'SUDAH DISETOR'
      : norm.taxPaymentStatus === 'NIHIL'
      ? 'NIHIL (Rp 0)'
      : 'TERUTANG (BELUM DISETOR)';

  let y = drawReportHeader(
    doc,
    `Bukti Pemotongan PPh Dividen & Pajak Terutang - ${norm.fiscalYear}`,
    company.name,
    [
      `Ref. Jurnal Tutup Buku: ${norm.journalReferenceNo}`,
      `Bentuk Usaha: ${company.entityType.replace('_', ' ')}`,
      `Status Pajak: ${taxStatusLabel}`,
    ],
  );
  y = drawCompanyIdentityBlock(doc, company, y);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...BRAND_SLATE);
  doc.text('Bagian I. Bukti Pemotongan PPh atas Pembagian Dividen / Bagi Hasil', margin, y);
  y += 3;

  const withholdingRows =
    norm.allocations.length > 0
      ? norm.allocations.map((row, idx) => {
          const effRate =
            row.grossDividend > 0 && row.pphFinal10 > 0
              ? `${((row.pphFinal10 / row.grossDividend) * 100).toFixed(1)}%`
              : '0,0%';
          return [
            String(idx + 1),
            row.ownerName,
            row.ownerTaxType === 'WP_OP' ? 'WP Orang Pribadi' : 'WP Badan DN',
            formatIDR(row.grossDividend),
            effRate,
            formatIDR(row.pphFinal10),
            row.taxTreatmentNote,
          ];
        })
      : [['-', 'Tidak ada objek pemotongan', '-', formatIDR(0), '0,0%', formatIDR(0), '-']];

  autoTable(doc, {
    startY: y,
    head: [['No', 'Penerima Penghasilan', 'Status WP', 'Bruto Dividen', 'Tarif', 'PPh Dipotong', 'Dasar Perpajakan']],
    body: withholdingRows,
    foot: [
      [
        '',
        'TOTAL PPh DIVIDEN DIPOTONG (AKUN 2202)',
        '',
        formatIDR(norm.distributableProfit),
        '',
        formatIDR(norm.totalPphWithheld),
        '',
      ],
    ],
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8,
      cellPadding: 2.4,
      lineColor: BORDER_COLOR,
      lineWidth: 0.2,
      textColor: BRAND_SLATE,
      valign: 'middle',
    },
    headStyles: { fillColor: BRAND_SLATE, textColor: [255, 255, 255], fontStyle: 'bold' },
    footStyles: { fillColor: TOTAL_BG, textColor: BRAND_SLATE, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: SURFACE_ALT },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 34 },
      2: { cellWidth: 27 },
      3: { cellWidth: 27, halign: 'right' },
      4: { cellWidth: 14, halign: 'right' },
      5: { cellWidth: 27, halign: 'right', fontStyle: 'bold' },
      6: { cellWidth: 44 },
    },
    didParseCell(data) {
      if (data.section === 'foot' && (data.column.index === 3 || data.column.index === 5)) {
        data.cell.styles.halign = 'right';
      }
    },
  });

  y = (doc.lastAutoTable?.finalY ?? y) + 8;
  if (y > doc.internal.pageSize.getHeight() - 80) {
    doc.addPage();
    y = 18;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...BRAND_SLATE);
  doc.text('Bagian II. Ikhtisar Pajak Terutang Tahun Pajak & Status Penyetoran', margin, y);
  y += 3;

  autoTable(doc, {
    startY: y,
    head: [['Komponen Kewajiban Pajak & Tracking Penyetoran', 'Nilai / Informasi']],
    body: [
      ['1. PPh Dividen Dipotong atas Pemilik (Akun 2202)', formatIDR(norm.totalPphWithheld)],
      [`2. PPh Badan / Final UMKM Terutang Tahun ${norm.fiscalYear}`, formatIDR(norm.corporateTaxPayable)],
      ['3. PPh Pasal 29 Kurang Bayar (Setelah Kredit PPh 24 & 25)', formatIDR(norm.pph29Underpayment)],
      ['TOTAL PAJAK TERUTANG / WAJIB DISETOR (1 + 3)', formatIDR(norm.totalTaxObligation)],
      ['Status Penyetoran ke Kas Negara', taxStatusLabel],
      ['Tanggal Penyetoran Pajak', norm.taxPaidDate || 'Belum disetor / dicatat'],
      ['Kanal / Akun Pembayaran', formatSettlementMethodLabel(norm.taxPaymentMethod)],
      ['NTPN / Kode Billing / Bukti Setor', norm.taxNtpn || '-'],
      ['No. Referensi Jurnal Penyetoran', norm.taxSettlementRefNo || '-'],
    ],
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8.6,
      cellPadding: 2.6,
      lineColor: BORDER_COLOR,
      lineWidth: 0.2,
      textColor: BRAND_SLATE,
    },
    headStyles: { fillColor: BRAND_SKY, textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: SURFACE_ALT },
    columnStyles: {
      1: { cellWidth: 68, halign: 'right', fontStyle: 'bold' },
    },
    didParseCell(data) {
      if (data.section === 'body' && data.row.index === 3) {
        data.cell.styles.fillColor = TOTAL_BG;
        data.cell.styles.fontStyle = 'bold';
      }
      if (data.section === 'body' && data.row.index === 4) {
        data.cell.styles.textColor =
          norm.taxPaymentStatus === 'DISETOR'
            ? SUCCESS_TEXT
            : norm.taxPaymentStatus === 'TERUTANG'
            ? DANGER_TEXT
            : TEXT_MUTED;
      }
    },
  });

  let afterY = (doc.lastAutoTable?.finalY ?? y) + 12;
  if (afterY > doc.internal.pageSize.getHeight() - 45) {
    doc.addPage();
    afterY = 20;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...TEXT_MUTED);
  const legalNote = doc.splitTextToSize(
    'Dokumen ini merangkum bukti pemotongan PPh atas dividen/bagi hasil serta posisi pajak penghasilan badan/UMKM terutang berdasarkan rekonsiliasi fiskal V-Tax & penutupan buku V-Equity. Pelaporan SPT & penyetoran resmi tetap mengacu pada e-Billing / Coretax DJP.',
    102,
  ) as string[];
  doc.text(legalNote, margin, afterY);

  const sigX = pageWidth - margin - 28;
  doc.setTextColor(...BRAND_SLATE);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text('Pemotong / Penanggung Jawab Pajak,', sigX, afterY, { align: 'center' });
  doc.setDrawColor(...BORDER_COLOR);
  doc.line(sigX - 25, afterY + 19, sigX + 25, afterY + 19);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.6);
  const sigName = doc.splitTextToSize(company.name || 'VentureLedger ERP', 52) as string[];
  doc.text(sigName[0], sigX, afterY + 23.5, { align: 'center' });

  drawPageFooters(
    doc,
    `${company.name} · Bukti Pajak Dividen & Terutang ${norm.fiscalYear} (${norm.journalReferenceNo})`,
  );

  const fileName = `Bukti_Pajak_Dividen_Terutang_${safeSlug(company.name)}_${norm.fiscalYear}_${safeSlug(norm.journalReferenceNo)}.pdf`;
  triggerPdfDownload(doc, fileName);
  return fileName;
}

export interface MidtransFlowScreenshotAsset {
  dataUrl: string;
  format: 'PNG' | 'JPEG';
  width: number;
  height: number;
  fileName?: string;
}

export interface MidtransOnboardingFlowPdfOptions {
  appUrl: string;
  companyName: string;
  sampleOrderId?: string;
  sampleChannelLabel?: string;
  screenshots?: Partial<Record<1 | 2 | 3 | 4, MidtransFlowScreenshotAsset>>;
}

function drawVectorStepMockup(
  doc: jsPDF,
  stepNumber: 1 | 2 | 3 | 4,
  x: number,
  y: number,
  w: number,
  h: number,
  opts: { appUrl: string; companyName: string; orderId: string; channelLabel: string },
): void {
  // Outer browser/app frame
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(...BORDER_COLOR);
  doc.setLineWidth(0.35);
  doc.roundedRect(x, y, w, h, 2, 2, 'FD');

  // Top browser address bar
  doc.setFillColor(241, 245, 249);
  doc.rect(x, y, w, 7.5, 'F');
  doc.setDrawColor(...BORDER_COLOR);
  doc.line(x, y + 7.5, x + w, y + 7.5);
  doc.setFont('courier', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(...TEXT_MUTED);
  doc.text(`URL: ${opts.appUrl.slice(0, 72)}`, x + 4, y + 5);

  const cardX = x + 16;
  const cardW = w - 32;
  const cardY = y + 11;
  const cardH = h - 15;

  // Inner modal card
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(cardX, cardY, cardW, cardH, 1.8, 1.8, 'FD');

  // Modal dark slate header
  doc.setFillColor(...BRAND_SLATE);
  doc.rect(cardX, cardY, cardW, 12, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);

  const headerTitle =
    stepNumber === 1
      ? 'VentureLedger ERP — Aktifkan Paket Pro (Rp150.000 / 30 Hari)'
      : stepNumber === 2
      ? 'Midtrans Snap — Pilih Metode Pembayaran'
      : stepNumber === 3
      ? `Midtrans Snap — Instruksi Pembayaran (${opts.channelLabel})`
      : 'Konfirmasi Pembayaran Lunas (SETTLEMENT)';
  doc.text(headerTitle, cardX + 4, cardY + 5.2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(186, 230, 253);
  doc.text(`Entitas: ${opts.companyName.slice(0, 42)}   |   Order ID: ${opts.orderId}`, cardX + 4, cardY + 9.8);

  const bodyY = cardY + 16;
  doc.setTextColor(...BRAND_SLATE);

  if (stepNumber === 1) {
    // Summary status strip
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(...BORDER_COLOR);
    doc.roundedRect(cardX + 5, bodyY, cardW - 10, 12, 1, 1, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.text('Status Saat Ini: Uji Coba Gratis / Perpanjangan Paket Pro', cardX + 8, bodyY + 5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(...TEXT_MUTED);
    doc.text('Entitas UMKM: Aktif · Sekali bayar tanpa auto-debit otomatis', cardX + 8, bodyY + 9.5);

    // Pricing box
    doc.setFillColor(240, 249, 255);
    doc.setDrawColor(186, 230, 253);
    doc.roundedRect(cardX + 5, bodyY + 15, cardW - 10, 26, 1, 1, 'FD');
    doc.setTextColor(...BRAND_SLATE);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text('VentureLedger ERP Paket Pro (30 Hari)', cardX + 8, bodyY + 21);
    doc.text('Rp 150.000', cardX + cardW - 8, bodyY + 21, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.text('• Input POS, FIFO, Jurnal Otomatis & Laporan Keuangan SAK (PDF)', cardX + 8, bodyY + 27);
    doc.text('• Rekonsiliasi V-Tax & Ekspor XML Coretax DJP + V-Equity Dividen', cardX + 8, bodyY + 32);
    doc.setTextColor(...TEXT_MUTED);
    doc.text('Menyetujui /syarat-ketentuan dan /kebijakan-refund', cardX + 8, bodyY + 37.5);

    // Primary button
    doc.setFillColor(...BRAND_SKY);
    doc.roundedRect(cardX + cardW - 62, cardY + cardH - 12, 56, 8.5, 1, 1, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.text('Lanjutkan Checkout Midtrans ->', cardX + cardW - 34, cardY + cardH - 6.5, { align: 'center' });
  } else if (stepNumber === 2) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text('Total Tagihan: Rp 150.000', cardX + 6, bodyY + 3);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(...TEXT_MUTED);
    doc.text('Pilih kanal pembayaran yang tersedia:', cardX + 6, bodyY + 8);

    const channels = [
      { label: 'QRIS (BCA Mobile, Livin, BRImo, GoPay, OVO, Dana)', selected: true },
      { label: 'BCA Virtual Account (Transfer Otomatis)', selected: false },
      { label: 'Mandiri Virtual Account (Bill Payment)', selected: false },
      { label: 'GoPay / Kartu Kredit / Debit Online (3DS)', selected: false },
    ];
    channels.forEach((ch, idx) => {
      const cy = bodyY + 12 + idx * 10.5;
      doc.setFillColor(ch.selected ? 240 : 255, ch.selected ? 249 : 255, ch.selected ? 255 : 255);
      doc.setDrawColor(ch.selected ? 2 : 203, ch.selected ? 132 : 213, ch.selected ? 199 : 225);
      doc.roundedRect(cardX + 6, cy, cardW - 12, 8.5, 1, 1, 'FD');
      doc.setTextColor(...BRAND_SLATE);
      doc.setFont('helvetica', ch.selected ? 'bold' : 'normal');
      doc.setFontSize(7.2);
      doc.text(`${ch.selected ? '[Dipilih] ' : '[ ] '}${ch.label}`, cardX + 9, cy + 5.6);
    });

    doc.setFillColor(...BRAND_SKY);
    doc.roundedRect(cardX + cardW - 56, cardY + cardH - 12, 50, 8.5, 1, 1, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.text('Tampilkan Kode Bayar ->', cardX + cardW - 31, cardY + cardH - 6.5, { align: 'center' });
  } else if (stepNumber === 3) {
    // QR / VA instruction box
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(...BORDER_COLOR);
    doc.roundedRect(cardX + 6, bodyY, cardW - 12, 46, 1.2, 1.2, 'FD');

    // Mini QR square on the left
    const qx = cardX + 12;
    const qy = bodyY + 6;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...BRAND_SLATE);
    doc.rect(qx, qy, 32, 32, 'FD');
    doc.setFillColor(...BRAND_SLATE);
    doc.rect(qx + 3, qy + 3, 8, 8, 'F');
    doc.rect(qx + 21, qy + 3, 8, 8, 'F');
    doc.rect(qx + 3, qy + 21, 8, 8, 'F');
    doc.rect(qx + 13, qy + 13, 6, 6, 'F');
    doc.rect(qx + 21, qy + 15, 6, 6, 'F');
    doc.rect(qx + 15, qy + 23, 8, 5, 'F');

    doc.setTextColor(...BRAND_SLATE);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text('Nominal Tepat: Rp 150.000', qx + 38, qy + 6);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.text(`Order ID: ${opts.orderId}`, qx + 38, qy + 12);
    doc.text(`Kanal Aktif: ${opts.channelLabel}`, qx + 38, qy + 18);
    doc.text('Contoh VA BCA: 3901085100001', qx + 38, qy + 24);
    doc.setTextColor(...TEXT_MUTED);
    doc.text('Pindai QRIS atau transfer VA sesuai nominal sebelum kedaluwarsa.', qx + 38, qy + 30);

    doc.setFillColor(5, 150, 105);
    doc.roundedRect(cardX + cardW - 62, cardY + cardH - 12, 56, 8.5, 1, 1, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.text('Konfirmasi Settlement (Lunas)', cardX + cardW - 34, cardY + cardH - 6.5, { align: 'center' });
  } else {
    // Step 4: Settlement receipt
    doc.setFillColor(236, 253, 245);
    doc.setDrawColor(167, 243, 208);
    doc.roundedRect(cardX + 6, bodyY, cardW - 12, 14, 1.2, 1.2, 'FD');
    doc.setTextColor(...SUCCESS_TEXT);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text('STATUS: SETTLEMENT (LUNAS) — PAKET PRO +30 HARI AKTIF', cardX + 10, bodyY + 6);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.text(`Order ID ${opts.orderId} telah diverifikasi & seluruh fitur ERP terbuka penuh.`, cardX + 10, bodyY + 10.8);

    const receiptRows: Array<[string, string]> = [
      ['Merchant', `${COMPANY_LEGAL_IDENTITY.companyLegalName} (${COMPANY_LEGAL_IDENTITY.brandName})`],
      ['Order ID / Referensi', opts.orderId],
      ['Nominal Pembayaran', 'Rp 150.000 (Sekali bayar · 30 Hari)'],
      ['Metode Pembayaran', opts.channelLabel],
    ];
    receiptRows.forEach(([k, v], i) => {
      const ry = bodyY + 18 + i * 7.2;
      doc.setDrawColor(...BORDER_COLOR);
      doc.line(cardX + 6, ry + 5.2, cardX + cardW - 6, ry + 5.2);
      doc.setTextColor(...TEXT_MUTED);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.text(k, cardX + 8, ry + 3.5);
      doc.setTextColor(...BRAND_SLATE);
      doc.setFont('helvetica', 'bold');
      doc.text(v, cardX + cardW - 8, ry + 3.5, { align: 'right' });
    });
  }
}

export function downloadMidtransOnboardingFlowPdf(
  options: MidtransOnboardingFlowPdfOptions,
): string {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' }) as JsPdfWithAutoTable;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  const cleanUrl = options.appUrl.trim() || 'https://ventureledger.ventuream.id';
  const cleanCompany = options.companyName.trim() || COMPANY_LEGAL_IDENTITY.brandName;
  const sampleOrderId = options.sampleOrderId?.trim() || 'PRECOM-UMKM-202612-1042';
  const sampleChannel = options.sampleChannelLabel?.trim() || 'QRIS / Virtual Account BCA';

  let y = drawReportHeader(
    doc,
    'Dokumen Flow Transaksi & Checkout Midtrans',
    `Onboarding Merchant — ${COMPANY_LEGAL_IDENTITY.companyLegalName}`,
    [
      `Platform: ${COMPANY_LEGAL_IDENTITY.brandName}`,
      `Mode Uji: Pra-Komersial`,
      `Order Referensi: ${sampleOrderId}`,
    ],
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...BRAND_SLATE);
  doc.text('1. Identitas Merchant, Produk & Tautan Legalitas', margin, y);
  y += 3;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [['Parameter Onboarding', 'Keterangan Resmi']],
    body: [
      ['Nama Badan Usaha Merchant', COMPANY_LEGAL_IDENTITY.companyLegalName],
      ['Penanggung Jawab / Direktur', `${COMPANY_LEGAL_IDENTITY.directorName} (${COMPANY_LEGAL_IDENTITY.email})`],
      ['Nama Aplikasi / Layanan SaaS', `${COMPANY_LEGAL_IDENTITY.brandName} — Akuntansi SAK, FIFO, Pajak Coretax & V-Equity`],
      ['URL Aplikasi Live', cleanUrl],
      ['Tautan Kebijakan & Legalitas', `${cleanUrl}/syarat-ketentuan · ${cleanUrl}/kebijakan-refund · ${cleanUrl}/kebijakan-privasi`],
      ['Produk & Harga Langganan', `Paket Pro per Entitas Usaha — ${formatIDR(150_000)} / 30 hari (Sekali bayar tanpa auto-debit)`],
      ['Kanal Pembayaran Midtrans Snap', 'QRIS, Virtual Account (BCA / Mandiri / BNI / BRI), GoPay & Kartu Kredit/Debit'],
    ],
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8.2,
      cellPadding: 2.3,
      lineColor: BORDER_COLOR,
      lineWidth: 0.2,
      textColor: BRAND_SLATE,
      valign: 'middle',
    },
    headStyles: { fillColor: BRAND_SLATE, textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: SURFACE_ALT },
    columnStyles: {
      0: { cellWidth: 56, fontStyle: 'bold' },
      1: { cellWidth: contentWidth - 56 },
    },
  });

  y = (doc.lastAutoTable?.finalY ?? y) + 7;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...BRAND_SLATE);
  doc.text('2. Ringkasan Alur Transaksi Step-by-Step (Pemesanan s.d. Pembayaran Lunas)', margin, y);
  y += 3;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [['Tahap', 'Aktor & Layar', 'Ringkasan Proses & Hasil']],
    body: MIDTRANS_PRE_COMMERCIAL_STEPS.map((st) => [
      `Tahap ${st.stepNumber}`,
      `${st.actor}\n(${st.screenName})`,
      `${st.summary}\nOutput: ${st.expectedOutcome}`,
    ]),
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8,
      cellPadding: 2.3,
      lineColor: BORDER_COLOR,
      lineWidth: 0.2,
      textColor: BRAND_SLATE,
      valign: 'top',
    },
    headStyles: { fillColor: BRAND_SKY, textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: SURFACE_ALT },
    columnStyles: {
      0: { cellWidth: 20, fontStyle: 'bold', halign: 'center' },
      1: { cellWidth: 50 },
      2: { cellWidth: contentWidth - 70 },
    },
  });

  // Render 4 visual step-by-step screenshot pages (2 steps per page for crisp legibility)
  MIDTRANS_PRE_COMMERCIAL_STEPS.forEach((step, idx) => {
    if (idx % 2 === 0) {
      doc.addPage();
      y = 16;
    } else {
      y += 8;
    }

    doc.setFillColor(...BRAND_SLATE);
    doc.roundedRect(margin, y, contentWidth, 7.5, 1, 1, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text(step.title, margin + 3.5, y + 5.1);
    y += 9.5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...BRAND_SLATE);
    const descLines = doc.splitTextToSize(
      `Aktor: ${step.actor}   |   Layar: ${step.screenName}\n${step.summary}`,
      contentWidth,
    ) as string[];
    doc.text(descLines, margin, y);
    y += descLines.length * 3.8 + 2.5;

    const frameW = contentWidth;
    const frameH = 88;
    const uploaded = options.screenshots?.[step.stepNumber];

    if (uploaded?.dataUrl) {
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(...BORDER_COLOR);
      doc.setLineWidth(0.35);
      doc.roundedRect(margin, y, frameW, frameH, 1.5, 1.5, 'FD');

      const pad = 2;
      const maxImgW = frameW - pad * 2;
      const maxImgH = frameH - pad * 2;
      const aspect =
        uploaded.width > 0 && uploaded.height > 0 ? uploaded.width / uploaded.height : 16 / 9;
      let drawW = maxImgW;
      let drawH = drawW / aspect;
      if (drawH > maxImgH) {
        drawH = maxImgH;
        drawW = drawH * aspect;
      }
      const imgX = margin + (frameW - drawW) / 2;
      const imgY = y + (frameH - drawH) / 2;
      doc.addImage(uploaded.dataUrl, uploaded.format, imgX, imgY, drawW, drawH);
    } else {
      drawVectorStepMockup(doc, step.stepNumber, margin, y, frameW, frameH, {
        appUrl: cleanUrl,
        companyName: cleanCompany,
        orderId: sampleOrderId,
        channelLabel: sampleChannel,
      });
    }

    y += frameH + 3.5;
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(7.5);
    doc.setTextColor(...SUCCESS_TEXT);
    const outLines = doc.splitTextToSize(`Hasil yang Diharapkan: ${step.expectedOutcome}`, contentWidth) as string[];
    doc.text(outLines, margin, y);
    y += outLines.length * 3.4;

    if (y > pageHeight - 24 && idx % 2 === 0 && idx < MIDTRANS_PRE_COMMERCIAL_STEPS.length - 1) {
      // Ensure comfortable margin before footer
      y = pageHeight - 24;
    }
  });

  drawPageFooters(
    doc,
    `${COMPANY_LEGAL_IDENTITY.companyLegalName} · Dokumen Flow Transaksi Midtrans (${COMPANY_LEGAL_IDENTITY.brandName})`,
  );

  const fileName = `Flow_Transaksi_Midtrans_${safeSlug(COMPANY_LEGAL_IDENTITY.brandName)}.pdf`;
  triggerPdfDownload(doc, fileName);
  return fileName;
}
