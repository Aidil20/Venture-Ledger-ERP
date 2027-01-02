import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SUPPORT_EMAIL_ADDRESS,
  SUPPORT_FAQS,
  SUPPORT_QUICK_CHIPS,
  SUPPORT_WHATSAPP_NUMBER,
  buildSupportMailtoUrl,
  buildSupportWhatsAppMessage,
  buildSupportWhatsAppUrl,
  findBestSupportFaq,
  isContactIntent,
} from '../data/support-faq.ts';

test('support FAQ covers all 12 manual book topics and 8 quick chips', () => {
  assert.equal(SUPPORT_FAQS.length, 12);
  assert.equal(SUPPORT_QUICK_CHIPS.length, 8);
  for (const chip of SUPPORT_QUICK_CHIPS) {
    if (chip.action === 'faq') {
      assert.ok(
        SUPPORT_FAQS.some((f) => f.id === chip.faqId),
        `Chip ${chip.label} references missing FAQ ${chip.faqId}`,
      );
    }
  }
});

test('findBestSupportFaq matches required synonyms accurately', () => {
  const cases: Array<[string, string]> = [
    ['cara mulai cepat', 'faq-mulai-cepat'],
    ['kenapa laporan saya rp 0 tahun 2026 ke 2027', 'faq-laporan-nol'],
    ['arti badge 2! stok menipis', 'faq-badge-stok'],
    ['stok opname barang rusak dan retur fifo', 'faq-opname-retur'],
    ['email reset sandi masuk spam', 'faq-login-reset'],
    ['akses kasir dan akuntan rbac', 'faq-multi-user-rbac'],
    ['cetak invoice pdf struk thermal wa', 'faq-invoice-struk-wa'],
    ['lampiran calk sak emkm pdf', 'faq-sak-calk'],
    ['penyusutan aset tetap dan rekonsiliasi bank csv', 'faq-aset-rekonsiliasi'],
    ['periode terkunci tutup buku', 'faq-periode-terkunci'],
    ['muncul error permission-denied firestore', 'faq-permission-denied'],
    ['sudah bayar lunas va gopay belum aktif', 'faq-billing-midtrans'],
  ];

  for (const [query, expectedId] of cases) {
    const match = findBestSupportFaq(query);
    assert.ok(match, `Expected a match for "${query}"`);
    assert.equal(match.item.id, expectedId, `Query "${query}" matched ${match.item.id} instead of ${expectedId}`);
  }
});

test('findBestSupportFaq returns null for unrelated low-confidence queries and detects contact intent', () => {
  assert.equal(findBestSupportFaq('cuaca hari ini jakarta hujan tidak'), null);
  assert.equal(findBestSupportFaq('   '), null);
  assert.equal(isContactIntent('tolong hubungi admin sekarang'), true);
  assert.equal(isContactIntent('bagaimana cara tambah stok'), false);
});

test('buildSupportWhatsAppUrl and mailto include required escalation template', () => {
  const message = buildSupportWhatsAppMessage({
    email: 'owner@contoh.id',
    companyName: 'PT Contoh Jaya',
    role: 'Owner',
    issue: 'Order ID VLD-PRO-123 belum aktif',
  });
  assert.match(message, /Halo Tim Support VentureLedger ERP,/);
  assert.match(message, /Email Akun: owner@contoh\.id/);
  assert.match(message, /Peran \/ Perusahaan: PT Contoh Jaya \(OWNER\)/);
  assert.match(message, /Kendala: Order ID VLD-PRO-123 belum aktif/);

  const waUrl = buildSupportWhatsAppUrl({
    email: null,
    companyName: null,
    role: null,
    issue: 'Halo',
  });
  assert.ok(waUrl.startsWith(`https://wa.me/${SUPPORT_WHATSAPP_NUMBER}?text=`));
  assert.match(decodeURIComponent(waUrl), /Email Akun: -/);

  const mailUrl = buildSupportMailtoUrl({
    email: 'owner@contoh.id',
    companyName: 'CV Maju',
    role: 'Akuntan',
    issue: 'Cek laporan',
  });
  assert.ok(mailUrl.startsWith(`mailto:${SUPPORT_EMAIL_ADDRESS}?`));
});
