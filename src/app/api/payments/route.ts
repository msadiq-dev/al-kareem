import { z } from 'zod';
import { apiError, apiOk, handleRouteError } from '../../../lib/apiResponse';
import { requireAuth } from '../../../lib/auth';
import { verifyCloudinaryPrivateAsset } from '../../../lib/cloudinary';
import { MAX_DOCUMENT_BYTES, RATE_LIMITS } from '../../../lib/constants';
import {
  formatNormalizedTransactionId,
  isPrivatePublicIdOwnedByUser,
  normalizeTransactionIdKey,
  sanitizePaymentForCustomer,
  validateCustomerPaymentSubmission,
} from '../../../lib/customerLogic';
import { collections, requireDb, stripMongoId, stripMongoIds } from '../../../lib/db';
import { checkRateLimit, getClientIp } from '../../../lib/rateLimit';
import type { InstallmentAccount, KistPayment } from '../../../types/store';

export async function GET(req: Request) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const db = await requireDb();
    const docs = await collections(db)
      .payments.find({ customerId: auth.user.id })
      .sort({ createdAt: -1 })
      .toArray();

    const list = stripMongoIds<KistPayment>(docs).map(sanitizePaymentForCustomer);
    return apiOk(list);
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const db = await requireDb();
    const cols = collections(db);
    const ip = getClientIp(req);

    const [ipAllowed, userAllowed] = await Promise.all([
      checkRateLimit(db, `pay:ip:${ip}`, RATE_LIMITS.PAYMENT.max, RATE_LIMITS.PAYMENT.windowMs),
      checkRateLimit(db, `pay:user:${auth.user.id}`, RATE_LIMITS.PAYMENT.max, RATE_LIMITS.PAYMENT.windowMs),
    ]);
    if (!ipAllowed || !userAllowed) {
      return apiError('Too many payment submissions. Please wait a few minutes.', 429);
    }

    const schema = z
      .object({
        accountId: z.string().trim().min(1).max(120),
        amount: z.number().int().positive(),
        method: z.enum(['JazzCash', 'Easypaisa', 'Bank Transfer', 'Other']),
        transactionId: z.string().trim().min(4).max(60),
        paidOn: z.string().trim().min(4).max(60),
        senderInfo: z.string().trim().min(2).max(120),
        note: z.string().trim().max(240).optional(),
        proofFileName: z.string().trim().min(1).max(180),
        proofPublicId: z.string().trim().min(10).max(240),
        proofResourceType: z.enum(['image']).default('image'),
        imageHash: z.string().trim().max(64).optional(),
        idempotencyKey: z.string().trim().min(8).max(80).optional(),
      })
      .strict();

    const rawBody = await req.json();
    const parsed = schema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(parsed.error.issues[0]?.message || 'Invalid payment proof.', 400);
    }

    const headerIdempotency = req.headers.get('idempotency-key')?.trim();
    const idempotencyKey =
      (parsed.data.idempotencyKey || headerIdempotency || '').slice(0, 80) || undefined;

    // Idempotent retry protection (double-click must not create two payments)
    if (idempotencyKey) {
      const existingByKey = await cols.payments.findOne({
        customerId: auth.user.id,
        idempotencyKey,
      });
      const existing = stripMongoId<KistPayment>(existingByKey);
      if (existing) {
        return apiOk(
          sanitizePaymentForCustomer(existing),
          'Payment proof already submitted.'
        );
      }
    }

    // Proof must live inside the authenticated customer's private payments folder
    if (!isPrivatePublicIdOwnedByUser(parsed.data.proofPublicId, auth.user.id, 'payment')) {
      return apiError(
        'Invalid payment screenshot reference. Please upload screenshot before submitting.',
        403
      );
    }

    const verifiedProof = await verifyCloudinaryPrivateAsset({
      publicId: parsed.data.proofPublicId,
      resourceType: 'image',
      expectedFolder: `al-sadie/private/payments/${auth.user.id}`,
      allowedFormats: ['jpg', 'jpeg', 'png', 'webp'],
      maxBytes: MAX_DOCUMENT_BYTES,
    });

    const tidKey = normalizeTransactionIdKey(parsed.data.transactionId);
    if (tidKey.length < 4) {
      return apiError('Please enter a valid Transaction ID (at least 4 alphanumeric characters).', 400);
    }
    const displayTid = formatNormalizedTransactionId(parsed.data.transactionId);

    const [accDoc, pendingForAccount, activePayments] = await Promise.all([
      cols.accounts.findOne({ _id: parsed.data.accountId }),
      cols.payments.countDocuments({
        accountId: parsed.data.accountId,
        status: 'Pending Verification',
      }),
      cols.payments
        .find(
          { status: { $ne: 'Rejected' } },
          { projection: { _id: 1, id: 1, transactionId: 1, tidNormalized: 1 } }
        )
        .toArray(),
    ]);

    const account = stripMongoId<InstallmentAccount>(accDoc);
    validateCustomerPaymentSubmission({
      account,
      sessionUserId: auth.user.id,
      amount: parsed.data.amount,
      pendingCount: pendingForAccount,
    });
    if (!account) {
      return apiError('Account not found.', 404);
    }

    const duplicateTid = activePayments.some(
      (p) => (p.tidNormalized || normalizeTransactionIdKey(p.transactionId)) === tidKey
    );
    if (duplicateTid) {
      return apiError(
        'This Transaction ID has already been submitted. Duplicate transaction IDs are not allowed.',
        409
      );
    }

    const payment: KistPayment & { tidNormalized: string; idempotencyKey?: string } = {
      id: `pay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      accountId: account.id,
      accountNo: account.accountNo,
      customerId: auth.user.id,
      customerName: account.customerName,
      productName: account.productName,
      amount: parsed.data.amount,
      method: parsed.data.method,
      transactionId: displayTid,
      tidNormalized: tidKey,
      paidOn: parsed.data.paidOn,
      senderInfo: parsed.data.senderInfo,
      ...(parsed.data.note ? { note: parsed.data.note } : {}),
      proofFileName: parsed.data.proofFileName,
      proofPublicId: verifiedProof.publicId,
      proofResourceType: verifiedProof.resourceType,
      ...(parsed.data.imageHash ? { imageHash: parsed.data.imageHash } : {}),
      ...(idempotencyKey ? { idempotencyKey } : {}),
      status: 'Pending Verification',
      allocations: [],
      source: 'online',
      createdAt: new Date().toISOString(),
    };

    try {
      await cols.payments.insertOne({ _id: payment.id, ...payment });
    } catch (insertErr: unknown) {
      const mongoErr = insertErr as { code?: number };
      if (mongoErr?.code === 11000) {
        if (idempotencyKey) {
          const winnerDoc = await cols.payments.findOne({
            customerId: auth.user.id,
            idempotencyKey,
          });
          const winner = stripMongoId<KistPayment>(winnerDoc);
          if (winner) {
            return apiOk(
              sanitizePaymentForCustomer(winner),
              'Payment proof already submitted.'
            );
          }
        }
        return apiError(
          'This Transaction ID has already been submitted.',
          409
        );
      }
      throw insertErr;
    }

    const nextUnpaid = account.kists.find(
      (k) => k.status === 'Overdue' || k.status === 'Due' || k.status === 'Partially Paid'
    );
    if (nextUnpaid) {
      nextUnpaid.status = 'Pending Verification';
      await cols.accounts.updateOne({ _id: account.id }, { $set: { kists: account.kists } });
    }

    return apiOk(
      sanitizePaymentForCustomer(payment),
      'Payment proof submitted for verification.',
      201
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
