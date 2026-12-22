import type { Db } from 'mongodb';
import { getShopSettingsForServer, pushCustomerNotification } from './customerStore';
import { collections, stripMongoIds } from './db';
import { computeDaysLate, formatDatePK, formatRs } from './installment';
import type { InstallmentAccount } from '../types/store';

if (typeof window !== 'undefined') {
  throw new Error('src/lib/dailyJob.ts is server-only and must never be imported in browser code.');
}

/**
 * Deterministic daily overdue & due-soon calculation job.
 * Shared by POST /api/admin/cron/daily (manual trigger) and GET /api/cron/daily (Vercel Cron).
 */
export async function runDailyOverdueJob(db: Db, actorName: string) {
  const now = new Date();
  const cols = collections(db);
  const [settings, activeDocs] = await Promise.all([
    getShopSettingsForServer(db),
    cols.accounts.find({ status: 'Active' }).toArray(),
  ]);
  const activeAccounts = stripMongoIds<InstallmentAccount>(activeDocs);

  let updatedKistsCount = 0;
  let overdueNotifications = 0;
  let reminderNotifications = 0;

  for (const acc of activeAccounts) {
    let changed = false;
    for (const k of acc.kists) {
      if (k.status === 'Paid' || k.status === 'Pending Verification') continue;

      const due = new Date(k.dueDate);
      const daysUntilDue = Math.ceil((due.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
      const daysLate = computeDaysLate(k.dueDate, now);

      if (daysLate > settings.graceDays) {
        if (k.status !== 'Overdue') {
          k.status = 'Overdue';
          changed = true;
          updatedKistsCount++;
          await pushCustomerNotification(
            db,
            acc.customerId,
            `Overdue Kist Notice (${acc.accountNo})`,
            `Kist #${k.number} of ${formatRs(k.amount)} is ${daysLate} day(s) overdue. Please pay via JazzCash/Easypaisa to avoid late fees.`
          );
          overdueNotifications++;
        }
        let targetFee = k.lateFee;
        if (settings.lateFee.type === 'fixed') {
          targetFee = settings.lateFee.amount;
        } else if (settings.lateFee.type === 'perDay') {
          targetFee = Math.max(0, daysLate - settings.graceDays) * settings.lateFee.amount;
        }
        if (targetFee > k.lateFee) {
          k.lateFee = targetFee;
          changed = true;
        }
      } else if (daysUntilDue <= 3 && daysUntilDue >= 0) {
        if (k.status === 'Upcoming') {
          k.status = 'Due';
          changed = true;
          updatedKistsCount++;
          await pushCustomerNotification(
            db,
            acc.customerId,
            `Upcoming Kist Due (${acc.accountNo})`,
            `Reminder: Kist #${k.number} (${formatRs(k.amount)}) is due on ${formatDatePK(k.dueDate)}.`
          );
          reminderNotifications++;
        }
      }
    }

    if (changed) {
      await cols.accounts.updateOne({ _id: acc.id }, { $set: { kists: acc.kists } });
    }
  }

  const audId = `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  await cols.auditLogs.insertOne({
    _id: audId,
    id: audId,
    actorName,
    action: 'DAILY_CRON_RUN',
    entity: 'Account',
    entityId: 'ALL_ACTIVE',
    detail: `Updated ${updatedKistsCount} kists, sent ${overdueNotifications} overdue and ${reminderNotifications} due reminders.`,
    createdAt: now.toISOString(),
  });

  return {
    checkedAccounts: activeAccounts.length,
    updatedKistsCount,
    overdueNotifications,
    reminderNotifications,
    ranAt: now.toISOString(),
  };
}
