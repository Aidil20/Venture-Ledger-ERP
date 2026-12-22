export type LegalRoutePath =
  | '/syarat-ketentuan'
  | '/kebijakan-refund'
  | '/kebijakan-privasi'
  | '/legal';

export const COMPANY_LEGAL_IDENTITY = {
  companyLegalName: 'PT Venture Asset Management (VentureAM Group)',
  brandName: 'VentureLedger ERP',
  directorName: 'Aidil Syahdan',
  directorTitle: 'Direktur Utama',
  locationSigned: 'Aceh, 22 Desember 2026',
  address: 'Provinsi Aceh 23361, Indonesia',
  email: 'pt.ventuream@gmail.com',
  whatsappDisplay: '+62 851-2910-0471',
  whatsappRaw: '+6285129100471',
  whatsappUrl: 'https://wa.me/6285129100471',
  supportHours: 'Senin–Jumat, 09.00–17.00 WIB (di luar hari libur nasional)',
  pdfAssetUrl: '/assets/aistudio/Dokumen_Legalitas_Web.._385d07ea.pdf',
} as const;

export const LEGAL_ROUTE_LINKS: Array<{
  path: LegalRoutePath;
  shortLabel: string;
  title: string;
}> = [
  {
    path: '/syarat-ketentuan',
    shortLabel: 'Syarat & Ketentuan',
    title: 'Bagian I: Syarat dan Ketentuan Layanan (Terms & Conditions)',
  },
  {
    path: '/kebijakan-refund',
    shortLabel: 'Kebijakan Refund',
    title: 'Bagian II: Kebijakan Pengembalian Dana (Refund Policy)',
  },
  {
    path: '/kebijakan-privasi',
    shortLabel: 'Kebijakan Privasi',
    title: 'Bagian III: Kebijakan Privasi (Privacy Policy — UU PDP)',
  },
];

export interface LegalSectionItem {
  heading: string;
  paragraphs?: string[];
  bullets?: Array<{
    lead?: string;
    text: string;
  }>;
}

export const TERMS_SECTIONS: LegalSectionItem[] = [
  {
    heading: '1. Ketentuan Penggunaan & Persetujuan Umum',
    paragraphs: [
      'Layanan portal web perangkat lunak VentureLedger ERP ("Platform") dimiliki, dikelola, dan dioperasikan oleh PT Venture Asset Management (VentureAM Group) ("Kami"). Dengan mendaftar, mengakses, atau berlangganan Platform ini, Anda ("Pengguna") menyatakan telah membaca, memahami, dan menyetujui seluruh ketentuan yang tercantum dalam dokumen ini. Apabila Anda tidak menyetujui salah satu ketentuan, Anda wajib segera menghentikan akses dan penggunaan Platform.',
    ],
  },
  {
    heading: '2. Ruang Lingkup & Kelayakan Pengguna (Eligibility)',
    paragraphs: [
      'VentureLedger ERP adalah perangkat lunak berbasis cloud (Software as a Service / SaaS) untuk pencatatan transaksi, penyusunan laporan keuangan standar (SAK EMKM / SAK EP), distribusi laba multi-owner, serta ekspor data perpajakan (XML / CSV Coretax DJP). Platform ini ditujukan bagi pelaku UMKM, entitas usaha, maupun perwakilan resmi yang cakap secara hukum menurut peraturan perundang-undangan di Indonesia.',
    ],
  },
  {
    heading: '3. Pemberian Lisensi & Pembatasan (Grant of License)',
    paragraphs: [
      'Selama masa berlangganan berstatus aktif, Kami memberikan kepada Pengguna lisensi terbatas yang bersifat non-eksklusif, tidak dapat dipindahtangankan, dan hanya untuk keperluan operasional internal usaha. Pengguna dilarang untuk:',
    ],
    bullets: [
      {
        text: 'memodifikasi, mengadaptasi, mendekompilasi, membongkar, atau melakukan rekayasa balik (reverse engineering) terhadap bagian mana pun dari kode sumber maupun arsitektur Platform;',
      },
      { text: 'membuat karya turunan berdasarkan Platform;' },
      {
        text: 'menyewakan, menjual kembali (resell), mensublisensikan, atau memberikan akses akun kepada pihak ketiga yang tidak berwenang.',
      },
    ],
  },
  {
    heading: '4. Hak Kekayaan Intelektual & Kepemilikan Data',
    bullets: [
      {
        lead: 'Hak Milik Platform:',
        text: 'Seluruh kode perangkat lunak, desain antarmuka, dokumentasi, merek dagang, logo, dan konten milik Platform merupakan kekayaan intelektual eksklusif PT Venture Asset Management (VentureAM Group) yang dilindungi hukum hak cipta di Indonesia.',
      },
      {
        lead: 'Kepemilikan Data Pengguna:',
        text: 'Seluruh data pembukuan, transaksi, profil usaha, dan laporan yang diinput oleh Pengguna tetap menjadi hak milik penuh Pengguna. Pengguna wajib menjaga kerahasiaan kredensial login dan bertanggung jawab atas setiap aktivitas yang terjadi melalui akunnya.',
      },
    ],
  },
  {
    heading: '5. Tarif Layanan, Pembayaran Manual (QRIS / Virtual Account) & Pajak',
    bullets: [
      {
        lead: 'Skema Paket Pro:',
        text: 'Akses penuh seluruh fitur tersedia melalui Paket Pro sebesar Rp150.000 per 30 hari kalender (kewajiban PPN menyesuaikan status Pengusaha Kena Pajak (PKP) perusahaan yang berlaku).',
      },
      {
        lead: 'Metode Pembayaran (Tanpa Auto-Debit):',
        text: 'Pembayaran diproses secara resmi melalui Midtrans Snap API menggunakan QRIS atau Virtual Account (VA) secara sekali bayar (one-time payment). Sistem tidak melakukan pendebitan otomatis (auto-debit / recurring billing).',
      },
      {
        lead: 'Aktivasi & Perpanjangan:',
        text: 'Setelah pembayaran terkonfirmasi berstatus settlement oleh Midtrans, status akun otomatis menjadi ACTIVE (PRO) selama 30 hari. Untuk memperpanjang masa aktif pada periode berikutnya, Pengguna melakukan pembayaran tagihan baru secara manual; masa aktif akan ditambahkan 30 hari dari tanggal kedaluwarsa berjalan (jika masih aktif) atau dari tanggal konfirmasi pembayaran (jika sudah kedaluwarsa).',
      },
      {
        lead: 'Kewajiban Pajak:',
        text: 'Setiap transaksi tunduk pada ketentuan perpajakan yang berlaku di Indonesia. Pengguna bertanggung jawab atas pajak yang timbul dari kewajiban usahanya sendiri.',
      },
    ],
  },
  {
    heading: '6. Perubahan Layanan, Tarif & Ketentuan',
    paragraphs: [
      'Kami berhak mengubah, memperbarui, menambah, atau menghentikan fitur maupun menyesuaikan tarif berlangganan dan ketentuan ini sewaktu-waktu dengan pemberitahuan yang wajar melalui situs web atau email terdaftar Pengguna. Apabila terdapat kesalahan teknis dalam penampilan harga, Kami berhak membatalkan pesanan terkait dan mengembalikan dana yang telah dibayarkan.',
    ],
  },
  {
    heading: '7. Dukungan Teknis (Support)',
    paragraphs: [
      'Layanan dukungan teknis dan pelaporan kendala tersedia melalui email pt.ventuream@gmail.com atau WhatsApp +6285129100471 pada jam kerja operasional (Senin–Jumat, 09.00–17.00 WIB, di luar hari libur nasional).',
    ],
  },
  {
    heading: '8. Penangguhan, Pengakhiran & Mode Read-Only',
    bullets: [
      {
        lead: 'Masa Aktif Berakhir:',
        text: 'Apabila masa langganan 30 hari berakhir tanpa pembayaran perpanjangan, akun otomatis beralih ke mode Read-Only (Pengguna tidak dapat menambah/mengubah transaksi atau mengekspor Coretax DJP, namun tetap dapat melihat dan mengunduh cadangan data pembukuannya).',
      },
      {
        lead: 'Penangguhan / Pengakhiran Sepihak:',
        text: 'Kami berhak menangguhkan atau menghentikan akses Pengguna apabila: (a) terdapat indikasi ancaman keamanan atau penyalahgunaan sistem, (b) Pengguna melanggar ketentuan ini secara material, atau (c) terdapat kewajiban hukum atau permintaan otoritas yang berwenang.',
      },
    ],
  },
  {
    heading: '9. Kerahasiaan (Confidentiality)',
    paragraphs: [
      'Pengguna hanya dapat membagikan informasi non-publik terkait dokumentasi atau konfigurasi Platform kepada karyawan, direksi, atau penasihat profesionalnya yang memiliki kewajiban menjaga kerahasiaan.',
    ],
  },
  {
    heading: '10. Jaminan, Disclaimer Perpajakan & Batasan Tanggung Jawab',
    bullets: [
      {
        text: 'Kami berupaya secara wajar menjaga ketersediaan, keamanan, dan keandalan Platform sesuai praktik industri yang baik.',
      },
      {
        lead: 'Disclaimer Akuntansi & Pajak:',
        text: 'VentureLedger ERP berfungsi sebagai alat bantu teknologi informasi untuk pencatatan dan pengolahan data keuangan, bukan jasa konsultan akuntansi atau konsultan pajak resmi. Kebenaran bukti transaksi asli, kelengkapan pembukuan, kepatuhan perhitungan, dan pelaporan SPT/Coretax DJP sepenuhnya merupakan tanggung jawab Pengguna. Kami tidak bertanggung jawab atas denda, sanksi administrasi, atau kerugian tidak langsung yang timbul akibat kesalahan input atau kelalaian Pengguna.',
      },
    ],
  },
  {
    heading: '11. Kewajiban & Jaminan Pengguna',
    paragraphs: [
      'Pengguna menjamin bahwa seluruh data dan berkas yang diunggah ke Platform: (a) dimiliki atau digunakan secara sah, (b) bebas dari virus, malware, atau kode berbahaya lainnya, serta (c) tidak melanggar hukum maupun hak pihak ketiga mana pun.',
    ],
  },
  {
    heading: '12. Keamanan Sistem',
    paragraphs: [
      'Kami menerapkan langkah keamanan yang wajar untuk melindungi interaksi antara perangkat Pengguna, server aplikasi, dan database cloud (enkripsi HTTPS/TLS serta isolasi akses data per entitas perusahaan), namun tidak dapat menjamin keamanan absolut terhadap gangguan jaringan pihak ketiga di luar kendali Kami.',
    ],
  },
  {
    heading: '13. Hukum yang Berlaku & Penyelesaian Sengketa',
    paragraphs: [
      'Syarat dan Ketentuan ini tunduk pada dan ditafsirkan berdasarkan hukum Negara Kesatuan Republik Indonesia. Setiap perselisihan yang timbul akan diupayakan penyelesaiannya secara musyawarah terlebih dahulu sebelum ditempuh melalui jalur hukum yang berwenang di Indonesia.',
    ],
  },
];

export const REFUND_SECTIONS: LegalSectionItem[] = [
  {
    heading: '1. Sifat Layanan Digital',
    paragraphs: [
      'Karena akses penuh fitur Paket Pro (Rp150.000/30 hari) aktif secara otomatis segera setelah pembayaran diverifikasi oleh Midtrans, biaya langganan yang telah berjalan pada umumnya bersifat tidak dapat dikembalikan (non-refundable).',
    ],
  },
  {
    heading: '2. Kriteria Pengembalian Dana Penuh (100%)',
    paragraphs: [
      'Pengguna berhak mengajukan refund penuh apabila terjadi salah satu kondisi berikut:',
    ],
    bullets: [
      {
        lead: 'Pembayaran ganda (double charge):',
        text: 'Pengguna terbayar lebih dari satu kali untuk satu tagihan/pesanan yang sama.',
      },
      {
        lead: 'Kegagalan aktivasi sistem:',
        text: 'Status akun Paket Pro gagal aktif selama lebih dari 2×24 jam setelah pembayaran terkonfirmasi settlement akibat gangguan teknis pada sistem Kami.',
      },
    ],
  },
  {
    heading: '3. Prosedur & Jangka Waktu Pengajuan',
    bullets: [
      {
        text: 'Permohonan dikirimkan ke email pt.ventuream@gmail.com paling lambat 7 (tujuh) hari kalender sejak tanggal transaksi, dengan melampirkan Order ID Midtrans, nama perusahaan terdaftar, dan bukti pembayaran.',
      },
      {
        text: 'Kami melakukan verifikasi dalam 3–5 hari kerja. Jika permohonan disetujui, pengembalian dana diproses dalam 7–14 hari kerja melalui mekanisme resmi Midtrans atau transfer bank ke rekening asal Pengguna (mengikuti ketentuan kanal pembayaran yang digunakan).',
      },
    ],
  },
];

export const PRIVACY_SECTIONS: LegalSectionItem[] = [
  {
    heading: '1. Data yang Kami Kumpulkan',
    bullets: [
      {
        text: 'Data identitas dan kontak akun (nama, alamat email, nomor telepon, nama usaha, dan NPWP jika diisi).',
      },
      {
        text: 'Data operasional dan pencatatan pembukuan perusahaan yang diinput Pengguna.',
      },
      {
        text: 'Riwayat status transaksi langganan dan metadata pembayaran dari Midtrans (seperti Order ID, metode bayar, nominal, dan waktu settlement).',
      },
      {
        lead: 'Catatan Keamanan:',
        text: 'Kami tidak pernah menyimpan nomor kartu kredit, CVV, PIN, kata sandi perbankan, atau kredensial finansial sensitif Pengguna.',
      },
    ],
  },
  {
    heading: '2. Tujuan Pemrosesan Data',
    paragraphs: [
      'Data digunakan semata-mata untuk menyediakan layanan Platform, mengelola autentikasi akun, memproses aktivasi langganan, memberikan dukungan teknis, memenuhi kewajiban hukum, serta menjaga keamanan sistem.',
    ],
  },
  {
    heading: '3. Penyimpanan & Keamanan Data',
    paragraphs: [
      'Seluruh data ditransmisikan melalui jalur terenkripsi (HTTPS/TLS) dan disimpan pada infrastruktur cloud Google Firebase dengan isolasi akses ketat antar entitas perusahaan (Security Rules).',
    ],
  },
  {
    heading: '4. Pembagian Data Terbatas kepada Pihak Ketiga',
    paragraphs: [
      'Kami tidak menjual, menyewakan, atau memperdagangkan data pribadi Pengguna kepada pihak ketiga. Data hanya diproses melalui mitra infrastruktur resmi yang diperlukan untuk operasional layanan, yaitu:',
    ],
    bullets: [
      {
        lead: 'PT Midtrans',
        text: '(pemrosesan dan verifikasi pembayaran QRIS/Virtual Account).',
      },
      {
        lead: 'Google Firebase',
        text: '(layanan autentikasi pengguna dan database cloud).',
      },
    ],
  },
  {
    heading: '5. Retensi & Penghapusan Data',
    paragraphs: [
      'Data disimpan selama akun aktif atau selama diperlukan untuk memenuhi ketentuan hukum yang berlaku.',
    ],
  },
  {
    heading: '6. Hak Subjek Data (Sesuai UU PDP)',
    paragraphs: [
      'Pengguna berhak untuk mengakses, memperbarui, mengunduh salinan laporan keuangannya, menarik persetujuan pemrosesan tertentu, maupun mengajukan penghapusan akun beserta seluruh data pembukuannya kapan saja dengan mengirimkan permintaan ke pt.ventuream@gmail.com.',
    ],
  },
  {
    heading: '7. Perubahan Kebijakan Privasi',
    paragraphs: [
      'Kami dapat memperbarui Kebijakan Privasi ini sewaktu-waktu sesuai perkembangan layanan maupun regulasi. Versi terbaru akan dipublikasikan pada halaman resmi Platform beserta tanggal berlaku efektifnya.',
    ],
  },
];
