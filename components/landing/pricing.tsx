'use client';

import Link from 'next/link';
import { useScrollReveal } from '@/hooks/use-scroll-reveal';

const features = [
  'Unlimited listings and bookings',
  'Public booking page and website button',
  'Stripe payments and deposits',
  'Digital waivers',
  'Email, SMS & WhatsApp automations',
  'Pipeline CRM',
  'Captain operations panel',
  'Setup done with you',
];

const points = [
  { title: 'No monthly fee', text: 'You pay nothing while your boats are not booked.' },
  { title: 'Paid by your customer', text: 'A small booking fee is added at checkout. Your price stays your price.' },
  { title: 'Paid straight to you', text: 'Customers pay into your own Stripe account. We never hold your money.' },
];

export default function OperanPricing() {
  const { ref, isVisible } = useScrollReveal();

  return (
    <section ref={ref} id="pricing" className="relative py-16 lg:py-32">
      {/* Background */}
      <div className="absolute inset-0 operan-grid-bg opacity-20" />

      <div className="relative mx-auto max-w-7xl px-6 lg:px-8">
        <div className={`operan-reveal ${isVisible ? 'is-visible' : ''}`}>
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-balance text-4xl font-bold tracking-tight text-white sm:text-5xl">
              Pay only when{' '}
              <span className="operan-accent-gradient">you get booked.</span>
            </h2>
            <p className="mt-4 text-lg text-[#94A3B8]">
              No subscription, no setup surprises. Your customers book, you get paid.
            </p>
          </div>
        </div>

        <div className={`mt-16 grid gap-6 lg:grid-cols-3 operan-reveal ${isVisible ? 'is-visible' : ''}`}>
          {points.map((p, i) => (
            <div
              key={p.title}
              className="rounded-2xl border border-white/[0.08] bg-[#111827] p-8"
              style={{ transitionDelay: `${i * 80}ms` }}
            >
              <div className="text-lg font-semibold text-white">{p.title}</div>
              <p className="mt-2 text-sm text-[#94A3B8]">{p.text}</p>
            </div>
          ))}
        </div>

        <div
          className={`mx-auto mt-6 max-w-3xl rounded-2xl border border-[#6377FF]/30 bg-[#111827] p-8 operan-glow operan-reveal ${isVisible ? 'is-visible' : ''}`}
        >
          <div className="text-sm font-medium text-[#94A3B8]">Everything included</div>
          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            {features.map((feature) => (
              <div key={feature} className="flex items-center gap-3">
                <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#6377FF]/15">
                  <svg className="h-3 w-3 text-[#6377FF]" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M2 6l3 3 5-5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </div>
                <span className="text-sm text-[#94A3B8]">{feature}</span>
              </div>
            ))}
          </div>
          <Link
            href="/demo"
            className="mt-8 flex items-center justify-center rounded-xl bg-[#6377FF] px-4 py-3 text-sm font-medium text-white transition-all hover:bg-[#5063E8]"
          >
            Talk to us
          </Link>
        </div>

        <div className={`mt-10 text-center operan-reveal operan-reveal-delay-3 ${isVisible ? 'is-visible' : ''}`}>
          <p className="text-sm text-[#94A3B8]">
            Your rate depends on your fleet and booking volume. We give you the exact figure on the call.
          </p>
        </div>
      </div>
    </section>
  );
}
