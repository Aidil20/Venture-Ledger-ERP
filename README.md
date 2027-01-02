# VentureLedger ERP

**Platform Akuntansi, Inventori FIFO, Perpajakan & Pembagian Dividen Otomatis untuk UMKM Indonesia**  
Dikembangkan oleh **VentureAM Group** (Divisi Technology Software / SaaS).

🌐 **Live Production:** [https://venture-ledger-erp.vercel.app](https://venture-ledger-erp.vercel.app)

---

## Ringkasan Fitur Utama

- **Operasional (V-Core):** Dasbor ringkasan real-time, manajemen inventori, Point of Sale (POS), pembelian metode **FIFO**, dan pencatatan biaya operasional.
- **Akuntansi Otomatis (Auto-GL):** Pencatatan jurnal ganda (*double-entry*) otomatis, buku besar, serta laporan keuangan standar **SAK EMKM & SAK EP** (ekspor PDF/Excel).
- **Pajak & Kepemilikan:**
  - **V-Tax Auto-Fiscal:** Rekonsiliasi fiskal selaras format **Coretax DJP**.
  - **V-Equity:** Pengelolaan komposisi pemilik/pemegang saham berbasis modal disetor (`3101`) dan kalkulasi pembagian dividen otomatis.
- **Profil Multi-Entitas:** Mendukung berbagai bentuk badan hukum usaha (PT, CV, Firma, dan usaha perorangan).

## Model Langganan & Pembayaran

- **Uji coba gratis:** 14 hari.
- **Paket Pro:** Rp150.000 / 30 hari per entitas usaha (tanpa auto-debit).
- **Payment Gateway:** Terintegrasi dengan **Midtrans Production** (*Bank Transfer / Virtual Account* & *GoPay eMoney Aggregator* aktif; *QRIS* dalam proses aktivasi).

## Arsitektur & Teknologi

- **Frontend:** React, TypeScript, Vite (responsive desktop & mobile).
- **Backend / API:** Node.js / Express Serverless Function pada **Vercel** (`/api/index.ts`).
- **Autentikasi & Database:** Firebase Auth & Cloud Firestore.
- **Webhook Pembayaran:** Endpoint `POST /api/v1/billing/midtrans-webhook` dengan verifikasi kriptografis **SHA-512** (`timingSafeEqual`) menggunakan `MIDTRANS_SIGNATURE_SECRET_KEY`.

## Environment Variables (Produksi)

> Jangan pernah menyimpan kredensial rahasia di dalam repositori publik. Atur variabel berikut di dashboard **Vercel → Settings → Environment Variables** khusus lingkungan `Production`:

| Variabel | Jenis | Keterangan |
|---|---|---|
| `MIDTRANS_SERVER_KEY` | Secret | Server Key produksi Midtrans untuk memanggil API transaksi. |
| `MIDTRANS_CLIENT_KEY` | Secret | Client Key produksi Midtrans untuk Snap Checkout. |
| `MIDTRANS_SIGNATURE_SECRET_KEY` | Secret | Signature Secret Key untuk verifikasi SHA-512 notifikasi webhook Midtrans. |
| `MIDTRANS_IS_PRODUCTION` | Config | Set `true` untuk lingkungan produksi. |
| `MIDTRANS_PRE_COMMERCIAL_MODE` | Config | Set `false` pada produksi (gunakan `true` hanya untuk simulasi lokal/preview). |

## Ruang Lingkup & Pemisahan Sistem

`VentureLedger ERP` merupakan produk **SaaS akuntansi domestik** yang berjalan terpisah penuh (repositori, basis data, API, dan kredensial tersendiri) dari inisiatif lain di bawah payung **VentureAM Group**.

## Kontak Resmi

- **Organisasi:** VentureAM Group — Provinsi Aceh 23361, Indonesia
- **Email:** [pt.ventuream@gmail.com](mailto:pt.ventuream@gmail.com)

---

© 2027 **VentureAM Group**. Hak cipta dilindungi.

