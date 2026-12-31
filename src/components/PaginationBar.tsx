import React from 'react';
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { getVisiblePageNumbers } from '../shared/erp-engine';

interface PaginationBarProps {
  currentPage: number;
  totalPages: number;
  totalItems: number;
  startIndex: number;
  endIndex: number;
  pageSize: number;
  pageSizeOptions?: number[];
  itemLabel?: string;
  hasMoreServer?: boolean;
  loadingMore?: boolean;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange: (nextSize: number) => void;
  onLoadNextFromServer?: () => void;
}

export const PaginationBar: React.FC<PaginationBarProps> = ({
  currentPage,
  totalPages,
  totalItems,
  startIndex,
  endIndex,
  pageSize,
  pageSizeOptions = [10, 20, 50],
  itemLabel = 'data',
  hasMoreServer = false,
  loadingMore = false,
  onPageChange,
  onPageSizeChange,
  onLoadNextFromServer,
}) => {
  const pages = getVisiblePageNumbers(currentPage, totalPages);
  const canGoPrev = currentPage > 1 && !loadingMore;
  const isLastLoadedPage = currentPage >= totalPages;
  const canGoNextLocal = currentPage < totalPages && !loadingMore;
  const canFetchNextServer = isLastLoadedPage && hasMoreServer && Boolean(onLoadNextFromServer) && !loadingMore;
  const canGoNext = canGoNextLocal || canFetchNextServer;

  return (
    <div className="px-4 sm:px-5 py-3 border-t border-slate-200 bg-slate-50/80 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs no-print">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-600">
        <span className="font-mono tabular-nums">
          {totalItems === 0
            ? `0 ${itemLabel}`
            : `Menampilkan ${startIndex}–${endIndex} dari ${totalItems}${hasMoreServer ? '+' : ''} ${itemLabel}`}
        </span>
        {hasMoreServer && (
          <span className="text-[11px] text-sky-700 font-medium">
            (Mode hemat Firestore aktif)
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label className="inline-flex items-center gap-1.5 text-slate-600">
          <span>Baris:</span>
          <select
            aria-label={`Jumlah ${itemLabel} per halaman`}
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            disabled={loadingMore}
            className="px-2 py-1 text-xs font-mono border border-slate-300 rounded bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500 disabled:opacity-50"
          >
            {pageSizeOptions.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </label>

        <nav aria-label={`Navigasi halaman ${itemLabel}`} className="inline-flex items-center gap-1">
          <button
            type="button"
            disabled={!canGoPrev}
            onClick={() => onPageChange(currentPage - 1)}
            aria-label={`Halaman ${itemLabel} sebelumnya`}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sebelumnya</span>
          </button>

          {pages.map((p, idx) =>
            p === 'ellipsis' ? (
              <span key={`ell-${idx}`} className="px-1.5 text-slate-400 select-none">
                ...
              </span>
            ) : (
              <button
                key={p}
                type="button"
                disabled={loadingMore}
                onClick={() => onPageChange(p)}
                aria-label={`Halaman ${p}`}
                aria-current={p === currentPage ? 'page' : undefined}
                className={`min-w-[28px] px-2 py-1.5 font-mono tabular-nums rounded-md border transition-colors ${
                  p === currentPage
                    ? 'bg-slate-900 text-white border-slate-900 font-semibold'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                }`}
              >
                {p}
              </button>
            ),
          )}

          <button
            type="button"
            disabled={!canGoNext}
            onClick={() => {
              if (canGoNextLocal) {
                onPageChange(currentPage + 1);
              } else if (canFetchNextServer && onLoadNextFromServer) {
                onLoadNextFromServer();
              }
            }}
            aria-label={`Halaman ${itemLabel} berikutnya`}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
          >
            {loadingMore ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Memuat...</span>
              </>
            ) : (
              <>
                <span className="hidden sm:inline">
                  {canFetchNextServer ? 'Berikutnya (Muat)' : 'Berikutnya'}
                </span>
                <ChevronRight className="w-3.5 h-3.5" />
              </>
            )}
          </button>
        </nav>
      </div>
    </div>
  );
};
