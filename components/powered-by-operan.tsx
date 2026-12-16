'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

type Partner = 'operan' | 'nautium';
const STORAGE_KEY = 'operan_powered_by';

function readStored(): Partner | null {
  try {
    const v = sessionStorage.getItem(STORAGE_KEY);
    return v === 'nautium' || v === 'operan' ? v : null;
  } catch {
    return null;
  }
}

function store(p: Partner) {
  try { sessionStorage.setItem(STORAGE_KEY, p); } catch { /* ignore */ }
}

/**
 * Small footer brand. Tenants that come from Nautium (tenants.powered_by = 'nautium')
 * show "Powered by Nautium" with the same logo Nautium uses on its reports;
 * everyone else keeps "Powered by OPERAN".
 * Pass tenantSlug when the page knows it; pages without it (payment result pages)
 * reuse the brand last seen in this tab.
 */
export function PoweredByOperan({ className, tenantSlug }: { className?: string; tenantSlug?: string | null }) {
  const [partner, setPartner] = useState<Partner | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!tenantSlug) {
      setPartner(readStored() ?? 'operan');
      return;
    }
    (async () => {
      const { data } = await supabase
        .from('tenants')
        .select('powered_by')
        .eq('slug', tenantSlug)
        .maybeSingle();
      const p: Partner = (data as { powered_by?: string } | null)?.powered_by === 'nautium' ? 'nautium' : 'operan';
      store(p);
      if (!cancelled) setPartner(p);
    })();
    return () => { cancelled = true; };
  }, [tenantSlug]);

  // Avoid flashing the wrong brand while loading.
  if (!partner) return <div className={className ?? 'py-4 text-center'} style={{ minHeight: 18 }} />;

  if (partner === 'nautium') {
    return (
      <div className={className ?? 'py-4 text-center'}>
        <a
          href="https://nautium.app"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-[11px] text-slate-400 hover:text-slate-600 transition-colors"
          style={{ fontFamily: "-apple-system,BlinkMacSystemFont,'Segoe UI',system-ui,sans-serif" }}
        >
          Powered by
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/nautium-logo.png" alt="Nautium" style={{ height: 14, width: 'auto' }} />
        </a>
      </div>
    );
  }

  return (
    <div className={className ?? 'py-4 text-center'}>
      <a
        href="https://www.operan.io"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 text-[11px] text-slate-400 hover:text-slate-600 transition-colors"
      >
        <svg width="14" height="14" viewBox="0 0 32 32" fill="none" className="opacity-60">
          <circle cx="16" cy="16" r="14" stroke="currentColor" strokeWidth="2" />
          <circle cx="16" cy="16" r="5" fill="currentColor" />
          <circle cx="6" cy="16" r="2.5" fill="currentColor" />
          <circle cx="26" cy="16" r="2.5" fill="currentColor" />
          <line x1="8.5" y1="16" x2="11" y2="16" stroke="currentColor" strokeWidth="1.5" />
          <line x1="21" y1="16" x2="23.5" y2="16" stroke="currentColor" strokeWidth="1.5" />
        </svg>
        Powered by <span className="font-semibold">OPERAN</span>
      </a>
    </div>
  );
}
