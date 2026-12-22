import { z } from 'zod';
import { apiError, apiOk, handleRouteError } from '../../../../../lib/apiResponse';
import { sanitizeUserForAdmin } from '../../../../../lib/adminLogic';
import { evaluateCustomerAnonymiseEligibility } from '../../../../../lib/adminOpsPure';
import { generateTemporaryPassword } from '../../../../../lib/adminOpsQueries';
import { pushAdminAudit } from '../../../../../lib/adminStore';
import { requireAdmin } from '../../../../../lib/auth';
import { collections, requireDb, stripMongoId } from '../../../../../lib/db';
import { hashPassword } from '../../../../../lib/password';
import type { ApplicationDocumentItem, UserProfile } from '../../../../../types/store';

const customerActionSchema = z
  .object({
    action: z.enum(['block', 'unblock', 'reset_password']),
    newPassword: z.string().min(6).max(100).optional(),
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
    if (!id) return apiError('Customer ID is required.', 400);

    const rawBody = await req.json();
    const parsed = customerActionSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(
        parsed.error.issues[0]?.message || 'Invalid customer action.',
        400
      );
    }

    const db = await requireDb();
    const cols = collections(db);
    const userDoc = await cols.users.findOne({ _id: id, role: 'customer' });
    const user = stripMongoId<UserProfile>(userDoc);
    if (!user) {
      return apiError('Customer not found.', 404);
    }

    let temporaryPassword: string | undefined;

    if (parsed.data.action === 'block') {
      user.isBlocked = true;
      await Promise.all([
        cols.users.updateOne({ _id: user.id }, { $set: { isBlocked: true } }),
        pushAdminAudit(db, auth.user.name, 'BLOCK_CUSTOMER', 'Customer', user.id, `Blocked ${user.name}.`),
      ]);
    } else if (parsed.data.action === 'unblock') {
      user.isBlocked = false;
      await Promise.all([
        cols.users.updateOne({ _id: user.id }, { $set: { isBlocked: false } }),
        pushAdminAudit(db, auth.user.name, 'UNBLOCK_CUSTOMER', 'Customer', user.id, `Unblocked ${user.name}.`),
      ]);
    } else if (parsed.data.action === 'reset_password') {
      temporaryPassword = parsed.data.newPassword || generateTemporaryPassword(12);
      await Promise.all([
        cols.authSecrets.updateOne(
          { _id: user.id },
          { $set: { hash: hashPassword(temporaryPassword), updatedAt: new Date().toISOString() } },
          { upsert: true }
        ),
        pushAdminAudit(
          db,
          auth.user.name,
          'RESET_PASSWORD',
          'Customer',
          user.id,
          `Reset password for ${user.name} (one-time temporary password issued).`
        ),
      ]);
    }

    return apiOk({
      ...sanitizeUserForAdmin(user),
      ...(temporaryPassword ? { temporaryPassword } : {}),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const { id } = await context.params;
    if (!id) return apiError('Customer ID is required.', 400);

    const db = await requireDb();
    const cols = collections(db);
    const userDoc = await cols.users.findOne({ _id: id, role: 'customer' });
    const user = stripMongoId<UserProfile>(userDoc);
    if (!user) {
      return apiError('Customer not found.', 404);
    }

    const [activeBalanceAccounts, defaultedBalanceAccounts, pendingPaymentsCount] =
      await Promise.all([
        cols.accounts.countDocuments({
          customerId: user.id,
          status: 'Active',
          balance: { $gt: 0 },
        }),
        cols.accounts.countDocuments({
          customerId: user.id,
          status: 'Defaulted',
          balance: { $gt: 0 },
        }),
        cols.payments.countDocuments({
          customerId: user.id,
          status: 'Pending Verification',
        }),
      ]);

    const eligibility = evaluateCustomerAnonymiseEligibility({
      activeBalanceAccounts,
      defaultedBalanceAccounts,
      pendingPaymentsCount,
    });
    if (!eligibility.eligible) {
      return apiError(
        `Cannot anonymise personal data: ${eligibility.reasons.join(' ')}`,
        400
      );
    }

    const deletedName = `Deleted Customer (${user.id.slice(-4)})`;
    const deletedPhone = `deleted-${user.id.slice(-4)}`;

    await Promise.all([
      cols.users.updateOne(
        { _id: user.id },
        {
          $set: {
            name: deletedName,
            phone: deletedPhone,
            phoneNormalized: deletedPhone,
            isBlocked: true,
          },
          $unset: {
            fatherName: '',
            cnic: '',
            address: '',
            occupation: '',
            monthlyIncome: '',
          },
        }
      ),
      cols.authSecrets.deleteOne({ _id: user.id }),
      cols.notifications.deleteMany({ userId: user.id }),
    ]);

    const userApps = await cols.applications.find({ customerId: user.id }).toArray();
    for (const appItem of userApps) {
      const docsCopy = structuredClone(appItem.documents);
      for (const k of [
        'cnicFront',
        'cnicBack',
        'photo',
        'bill',
        'incomeProof',
        'guarantor1Cnic',
        'guarantor2Cnic',
      ] as const) {
        const item = docsCopy[k] as ApplicationDocumentItem | undefined;
        if (item) {
          delete item.previewDataUrl;
          delete item.url;
          delete item.publicId;
          delete item.signedUrl;
        }
      }
      await cols.applications.updateOne(
        { _id: appItem._id },
        {
          $set: {
            'applicant.fullName': deletedName,
            'applicant.cnic': 'DELETED',
            'applicant.currentAddress': 'DELETED',
            'applicant.permanentAddress': 'DELETED',
            documents: docsCopy,
          },
        }
      );
    }

    await pushAdminAudit(
      db,
      auth.user.name,
      'DELETE_CUSTOMER_DATA',
      'Customer',
      user.id,
      'Erased customer personal info and documents on request.'
    );

    return apiOk({ id: user.id, deleted: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
