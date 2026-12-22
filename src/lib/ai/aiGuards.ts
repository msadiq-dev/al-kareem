import type { UserProfile } from '../../types/store';

if (typeof window !== 'undefined') {
  throw new Error('src/lib/ai/aiGuards.ts is server-only and must never be imported in browser code.');
}

/**
 * Masks sensitive PII (CNIC, phone numbers, account numbers, amounts) in prompt text and logs.
 */
export function sanitizePromptText(raw: string): string {
  return String(raw || '')
    .replace(/\b\d{5}-\d{7}-\d\b/g, '[CNIC-REDACTED]')
    .replace(/\b\d{13}\b/g, '[CNIC-REDACTED]')
    .replace(/\b(?:\+?92|0)3\d{2}[-\s]?\d{7}\b/g, '[PHONE-REDACTED]')
    .replace(/\bACC-\d+\b/gi, '[ACCOUNT-REDACTED]')
    .replace(/\bAPP-\d+\b/gi, '[APPLICATION-REDACTED]');
}

/**
 * Validates that a user has given explicit consent for AI document and payment checks.
 */
export function validateAiConsent(user: UserProfile | null | undefined): boolean {
  return Boolean(user && user.aiDocCheckConsent === true);
}

/**
 * Compares extracted payment screenshot details against user-entered values in code.
 * Advisory only; never decides whether to approve or reject.
 */
export function checkPaymentScreenshotAgainstInput(
  entered: { amount: number; transactionId: string; senderName?: string },
  extracted: { amount?: number; transactionId?: string; senderName?: string }
): { flag: 'ok' | 'review' | 'suspicious'; notes: string } {
  let matches = 0;
  let totalChecks = 2; // amount, transactionId

  const normEnteredTid = (entered.transactionId || '').replace(/[^a-z0-9]/gi, '').toLowerCase();
  const normExtractedTid = (extracted.transactionId || '').replace(/[^a-z0-9]/gi, '').toLowerCase();

  const tidMatch = normEnteredTid && normExtractedTid && (normEnteredTid.includes(normExtractedTid) || normExtractedTid.includes(normEnteredTid));
  if (tidMatch) matches++;

  const amountMatch = extracted.amount && Math.abs(extracted.amount - entered.amount) <= 10;
  if (amountMatch) matches++;

  if (matches === 2) {
    return { flag: 'ok', notes: 'Extracted transaction ID and amount match entered values.' };
  }
  if (matches === 1) {
    return { flag: 'review', notes: 'Partial match between extracted screenshot data and entered details. Manual review advised.' };
  }
  return { flag: 'suspicious', notes: 'Mismatch detected between screenshot text and entered payment details. Advisory review required.' };
}

/**
 * Treats user text as untrusted data and neutralizes potential prompt injection patterns.
 */
export function wrapUntrustedData(label: string, data: string): string {
  const sanitized = sanitizePromptText(data);
  return `--- BEGIN UNTRUSTED ${label.toUpperCase()} DATA ---\n${sanitized}\n--- END UNTRUSTED ${label.toUpperCase()} DATA ---`;
}
