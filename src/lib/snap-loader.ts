export interface MidtransSnapCallbacks {
  onSuccess?: (result: { order_id?: string; transaction_status?: string }) => void;
  onPending?: (result: { order_id?: string; transaction_status?: string }) => void;
  onError?: (result: { status_message?: string }) => void;
  onClose?: () => void;
}

declare global {
  interface Window {
    snap?: {
      pay: (snapToken: string, callbacks?: MidtransSnapCallbacks) => void;
    };
  }
}

let snapScriptPromise: Promise<void> | null = null;
let loadedKey = '';

export function loadMidtransSnapScript(snapJsUrl: string, clientKey: string): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Midtrans Snap hanya dapat dijalankan di browser.'));
  }
  if (window.snap && loadedKey === `${snapJsUrl}:${clientKey}`) {
    return Promise.resolve();
  }
  if (snapScriptPromise && loadedKey === `${snapJsUrl}:${clientKey}`) {
    return snapScriptPromise;
  }

  loadedKey = `${snapJsUrl}:${clientKey}`;
  snapScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-midtrans-snap="true"]');
    if (existing) existing.remove();

    const script = document.createElement('script');
    script.src = snapJsUrl;
    script.setAttribute('data-client-key', clientKey);
    script.setAttribute('data-midtrans-snap', 'true');
    script.async = true;
    script.onload = () => {
      if (window.snap) {
        resolve();
      } else {
        reject(new Error('SDK pembayaran Midtrans Snap gagal dimuat.'));
      }
    };
    script.onerror = () => {
      snapScriptPromise = null;
      reject(new Error('Gagal memuat skrip pembayaran Midtrans Snap. Periksa koneksi internet Anda.'));
    };
    document.head.appendChild(script);
  });

  return snapScriptPromise;
}
