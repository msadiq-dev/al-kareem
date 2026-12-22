import { apiError, apiOk, handleRouteError } from '../../../lib/apiResponse';
import { requireAuth } from '../../../lib/auth';
import { verifyCloudinaryPrivateAsset } from '../../../lib/cloudinary';
import { MAX_DOCUMENT_BYTES, RATE_LIMITS } from '../../../lib/constants';
import {
  installmentApplicationSchema,
  mapApplicationZodIssues,
  type ParsedInstallmentApplicationInput,
} from '../../../lib/applicationValidation';
import {
  isPrivatePublicIdOwnedByUser,
  recalculateValidatedApplicationTerms,
  sanitizeApplicationForCustomer,
} from '../../../lib/customerLogic';
import { getShopSettingsForServer, pushCustomerNotification } from '../../../lib/customerStore';
import { collections, nextCounter, requireDb, stripMongoId, stripMongoIds } from '../../../lib/db';
import { formatRs } from '../../../lib/installment';
import { checkRateLimit, getClientIp } from '../../../lib/rateLimit';
import { computeRiskFlags } from '../../../lib/risk';
import type {
  ApplicationDocumentItem,
  Category,
  InstallmentAccount,
  InstallmentApplication,
  KistPayment,
  Product,
} from '../../../types/store';

export async function GET(req: Request) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const db = await requireDb();
    const docs = await collections(db)
      .applications.find({ customerId: auth.user.id })
      .sort({ createdAt: -1 })
      .toArray();

    const list = stripMongoIds<InstallmentApplication>(docs).map(sanitizeApplicationForCustomer);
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
    const ip = getClientIp(req);
    const [ipAllowed, userAllowed] = await Promise.all([
      checkRateLimit(db, `app:ip:${ip}`, RATE_LIMITS.APPLICATION.max, RATE_LIMITS.APPLICATION.windowMs),
      checkRateLimit(
        db,
        `app:user:${auth.user.id}`,
        RATE_LIMITS.APPLICATION.max,
        RATE_LIMITS.APPLICATION.windowMs
      ),
    ]);
    if (!ipAllowed || !userAllowed) {
      return apiError('Too many application submissions. Please wait a few minutes.', 429);
    }

    const rawBody = await req.json();
    const parsed = installmentApplicationSchema.safeParse(rawBody);
    if (!parsed.success) {
      const mapped = mapApplicationZodIssues(parsed.error.issues, 'en');
      return apiError(mapped.summaryEn, 400, {
        firstStep: mapped.firstStep,
        summaryEn: mapped.summaryEn,
        summaryUr: mapped.summaryUr,
        fieldErrors: mapped.fieldErrors,
      });
    }

    // Never trust a customer-supplied customerId that tries to target another user.
    if (
      parsed.data.customerId &&
      auth.user.role !== 'admin' &&
      parsed.data.customerId !== auth.user.id
    ) {
      return apiError('Forbidden: you can only submit applications for your own account.', 403);
    }

    const targetCustomerId =
      auth.user.role === 'admin' && parsed.data.customerId
        ? parsed.data.customerId
        : auth.user.id;

    const headerIdempotency = req.headers.get('idempotency-key')?.trim();
    const idempotencyKey =
      (parsed.data.idempotencyKey || headerIdempotency || '').slice(0, 80) || undefined;

    const cols = collections(db);

    if (idempotencyKey) {
      const existingByKey = await cols.applications.findOne({
        customerId: targetCustomerId,
        idempotencyKey,
      });
      const existingApp = stripMongoId<InstallmentApplication>(existingByKey);
      if (existingApp) {
        return apiOk(
          sanitizeApplicationForCustomer(existingApp),
          'Application already submitted.'
        );
      }
    }

    // Validate private document ownership & AI consent
    type DocInput = ParsedInstallmentApplicationInput['documents']['cnicFront'];
    const docValues: Array<[string, Partial<DocInput> | undefined, boolean]> = [
      ['cnicFront', parsed.data.documents.cnicFront, true],
      ['cnicBack', parsed.data.documents.cnicBack, true],
      ['photo', parsed.data.documents.photo, true],
      ['incomeProof', parsed.data.documents.incomeProof, false],
      ['guarantor1Cnic', parsed.data.documents.guarantor1Cnic, false],
      ['guarantor2Cnic', parsed.data.documents.guarantor2Cnic, false],
    ];

    let hasAiCheckPayload = false;
    const cleanDocs: Record<string, ApplicationDocumentItem> = {};
    const toVerify: Array<{
      key: string;
      doc: Partial<DocInput> & { label: string; fileName: string };
      publicId: string;
    }> = [];

    for (const [key, doc, required] of docValues) {
      if (!doc) continue;
      if (doc.aiCheck) {
        hasAiCheckPayload = true;
      }
      if (!doc.publicId) {
        if (required) {
          return apiError(`Required document (${doc.label}) must be uploaded first.`, 400);
        }
        continue;
      }
      if (!isPrivatePublicIdOwnedByUser(doc.publicId, targetCustomerId, 'document')) {
        return apiError(
          `Invalid document reference for ${doc.label}. Please upload directly through the form.`,
          403
        );
      }
      toVerify.push({
        key,
        doc: {
          ...doc,
          label: doc.label || key,
          fileName: doc.fileName || 'uploaded_file',
        },
        publicId: doc.publicId,
      });
    }

    if (hasAiCheckPayload && !auth.user.aiDocCheckConsent) {
      return apiError(
        'AI document check results cannot be attached without explicit AI privacy consent.',
        403
      );
    }

    const expectedDocFolder = `al-sadie/private/docs/${targetCustomerId}`;
    const verifiedResults = await Promise.all(
      toVerify.map(async (item) => {
        const verified = await verifyCloudinaryPrivateAsset({
          publicId: item.publicId,
          resourceType: item.doc.resourceType === 'raw' ? 'raw' : 'image',
          expectedFolder: expectedDocFolder,
          allowedFormats: ['jpg', 'jpeg', 'png', 'webp', 'pdf'],
          maxBytes: MAX_DOCUMENT_BYTES,
        });
        return { ...item, verified };
      })
    );

    for (const { key, doc, verified } of verifiedResults) {
      cleanDocs[key] = {
        label: doc.label,
        fileName: doc.fileName,
        publicId: verified.publicId,
        resourceType: verified.resourceType,
        ...(doc.aiCheck ? { aiCheck: doc.aiCheck } : {}),
      };
    }

    const [prodDoc, settings] = await Promise.all([
      cols.products.findOne({ _id: parsed.data.productId, isActive: true }),
      getShopSettingsForServer(db),
    ]);
    const product = stripMongoId<Product>(prodDoc);
    if (!product || !product.installmentAvailable) {
      return apiError('Selected product is not available on installment.', 400);
    }

    // Block duplicate active pending application for same product by the same customer
    const duplicatePending = await cols.applications.findOne({
      customerId: targetCustomerId,
      productId: product.id,
      status: { $in: ['Pending', 'Under Review'] },
    });
    if (duplicatePending) {
      return apiError(
        'You already have a pending or under-review application for this product.',
        409
      );
    }

    const catDoc = await cols.categories.findOne({ slug: product.categorySlug });
    const category = stripMongoId<Category>(catDoc);

    // Server-side recalculation of all installment terms (throws DomainValidationError on invalid plan/advance)
    const terms = recalculateValidatedApplicationTerms({
      product,
      categoryMaxMonths: category?.maxInstallmentMonths,
      settings,
      months: parsed.data.months,
      advance: parsed.data.advance,
    });

    const appSeq = await nextCounter(db, 'application', 0);
    const newApp: InstallmentApplication & { idempotencyKey?: string } = {
      id: `app-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      applicationNo: `APP-2026-${String(appSeq).padStart(4, '0')}`,
      customerId: targetCustomerId,
      productId: product.id,
      productSlug: product.slug,
      productName: product.name,
      cashPrice: product.cashPrice,
      terms,
      applicant: {
        fullName: parsed.data.applicant.fullName,
        fatherName: parsed.data.applicant.fatherName,
        cnic: parsed.data.applicant.cnic,
        mobile: parsed.data.applicant.mobile,
        whatsapp: parsed.data.applicant.whatsapp || parsed.data.applicant.mobile,
        currentAddress: parsed.data.applicant.currentAddress,
        permanentAddress:
          parsed.data.applicant.permanentAddress || parsed.data.applicant.currentAddress,
        city: parsed.data.applicant.city || '',
        yearsAtAddress: parsed.data.applicant.yearsAtAddress,
        houseStatus: parsed.data.applicant.houseStatus,
        occupation: parsed.data.applicant.occupation,
        employerOrShop: parsed.data.applicant.employerOrShop || '',
        officePhone: parsed.data.applicant.officePhone || '',
        monthlyIncome: Math.round(parsed.data.applicant.monthlyIncome),
      },
      guarantors: [
        {
          name: parsed.data.guarantors[0].name,
          fatherName: parsed.data.guarantors[0].fatherName || '',
          cnic: parsed.data.guarantors[0].cnic,
          mobile: parsed.data.guarantors[0].mobile,
          address: parsed.data.guarantors[0].address || '',
          relation: parsed.data.guarantors[0].relation || '',
          occupation: parsed.data.guarantors[0].occupation || '',
          ...(parsed.data.guarantors[0].income !== undefined
            ? { income: parsed.data.guarantors[0].income }
            : {}),
        },
        {
          name: parsed.data.guarantors[1].name,
          fatherName: parsed.data.guarantors[1].fatherName || '',
          cnic: parsed.data.guarantors[1].cnic,
          mobile: parsed.data.guarantors[1].mobile,
          address: parsed.data.guarantors[1].address || '',
          relation: parsed.data.guarantors[1].relation || '',
          occupation: parsed.data.guarantors[1].occupation || '',
          ...(parsed.data.guarantors[1].income !== undefined
            ? { income: parsed.data.guarantors[1].income }
            : {}),
        },
      ],
      documents: cleanDocs as InstallmentApplication['documents'],
      status: 'Pending',
      riskFlags: [],
      createdAt: new Date().toISOString(),
      ...(idempotencyKey ? { idempotencyKey } : {}),
    };

    const [allApps, allAccs, allPays] = await Promise.all([
      cols.applications.find({}).toArray(),
      cols.accounts.find({}).toArray(),
      cols.payments.find({}).toArray(),
    ]);

    newApp.riskFlags = computeRiskFlags(
      newApp,
      stripMongoIds<InstallmentApplication>(allApps),
      stripMongoIds<InstallmentAccount>(allAccs),
      stripMongoIds<KistPayment>(allPays)
    );

    try {
      await cols.applications.insertOne({ _id: newApp.id, ...newApp });
    } catch (insertErr: unknown) {
      const mongoErr = insertErr as { code?: number };
      if (mongoErr?.code === 11000 && idempotencyKey) {
        const winnerDoc = await cols.applications.findOne({
          customerId: targetCustomerId,
          idempotencyKey,
        });
        const winner = stripMongoId<InstallmentApplication>(winnerDoc);
        if (winner) {
          return apiOk(
            sanitizeApplicationForCustomer(winner),
            'Application already submitted.'
          );
        }
      }
      throw insertErr;
    }

    await pushCustomerNotification(
      db,
      targetCustomerId,
      `Application Submitted (${newApp.applicationNo})`,
      `Your installment application for ${product.name} (${formatRs(terms.kist)}/mo) is Pending shop review.`
    );

    return apiOk(
      sanitizeApplicationForCustomer(newApp),
      'Application submitted for review.',
      201
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
