import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

function parseFriendlyError(error: Error): string {
  const raw = error.message || '';
  if (raw.includes('Quota exceeded')) {
    return 'Kuota akses database cloud sedang penuh. Silakan coba beberapa saat lagi.';
  }
  try {
    const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string };
    if (parsed && typeof parsed.error === 'string') {
      if (parsed.error.toLowerCase().includes('permission')) {
        return `Akses ke data cloud ditolak (${parsed.operationType ?? 'read'}). Pastikan akun Google Anda sudah terverifikasi dan coba muat ulang.`;
      }
      return parsed.error;
    }
  } catch {
    // plain error message
  }
  return raw || 'Terjadi kendala tidak terduga pada aplikasi.';
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: parseFriendlyError(error),
    };
  }

  componentDidCatch(error: Error) {
    console.error('Unhandled UI Error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-slate-200 rounded-lg p-6 shadow-sm space-y-4">
            <h1 className="text-base font-semibold text-slate-900">
              Terjadi Kendala di VentureLedger ERP
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              {this.state.message}
            </p>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md"
              >
                Muat Ulang Aplikasi
              </button>
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
              >
                Coba Kembali
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
