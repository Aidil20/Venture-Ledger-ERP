import type { TenantBackupPayload } from '../shared/erp-types';
import {
  buildBackupExcelSheets,
  buildBackupFilename,
  buildBackupSummaryCsv,
} from '../shared/backup-export';

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadTenantBackupJson(
  payload: TenantBackupPayload,
  date: Date = new Date(),
): string {
  const filename = buildBackupFilename('json', date);
  const jsonText = JSON.stringify(payload, null, 2);
  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  triggerBlobDownload(blob, filename);
  return filename;
}

export function downloadTenantBackupCsv(
  payload: TenantBackupPayload,
  date: Date = new Date(),
): string {
  const filename = buildBackupFilename('csv', date);
  const csvText = buildBackupSummaryCsv(payload);
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });
  triggerBlobDownload(blob, filename);
  return filename;
}

export async function downloadTenantBackupXlsx(
  payload: TenantBackupPayload,
  date: Date = new Date(),
): Promise<string> {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  const sheets = buildBackupExcelSheets(payload);
  for (const sheet of sheets) {
    const safeName = sheet.sheetName.slice(0, 31);
    const rows = sheet.rows.length > 0 ? sheet.rows : [{ Keterangan: 'Belum ada data' }];
    const ws = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, safeName);
  }
  const filename = buildBackupFilename('xlsx', date);
  XLSX.writeFile(wb, filename);
  return filename;
}
