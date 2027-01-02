export type SupportFaqCategory =
  | 'Memulai'
  | 'Laporan'
  | 'Inventori'
  | 'Akun'
  | 'Tim'
  | 'Dokumen'
  | 'Akuntansi'
  | 'Billing'
  | 'Keamanan';

export interface SupportFaqItem {
  id: string;
  category: SupportFaqCategory;
  keywords: string[];
  question: string;
  answer: string;
}

export interface SupportQuickChip {
  id: string;
  label: string;
  faqId?: string;
  query?: string;
  action?: 'faq' | 'contact';
}

export interface SupportFaqMatch {
  item: SupportFaqItem;
  score: number;
}

export const SUPPORT_WHATSAPP_NUMBER = '6285129100471';
export const SUPPORT_EMAIL_ADDRESS = 'pt.ventuream@gmail.com';

export const SUPPORT_WELCOME_MESSAGE =
  'Halo! Ada yang bisa saya bantu? Pilih topik cepat di bawah atau ketik pertanyaan Anda.';

export const SUPPORT_FALLBACK_MESSAGE =
  'Maaf, saya belum menemukan jawaban pasti untuk pertanyaan tersebut. Anda bisa langsung menghubungi tim dukungan kami melalui WhatsApp atau Email di bawah.';

export const SUPPORT_CONTACT_MESSAGE =
  'Anda dapat langsung menghubungi tim dukungan resmi VentureLedger ERP melalui tombol hijau **Hubungi Admin via WhatsApp** atau tautan **Kirim Email** di bagian bawah panel ini. Sertakan email akun, nama perusahaan, dan detail kendala (atau Order ID bila terkait pembayaran Pro) agar kami lebih cepat membantu.';

export const SUPPORT_QUICK_CHIPS: SupportQuickChip[] = [
  { id: 'chip-quickstart', label: 'Mulai Cepat', faqId: 'faq-mulai-cepat', action: 'faq' },
  { id: 'chip-zero-report', label: 'Laporan Rp 0 / Tahun', faqId: 'faq-laporan-nol', action: 'faq' },
  { id: 'chip-low-stock', label: 'Stok & Badge Peringatan', faqId: 'faq-badge-stok', action: 'faq' },
  { id: 'chip-auth-reset', label: 'Login & Reset Sandi', faqId: 'faq-login-reset', action: 'faq' },
  { id: 'chip-rbac', label: 'Multi-User (RBAC)', faqId: 'faq-multi-user-rbac', action: 'faq' },
  { id: 'chip-docs-wa', label: 'Invoice, Struk & WA', faqId: 'faq-invoice-struk-wa', action: 'faq' },
  { id: 'chip-billing', label: 'Pembayaran Pro Midtrans', faqId: 'faq-billing-midtrans', action: 'faq' },
  { id: 'chip-contact', label: 'Hubungi Admin', action: 'contact' },
];

export const SUPPORT_FAQS: SupportFaqItem[] = [
  {
    id: 'faq-mulai-cepat',
    category: 'Memulai',
    keywords: [
      'mulai',
      'mulai cepat',
      'panduan',
      'onboarding',
      'baru',
      'awal',
      'cara pakai',
      'tutorial',
      'manual',
      'setup',
      'profil',
      'modal awal',
      '3101',
      'langkah',
      'pertama',
    ],
    question: 'Bagaimana panduan Mulai Cepat 3 Langkah di VentureLedger ERP?',
    answer:
      'Ikuti 3 langkah awal dari Manual Book Edisi 2027:\n1. Lengkapi Profil & Entitas di menu Pengaturan (nama usaha, alamat, dan no. WA).\n2. Tambahkan minimal 1 produk (SKU) di Manajemen Inventori atau catat Setoran Modal (3101).\n3. Catat transaksi pertama melalui Penjualan (POS), Pembelian (FIFO), atau Biaya.\n\nSetelah ketiga langkah selesai, kartu Panduan Mulai Cepat di Dasbor akan otomatis tercentang dan hilang.',
  },
  {
    id: 'faq-laporan-nol',
    category: 'Laporan',
    keywords: [
      '0',
      'nol',
      'rp 0',
      'rp0',
      'kosong',
      'tidak muncul',
      'hilang',
      'tahun',
      '2026',
      '2027',
      'filter tahun',
      'laporan kosong',
      'transaksi tidak tampil',
      'dropdown tahun',
      'periode',
      'neraca kosong',
      'laba rugi nol',
    ],
    question: 'Mengapa transaksi tidak muncul atau Laporan Keuangan menampilkan Rp 0?',
    answer:
      'Periksa dropdown **Tahun** di pojok kanan atas aplikasi:\n1. Pastikan tahun buku sesuai tanggal transaksi Anda (misalnya ubah dari `2026` ke `2027`).\n2. Pastikan tanggal transaksi tidak berada di tahun yang berbeda dari filter aktif.\n3. Muat ulang halaman bila transaksi baru saja disimpan dari perangkat lain.\n\nLaporan Laba Rugi, Neraca, dan Dasbor otomatis dihitung ulang mengikuti tahun yang dipilih.',
  },
  {
    id: 'faq-badge-stok',
    category: 'Inventori',
    keywords: [
      'badge',
      'peringatan',
      '2!',
      '1!',
      'tanda seru',
      'notifikasi stok',
      'stok menipis',
      'stok minimum',
      'reorder',
      'batas minimum',
      'inventori',
      'sku',
      'restok',
      'minus',
      'hapus sku',
    ],
    question: 'Apa arti badge peringatan Inventori (mis. `2!`) di menu?',
    answer:
      'Angka merah/peringatan (seperti `2!`) menunjukkan jumlah SKU aktif yang sisa stoknya berada di bawah batas minimum (*reorder point*).\n1. Buka menu **Manajemen Inventori** untuk melihat SKU bertanda stok menipis.\n2. Lakukan pembelian/restok melalui menu **Pembelian Stok (FIFO)**.\n3. Jika peringatan tidak diperlukan, ubah batas minimum SKU menjadi `0` atau hapus SKU yang belum memiliki riwayat mutasi.',
  },
  {
    id: 'faq-opname-retur',
    category: 'Inventori',
    keywords: [
      'opname',
      'stok opname',
      'selisih',
      'rusak',
      'hilang',
      'kadaluarsa',
      'retur',
      'return',
      'retur penjualan',
      'retur pembelian',
      'fifo',
      '1301',
      'penyesuaian',
      'koreksi stok',
      'minus',
      'lebih',
      'kurang',
    ],
    question: 'Bagaimana cara melakukan Stok Opname dan Retur Penjualan/Pembelian?',
    answer:
      'Seluruh penyesuaian otomatis menyinkronkan layer FIFO dan akun Persediaan `1301`:\n1. **Stok Opname:** Buka Manajemen Inventori → tab **Stok Opname**, pilih SKU, masukkan stok fisik aktual & alasan (Rusak/Hilang/Kadaluarsa/Koreksi Lebih). Selisih kurang mengurangi layer FIFO tertua; selisih lebih menambah layer baru.\n2. **Retur Penjualan:** Pada riwayat POS, klik **Catat Retur**, isi qty retur & metode pengembalian (Kas/Bank atau potong Piutang `1201`).\n3. **Retur Pembelian:** Pada riwayat Pembelian FIFO, klik **Catat Retur**, isi qty retur & pilih Refund Kas/Bank atau potong Utang `2101`.\n\n*Catatan: Aksi opname dan retur tersedia untuk Owner & Akuntan.*',
  },
  {
    id: 'faq-login-reset',
    category: 'Akun',
    keywords: [
      'login',
      'masuk',
      'daftar',
      'google',
      'password',
      'sandi',
      'kata sandi',
      'lupa',
      'lupa sandi',
      'reset',
      'verifikasi',
      'email verifikasi',
      'spam',
      'promosi',
      'email belum masuk',
      'gabung akun',
    ],
    question: 'Bagaimana cara Login, Verifikasi Email, atau Reset Kata Sandi?',
    answer:
      'VentureLedger ERP mendukung login **Google** maupun **Email/Password**:\n1. Akun Google dan Email/Password dengan alamat email yang sama otomatis digabung ke satu akun.\n2. Jika email verifikasi atau tautan reset sandi dari VentureLedger ERP belum masuk ke kotak masuk, periksa folder **Spam / Promosi / Junk**.\n3. Setelah klik tautan verifikasi di email, kembali ke aplikasi dan tekan **"Sudah Verifikasi"**.',
  },
  {
    id: 'faq-multi-user-rbac',
    category: 'Tim',
    keywords: [
      'multi user',
      'multi-user',
      'rbac',
      'tim',
      'anggota',
      'undang',
      'invite',
      'peran',
      'role',
      'owner',
      'akuntan',
      'kasir',
      'kuota',
      '5 anggota',
      'hak akses',
      'izin',
    ],
    question: 'Apa perbedaan peran Owner, Akuntan, dan Kasir (Multi-User RBAC)?',
    answer:
      'Kuota Paket Pro mendukung hingga **5 anggota aktif** per entitas:\n1. **Owner:** Akses penuh seluruh modul, termasuk Billing Langganan, V-Equity (dividen), Manajemen Tim, dan buka kunci periode.\n2. **Akuntan:** Akses penuh pembukuan, inventori, opname/retur, aset tetap, rekonsiliasi bank, dan laporan; POS bersifat *read-only*; tanpa Billing, V-Equity, & Manajemen Tim.\n3. **Kasir:** Fokus operasional harian (POS, stok keluar, cetak struk/invoice, terima piutang penjualan) tanpa akses laporan keuangan sensitif, harga pokok, atau pengaturan tim.',
  },
  {
    id: 'faq-invoice-struk-wa',
    category: 'Dokumen',
    keywords: [
      'invoice',
      'faktur',
      'pdf',
      'struk',
      'thermal',
      '58mm',
      '80mm',
      'cetak',
      'print',
      'wa',
      'whatsapp',
      'ingatkan wa',
      'pengingat',
      'piutang',
      'jatuh tempo',
      'tagihan',
      'nota',
      'receipt',
    ],
    question: 'Bagaimana cara mencetak Invoice PDF, Struk Thermal, dan Pengingat WA?',
    answer:
      'Dokumen penjualan dan penagihan dapat langsung diakses dari POS & Buku Piutang:\n1. **Invoice PDF (A4):** Klik tombol cetak/unduh Invoice di riwayat POS setelah transaksi tersimpan.\n2. **Struk Thermal (`58mm` / `80mm`):** Pilih ukuran kertas thermal pada pratinjau struk untuk mencetak ke printer kasir.\n3. **Ingatkan WA:** Di menu **Buku Utang & Piutang**, klik tombol **Ingatkan WA** pada tagihan jatuh tempo untuk membuka pesan penagihan otomatis melalui `wa.me`.\n\n*Tombol bantuan ini otomatis tersembunyi saat mencetak dokumen.*',
  },
  {
    id: 'faq-sak-calk',
    category: 'Laporan',
    keywords: [
      'sak',
      'sak emkm',
      'sak ep',
      'emkm',
      'ep',
      'calk',
      'lampiran calk',
      'catatan laporan',
      'sesuaikan catatan',
      'ekspor pdf',
      'laporan keuangan',
      'neraca',
      'laba rugi',
      'pdf laporan',
    ],
    question: 'Bagaimana cara menampilkan SAK EMKM / SAK EP dan Lampiran CALK?',
    answer:
      'Pengaturan standar laporan dan Catatan atas Laporan Keuangan (CALK):\n1. Pilih **`SAK EMKM`** atau **`SAK EP`** pada dropdown biru di header kanan atas.\n2. Buka menu **Laporan Keuangan (SAK)**, lalu centang **"Sertakan Lampiran CALK"** sebelum mencetak/ekspor PDF.\n3. Untuk mengedit teks naratif CALK (sektor usaha, catatan kebijakan, kota & penandatangan), klik tombol **"Sesuaikan Catatan"**.',
  },
  {
    id: 'faq-aset-rekonsiliasi',
    category: 'Akuntansi',
    keywords: [
      'aset',
      'aset tetap',
      'penyusutan',
      'depresiasi',
      'garis lurus',
      'straight line',
      '1501',
      '1502',
      '6105',
      'rekonsiliasi',
      'bank',
      'mutasi',
      'csv',
      'rekening koran',
      'bca',
      'mandiri',
      'bri',
      'bni',
      'bsi',
      '1102',
    ],
    question: 'Bagaimana cara menggunakan Aset Tetap & Rekonsiliasi Mutasi Bank CSV?',
    answer:
      'Kedua modul berada di bawah grup Akuntansi (khusus Owner & Akuntan):\n1. **Aset Tetap & Penyusutan:** Input aset beserta umur manfaat dan nilai residu. Klik **"Jalankan Penyusutan Bulan Ini"** untuk menjurnal otomatis metode garis lurus (Debit `6105`, Kredit `1502`) tanpa duplikasi bulan yang sama.\n2. **Rekonsiliasi Bank (CSV):** Unduh template atau unggah file `.csv` rekening koran Anda. File diproses **100% lokal di browser** untuk keamanan lalu dicocokkan otomatis dengan mutasi akun Bank `1102` dan Utang/Piutang (±3 hari).',
  },
  {
    id: 'faq-periode-terkunci',
    category: 'Akuntansi',
    keywords: [
      'kunci',
      'terkunci',
      'kunci periode',
      'tutup buku',
      'period lock',
      'buka kunci',
      'tidak bisa edit',
      'tidak bisa simpan',
      'sudah ditutup',
      'lock',
      'backup',
      'unduh backup',
    ],
    question: 'Mengapa muncul pesan Periode Terkunci / Tutup Buku?',
    answer:
      'Periode bulan atau tahun buku tersebut sedang dikunci untuk menjaga integritas laporan:\n1. Selama periode berstatus **TERKUNCI**, penambahan, perubahan, retur, dan stok opname pada tanggal di dalamnya otomatis ditolak.\n2. Jika diperlukan penyesuaian, hubungi **Owner** perusahaan untuk membuka kunci periode melalui panel **Kunci Periode / Tutup Buku**.\n3. Owner juga dapat mengunduh arsip cadangan lengkap (`.json` / `.xlsx` / `.csv`) di Pengaturan Perusahaan.',
  },
  {
    id: 'faq-permission-denied',
    category: 'Keamanan',
    keywords: [
      'error',
      'permission',
      'permission-denied',
      'permission denied',
      'firestore',
      'akses ditolak',
      'missing or insufficient permissions',
      'tidak bisa simpan',
      'gagal simpan',
      'ditolak',
      'kendala',
      'bug',
    ],
    question: 'Bagaimana mengatasi error akses Firestore (`permission-denied`)?',
    answer:
      'Lakukan pengecekan cepat berikut:\n1. Pastikan **email akun Anda sudah terverifikasi** (tidak tertahan di layar verifikasi).\n2. Pastikan **peran akun** Anda memiliki izin untuk aksi tersebut (misalnya Kasir tidak bisa melakukan opname/retur atau mengubah pengaturan).\n3. **Muat ulang halaman**, atau keluar lalu masuk kembali untuk menyegarkan sesi keamanan.\n4. Jika pesan masih muncul, kirim **tangkapan layar error** (termasuk teks `Detail:` bila ada) ke Admin melalui WhatsApp di bawah.',
  },
  {
    id: 'faq-billing-midtrans',
    category: 'Billing',
    keywords: [
      'bayar',
      'pembayaran',
      'lunas',
      'pro',
      'paket pro',
      'langganan',
      'kelola langganan',
      'midtrans',
      'va',
      'virtual account',
      'bank transfer',
      'transfer',
      'gopay',
      'emoney',
      'e-money',
      '150000',
      '150.000',
      '30 hari',
      'trial',
      'uji coba',
      'auto-debit',
      'order id',
      'vld-pro',
      'pending',
      'belum aktif',
    ],
    question: 'Pembayaran Paket Pro (Rp150.000/30 hari) sudah dibayar tetapi belum aktif?',
    answer:
      'Info langganan & aktivasi Paket Pro VentureLedger ERP:\n1. Uji coba gratis **14 hari tanpa auto-debit**; perpanjangan **Rp150.000 / 30 hari** melalui **Bank Transfer & GoPay eMoney (Midtrans Production)**.\n2. Setelah membayar, **muat ulang halaman** atau buka modal **Kelola Langganan** — sistem otomatis memeriksa status order terbaru ke Midtrans.\n3. Jika sudah lebih dari **15 menit** status masih belum aktif, klik **Hubungi Admin via WhatsApp** di bawah dan sertakan **`Order ID` (`VLD-PRO-...`)** Anda.',
  },
];

function normalizeQuery(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\w\s./-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function findBestSupportFaq(
  rawQuery: string,
  faqs: SupportFaqItem[] = SUPPORT_FAQS,
): SupportFaqMatch | null {
  const normalized = normalizeQuery(rawQuery);
  if (!normalized) return null;

  const tokens = normalized.split(' ').filter((t) => t.length >= 2 || t === '0');
  if (tokens.length === 0) return null;

  let best: SupportFaqMatch | null = null;

  for (const item of faqs) {
    let score = 0;
    const questionNorm = normalizeQuery(item.question);
    const answerNorm = normalizeQuery(item.answer);

    for (const kw of item.keywords) {
      const kwNorm = normalizeQuery(kw);
      if (!kwNorm) continue;
      if (normalized === kwNorm) {
        score += 12;
      } else if (kwNorm.includes(' ')) {
        if (normalized.includes(kwNorm)) score += 9;
      } else {
        if (tokens.includes(kwNorm)) {
          score += kwNorm.length >= 4 ? 6 : 5;
        } else if (kwNorm.length >= 4 && normalized.includes(kwNorm)) {
          score += 3;
        }
      }
    }

    for (const token of tokens) {
      if (token.length < 3) continue;
      if (questionNorm.includes(token)) score += 2;
      else if (answerNorm.includes(token)) score += 1;
    }

    if (score >= 4 && (!best || score > best.score)) {
      best = { item, score };
    }
  }

  return best;
}

export function isContactIntent(rawQuery: string): boolean {
  const normalized = normalizeQuery(rawQuery);
  if (!normalized) return false;
  return /\b(hubungi|admin|cs|support|customer service|bantuan manusia|whatsapp|kontak|komplain)\b/.test(
    normalized,
  );
}

export function buildSupportWhatsAppMessage(params: {
  email?: string | null;
  companyName?: string | null;
  role?: string | null;
  issue?: string | null;
}): string {
  const emailLine = params.email?.trim() || '-';
  const companyPart = params.companyName?.trim() || '';
  const rolePart = params.role?.trim() ? params.role.trim().toUpperCase() : '';
  const identityLine =
    companyPart && rolePart
      ? `${companyPart} (${rolePart})`
      : companyPart || rolePart || '-';
  const issueLine = params.issue?.trim() || 'Butuh bantuan penggunaan VentureLedger ERP';

  return [
    'Halo Tim Support VentureLedger ERP,',
    `Email Akun: ${emailLine}`,
    `Peran / Perusahaan: ${identityLine}`,
    `Kendala: ${issueLine}`,
  ].join('\n');
}

export function buildSupportWhatsAppUrl(params: {
  email?: string | null;
  companyName?: string | null;
  role?: string | null;
  issue?: string | null;
}): string {
  const message = buildSupportWhatsAppMessage(params);
  return `https://wa.me/${SUPPORT_WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
}

export function buildSupportMailtoUrl(params: {
  email?: string | null;
  companyName?: string | null;
  role?: string | null;
  issue?: string | null;
}): string {
  const subject = 'Bantuan VentureLedger ERP';
  const body = buildSupportWhatsAppMessage(params);
  return `mailto:${SUPPORT_EMAIL_ADDRESS}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
