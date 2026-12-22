import { NextResponse } from 'next/server';
import { pingMongo } from '../../../lib/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  const dbPing = await pingMongo();
  const connected = dbPing.connected;
  return NextResponse.json(
    {
      success: connected,
      db: connected ? 'connected' : 'disconnected',
    },
    { status: connected ? 200 : 503 }
  );
}
