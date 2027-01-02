import React from 'react';
import {
  formatCalkPercentage,
  formatCalkUnits,
  formatIDR,
  type CalkDocumentData,
} from '../shared/calk-builder';

interface CalkReportSectionProps {
  data: CalkDocumentData;
}

export const CalkReportSection: React.FC<CalkReportSectionProps> = ({ data }) => {
  return (
    <section
      id="calk-report-section"
      aria-label="Lampiran Catatan Atas Laporan Keuangan"
      className="calk-print-break bg-white border border-slate-200 rounded-lg overflow-hidden"
    >
      <div className="calk-body p-5 sm:p-8 space-y-6 text-slate-900">
        {/* Header CALK */}
        <header className="text-center border-b-2 border-slate-900 pb-4 space-y-1">
          <div className="text-xs font-semibold uppercase tracking-widest text-slate-600">
            {data.companyName}
          </div>
          <h2 className="text-base sm:text-lg font-bold tracking-wide text-slate-900">
            {data.title}
          </h2>
          <div className="text-xs text-slate-700">
            Periode {data.periodLabel} ({data.periodRange}) · Standar {data.standardLabel}
          </div>
          <div className="text-[11px] italic text-slate-500">{data.currencyNote}</div>
        </header>

        {/* 1. Informasi Umum Entitas */}
        <div className="calk-keep-together space-y-2">
          <h3 className="text-xs sm:text-sm font-bold text-slate-900 border-b border-slate-200 pb-1">
            1. Informasi Umum Entitas
          </h3>
          <dl className="grid grid-cols-1 gap-y-1.5 text-xs">
            {data.entityRows.map((row) => (
              <div
                key={row.label}
                className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-x-4 gap-y-0.5 py-0.5 border-b border-slate-100 last:border-b-0"
              >
                <dt className="font-medium text-slate-600">{row.label}</dt>
                <dd className="text-slate-900 break-words">{row.value}</dd>
              </div>
            ))}
          </dl>
        </div>

        {/* 2. Dasar Penyusunan & Kebijakan Akuntansi Signifikan */}
        <div className="calk-keep-together space-y-2.5">
          <h3 className="text-xs sm:text-sm font-bold text-slate-900 border-b border-slate-200 pb-1">
            2. Dasar Penyusunan &amp; Kebijakan Akuntansi Signifikan
          </h3>
          <div className="space-y-2 text-xs leading-relaxed text-slate-700">
            {data.policies.map((item, idx) => (
              <div key={item.title}>
                <span className="font-semibold text-slate-900">
                  2.{idx + 1} {item.title}.{' '}
                </span>
                <span>{item.description}</span>
              </div>
            ))}
          </div>
        </div>

        {/* 3. Rincian Kas dan Bank */}
        <div className="calk-keep-together space-y-2">
          <h3 className="text-xs sm:text-sm font-bold text-slate-900 border-b border-slate-200 pb-1">
            3. Rincian Kas dan Bank (Akun 1101 / 1102)
          </h3>
          {data.cashAndBankEmptyNote ? (
            <p className="text-xs text-slate-600 italic">{data.cashAndBankEmptyNote}</p>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-md">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                    <th className="py-2 px-3 font-semibold w-20">Kode</th>
                    <th className="py-2 px-3 font-semibold">Akun Kas / Bank</th>
                    <th className="py-2 px-3 font-semibold text-right whitespace-nowrap">Saldo Awal</th>
                    <th className="py-2 px-3 font-semibold text-right whitespace-nowrap">Mutasi Periode</th>
                    <th className="py-2 px-3 font-semibold text-right whitespace-nowrap">Saldo Akhir</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.cashAndBankRows.map((row) => (
                    <tr key={row.code}>
                      <td className="py-2 px-3 font-mono text-slate-600">{row.code}</td>
                      <td className="py-2 px-3 text-slate-900">{row.name}</td>
                      <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                        {formatIDR(row.openingBalance)}
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                        {formatIDR(row.netChange, true)}
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-right font-semibold text-slate-900 whitespace-nowrap">
                        {formatIDR(row.endingBalance)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-50 border-t border-slate-200 font-semibold text-slate-900">
                  <tr>
                    <td colSpan={4} className="py-2 px-3">
                      Total Kas dan Bank per {data.asOfDate}
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums text-right whitespace-nowrap">
                      {formatIDR(data.totalCashAndBank)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>

        {/* 4. Rincian Piutang Usaha */}
        <div className="calk-keep-together space-y-2">
          <h3 className="text-xs sm:text-sm font-bold text-slate-900 border-b border-slate-200 pb-1">
            4. Rincian Piutang Usaha (Akun 1201)
          </h3>
          {data.receivablesEmptyNote ? (
            <p className="text-xs text-slate-600 italic">{data.receivablesEmptyNote}</p>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-md">
              <table className="w-full text-xs">
                <tbody className="divide-y divide-slate-100">
                  <tr>
                    <td className="py-2 px-3 text-slate-700">Saldo Piutang Usaha per {data.asOfDate}</td>
                    <td className="py-2 px-3 font-mono tabular-nums text-right font-semibold text-slate-900 whitespace-nowrap">
                      {formatIDR(data.receivablesBalance)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 text-slate-700">Jumlah Faktur Penjualan Belum Lunas</td>
                    <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-900 whitespace-nowrap">
                      {data.receivablesUnpaidCount} faktur
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* 5. Rincian Persediaan Barang Dagang */}
        <div className="calk-keep-together space-y-2">
          <h3 className="text-xs sm:text-sm font-bold text-slate-900 border-b border-slate-200 pb-1">
            5. Rincian Persediaan Barang Dagang (Akun 1301)
          </h3>
          {data.inventoryEmptyNote ? (
            <p className="text-xs text-slate-600 italic">{data.inventoryEmptyNote}</p>
          ) : (
            <div className="space-y-1.5">
              <div className="overflow-x-auto border border-slate-200 rounded-md">
                <table className="w-full text-xs">
                  <tbody className="divide-y divide-slate-100">
                    <tr>
                      <td className="py-2 px-3 text-slate-700">
                        Nilai Persediaan Barang Dagang (Metode FIFO) per {data.asOfDate}
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-right font-semibold text-slate-900 whitespace-nowrap">
                        {formatIDR(data.inventoryGlBalance)}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2 px-3 text-slate-700">Jumlah SKU Aktif Terdaftar</td>
                      <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-900 whitespace-nowrap">
                        {data.inventoryRegisteredSkuCount} SKU
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2 px-3 text-slate-700">Total Unit Fisik Tersedia (Saat Ini)</td>
                      <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-900 whitespace-nowrap">
                        {formatCalkUnits(data.inventoryTotalUnits)} unit
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2 px-3 text-slate-700">Jumlah Lapisan (Layer) FIFO Aktif</td>
                      <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-900 whitespace-nowrap">
                        {data.inventoryActiveBatchCount} lapisan
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              {data.inventoryIsCurrentSnapshotDifferent && (
                <p className="text-[11px] text-slate-500 italic">
                  Nilai buku sesuai Neraca per {data.asOfDate}. Posisi valuasi lapisan FIFO aktif saat ini sebesar{' '}
                  {formatIDR(data.inventoryCurrentFifoValue)} disajikan sebagai informasi stok terkini.
                </p>
              )}
            </div>
          )}
        </div>

        {/* 6. Rincian Aset Tetap & Akumulasi Penyusutan */}
        <div className="calk-keep-together space-y-2">
          <h3 className="text-xs sm:text-sm font-bold text-slate-900 border-b border-slate-200 pb-1">
            6. Rincian Aset Tetap &amp; Akumulasi Penyusutan (Akun 1501 / 1502)
          </h3>
          {data.fixedAssetEmptyNote ? (
            <p className="text-xs text-slate-600 italic">{data.fixedAssetEmptyNote}</p>
          ) : (
            <div className="space-y-2">
              <div className="overflow-x-auto border border-slate-200 rounded-md">
                <table className="w-full text-xs">
                  <tbody className="divide-y divide-slate-100">
                    <tr>
                      <td className="py-2 px-3 text-slate-700">Harga Perolehan Aset Tetap Bruto (Akun 1501) per {data.asOfDate}</td>
                      <td className="py-2 px-3 font-mono tabular-nums text-right font-semibold text-slate-900 whitespace-nowrap">
                        {formatIDR(data.fixedAssetGrossBalance)}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2 px-3 text-slate-700">Akumulasi Penyusutan Aset Tetap (Akun 1502)</td>
                      <td className="py-2 px-3 font-mono tabular-nums text-right text-rose-700 whitespace-nowrap">
                        {formatIDR(-data.fixedAssetAccumDepBalance)}
                      </td>
                    </tr>
                    <tr className="bg-slate-50 font-semibold">
                      <td className="py-2 px-3 text-slate-900">Nilai Buku Bersih Aset Tetap</td>
                      <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-900 whitespace-nowrap">
                        {formatIDR(data.fixedAssetNetBookValue)}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2 px-3 text-slate-700">Beban Penyusutan Periode Berjalan (Akun 6105)</td>
                      <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-900 whitespace-nowrap">
                        {formatIDR(data.fixedAssetDepreciationExpensePeriod)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              {data.fixedAssetRows.length > 0 && (
                <div className="overflow-x-auto border border-slate-200 rounded-md">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                        <th className="py-2 px-3 font-semibold">Nama Aset</th>
                        <th className="py-2 px-3 font-semibold">Kategori</th>
                        <th className="py-2 px-3 font-semibold whitespace-nowrap">Tgl Perolehan</th>
                        <th className="py-2 px-3 font-semibold text-right whitespace-nowrap">Harga Perolehan</th>
                        <th className="py-2 px-3 font-semibold text-right whitespace-nowrap">Akum. Penyusutan</th>
                        <th className="py-2 px-3 font-semibold text-right whitespace-nowrap">Nilai Buku</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.fixedAssetRows.map((asset, idx) => (
                        <tr key={`${asset.assetName}-${idx}`}>
                          <td className="py-2 px-3 text-slate-900 font-medium">{asset.assetName}</td>
                          <td className="py-2 px-3 text-slate-600">{asset.categoryLabel}</td>
                          <td className="py-2 px-3 font-mono text-slate-600 whitespace-nowrap">{asset.acquisitionDate}</td>
                          <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-900 whitespace-nowrap">
                            {formatIDR(asset.acquisitionCost)}
                          </td>
                          <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                            {formatIDR(asset.accumulatedDepreciation)}
                          </td>
                          <td className="py-2 px-3 font-mono tabular-nums text-right font-semibold text-slate-900 whitespace-nowrap">
                            {formatIDR(asset.netBookValue)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>

        {/* 7. Rincian Utang Usaha */}
        <div className="calk-keep-together space-y-2">
          <h3 className="text-xs sm:text-sm font-bold text-slate-900 border-b border-slate-200 pb-1">
            7. Rincian Utang Usaha (Akun 2101)
          </h3>
          {data.payablesEmptyNote ? (
            <p className="text-xs text-slate-600 italic">{data.payablesEmptyNote}</p>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-md">
              <table className="w-full text-xs">
                <tbody className="divide-y divide-slate-100">
                  <tr>
                    <td className="py-2 px-3 text-slate-700">Saldo Utang Usaha Supplier per {data.asOfDate}</td>
                    <td className="py-2 px-3 font-mono tabular-nums text-right font-semibold text-slate-900 whitespace-nowrap">
                      {formatIDR(data.payablesBalance)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 text-slate-700">Jumlah Tagihan Pembelian Belum Lunas</td>
                    <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-900 whitespace-nowrap">
                      {data.payablesUnpaidCount} tagihan
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* 8. Modal & Struktur Kepemilikan */}
        <div className="calk-keep-together space-y-2">
          <h3 className="text-xs sm:text-sm font-bold text-slate-900 border-b border-slate-200 pb-1">
            8. Modal &amp; Struktur Kepemilikan (Akun 3101)
          </h3>
          {data.ownerRows.length === 0 ? (
            <p className="text-xs text-slate-600 italic">
              Saldo Modal Disetor per {data.asOfDate}: {formatIDR(data.capitalGlBalance)}. Belum ada rincian pemilik terdaftar.
            </p>
          ) : (
            <div className="space-y-1.5">
              <div className="overflow-x-auto border border-slate-200 rounded-md">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                      <th className="py-2 px-3 font-semibold">Nama Pemilik / Sekutu</th>
                      <th className="py-2 px-3 font-semibold">Peran</th>
                      <th className="py-2 px-3 font-semibold text-right whitespace-nowrap">Modal Disetor (Rp)</th>
                      <th className="py-2 px-3 font-semibold text-right whitespace-nowrap">Porsi (%)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.ownerRows.map((owner, idx) => (
                      <tr key={`${owner.ownerName}-${idx}`}>
                        <td className="py-2 px-3 text-slate-900 font-medium">{owner.ownerName}</td>
                        <td className="py-2 px-3 text-slate-600">{owner.role}</td>
                        <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-900 whitespace-nowrap">
                          {formatIDR(owner.capitalContribution)}
                        </td>
                        <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-900 whitespace-nowrap">
                          {formatCalkPercentage(owner.ownershipPercentage)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-50 border-t border-slate-200 font-semibold text-slate-900">
                    <tr>
                      <td colSpan={2} className="py-2 px-3">
                        Total Struktur Kepemilikan (Neraca 3101: {formatIDR(data.capitalGlBalance)})
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-right whitespace-nowrap">
                        {formatIDR(data.totalOwnerCapital)}
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-right whitespace-nowrap">
                        {formatCalkPercentage(data.capitalTotalPct)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* 8. Rincian Pendapatan, HPP, dan Beban Operasional */}
        <div className="calk-keep-together space-y-2">
          <h3 className="text-xs sm:text-sm font-bold text-slate-900 border-b border-slate-200 pb-1">
            {data.pnlSectionHeading}
          </h3>
          <div className="overflow-x-auto border border-slate-200 rounded-md">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                  <th className="py-2 px-3 font-semibold w-20">Kode</th>
                  <th className="py-2 px-3 font-semibold">Uraian Pos</th>
                  <th className="py-2 px-3 font-semibold w-36 whitespace-nowrap">Kelompok</th>
                  <th className="py-2 px-3 font-semibold text-right whitespace-nowrap">Nominal (Rp)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.revenueRows.length === 0 &&
                data.cogsRows.length === 0 &&
                data.expenseRows.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-3 px-3 text-center text-slate-500 italic">
                      Tidak terdapat mutasi pendapatan, HPP, maupun beban operasional pada periode ini.
                    </td>
                  </tr>
                ) : (
                  <>
                    {data.revenueRows.map((row) => (
                      <tr key={`rev-${row.reportCode}-${row.lineItem}`}>
                        <td className="py-2 px-3 font-mono text-slate-600 whitespace-nowrap">{row.reportCode}</td>
                        <td className="py-2 px-3 text-slate-900">{row.lineItem}</td>
                        <td className="py-2 px-3 text-slate-600 whitespace-nowrap">Pendapatan</td>
                        <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-900 whitespace-nowrap">
                          {formatIDR(row.amount)}
                        </td>
                      </tr>
                    ))}
                    {data.cogsRows.map((row) => (
                      <tr key={`cogs-${row.reportCode}-${row.lineItem}`}>
                        <td className="py-2 px-3 font-mono text-slate-600 whitespace-nowrap">{row.reportCode}</td>
                        <td className="py-2 px-3 text-slate-900">{row.lineItem}</td>
                        <td className="py-2 px-3 text-slate-600 whitespace-nowrap">HPP</td>
                        <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-900 whitespace-nowrap">
                          {formatIDR(-row.amount)}
                        </td>
                      </tr>
                    ))}
                    {data.expenseRows.map((row) => (
                      <tr key={`exp-${row.reportCode}-${row.lineItem}`}>
                        <td className="py-2 px-3 font-mono text-slate-600 whitespace-nowrap">{row.reportCode}</td>
                        <td className="py-2 px-3 text-slate-900">{row.lineItem}</td>
                        <td className="py-2 px-3 text-slate-600 whitespace-nowrap">Beban Operasional</td>
                        <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-900 whitespace-nowrap">
                          {formatIDR(-row.amount)}
                        </td>
                      </tr>
                    ))}
                  </>
                )}
              </tbody>
              <tfoot className="bg-slate-50 border-t border-slate-200 text-slate-900">
                <tr className="font-medium">
                  <td colSpan={3} className="py-2 px-3">
                    Laba Kotor (Total Pendapatan {formatIDR(data.totalRevenue)} − HPP {formatIDR(data.totalCogs)})
                  </td>
                  <td className="py-2 px-3 font-mono tabular-nums text-right whitespace-nowrap">
                    {formatIDR(data.grossProfit)}
                  </td>
                </tr>
                <tr className="border-t border-slate-200 font-bold">
                  <td colSpan={3} className="py-2.5 px-3">
                    Laba Bersih Komersial Sebelum Pajak
                  </td>
                  <td className="py-2.5 px-3 font-mono tabular-nums text-right whitespace-nowrap">
                    {formatIDR(data.netProfitBeforeTax)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* 10. Catatan Tambahan & Peristiwa Setelah Periode Pelaporan */}
        <div className="calk-keep-together space-y-2">
          <h3 className="text-xs sm:text-sm font-bold text-slate-900 border-b border-slate-200 pb-1">
            10. Catatan Tambahan &amp; Peristiwa Setelah Periode Pelaporan
          </h3>
          <p className="text-xs leading-relaxed text-slate-700 whitespace-pre-line">
            {data.additionalNotes}
          </p>
        </div>

        {/* Blok Penandatanganan */}
        <div className="calk-keep-together pt-4 flex justify-end">
          <div className="w-full sm:w-64 text-center text-xs space-y-12">
            <div>
              <div className="text-slate-700">{data.signDateLine}</div>
              <div className="text-slate-600 mt-0.5">{data.companyName}</div>
            </div>
            <div className="border-t border-slate-400 pt-1.5">
              <div className="font-semibold text-slate-900">{data.signName}</div>
              <div className="text-[11px] text-slate-600">{data.signRole}</div>
            </div>
          </div>
        </div>

        {/* Disclaimer */}
        <footer className="calk-keep-together border-t border-slate-200 pt-3">
          <p className="text-[11px] italic leading-relaxed text-slate-500">{data.disclaimer}</p>
        </footer>
      </div>
    </section>
  );
};
