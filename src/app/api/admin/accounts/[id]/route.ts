import { z } from 'zod';
import { apiError, apiOk, handleRouteError } from '../../../../../lib/apiResponse';
import {
  assertAccountNotesValue,
  validateAdminAccountStatusChange,
} from '../../../../../lib/adminLogic';
import { pushAdminAudit } from '../../../../../lib/adminStore';
import { getAccountDetailForOwner } from '../../../../../lib/adminWorkflowQueries';
import { requireAdmin } from '../../../../../lib/auth';
import { getShopSettingsForServer, pushCustomerNotification } from '../../../../../lib/customerStore';
import {
  collections,
  nextCounter,
  requireDb,
  stripMongoId,
  withMongoTransaction,
} from '../../../../../lib/db';
import { formatRs } from '../../../../../lib/installment';
import type { InstallmentAccount, KistPayment } from '../../../../../types/store';

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const { id } = await context.params;
    if (!id) return apiError('Account ID is required.', 400);

    const db = await requireDb();
    const detail = await getAccountDetailForOwner(db, id);
    if (!detail) {
      return apiError('Account not found.', 404);
    }

    return apiOk(detail);
  } catch (err) {
    return handleRouteError(err);
  }
}

const accountActionSchema = z
  .object({
    action: z.enum(['waive_late_fee', 'early_settlement', 'set_status', 'update_notes']),
    status: z.enum(['Active', 'Completed', 'Defaulted', 'Cancelled']).optional(),
    rebatePercent: z.number().min(0).max(100).optional(),
    note: z.string().max(1200).optional(),
  })
  .strict();

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const { id } = await context.params;
    if (!id) return apiError('Account ID is required.', 400);

    const rawBody = await req.json();
    const parsed = accountActionSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(parsed.error.issues[0]?.message || 'Invalid account update.', 400);
    }

    const db = await requireDb();
    const cols = collections(db);
    const accDoc = await cols.accounts.findOne({ _id: id });
    const account = stripMongoId<InstallmentAccount>(accDoc);
    if (!account) {
      return apiError('Account not found.', 404);
    }

    if (parsed.data.action === 'waive_late_fee') {
      let waivedTotal = 0;
      for (const k of account.kists) {
        if (k.status !== 'Paid' && k.lateFee > 0) {
          waivedTotal += k.lateFee;
          k.lateFee = 0;
        }
      }
      await Promise.all([
        cols.accounts.updateOne({ _id: account.id }, { $set: { kists: account.kists } }),
        pushAdminAudit(
          db,
          auth.user.name,
          'WAIVE_LATE_FEE',
          'Account',
          account.accountNo,
          `Waived Rs. ${waivedTotal} late fees.`
        ),
        waivedTotal > 0
          ? pushCustomerNotification(
              db,
              account.customerId,
              `Late Fee Waived (${account.accountNo})`,
              `Owner waived ${formatRs(waivedTotal)} in late fees on your account.`
            )
          : Promise.resolve(),
      ]);
      return apiOk({ account, waivedTotal });
    }

    if (parsed.data.action === 'update_notes') {
      const cleanNote = assertAccountNotesValue(parsed.data.note ?? '');
      account.notes = cleanNote;
      await Promise.all([
        cols.accounts.updateOne({ _id: account.id }, { $set: { notes: cleanNote } }),
        pushAdminAudit(
          db,
          auth.user.name,
          'UPDATE_ACCOUNT_NOTES',
          'Account',
          account.accountNo,
          cleanNote ? 'Updated internal owner notes on account.' : 'Cleared internal owner notes.'
        ),
      ]);
      return apiOk({ account });
    }

    if (parsed.data.action === 'early_settlement') {
      if (account.status === 'Completed' || account.balance <= 0) {
        return apiError('Account is already settled and completed.', 409);
      }

      const settings = await getShopSettingsForServer(db);
      const remainingBefore = Math.max(0, account.balance);
      const pct = parsed.data.rebatePercent ?? settings.earlySettlementRebatePercent;
      const estimatedRemainingMarkup = Math.round(
        (account.terms.markup * remainingBefore) / Math.max(1, account.totalPayable)
      );
      const rebate = Math.round((estimatedRemainingMarkup * pct) / 100);
      const netSettlement = Math.max(0, remainingBefore - rebate);

      const nowIso = new Date().toISOString();
      for (const k of account.kists) {
        if (k.status !== 'Paid') {
          k.paidAmount = k.amount;
          k.lateFee = 0;
          k.status = 'Paid';
          k.paidAt = nowIso;
        }
      }
      account.totalPaid += netSettlement;
      account.earlyRebateGranted = (account.earlyRebateGranted || 0) + rebate;
      account.balance = 0;
      account.status = 'Completed';

      const receiptSeq = await nextCounter(db, 'receipt', 100);
      const settlementReceipt: KistPayment = {
        id: `pay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        receiptNo: `ALK-2026-${String(receiptSeq).padStart(6, '0')}`,
        accountId: account.id,
        accountNo: account.accountNo,
        customerId: account.customerId,
        customerName: account.customerName,
        productName: account.productName,
        amount: netSettlement,
        method: 'Cash',
        transactionId: `SETTLE-${Date.now().toString().slice(-6)}`,
        paidOn: nowIso,
        senderInfo: `Early settlement (${pct}% markup rebate: ${formatRs(rebate)})`,
        note: parsed.data.note?.trim() || 'Full early settlement clearance',
        status: 'Verified',
        processingStep: 'completed',
        allocations: [],
        source: 'cash',
        verifiedAt: nowIso,
        createdAt: nowIso,
      };

      await withMongoTransaction(async (session) => {
        const sOpt = session ? { session } : undefined;
        await cols.accounts.updateOne(
          { _id: account.id },
          {
            $set: {
              kists: account.kists,
              totalPaid: account.totalPaid,
              earlyRebateGranted: account.earlyRebateGranted,
              balance: 0,
              status: 'Completed',
            },
          },
          sOpt
        );
        await cols.payments.insertOne(
          { _id: settlementReceipt.id, ...settlementReceipt },
          sOpt
        );
      });

      await Promise.all([
        pushCustomerNotification(
          db,
          account.customerId,
          `Account Settled & Completed (${account.accountNo})`,
          `Early settlement recorded (${formatRs(netSettlement)} paid, ${formatRs(rebate)} rebate). Your NOC Clearance Certificate is ready.`
        ),
        pushAdminAudit(
          db,
          auth.user.name,
          'EARLY_SETTLEMENT',
          'Account',
          account.accountNo,
          `Settled ${account.accountNo} for ${formatRs(netSettlement)} with ${formatRs(rebate)} rebate.`
        ),
      ]);

      return apiOk({ account, settlementReceipt, netSettlement, rebate });
    }

    if (!parsed.data.status) {
      return apiError('Target account status is required.', 400);
    }
    validateAdminAccountStatusChange(account, parsed.data.status);
    account.status = parsed.data.status;

    await Promise.all([
      cols.accounts.updateOne({ _id: account.id }, { $set: { status: account.status } }),
      pushCustomerNotification(
        db,
        account.customerId,
        `Account Status Updated (${account.accountNo})`,
        `Your account status is now ${account.status}.`
      ),
      pushAdminAudit(
        db,
        auth.user.name,
        'SET_ACCOUNT_STATUS',
        'Account',
        account.accountNo,
        `Status set to ${account.status}.`
      ),
    ]);

    return apiOk({ account });
  } catch (err) {
    return handleRouteError(err);
  }
}
