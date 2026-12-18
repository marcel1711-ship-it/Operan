import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { getSupabaseAdmin } from '@/lib/supabase-server';

// Booking pages show the operator's own name and logo (tab title, WhatsApp / social previews),
// not "OPERAN". On Nautium's booking domain the fallback brand is Nautium.
export async function generateMetadata({ params }: { params: { tenantSlug: string } }): Promise<Metadata> {
  const host = headers().get('host') || '';
  const nautium = host.endsWith('nautium.app');
  const brand = nautium ? 'Nautium' : 'Operan';
  try {
    const { data: t } = await getSupabaseAdmin().from('tenants')
      .select('name, logo_url, hero_title, hero_subtitle, hero_image_url').eq('slug', params.tenantSlug).maybeSingle();
    if (!t?.name) return { title: brand };
    const title = `${t.name} — Book online`;
    const description = t.hero_subtitle || t.hero_title || `Book your trip with ${t.name}.`;
    const image = t.hero_image_url || t.logo_url || undefined;
    return {
      title,
      description,
      icons: t.logo_url ? { icon: t.logo_url, apple: t.logo_url } : undefined,
      openGraph: { title, description, siteName: t.name, type: 'website', images: image ? [{ url: image }] : undefined },
      twitter: { card: image ? 'summary_large_image' : 'summary', title, description, images: image ? [image] : undefined },
    };
  } catch {
    return { title: brand };
  }
}

export default function TenantPublicLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
