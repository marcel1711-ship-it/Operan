import { NextRequest, NextResponse } from 'next/server';
import { sendDueReminders } from '@/lib/services/booking-email-service';

// Hourly (vercel.json): reminder emails for confirmed trips inside each business's reminder window.
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const result = await sendDueReminders();
  return NextResponse.json(result);
}
