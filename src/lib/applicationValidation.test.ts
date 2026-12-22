import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Db } from 'mongodb';
import {
  installmentApplicationSchema,
  mapApplicationZodIssues,
} from './applicationValidation';
import { createSessionTokenForUser } from './auth';
import { SESSION_COOKIE_NAME } from './jwt';
import { POST as postApplication } from '../app/api/applications/route';
import { formatAiStatusBadge } from './adminOpsPure';
import type { UserProfile } from '../types/store';

process.env.JWT_SECRET =
  process.env.JWT_SECRET || 'test-jwt-secret-key-at-least-32-characters-long-12345';

function buildValidPayload(overrides?: Record<string, unknown>) {
  const base = {
    productId: 'prod-1',
    advance: 20000,
    months: 12,
    declared: true,
    applicant: {
      fullName: 'Ali Khan',
      fatherName: 'Ahmed Khan',
      cnic: '17301-1234567-1',
      mobile: '03001234567',
      whatsapp: '',
      currentAddress: 'Warsak Road, Peshawar',
      permanentAddress: '',
      city: '',
      yearsAtAddress: 0,
      houseStatus: 'Owned',
      occupation: 'Job',
      employerOrShop: '',
      officePhone: '',
      monthlyIncome: 0,
    },
    guarantors: [
      {
        name: 'Bilal Khan',
        fatherName: '',
        cnic: '17301-1111111-1',
        mobile: '03011234567',
        address: '',
        relation: '',
        occupation: '',
      },
      {
        name: 'Usman Shah',
        fatherName: '',
        cnic: '17301-2222222-2',
        mobile: '03021234567',
        address: '',
        relation: '',
        occupation: '',
      },
    ],
    documents: {
      cnicFront: {
        label: 'Applicant CNIC Front',
        fileName: 'front.jpg',
        publicId: 'al-sadie/private/docs/cust-val-1/front',
        resourceType: 'image',
      },
      cnicBack: {
        label: 'Applicant CNIC Back',
        fileName: 'back.jpg',
        publicId: 'al-sadie/private/docs/cust-val-1/back',
        resourceType: 'image',
      },
      photo: {
        label: 'Applicant Photo',
        fileName: 'photo.jpg',
        publicId: 'al-sadie/private/docs/cust-val-1/photo',
        resourceType: 'image',
      },
    },
  };
  return { ...base, ...(overrides || {}) };
}

function setMockAppDb(customer: UserProfile & { _id: string; phoneNormalized: string }) {
  const mockDb = {
    collection(name: string) {
      if (name === 'users') {
        return {
          async findOne(filter: { _id?: string }) {
            return filter._id === customer._id ? structuredClone(customer) : null;
          },
        };
      }
      if (name === 'rateLimits') {
        return {
          async deleteOne() {
            return { deletedCount: 0 };
          },
          async findOneAndUpdate() {
            return { count: 1 };
          },
          async updateOne() {
            return { acknowledged: true };
          },
        };
      }
      return {
        async findOne() {
          return null;
        },
        find() {
          return {
            toArray: async () => [],
            sort: () => ({ toArray: async () => [] }),
          };
        },
      };
    },
  } as unknown as Db;

  const g = globalThis as typeof globalThis & {
    __alsadieMongoCache?: {
      client: unknown;
      db: Db | null;
      dbReady: boolean;
      lastDbError: string | null;
      connectAttemptPromise: Promise<boolean> | null;
      retryTimer: ReturnType<typeof setTimeout> | null;
      shuttingDown: boolean;
      indexesEnsured: boolean;
    };
  };
  if (!g.__alsadieMongoCache) {
    g.__alsadieMongoCache = {
      client: null,
      db: mockDb,
      dbReady: true,
      lastDbError: null,
      connectAttemptPromise: null,
      retryTimer: null,
      shuttingDown: false,
      indexesEnsured: true,
    };
  } else {
    g.__alsadieMongoCache.db = mockDb;
    g.__alsadieMongoCache.dbReady = true;
    g.__alsadieMongoCache.lastDbError = null;
    g.__alsadieMongoCache.indexesEnsured = true;
  }
}

test('Application validation: all optional fields empty and no bill is accepted', () => {
  const payload = buildValidPayload();
  const result = installmentApplicationSchema.safeParse(payload);
  assert.equal(result.success, true, result.success ? '' : JSON.stringify(result.error.issues));
});

test('Application validation: submitting a legacy bill field does not break the schema', () => {
  const base = buildValidPayload();
  const withBill = {
    ...base,
    documents: {
      ...base.documents,
      bill: {
        label: 'Electricity Bill',
        fileName: 'bill.jpg',
        publicId: 'al-sadie/private/docs/cust-val-1/bill',
        resourceType: 'image',
      },
    },
  };
  const result = installmentApplicationSchema.safeParse(withBill);
  assert.equal(result.success, true, result.success ? '' : JSON.stringify(result.error.issues));
});

test('Application validation: missing required field returns friendly field-specific error and step', () => {
  const payload = buildValidPayload();
  payload.guarantors[1].name = '';
  const result = installmentApplicationSchema.safeParse(payload);
  assert.equal(result.success, false);
  if (result.success) return;

  const mapped = mapApplicationZodIssues(result.error.issues, 'en');
  assert.equal(mapped.firstStep, 3);
  assert.equal(mapped.summaryEn, 'Please fix: Guarantor 2 name (Step 3)');
  assert.match(mapped.fieldErrors['guarantors.1.name'].messageEn, /at least 2 letters/i);
  assert.ok(mapped.summaryUr.includes('ضامن 2'));
});

test('Application validation: one-letter names are rejected with friendly message', () => {
  const payload = buildValidPayload();
  payload.applicant.fullName = 'A';
  payload.guarantors[0].name = 'B';
  const result = installmentApplicationSchema.safeParse(payload);
  assert.equal(result.success, false);
  if (result.success) return;

  const mapped = mapApplicationZodIssues(result.error.issues, 'en');
  assert.equal(mapped.firstStep, 2);
  assert.match(mapped.fieldErrors['applicant.fullName'].messageEn, /at least 2 letters/i);
  assert.match(mapped.fieldErrors['guarantors.0.name'].messageEn, /at least 2 letters/i);
});

test('POST /api/applications never leaks raw Zod text in responses', async () => {
  const customer: UserProfile & { _id: string; phoneNormalized: string } = {
    _id: 'cust-val-1',
    id: 'cust-val-1',
    name: 'Ali Khan',
    phone: '03001234567',
    phoneNormalized: '03001234567',
    role: 'customer',
    isBlocked: false,
    aiDocCheckConsent: false,
  };
  setMockAppDb(customer);
  const token = await createSessionTokenForUser({ id: customer.id, role: 'customer' });

  const badPayload = buildValidPayload();
  badPayload.applicant.fullName = 'A';
  badPayload.guarantors[1].name = 'Z';

  const req = new Request('http://localhost:3000/api/applications', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      cookie: `${SESSION_COOKIE_NAME}=${token}`,
    },
    body: JSON.stringify(badPayload),
  });

  const res = await postApplication(req);
  assert.equal(res.status, 400);
  const rawText = await res.text();

  assert.doesNotMatch(rawText, /Too small/i);
  assert.doesNotMatch(rawText, /expected string/i);
  assert.doesNotMatch(rawText, />=2 characters/i);

  const json = JSON.parse(rawText) as {
    success: boolean;
    message: string;
    data: { firstStep: number; fieldErrors: Record<string, { messageEn: string; messageUr: string }> };
  };
  assert.equal(json.success, false);
  assert.equal(json.data.firstStep, 2);
  assert.match(json.message, /Please fix:/);
  assert.ok(json.data.fieldErrors['applicant.fullName']);
  assert.ok(json.data.fieldErrors['guarantors.1.name']);
});

test('Static UI checks: no AI status badge in headers and no bill upload in wizard', () => {
  const adminShell = fs.readFileSync(
    path.resolve(process.cwd(), 'src', 'components', 'AdminLayoutShell.tsx'),
    'utf8'
  );
  assert.doesNotMatch(adminShell, /AI:\s*\{/);
  assert.doesNotMatch(adminShell, /admin-ai-indicator/);

  const adminAiClient = fs.readFileSync(
    path.resolve(process.cwd(), 'src', 'components', 'AdminAiClient.tsx'),
    'utf8'
  );
  assert.doesNotMatch(adminAiClient, /AI:\s*\{data\.aiStatusBadge\}/);
  assert.match(adminAiClient, /<summary[^>]*>AI details<\/summary>/);

  const wizard = fs.readFileSync(
    path.resolve(process.cwd(), 'src', 'components', 'ApplicationWizardModal.tsx'),
    'utf8'
  );
  assert.doesNotMatch(wizard, /Electricity\s*\/\s*Gas Bill/i);
  assert.doesNotMatch(wizard, /expectedType.*bill/i);

  // Shared status helper agrees across off/error cases
  assert.equal(formatAiStatusBadge({ aiEnabled: true, envEnabled: false }), 'Off');
  assert.equal(formatAiStatusBadge({ aiEnabled: false, envEnabled: true }), 'Off');
});
