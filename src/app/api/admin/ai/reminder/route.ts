import { z } from 'zod';
import { generateText, getAiConfig } from '../../../../../lib/ai/ai';
import { checkAdminAiGate, recordAiUsage, sanitizeAiErrorMessage } from '../../../../../lib/ai/aiStore';
import { apiError, apiOk, handleRouteError } from '../../../../../lib/apiResponse';
import { requireAdmin } from '../../../../../lib/auth';
import { getShopSettingsForServer } from '../../../../../lib/customerStore';
import { collections, requireDb, stripMongoId } from '../../../../../lib/db';
import { computeDaysLate, formatDatePK, formatRs } from '../../../../../lib/installment';
import type { InstallmentAccount } from '../../../../../types/store';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const requestSchema = z
  .object({
    accountId: z.string().trim().min(1),
    tone: z.enum(['friendly', 'firm', 'final']),
    language: z.enum(['roman_urdu', 'urdu', 'english']),
  })
  .strict();

export async function POST(req: Request) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const body = await req.json();
    const parsed = requestSchema.safeParse(body);
    if (!parsed.success) {
      return apiError('Invalid reminder parameters.', 400);
    }

    const db = await requireDb();
    const [accDoc, settings] = await Promise.all([
      collections(db).accounts.findOne({ _id: parsed.data.accountId }),
      getShopSettingsForServer(db),
    ]);
    const account = stripMongoId<InstallmentAccount>(accDoc);
    if (!account) {
      return apiError('Account not found.', 404);
    }

    const targetKist =
      account.kists.find((k) => k.status === 'Overdue') ||
      account.kists.find((k) => k.status === 'Due') ||
      account.kists.find((k) => k.status !== 'Paid');

    const amount = targetKist
      ? targetKist.amount + targetKist.lateFee - targetKist.paidAmount
      : account.terms.kist;
    const dueDate = targetKist ? formatDatePK(targetKist.dueDate) : formatDatePK(new Date());
    const daysLate = targetKist ? computeDaysLate(targetKist.dueDate) : 0;
    const accountDetails = settings.paymentAccounts
      .filter((p) => p.isActive)
      .map((p) => `${p.method}: ${p.accountNumber}`)
      .join(' | ');

    const gate = await checkAdminAiGate({
      db,
      settings,
      feature: 'reminderWriter',
      actorId: auth.user.id,
    });
    if (gate.ok === false) {
      return apiError(gate.error, gate.statusCode);
    }

    const start = Date.now();
    const modelFast = getAiConfig().modelFast;
    try {
      const result = await generateText({
        thinkingLevel: 'LOW',
        maxOutputTokens: 250,
        systemInstruction:
          'Output ONLY the template text containing the placeholders {{name}}, {{item}}, {{amount}}, {{dueDate}}, {{days}}, {{accountDetails}}. Do not write actual customer names or amounts yourself.',
        prompt: `Write a short polite WhatsApp kist reminder template (max 450 chars).
Tone: ${parsed.data.tone}
Language: ${parsed.data.language}
Use EXACT placeholders: {{name}}, {{item}}, {{amount}}, {{dueDate}}, {{days}}, {{accountDetails}}.
No threats, no shaming, respectful Pakistani family-shop tone.`,
        timeoutMs: 12_000,
      });

      const template = result.data.trim();
      const filledMessage = template
        .replace(/\{\{name\}\}/g, account.customerName)
        .replace(/\{\{item\}\}/g, account.productName)
        .replace(/\{\{amount\}\}/g, formatRs(amount))
        .replace(/\{\{dueDate\}\}/g, dueDate)
        .replace(/\{\{days\}\}/g, String(daysLate))
        .replace(/\{\{accountDetails\}\}/g, accountDetails);

      await recordAiUsage(
        db,
        'reminder_writer',
        auth.user.id,
        result.model,
        result.durationMs,
        'ok',
        result.inputTokens,
        result.outputTokens
      );

      return apiOk({ template, message: filledMessage });
    } catch (err) {
      await recordAiUsage(
        db,
        'reminder_writer',
        auth.user.id,
        modelFast,
        Date.now() - start,
        'error',
        0,
        0,
        sanitizeAiErrorMessage(err)
      ).catch(() => {});
      return apiError('Reminder generator unavailable right now.', 502);
    }
  } catch (err) {
    return handleRouteError(err);
  }
}
