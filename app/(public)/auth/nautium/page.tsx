'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';

// Landing page for the "Reservas" button in Nautium: exchanges the one-time
// token for a session and opens the reservations dashboard.
function NautiumSignIn() {
  const router = useRouter();
  const params = useSearchParams();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const tokenHash = params.get('token_hash');
    if (!tokenHash) { setError('Invalid link.'); return; }
    (async () => {
      await supabase.auth.signOut().catch(() => null);
      const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'magiclink' });
      if (error) { setError('This link has expired. Open Reservas again from Nautium.'); return; }
      // Remove the token from the address bar / history
      window.history.replaceState(null, '', '/auth/nautium');
      router.replace('/reservations');
    })();
  }, [params, router]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--panel-bg)] p-6">
      {error ? (
        <p className="text-sm text-[var(--text-secondary)]">{error}</p>
      ) : (
        <Loader2 className="h-8 w-8 animate-spin text-[var(--brand-primary)]" />
      )}
    </div>
  );
}

export default function NautiumAuthPage() {
  return (
    <Suspense fallback={null}>
      <NautiumSignIn />
    </Suspense>
  );
}
