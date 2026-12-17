'use client';

// Landing page for the Stripe window opened from Booking settings (inside Nautium).
// Tells the settings card to refresh, then closes itself.

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { CheckCircle2, XCircle } from 'lucide-react';

function Inner() {
  const params = useSearchParams();
  const status = params.get('stripe_status') || 'error';
  const reason = params.get('reason');
  const [es, setEs] = useState(false);

  useEffect(() => {
    try { setEs((sessionStorage.getItem('operan_dash_lang') || navigator.language || '').toLowerCase().startsWith('es')); } catch { /* ignore */ }
    try {
      window.opener?.postMessage({ type: 'operan-stripe-connected', status, reason }, window.location.origin);
    } catch { /* ignore */ }
    if (status !== 'error') {
      const t = setTimeout(() => { try { window.close(); } catch { /* ignore */ } }, 2500);
      return () => clearTimeout(t);
    }
  }, [status, reason]);

  const ok = status !== 'error';
  const title = ok
    ? (es ? 'Stripe conectado' : 'Stripe connected')
    : (es ? 'No se pudo conectar Stripe' : 'Stripe could not be connected');
  const body = ok
    ? (es ? 'Ya puedes cerrar esta ventana y volver a tus ajustes.' : 'You can close this window and go back to your settings.')
    : (es ? 'Cierra esta ventana e inténtalo de nuevo.' : 'Close this window and try again.');

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 p-6" style={{ fontFamily: "-apple-system,BlinkMacSystemFont,'Segoe UI',system-ui,sans-serif" }}>
      <div className="w-full max-w-sm rounded-2xl border border-gray-200 bg-white p-8 text-center shadow-sm">
        {ok ? <CheckCircle2 className="mx-auto h-12 w-12 text-green-600" /> : <XCircle className="mx-auto h-12 w-12 text-red-600" />}
        <h1 className="mt-4 text-lg font-semibold text-gray-900">{title}</h1>
        <p className="mt-2 text-sm text-gray-600">{body}</p>
        {!ok && reason && <p className="mt-3 break-words text-xs text-gray-400">{reason}</p>}
        <button onClick={() => window.close()} className="mt-6 rounded-lg bg-[#2563eb] px-5 py-2 text-sm font-medium text-white">
          {es ? 'Cerrar' : 'Close'}
        </button>
      </div>
    </div>
  );
}

export default function StripeConnectedPage() {
  return <Suspense fallback={null}><Inner /></Suspense>;
}
