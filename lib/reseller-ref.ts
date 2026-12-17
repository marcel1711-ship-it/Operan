// Reseller attribution. A reseller's link / QR carries ?v=<code>. We remember it for this
// business while the customer browses (landing → boat → checkout), and send it with the
// checkout so the paid booking is credited to that reseller. Nothing changes for customers.

const key = (tenantSlug: string) => `operan_reseller_${tenantSlug}`;

/** Read ?v= from the current URL and remember it for this business (call on public pages). */
export function captureResellerCode(tenantSlug: string): string | null {
  if (typeof window === 'undefined' || !tenantSlug) return null;
  try {
    const v = new URLSearchParams(window.location.search).get('v');
    const clean = v ? v.trim().toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40) : '';
    if (clean) sessionStorage.setItem(key(tenantSlug), clean);
    return clean || sessionStorage.getItem(key(tenantSlug));
  } catch {
    return null;
  }
}

export function getResellerCode(tenantSlug: string): string | null {
  if (typeof window === 'undefined' || !tenantSlug) return null;
  try { return sessionStorage.getItem(key(tenantSlug)); } catch { return null; }
}

/** URL-safe code from a name: "Hotel Riu Palace" → "hotel-riu-palace". */
export function codeFromName(name: string): string {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'vendedor';
}
