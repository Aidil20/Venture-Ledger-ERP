import type { JournalEntry, SubLedgerItem } from './erp-types';

export type CsvAmountMode = 'SEPARATE_DEBIT_CREDIT' | 'AMOUNT_WITH_TYPE' | 'SIGNED_AMOUNT';

export interface BankCsvColumnMapping {
  delimiter: ',' | ';' | '\t';
  headerRowIndex: number;
  dateCol: number;
  descriptionCol: number;
  amountMode: CsvAmountMode;
  debitCol: number; // Uang Keluar (DB)
  creditCol: number; // Uang Masuk (CR)
  amountCol: number; // Single amount column
  typeCol: number; // Optional CR / DB indicator column
}

export interface ParsedCsvTable {
  delimiter: ',' | ';' | '\t';
  rawRows: string[][];
  headerRowIndex: number;
  headers: string[];
  detectedMapping: BankCsvColumnMapping;
}

export type BankMutationDirection = 'IN' | 'OUT';

export interface ParsedBankMutationRow {
  rowKey: string;
  rowNumber: number;
  date: string; // YYYY-MM-DD
  rawDate: string;
  description: string;
  amount: number; // Always positive Rupiah
  direction: BankMutationDirection; // IN = Kredit (Masuk), OUT = Debit (Keluar)
}

export type BankMatchStatus = 'MATCHED' | 'CHECK' | 'UNRECORDED';

export interface BankJournalCandidate {
  journalId: string;
  referenceNo: string;
  entryDate: string;
  description: string;
  counterpartyName?: string;
  amount: number;
  direction: BankMutationDirection;
  referenceType: JournalEntry['referenceType'];
}

export interface BankReconciliationRowResult {
  mutation: ParsedBankMutationRow;
  status: BankMatchStatus;
  reconciled: boolean;
  reason: string;
  matchedJournal?: BankJournalCandidate;
  candidateJournals: BankJournalCandidate[];
  subLedgerCandidate?: SubLedgerItem;
  dateDiffDays?: number;
}

export interface BankReconciliationSummary {
  totalMutations: number;
  totalInflow: number;
  totalOutflow: number;
  netBankStatement: number;
  matchedCount: number;
  checkCount: number;
  unrecordedCount: number;
  reconciledCount: number;
  matchedAmount: number;
  checkAmount: number;
  unrecordedAmount: number;
  bookBankNetInPeriod: number;
  differenceAmount: number; // netBankStatement - bookBankNetInPeriod
  unreconciledNetAmount: number; // signed net of rows not yet reconciled
  periodStart: string | null;
  periodEnd: string | null;
}

export const BANK_RECON_STORAGE_PREFIX = 'ventureledger_bank_recon_v1_';

export const BANK_STATEMENT_CSV_TEMPLATE =
  '\uFEFF' +
  [
    'Tanggal,Keterangan,Debit (Keluar),Kredit (Masuk)',
    '2027-01-05,"TRANSFER MASUK PELANGGAN - INV-2026-074",0,50000000',
    '2027-01-08,"BIAYA ADMIN BANK & TRANSFER RTGS",25000,0',
    '2027-01-12,"PEMBAYARAN LISTRIK & INTERNET KANTOR",1850000,0',
    '2027-01-15,"PENDAPATAN JASA / BUNGA GIRO",0,450000',
  ].join('\n');

const MONTH_NAME_MAP: Record<string, string> = {
  jan: '01',
  januari: '01',
  january: '01',
  feb: '02',
  februari: '02',
  february: '02',
  mar: '03',
  maret: '03',
  march: '03',
  apr: '04',
  april: '04',
  mei: '05',
  may: '05',
  jun: '06',
  juni: '06',
  june: '06',
  jul: '07',
  juli: '07',
  july: '07',
  agu: '08',
  agustus: '08',
  aug: '08',
  august: '08',
  sep: '09',
  sept: '09',
  september: '09',
  okt: '10',
  oktober: '10',
  oct: '10',
  october: '10',
  nov: '11',
  november: '11',
  des: '12',
  desember: '12',
  dec: '12',
  december: '12',
};

function roundRupiah(n: number): number {
  return Math.round(Number(n) || 0);
}

export function detectCsvDelimiter(text: string): ',' | ';' | '\t' {
  const sampleLines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 12);

  const counts: Record<',' | ';' | '\t', number> = { ',': 0, ';': 0, '\t': 0 };
  for (const line of sampleLines) {
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (!inQuotes && (ch === ',' || ch === ';' || ch === '\t')) {
        counts[ch] += 1;
      }
    }
  }

  if (counts[';'] >= counts[','] && counts[';'] > 0) return ';';
  if (counts['\t'] > counts[','] && counts['\t'] > counts[';']) return '\t';
  return ',';
}

export function splitCsvLines(text: string, delimiter: ',' | ';' | '\t'): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (ch === '"') {
      if (inQuotes && clean[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (!inQuotes && ch === delimiter) {
      row.push(cell.trim());
      cell = '';
      continue;
    }

    if (!inQuotes && (ch === '\n' || ch === '\r')) {
      if (ch === '\r' && clean[i + 1] === '\n') i += 1;
      row.push(cell.trim());
      if (row.some((c) => c !== '')) {
        rows.push(row);
      }
      row = [];
      cell = '';
      continue;
    }

    cell += ch;
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some((c) => c !== '')) {
      rows.push(row);
    }
  }

  return rows;
}

function normalizeHeaderToken(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function findHeaderRowIndex(rows: string[][]): number {
  const headerKeywords = [
    'tanggal',
    'tgl',
    'date',
    'postingdate',
    'valuedate',
    'keterangan',
    'uraian',
    'berita',
    'remark',
    'description',
    'debit',
    'kredit',
    'credit',
    'mutasi',
    'jumlah',
    'nominal',
    'amount',
    'db',
    'cr',
  ];
  let bestIdx = 0;
  let bestScore = -1;

  for (let i = 0; i < Math.min(rows.length, 20); i += 1) {
    const r = rows[i];
    if (r.length < 2) continue;
    let score = 0;
    for (const cell of r) {
      const norm = normalizeHeaderToken(cell);
      if (!norm) continue;
      if (headerKeywords.some((kw) => norm === kw || norm.includes(kw))) {
        score += 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestScore >= 2 ? bestIdx : 0;
}

export function inferColumnMapping(headers: string[], headerRowIndex: number, delimiter: ',' | ';' | '\t'): BankCsvColumnMapping {
  let dateCol = -1;
  let descriptionCol = -1;
  let debitCol = -1;
  let creditCol = -1;
  let amountCol = -1;
  let typeCol = -1;

  headers.forEach((raw, idx) => {
    const norm = normalizeHeaderToken(raw);
    if (!norm) return;
    if (dateCol === -1 && (norm.includes('tanggal') || norm === 'tgl' || norm.includes('date'))) {
      dateCol = idx;
      return;
    }
    if (
      descriptionCol === -1 &&
      (norm.includes('keterangan') ||
        norm.includes('uraian') ||
        norm.includes('desc') ||
        norm.includes('berita') ||
        norm.includes('remark') ||
        norm.includes('narasi'))
    ) {
      descriptionCol = idx;
      return;
    }
    if (
      debitCol === -1 &&
      (norm.includes('debit') ||
        norm.includes('debet') ||
        norm.includes('keluar') ||
        norm === 'db' ||
        norm.includes('withdrawal'))
    ) {
      debitCol = idx;
      return;
    }
    if (
      creditCol === -1 &&
      (norm.includes('kredit') ||
        norm.includes('credit') ||
        norm.includes('masuk') ||
        norm === 'cr' ||
        norm.includes('deposit'))
    ) {
      creditCol = idx;
      return;
    }
    if (
      typeCol === -1 &&
      (norm === 'mutasi' || norm === 'tipe' || norm === 'type' || norm === 'drcr' || norm === 'dbcr')
    ) {
      typeCol = idx;
      return;
    }
    if (
      amountCol === -1 &&
      (norm.includes('jumlah') || norm.includes('nominal') || norm.includes('amount') || norm.includes('nilai'))
    ) {
      amountCol = idx;
    }
  });

  if (dateCol === -1) dateCol = 0;
  if (descriptionCol === -1) descriptionCol = headers.length > 1 ? 1 : 0;

  let amountMode: CsvAmountMode = 'SEPARATE_DEBIT_CREDIT';
  if (debitCol !== -1 || creditCol !== -1) {
    amountMode = 'SEPARATE_DEBIT_CREDIT';
  } else if (amountCol !== -1 && typeCol !== -1) {
    amountMode = 'AMOUNT_WITH_TYPE';
  } else if (amountCol !== -1) {
    amountMode = 'SIGNED_AMOUNT';
  } else if (headers.length >= 4) {
    debitCol = 2;
    creditCol = 3;
    amountMode = 'SEPARATE_DEBIT_CREDIT';
  } else if (headers.length === 3) {
    amountCol = 2;
    amountMode = 'SIGNED_AMOUNT';
  }

  return {
    delimiter,
    headerRowIndex,
    dateCol,
    descriptionCol,
    amountMode,
    debitCol: debitCol >= 0 ? debitCol : 2,
    creditCol: creditCol >= 0 ? creditCol : 3,
    amountCol: amountCol >= 0 ? amountCol : 2,
    typeCol: typeCol >= 0 ? typeCol : -1,
  };
}

export function parseBankCsvTable(text: string): ParsedCsvTable {
  const delimiter = detectCsvDelimiter(text);
  const rawRows = splitCsvLines(text, delimiter);
  if (rawRows.length === 0) {
    throw new Error('File CSV kosong atau tidak dapat dibaca.');
  }
  const headerRowIndex = findHeaderRowIndex(rawRows);
  const headerRow = rawRows[headerRowIndex] ?? rawRows[0];
  const maxCols = rawRows.reduce((m, r) => Math.max(m, r.length), headerRow.length);
  const headers = Array.from({ length: maxCols }, (_, idx) => headerRow[idx]?.trim() || `Kolom ${idx + 1}`);
  const detectedMapping = inferColumnMapping(headers, headerRowIndex, delimiter);
  return {
    delimiter,
    rawRows,
    headerRowIndex,
    headers,
    detectedMapping,
  };
}

export function parseIndonesianBankDate(raw: string, fallbackYear = new Date().getFullYear()): string | null {
  const s = raw.trim();
  if (!s || /^pend/i.test(s) || /^saldo/i.test(s) || /^total/i.test(s)) return null;

  // YYYY-MM-DD or YYYY/MM/DD
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      return `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY (with optional time)
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/);
  if (m) {
    const d = Number(m[1]);
    const mo = Number(m[2]);
    let y = Number(m[3]);
    if (y < 100) y += 2000;
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      return `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // DD/MM (BCA e-statement omits year)
  m = s.match(/^(\d{1,2})[-/](\d{1,2})$/);
  if (m) {
    const d = Number(m[1]);
    const mo = Number(m[2]);
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      return `${String(fallbackYear).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // DD Mon YYYY or DD-Mon-YYYY
  m = s.match(/^(\d{1,2})[\s-]+([a-zA-Z]{3,12})[\s-]+(\d{2,4})/);
  if (m) {
    const d = Number(m[1]);
    const moStr = MONTH_NAME_MAP[m[2].toLowerCase()];
    let y = Number(m[3]);
    if (y < 100) y += 2000;
    if (moStr && d >= 1 && d <= 31) {
      return `${String(y).padStart(4, '0')}-${moStr}-${String(d).padStart(2, '0')}`;
    }
  }

  return null;
}

export function parseBankCurrencyAmount(raw: string): {
  amount: number;
  embeddedType?: BankMutationDirection;
} {
  let s = raw.trim();
  if (!s) return { amount: 0 };

  let embeddedType: BankMutationDirection | undefined;
  if (/\bCR\b/i.test(s) || /\bKREDIT\b/i.test(s)) {
    embeddedType = 'IN';
    s = s.replace(/\b(CR|KREDIT)\b/gi, '');
  } else if (/\bDB\b/i.test(s) || /\bDR\b/i.test(s) || /\bDEBIT\b/i.test(s)) {
    embeddedType = 'OUT';
    s = s.replace(/\b(DB|DR|DEBIT)\b/gi, '');
  }

  let isNegative = false;
  if (s.startsWith('(') && s.endsWith(')')) {
    isNegative = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/Rp/gi, '').replace(/\s+/g, '').trim();
  if (s.startsWith('-')) {
    isNegative = true;
    s = s.slice(1);
  } else if (s.startsWith('+')) {
    s = s.slice(1);
  }

  // Strip stray characters except digits, comma, dot
  s = s.replace(/[^0-9.,]/g, '');
  if (!s) return { amount: 0, embeddedType };

  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  let normalized = s;

  if (lastDot !== -1 && lastComma !== -1) {
    // Whichever appears last is the decimal separator (e.g. 1.500.000,00 vs 1,500,000.00)
    if (lastComma > lastDot) {
      normalized = s.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = s.replace(/,/g, '');
    }
  } else if (lastComma !== -1) {
    // Single separator ',' -> if 1-2 trailing digits, decimal; if 3 digits, thousands separator
    const decimals = s.length - lastComma - 1;
    normalized = decimals === 3 && !s.includes('.') ? s.replace(/,/g, '') : s.replace(',', '.');
  } else if (lastDot !== -1) {
    const decimals = s.length - lastDot - 1;
    normalized = decimals === 3 ? s.replace(/\./g, '') : s;
  }

  const num = Number.parseFloat(normalized);
  if (!Number.isFinite(num)) return { amount: 0, embeddedType };
  const signed = isNegative ? -Math.abs(num) : num;
  return {
    amount: Math.round(signed),
    embeddedType,
  };
}

export function buildBankMutationRowKey(params: {
  rowNumber: number;
  date: string;
  direction: BankMutationDirection;
  amount: number;
  description: string;
}): string {
  const normDesc = params.description.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 48);
  return `${params.rowNumber}|${params.date}|${params.direction}|${roundRupiah(params.amount)}|${normDesc}`;
}

export function extractBankMutations(
  table: ParsedCsvTable,
  mapping: BankCsvColumnMapping,
  fallbackYear = new Date().getFullYear(),
): ParsedBankMutationRow[] {
  const result: ParsedBankMutationRow[] = [];

  for (let idx = mapping.headerRowIndex + 1; idx < table.rawRows.length; idx += 1) {
    const row = table.rawRows[idx];
    const rawDate = row[mapping.dateCol] ?? '';
    const date = parseIndonesianBankDate(rawDate, fallbackYear);
    if (!date) continue;

    const description = (row[mapping.descriptionCol] ?? '').replace(/\s+/g, ' ').trim() || 'Mutasi Bank';

    let direction: BankMutationDirection = 'IN';
    let amount = 0;

    if (mapping.amountMode === 'SEPARATE_DEBIT_CREDIT') {
      const parsedDebit = parseBankCurrencyAmount(row[mapping.debitCol] ?? '');
      const parsedCredit = parseBankCurrencyAmount(row[mapping.creditCol] ?? '');
      const debitAmt = Math.abs(parsedDebit.amount);
      const creditAmt = Math.abs(parsedCredit.amount);
      if (creditAmt > 0 && creditAmt >= debitAmt) {
        direction = 'IN';
        amount = creditAmt;
      } else if (debitAmt > 0) {
        direction = 'OUT';
        amount = debitAmt;
      }
    } else if (mapping.amountMode === 'AMOUNT_WITH_TYPE') {
      const parsedAmt = parseBankCurrencyAmount(row[mapping.amountCol] ?? '');
      const rawType = (mapping.typeCol >= 0 ? row[mapping.typeCol] ?? '' : '').trim().toUpperCase();
      if (
        rawType === 'DB' ||
        rawType === 'DR' ||
        rawType.includes('DEBIT') ||
        rawType.includes('DEBET') ||
        rawType.includes('KELUAR') ||
        rawType === 'D' ||
        parsedAmt.embeddedType === 'OUT' ||
        parsedAmt.amount < 0
      ) {
        direction = 'OUT';
      } else {
        direction = 'IN';
      }
      amount = Math.abs(parsedAmt.amount);
    } else {
      // SIGNED_AMOUNT
      const parsedAmt = parseBankCurrencyAmount(row[mapping.amountCol] ?? '');
      if (parsedAmt.embeddedType) {
        direction = parsedAmt.embeddedType;
      } else {
        direction = parsedAmt.amount < 0 ? 'OUT' : 'IN';
      }
      amount = Math.abs(parsedAmt.amount);
    }

    if (amount <= 0) continue;

    const rowNumber = idx + 1;
    result.push({
      rowKey: buildBankMutationRowKey({ rowNumber, date, direction, amount, description }),
      rowNumber,
      date,
      rawDate,
      description,
      amount,
      direction,
    });
  }

  return result;
}

export function diffDateDays(dateA: string, dateB: string): number {
  const [ya, ma, da] = dateA.split('-').map(Number);
  const [yb, mb, db] = dateB.split('-').map(Number);
  if (!ya || !ma || !da || !yb || !mb || !db) return 9999;
  const msA = Date.UTC(ya, ma - 1, da);
  const msB = Date.UTC(yb, mb - 1, db);
  return Math.round((msA - msB) / 86400000);
}

export function extractBank1102Candidates(journals: readonly JournalEntry[]): BankJournalCandidate[] {
  const candidates: BankJournalCandidate[] = [];
  for (const j of journals) {
    let bankDebit = 0;
    let bankCredit = 0;
    for (const line of j.lines) {
      if (line.accountCode === '1102') {
        bankDebit += Number(line.debit) || 0;
        bankCredit += Number(line.credit) || 0;
      }
    }
    const net = roundRupiah(bankDebit - bankCredit);
    if (net === 0) continue;
    candidates.push({
      journalId: j.id,
      referenceNo: j.referenceNo,
      entryDate: j.entryDate,
      description: j.description,
      counterpartyName: j.counterpartyName,
      amount: Math.abs(net),
      direction: net > 0 ? 'IN' : 'OUT',
      referenceType: j.referenceType,
    });
  }
  return candidates;
}

export function reconcileBankMutations(params: {
  mutations: readonly ParsedBankMutationRow[];
  journals: readonly JournalEntry[];
  openPayables?: readonly SubLedgerItem[];
  openReceivables?: readonly SubLedgerItem[];
  reconciledKeys?: ReadonlySet<string> | readonly string[];
  dateToleranceDays?: number;
}): {
  rows: BankReconciliationRowResult[];
  summary: BankReconciliationSummary;
} {
  const {
    mutations,
    journals,
    openPayables = [],
    openReceivables = [],
    reconciledKeys = [],
    dateToleranceDays = 3,
  } = params;

  const reconciledSet =
    reconciledKeys instanceof Set ? reconciledKeys : new Set<string>(reconciledKeys);
  const bankCandidates = extractBank1102Candidates(journals);
  const usedJournalIds = new Set<string>();

  const rows: BankReconciliationRowResult[] = mutations.map((mutation) => {
    const isReconciled = reconciledSet.has(mutation.rowKey);

    // 1. All GL 1102 candidates with exact same amount & direction
    const sameAmountCandidates = bankCandidates
      .filter(
        (c) =>
          c.direction === mutation.direction &&
          Math.abs(c.amount - mutation.amount) < 1 &&
          !usedJournalIds.has(c.journalId),
      )
      .sort(
        (a, b) =>
          Math.abs(diffDateDays(mutation.date, a.entryDate)) -
          Math.abs(diffDateDays(mutation.date, b.entryDate)),
      );

    const withinTolerance = sameAmountCandidates.filter(
      (c) => Math.abs(diffDateDays(mutation.date, c.entryDate)) <= dateToleranceDays,
    );

    if (withinTolerance.length === 1) {
      const matched = withinTolerance[0];
      usedJournalIds.add(matched.journalId);
      const dayDiff = Math.abs(diffDateDays(mutation.date, matched.entryDate));
      return {
        mutation,
        status: 'MATCHED',
        reconciled: isReconciled,
        reason: `Cocok dengan jurnal ${matched.referenceNo} (${matched.entryDate}${
          dayDiff === 0 ? ', tanggal sama persis' : `, selisih ${dayDiff} hari`
        }).`,
        matchedJournal: matched,
        candidateJournals: withinTolerance,
        dateDiffDays: dayDiff,
      };
    }

    if (withinTolerance.length > 1) {
      return {
        mutation,
        status: 'CHECK',
        reconciled: isReconciled,
        reason: `Ditemukan ${withinTolerance.length} kandidat jurnal 1102 dengan nominal dan arah sama dalam rentang ±${dateToleranceDays} hari.`,
        candidateJournals: withinTolerance,
        dateDiffDays: Math.abs(diffDateDays(mutation.date, withinTolerance[0].entryDate)),
      };
    }

    if (sameAmountCandidates.length >= 1) {
      const nearest = sameAmountCandidates[0];
      const dayDiff = Math.abs(diffDateDays(mutation.date, nearest.entryDate));
      return {
        mutation,
        status: 'CHECK',
        reconciled: isReconciled,
        reason: `Nominal sama dengan jurnal ${nearest.referenceNo} (${nearest.entryDate}), tetapi selisih tanggal ${dayDiff} hari (> ±${dateToleranceDays} hari).`,
        candidateJournals: sameAmountCandidates,
        dateDiffDays: dayDiff,
      };
    }

    // 2. Check open invoices in Buku Piutang (1201, IN) or Buku Utang (2101, OUT)
    const subLedgerPool = mutation.direction === 'IN' ? openReceivables : openPayables;
    const openSubMatches = subLedgerPool
      .filter((item) => item.status !== 'PAID' && Math.abs(item.remainingAmount - mutation.amount) < 1)
      .sort(
        (a, b) =>
          Math.abs(diffDateDays(mutation.date, a.entryDate)) -
          Math.abs(diffDateDays(mutation.date, b.entryDate)),
      );

    if (openSubMatches.length > 0) {
      const target = openSubMatches[0];
      const dayDiff = Math.abs(diffDateDays(mutation.date, target.entryDate));
      return {
        mutation,
        status: 'CHECK',
        reconciled: isReconciled,
        reason: `Nominal cocok dengan tagihan ${
          mutation.direction === 'IN' ? 'Piutang (1201)' : 'Utang (2101)'
        } terbuka ${target.referenceNo} (${target.counterpartyName}) — siap dicatat pelunasannya.`,
        candidateJournals: [],
        subLedgerCandidate: target,
        dateDiffDays: dayDiff,
      };
    }

    return {
      mutation,
      status: 'UNRECORDED',
      reconciled: isReconciled,
      reason: 'Belum ada jurnal Kas/Bank (1102) yang cocok pada periode ini.',
      candidateJournals: [],
    };
  });

  let totalInflow = 0;
  let totalOutflow = 0;
  let matchedCount = 0;
  let checkCount = 0;
  let unrecordedCount = 0;
  let reconciledCount = 0;
  let matchedAmount = 0;
  let checkAmount = 0;
  let unrecordedAmount = 0;
  let unreconciledNetAmount = 0;
  let periodStart: string | null = null;
  let periodEnd: string | null = null;

  for (const r of rows) {
    const { mutation } = r;
    if (!periodStart || mutation.date < periodStart) periodStart = mutation.date;
    if (!periodEnd || mutation.date > periodEnd) periodEnd = mutation.date;

    if (mutation.direction === 'IN') {
      totalInflow += mutation.amount;
    } else {
      totalOutflow += mutation.amount;
    }

    if (r.status === 'MATCHED') {
      matchedCount += 1;
      matchedAmount += mutation.amount;
    } else if (r.status === 'CHECK') {
      checkCount += 1;
      checkAmount += mutation.amount;
    } else {
      unrecordedCount += 1;
      unrecordedAmount += mutation.amount;
    }

    if (r.reconciled) {
      reconciledCount += 1;
    } else {
      unreconciledNetAmount += mutation.direction === 'IN' ? mutation.amount : -mutation.amount;
    }
  }

  let bookBankNetInPeriod = 0;
  if (periodStart && periodEnd) {
    for (const c of bankCandidates) {
      if (c.entryDate >= periodStart && c.entryDate <= periodEnd) {
        bookBankNetInPeriod += c.direction === 'IN' ? c.amount : -c.amount;
      }
    }
  }

  const netBankStatement = totalInflow - totalOutflow;
  const differenceAmount = netBankStatement - bookBankNetInPeriod;

  return {
    rows,
    summary: {
      totalMutations: rows.length,
      totalInflow,
      totalOutflow,
      netBankStatement,
      matchedCount,
      checkCount,
      unrecordedCount,
      reconciledCount,
      matchedAmount,
      checkAmount,
      unrecordedAmount,
      bookBankNetInPeriod,
      differenceAmount,
      unreconciledNetAmount,
      periodStart,
      periodEnd,
    },
  };
}
