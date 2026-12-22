import { Type } from '@google/genai';
import { z } from 'zod';
import { generateJSON, getAiConfig } from '../../../../../lib/ai/ai';
import {
  checkAdminAiGate,
  maskCNIC,
  maskPhone,
  recordAiUsage,
  sanitizeAiErrorMessage,
} from '../../../../../lib/ai/aiStore';
import { apiError, apiOk, handleRouteError } from '../../../../../lib/apiResponse';
import { requireAdmin } from '../../../../../lib/auth';
import { getShopSettingsForServer } from '../../../../../lib/customerStore';
import { collections, requireDb, stripMongoId } from '../../../../../lib/db';
import type { InstallmentApplication } from '../../../../../types/store';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const requestSchema = z
  .object({
    applicationId: z.string().trim().min(1),
  })
  .strict();

const summarySchema = z.object({
  summary: z.string().default(''),
  strengths: z.array(z.string()).default([]),
  concerns: z.array(z.string()).default([]),
  missingInfo: z.array(z.string()).default([]),
  callQuestionsRomanUrdu: z.array(z.string()).default([]),
});

export async function POST(req: Request) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const body = await req.json();
    const parsed = requestSchema.safeParse(body);
    if (!parsed.success) {
      return apiError('applicationId required.', 400);
    }

    const db = await requireDb();
    const cols = collections(db);
    const [appDoc, settings] = await Promise.all([
      cols.applications.findOne({ _id: parsed.data.applicationId }),
      getShopSettingsForServer(db),
    ]);
    const application = stripMongoId<InstallmentApplication>(appDoc);
    if (!application) {
      return apiError('Application not found.', 404);
    }

    const gate = await checkAdminAiGate({
      db,
      settings,
      feature: 'applicationSummary',
      actorId: auth.user.id,
    });
    if (gate.ok === false) {
      return apiError(gate.error, gate.statusCode);
    }

    const maskedPayload = {
      applicationNo: application.applicationNo,
      product: application.productName,
      cashPrice: application.cashPrice,
      advance: application.terms.advance,
      months: application.terms.months,
      monthlyKist: application.terms.kist,
      maskedCnic: maskCNIC(application.applicant.cnic),
      maskedPhone: maskPhone(application.applicant.mobile),
      occupation: application.applicant.occupation,
      monthlyIncome: application.applicant.monthlyIncome,
      houseStatus: application.applicant.houseStatus,
      yearsAtAddress: application.applicant.yearsAtAddress,
      guarantorsCount: application.guarantors.length,
      guarantorsRelations: application.guarantors.map((g) => g.relation),
      documentStatuses: {
        cnicFront: application.documents.cnicFront.aiCheck || 'uploaded',
        cnicBack: application.documents.cnicBack.aiCheck || 'uploaded',
        photo: application.documents.photo.aiCheck || 'uploaded',
        ...(application.documents.bill
          ? { bill: application.documents.bill.aiCheck || 'uploaded' }
          : {}),
      },
      deterministicRiskFlags: application.riskFlags,
    };

    const start = Date.now();
    const modelFast = getAiConfig().modelFast;
    try {
      const result = await generateJSON({
        thinkingLevel: 'LOW',
        maxOutputTokens: 500,
        systemInstruction:
          'You are an advisory assistant for Al-Sadie shop owner. NEVER output "approve" or "reject". Never consider religion, ethnicity, gender, or neighborhood. Focus strictly on affordability, document clarity, and risk signals. Return a 4-5 sentence summary, strengths, concerns, missingInfo, and 5 practical verification call questions in Roman Urdu.',
        prompt: `Review this masked installment application payload:\n${JSON.stringify(maskedPayload, null, 2)}`,
        schema: summarySchema,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
            strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
            concerns: { type: Type.ARRAY, items: { type: Type.STRING } },
            missingInfo: { type: Type.ARRAY, items: { type: Type.STRING } },
            callQuestionsRomanUrdu: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ['summary', 'strengths', 'concerns', 'missingInfo', 'callQuestionsRomanUrdu'],
        },
        timeoutMs: 18_000,
      });

      const aiSummary = {
        summary: result.data.summary,
        strengths: result.data.strengths,
        concerns: result.data.concerns,
        missingInfo: result.data.missingInfo,
        callQuestionsRomanUrdu: result.data.callQuestionsRomanUrdu,
        generatedAt: new Date().toISOString(),
      };

      await Promise.all([
        cols.applications.updateOne({ _id: application.id }, { $set: { aiSummary } }),
        recordAiUsage(
          db,
          'application_summary',
          auth.user.id,
          result.model,
          result.durationMs,
          'ok',
          result.inputTokens,
          result.outputTokens
        ),
      ]);

      return apiOk(aiSummary);
    } catch (err) {
      await recordAiUsage(
        db,
        'application_summary',
        auth.user.id,
        modelFast,
        Date.now() - start,
        'error',
        0,
        0,
        sanitizeAiErrorMessage(err)
      ).catch(() => {});
      return apiError('Application summary unavailable right now.', 502);
    }
  } catch (err) {
    return handleRouteError(err);
  }
}
