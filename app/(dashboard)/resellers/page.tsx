'use client';

// Resellers: street sellers, hotels and concierges — QR / links, sales and commission owed.
import { Loader2 } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { ResellersCard } from '@/components/settings/resellers-card';

export default function ResellersPage() {
  const { tenant, loading } = useAuth();
  if (loading || !tenant?.id) {
    return <div className="flex min-h-[50vh] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;
  }
  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6 lg:px-8">
      <ResellersCard tenantId={tenant.id} tenantSlug={tenant.slug} currency={(tenant as { currency?: string }).currency || 'USD'} />
    </main>
  );
}
