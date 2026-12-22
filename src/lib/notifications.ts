import type { Db } from 'mongodb';
import { collections } from './db';
import type { InAppNotification } from '../types/store';

if (typeof window !== 'undefined') {
  throw new Error('src/lib/notifications.ts is server-only and must never be imported in browser code.');
}

export async function pushNotification(
  db: Db,
  userId: string,
  title: string,
  message: string
): Promise<void> {
  const id = `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const item: InAppNotification = {
    id,
    userId,
    title,
    message,
    isRead: false,
    createdAt: new Date().toISOString(),
  };
  await collections(db).notifications.insertOne({ _id: id, ...item });
}
