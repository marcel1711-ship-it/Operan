'use client';

import { setBookingLang, useBookingLang } from '@/lib/booking-i18n';

export function BookingLanguageToggle({ className = '' }: { className?: string }) {
  const lang = useBookingLang();
  return (
    <div className={`inline-flex overflow-hidden rounded-full border border-black/10 bg-white/80 text-[11px] font-semibold ${className}`}>
      {(['en', 'es'] as const).map(l => (
        <button
          key={l}
          type="button"
          onClick={() => setBookingLang(l)}
          aria-pressed={lang === l}
          className={`px-2.5 py-1 ${lang === l ? 'bg-black text-white' : 'text-black/60 hover:text-black'}`}
        >
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
