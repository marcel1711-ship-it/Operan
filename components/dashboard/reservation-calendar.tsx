'use client';

import { D, dashboardLang } from '@/lib/dashboard-i18n';
import { useState, useRef, useCallback } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { getReservationStartDate, getReservationVessel } from '@/lib/reservation-utils';
import type { NormalizedReservation } from '@/lib/reservation-utils';

export type CalendarBlock = {
  id: string;
  start_at: string;
  end_at: string;
  reason: string | null;
  listing_name: string | null;
  timezone: string | null;
};

type ReservationCalendarProps = {
  reservations: NormalizedReservation[];
  // Read-only blocks synced from Nautium (maintenance, owner use, other trips)
  blocks?: CalendarBlock[];
};

const DAY_NAMES_EN = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
const DAY_NAMES_ES = ['LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB', 'DOM'];
const MONTH_NAMES_ES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const DEFAULT_TZ = 'America/New_York';

function getDatePartsInTZ(d: Date, tz: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  return {
    year: parseInt(parts.find((p) => p.type === 'year')!.value),
    month: parseInt(parts.find((p) => p.type === 'month')!.value),
    day: parseInt(parts.find((p) => p.type === 'day')!.value),
  };
}

function isSameDay(a: Date, b: Date, tz: string = DEFAULT_TZ) {
  const pa = getDatePartsInTZ(a, tz);
  const pb = getDatePartsInTZ(b, tz);
  return pa.year === pb.year && pa.month === pb.month && pa.day === pb.day;
}

type TooltipState = {
  r?: NormalizedReservation;
  b?: CalendarBlock;
  x: number;
  y: number;
} | null;

function blockLabel(reason: string | null): string {
  switch (reason) {
    case 'Maintenance': return 'Maintenance';
    case 'Owner use': return 'Owner use';
    case 'Repositioning': return 'Repositioning';
    default: return 'Not available';
  }
}

// Local YYYY-MM-DD of an instant in a time zone
function localKey(d: Date, tz: string) {
  const p = getDatePartsInTZ(d, tz);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

function formatTime(iso: string | null, tz: string = DEFAULT_TZ): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: tz,
  });
}

function statusLabel(s: string | undefined): { text: string; color: string } {
  switch (s) {
    case 'confirmed': return { text: 'Confirmed', color: 'text-emerald-400' };
    case 'pending': return { text: 'Pending', color: 'text-amber-400' };
    case 'in_progress': return { text: 'In Progress', color: 'text-blue-400' };
    case 'completed': return { text: 'Completed', color: 'text-sky-400' };
    case 'cancelled': case 'no_show': return { text: 'Cancelled', color: 'text-red-400' };
    case 'awaiting_payment': return { text: 'Awaiting Payment', color: 'text-amber-400' };
    default: return { text: s || 'Unknown', color: 'text-muted-foreground' };
  }
}

export function ReservationCalendar({ reservations, blocks = [] }: ReservationCalendarProps) {
  const es = dashboardLang() === 'es';
  const DAY_NAMES = es ? DAY_NAMES_ES : DAY_NAMES_EN;
  const monthName = (m: number) => (es ? MONTH_NAMES_ES : MONTH_NAMES)[m];
  const today = new Date();
  const [viewDate, setViewDate] = useState(
    new Date(today.getFullYear(), today.getMonth(), 1),
  );
  const [tooltip, setTooltip] = useState<TooltipState>(null);
  const tooltipTimeout = useRef<ReturnType<typeof setTimeout>>();
  const containerRef = useRef<HTMLDivElement>(null);

  const showTooltip = useCallback((item: { r?: NormalizedReservation; b?: CalendarBlock }, e: React.MouseEvent) => {
    clearTimeout(tooltipTimeout.current);
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    setTooltip({ ...item, x, y });
  }, []);

  const hideTooltip = useCallback(() => {
    tooltipTimeout.current = setTimeout(() => setTooltip(null), 150);
  }, []);

  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();

  const firstDay = new Date(year, month, 1).getDay();
  const startOffset = firstDay === 0 ? 6 : firstDay - 1;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const daysInPrev = new Date(year, month, 0).getDate();

  const cells: { day: number; currentMonth: boolean }[] = [];
  for (let i = 0; i < startOffset; i++) {
    cells.push({ day: daysInPrev - startOffset + 1 + i, currentMonth: false });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({ day: d, currentMonth: true });
  }
  while (cells.length < 42) {
    cells.push({
      day: cells.length - startOffset - daysInMonth + 1,
      currentMonth: false,
    });
  }

  function prevMonth() {
    setViewDate(new Date(year, month - 1, 1));
  }
  function nextMonth() {
    setViewDate(new Date(year, month + 1, 1));
  }

  function getResForDay(day: number): NormalizedReservation[] {
    // Compare calendar days in the boat's timezone (not the viewer's), and hide cancelled bookings
    const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return reservations.filter((r) => {
      if (['cancelled', 'expired', 'no_show'].includes(r.booking_status)) return false;
      const rd = getReservationStartDate(r);
      return rd ? localKey(rd, r.timezone || DEFAULT_TZ) === key : false;
    });
  }

  function getBlocksForDay(day: number): CalendarBlock[] {
    const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return blocks.filter((b) => {
      const tz = b.timezone || DEFAULT_TZ;
      const startKey = localKey(new Date(b.start_at), tz);
      // end is exclusive: a block ending exactly at midnight doesn't cover the next day
      const endKey = localKey(new Date(new Date(b.end_at).getTime() - 1), tz);
      return key >= startKey && key <= endKey;
    });
  }

  return (
    <div ref={containerRef} className="relative rounded-2xl border border-border bg-[var(--card-bg)] shadow-card p-5">
      <div className="mb-4 flex items-start justify-between">
        <div>
          <h2 className="text-base font-semibold text-foreground">
            {D("Reservations Calendar")}
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            {D("All confirmed bookings")}
          </p>
        </div>
        <span className="rounded-full border border-[var(--brand-primary)]/20 bg-[var(--brand-primary)]/10 px-3 py-1 text-xs font-medium text-[var(--brand-primary)]">
          {monthName(month)} {year}
        </span>
      </div>

      <div className="mb-3 flex items-center justify-between">
        <span className="text-sm font-semibold text-foreground">
          {monthName(month)} {year}
        </span>
        <div className="flex items-center gap-1">
          <button
            onClick={prevMonth}
            className="rounded-md p-1 hover:bg-secondary transition-colors"
            aria-label="Previous month"
          >
            <ChevronLeft className="h-4 w-4 text-muted-foreground" />
          </button>
          <button
            onClick={nextMonth}
            className="rounded-md p-1 hover:bg-secondary transition-colors"
            aria-label="Next month"
          >
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-7 mb-1">
        {DAY_NAMES.map((d) => (
          <div
            key={d}
            className="py-1 text-center text-[10px] font-semibold uppercase tracking-wide text-muted-foreground"
          >
            {d}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7">
        {cells.map((cell, idx) => {
          const isCurrentMonth = cell.currentMonth;
          const cellDate = new Date(
            year,
            isCurrentMonth ? month : idx < 7 ? month - 1 : month + 1,
            cell.day,
          );
          const isToday = isSameDay(cellDate, today);
          const res = isCurrentMonth ? getResForDay(cell.day) : [];
          const dayBlocks = isCurrentMonth ? getBlocksForDay(cell.day) : [];

          return (
            <div
              key={idx}
              className={cn(
                'relative min-h-[68px] border-t border-border p-1',
                !isCurrentMonth && 'opacity-30',
              )}
            >
              <span
                className={cn(
                  'flex h-6 w-6 items-center justify-center rounded-full text-xs font-medium',
                  isToday
                    ? 'bg-[var(--brand-primary)] text-white font-semibold'
                    : 'text-foreground',
                )}
              >
                {cell.day}
              </span>
              <div className="mt-0.5 space-y-0.5">
                {dayBlocks.map((b) => (
                  <div
                    key={`blk-${b.id}`}
                    className="flex items-center gap-1 rounded px-1 py-0.5 text-[9px] font-medium truncate cursor-default bg-zinc-500/15 text-zinc-400"
                    onMouseEnter={(e) => showTooltip({ b }, e)}
                    onMouseLeave={hideTooltip}
                  >
                    <span className="shrink-0">🔧</span>
                    <span className="truncate">{blockLabel(b.reason)}{b.listing_name ? ` · ${b.listing_name}` : ''}</span>
                  </div>
                ))}
                {res.slice(0, 3).map((r) => {
                  const isTT = r.source === 'timetree';
                  return (
                    <div
                      key={r.id}
                      className={cn(
                        'flex items-center gap-1 rounded px-1 py-0.5 text-[9px] font-medium truncate cursor-default',
                        isTT
                          ? 'bg-purple-500/15 text-purple-400'
                          : 'bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]'
                      )}
                      onMouseEnter={(e) => showTooltip({ r }, e)}
                      onMouseLeave={hideTooltip}
                    >
                      <span className="shrink-0">{isTT ? '📅' : '🚢'}</span>
                      <span className="truncate">
                        {r.client_name}{` · ${getReservationVessel(r) || 'N/A'}`}
                      </span>
                    </div>
                  );
                })}
                {res.length > 3 && (
                  <div className="text-[9px] text-muted-foreground pl-1">
                    +{res.length - 3} more
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {tooltip && (
        <div
          className="pointer-events-none absolute z-50 w-52 rounded-lg border border-border bg-[var(--card-bg)] p-3 shadow-xl"
          style={{
            left: Math.min(tooltip.x, (containerRef.current?.offsetWidth || 300) - 220),
            top: tooltip.y + 12,
          }}
        >
          {tooltip.b ? (
            <div className="space-y-1">
              <span className="text-[9px] font-semibold uppercase tracking-wider text-zinc-400">{D("From Nautium · blocked")}</span>
              <p className="text-xs font-semibold text-foreground">{blockLabel(tooltip.b.reason)}</p>
              <div className="space-y-0.5 text-[10px] text-muted-foreground">
                <p>{formatTime(tooltip.b.start_at, tooltip.b.timezone || DEFAULT_TZ)} – {formatTime(tooltip.b.end_at, tooltip.b.timezone || DEFAULT_TZ)}</p>
                {tooltip.b.listing_name && <p>{D("Vessel:")} <span className="text-foreground">{tooltip.b.listing_name}</span></p>}
                <p>{D("Change it in Nautium.")}</p>
              </div>
            </div>
          ) : !tooltip.r ? null : tooltip.r.source === 'timetree' ? (
            <div className="space-y-1">
              <div className="flex items-center gap-1.5">
                <span className="text-[9px] font-semibold uppercase tracking-wider text-purple-400">{D("External")}</span>
              </div>
              <p className="text-xs font-semibold text-foreground">{tooltip.r.client_name}</p>
              <div className="space-y-0.5 text-[10px] text-muted-foreground">
                <p>{formatTime(tooltip.r.start_at, tooltip.r.timezone || DEFAULT_TZ)} – {formatTime(tooltip.r.end_at, tooltip.r.timezone || DEFAULT_TZ)}</p>
                {getReservationVessel(tooltip.r) && <p>{D("Vessel:")} <span className="text-foreground">{getReservationVessel(tooltip.r)}</span></p>}
              </div>
            </div>
          ) : (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-foreground">{tooltip.r.client_name}</p>
                <span className={cn('text-[9px] font-semibold', statusLabel(tooltip.r.booking_status).color)}>
                  {statusLabel(tooltip.r.booking_status).text}
                </span>
              </div>
              <div className="space-y-0.5 text-[10px] text-muted-foreground">
                <p>{formatTime(tooltip.r.start_at, tooltip.r.timezone || DEFAULT_TZ)} – {formatTime(tooltip.r.end_at, tooltip.r.timezone || DEFAULT_TZ)}</p>
                {getReservationVessel(tooltip.r) && <p>{D("Vessel:")} <span className="text-foreground">{getReservationVessel(tooltip.r)}</span></p>}
                {tooltip.r.guest_count && <p>{D("Guests:")} <span className="text-foreground">{tooltip.r.guest_count}</span></p>}
                {tooltip.r.total_amount > 0 && <p>{D("Total:")} <span className="text-foreground">${tooltip.r.total_amount.toLocaleString()}</span></p>}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
