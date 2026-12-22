import type { Db } from 'mongodb';
import { collections } from './db';

if (typeof window !== 'undefined') {
  throw new Error('src/lib/rateLimit.ts is server-only and must never be imported in browser code.');
}

export function getClientIp(req?: Request): string {
  if (!req) return 'unknown';
  const vercelIp = req.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim();
  if (vercelIp) return vercelIp.slice(0, 64);

  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp.slice(0, 64);
  return 'unknown';
}

export async function checkRateLimit(
  db: Db,
  key: string,
  maxRequests: number,
  windowMs: number
): Promise<boolean> {
  const col = collections(db).rateLimits;
  const now = new Date();
  const nextReset = new Date(now.getTime() + windowMs);

  // Remove expired window if present so the next upsert starts a clean window at count = 1.
  await col.deleteOne({ _id: key, resetAt: { $lte: now } });

  try {
    const updated = await col.findOneAndUpdate(
      { _id: key },
      {
        $inc: { count: 1 },
        $setOnInsert: { resetAt: nextReset },
      },
      { upsert: true, returnDocument: 'after' }
    );
    return (updated?.count ?? 1) <= maxRequests;
  } catch {
    // Handle rare concurrent upsert race (E11000) by performing a single atomic increment.
    const retried = await col.findOneAndUpdate(
      { _id: key },
      { $inc: { count: 1 } },
      { returnDocument: 'after' }
    );
    return (retried?.count ?? 1) <= maxRequests;
  }
}
