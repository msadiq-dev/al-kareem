import { generateText, getAiConfig } from '../../../../../lib/ai/ai';
import { recordAiUsage, sanitizeAiErrorMessage } from '../../../../../lib/ai/aiStore';
import { apiError, apiOk, handleRouteError } from '../../../../../lib/apiResponse';
import { requireAdmin } from '../../../../../lib/auth';
import { getShopSettingsForServer } from '../../../../../lib/customerStore';
import { requireDb } from '../../../../../lib/db';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

function classifyAiTestError(err: unknown): { errorType: string; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  if (lower.includes('api key') || lower.includes('apikey') || lower.includes('unauthorized') || lower.includes('401') || lower.includes('403')) {
    return { errorType: 'invalid_key', message: 'API key is invalid, missing, or unauthorized.' };
  }
  if (lower.includes('model') || lower.includes('not found') || lower.includes('404')) {
    return { errorType: 'model_not_found', message: 'Configured AI model was not found or is unavailable.' };
  }
  if (lower.includes('quota') || lower.includes('rate limit') || lower.includes('429') || lower.includes('resource_exhausted')) {
    return { errorType: 'quota_exceeded', message: 'AI quota exceeded or rate limit reached.' };
  }
  if (lower.includes('timed out') || lower.includes('timeout') || lower.includes('aborted')) {
    return { errorType: 'timeout', message: 'AI test call timed out.' };
  }
  if (lower.includes('switched off') || lower.includes('disabled')) {
    return { errorType: 'ai_off', message: 'AI features are switched off in Admin settings.' };
  }
  return { errorType: 'provider_error', message: sanitizeAiErrorMessage(msg) };
}

export async function GET(req: Request) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const db = await requireDb();
    const settings = await getShopSettingsForServer(db);
    const aiCfg = getAiConfig();

    return apiOk({
      enabled: settings.ai.enabled && aiCfg.envEnabled,
      provider: aiCfg.provider,
      keyPresent: aiCfg.apiKeyConfigured,
      modelFast: aiCfg.modelFast,
      modelVision: aiCfg.modelVision,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const db = await requireDb();
    const settings = await getShopSettingsForServer(db);
    const aiCfg = getAiConfig();

    if (!settings.ai.enabled || !aiCfg.envEnabled) {
      return apiError('AI features are switched off in Admin settings.', 503);
    }
    if (!aiCfg.apiKeyConfigured) {
      return apiError('AI API key is not configured.', 400);
    }

    const start = Date.now();
    try {
      const result = await generateText({
        prompt: 'Reply with the exact word: OK',
        maxOutputTokens: 64,
        timeoutMs: 12_000,
      });

      const durationMs = Date.now() - start;
      await recordAiUsage(
        db,
        'ai_diagnostic_test',
        auth.user.id,
        result.model,
        durationMs,
        'ok',
        result.inputTokens,
        result.outputTokens
      );

      return apiOk({
        ok: true,
        errorType: 'success',
        message: 'AI test call succeeded.',
        model: result.model,
        durationMs,
        testedAt: new Date().toISOString(),
      });
    } catch (err) {
      const durationMs = Date.now() - start;
      const classified = classifyAiTestError(err);
      await recordAiUsage(
        db,
        'ai_diagnostic_test',
        auth.user.id,
        aiCfg.modelFast,
        durationMs,
        'error',
        0,
        0,
        classified.message
      ).catch(() => {});

      return apiError(classified.message, 502, { errorType: classified.errorType });
    }
  } catch (err) {
    return handleRouteError(err);
  }
}
