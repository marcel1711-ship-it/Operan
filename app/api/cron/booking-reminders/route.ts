import { NextRequest, NextResponse } from 'next/server';
import { sendDueReminders, sendDueBalanceLinks } from '@/lib/services/booking-email-service';

// Hourly (vercel.json): reminder emails for confirmed trips inside each business's reminder window,
// and the automatic balance payment links.
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const result = await sendDueReminders();
  // Same hourly run: "pay the rest" links N days before the trip (per business, 0 = off).
  const balance = await sendDueBalanceLinks().catch((e) => ({ error: (e as Error).message }));
  return NextResponse.json({ ...result, balance });
}
