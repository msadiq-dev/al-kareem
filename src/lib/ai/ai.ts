import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import type { z } from 'zod';
import { env } from '../env';
import type { AiFeatureToggles, ShopSettings } from '../../types/store';

if (typeof window !== 'undefined') {
  throw new Error('src/lib/ai/ai.ts is server-only and must never be imported in browser code.');
}

export type AiProvider = 'gemini' | 'anthropic' | 'openai';
export type AiThinkingLevel = 'LOW' | 'MEDIUM';

export interface AiInlinePart {
  mimeType: string;
  data: string; // base64 without prefix
}

export interface GenerateTextOptions {
  systemInstruction?: string;
  prompt: string;
  inlineParts?: AiInlinePart[];
  model?: string;
  vision?: boolean;
  thinkingLevel?: AiThinkingLevel;
  maxOutputTokens?: number;
  timeoutMs?: number;
}

export interface GenerateJsonOptions<T> extends GenerateTextOptions {
  schema: z.ZodType<T>;
  responseSchema?: Record<string, unknown>;
}

export interface AiRunResult<T> {
  data: T;
  model: string;
  provider: AiProvider;
  inputTokens: number;
  outputTokens: number;
  durationMs: number;
}

const DEFAULT_TIMEOUT_MS = 25_000;

export function buildGeminiGenerateConfig(options: {
  systemInstruction?: string;
  expectJson?: boolean;
  responseSchema?: Record<string, unknown>;
  thinkingLevel?: AiThinkingLevel;
  vision?: boolean;
  hasInlineParts?: boolean;
  maxOutputTokens?: number;
}): Record<string, unknown> {
  const level: AiThinkingLevel =
    options.thinkingLevel || (options.vision || options.hasInlineParts ? 'MEDIUM' : 'LOW');
  const thinkingEnum = level === 'MEDIUM' ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW;

  const config: Record<string, unknown> = {
    thinkingConfig: { thinkingLevel: thinkingEnum },
  };
  if (options.systemInstruction) config.systemInstruction = options.systemInstruction;
  if (options.expectJson) config.responseMimeType = 'application/json';
  if (options.responseSchema) config.responseSchema = options.responseSchema;
  if (typeof options.maxOutputTokens === 'number' && options.maxOutputTokens > 0) {
    config.maxOutputTokens = options.maxOutputTokens;
  }
  return config;
}

export function resolveAiProvider(): AiProvider {
  return env.aiProvider;
}

function resolveApiKey(provider: AiProvider): string | null {
  if (env.aiApiKey) return env.aiApiKey;
  if (provider === 'gemini' && env.geminiApiKey) return env.geminiApiKey;
  return null;
}

export function resolveAiModel(_provider: AiProvider, vision = false): string {
  return vision ? env.aiModelVision : env.aiModelFast;
}

export function getAiConfig() {
  const provider = resolveAiProvider();
  const apiKey = resolveApiKey(provider);
  const envEnabled =
    process.env.AI_ENABLED !== undefined
      ? process.env.AI_ENABLED.trim().toLowerCase() === 'true'
      : env.aiEnabled;
  return {
    provider,
    apiKeyConfigured: Boolean(apiKey),
    envEnabled,
    modelFast: resolveAiModel(provider, false),
    modelVision: resolveAiModel(provider, true),
  };
}

export function checkAiAllowed(
  settings: Pick<ShopSettings, 'ai'>,
  feature: keyof AiFeatureToggles,
  userKey: string,
  dailyUsage: Record<string, number>
): { ok: true } | { ok: false; error: string } {
  const envDisabled = process.env.AI_ENABLED?.trim().toLowerCase() === 'false';
  if (envDisabled || !env.aiEnabled || !settings.ai.enabled) {
    return { ok: false, error: 'AI features are currently switched off in Admin Settings.' };
  }
  if (!settings.ai.features[feature]) {
    return { ok: false, error: `The "${feature}" AI feature is currently disabled by Admin.` };
  }
  const provider = resolveAiProvider();
  if (!resolveApiKey(provider)) {
    return {
      ok: false,
      error: `AI API key for "${provider}" is not configured. Use CSV import or spreadsheet paste fallback.`,
    };
  }
  const day = new Date().toISOString().slice(0, 10);
  const globalKey = `${day}:__global__`;
  const userUsageKey = `${day}:${userKey}:${feature}`;
  if ((dailyUsage[globalKey] || 0) >= settings.ai.dailyGlobalCap) {
    return { ok: false, error: 'Daily global AI request cap reached. Use CSV/Paste fallback.' };
  }
  if (feature === 'chatbot' && (dailyUsage[userUsageKey] || 0) >= settings.ai.dailyLimitPerUser) {
    return { ok: false, error: 'Daily chat limit reached for today.' };
  }
  return { ok: true };
}

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced) return fenced[1].trim();
  const firstBrace = trimmed.indexOf('{');
  const firstBracket = trimmed.indexOf('[');
  const start =
    firstBrace >= 0 && firstBracket >= 0
      ? Math.min(firstBrace, firstBracket)
      : Math.max(firstBrace, firstBracket);
  if (start > 0) {
    const lastBrace = Math.max(trimmed.lastIndexOf('}'), trimmed.lastIndexOf(']'));
    if (lastBrace > start) return trimmed.slice(start, lastBrace + 1);
  }
  return trimmed;
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s.`)), timeoutMs);
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function callProviderRaw(
  options: GenerateTextOptions & { expectJson?: boolean; responseSchema?: Record<string, unknown> }
): Promise<{
  text: string;
  model: string;
  provider: AiProvider;
  inputTokens: number;
  outputTokens: number;
  durationMs: number;
}> {
  const provider = resolveAiProvider();
  const apiKey = resolveApiKey(provider);
  if (!apiKey) {
    throw new Error(`AI API key is not configured for provider "${provider}".`);
  }
  const hasInlineParts = Boolean(options.inlineParts?.length);
  const model = options.model || resolveAiModel(provider, Boolean(options.vision || hasInlineParts));
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const start = Date.now();

  if (provider === 'gemini') {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'al-sadie-server',
        },
      },
    });
    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
    for (const part of options.inlineParts || []) {
      parts.push({ inlineData: { mimeType: part.mimeType, data: part.data } });
    }
    parts.push({ text: options.prompt });

    const config = buildGeminiGenerateConfig({
      systemInstruction: options.systemInstruction,
      expectJson: options.expectJson,
      responseSchema: options.responseSchema,
      thinkingLevel: options.thinkingLevel,
      vision: options.vision,
      hasInlineParts,
      maxOutputTokens: options.maxOutputTokens,
    });

    const response = await withTimeout(
      ai.models.generateContent({
        model,
        contents: parts.length === 1 ? options.prompt : { parts },
        config,
      }),
      timeoutMs,
      'Gemini AI call'
    );

    const usage = response.usageMetadata;
    return {
      text: (response.text || '').trim(),
      model,
      provider,
      inputTokens: usage?.promptTokenCount || Math.max(120, Math.round(options.prompt.length / 4)),
      outputTokens: usage?.candidatesTokenCount || Math.max(60, Math.round((response.text || '').length / 4)),
      durationMs: Date.now() - start,
    };
  }

  if (provider === 'anthropic') {
    const contentBlocks: Array<Record<string, unknown>> = [];
    for (const part of options.inlineParts || []) {
      if (part.mimeType === 'application/pdf') {
        contentBlocks.push({
          type: 'document',
          source: { type: 'base64', media_type: 'application/pdf', data: part.data },
        });
      } else {
        contentBlocks.push({
          type: 'image',
          source: { type: 'base64', media_type: part.mimeType, data: part.data },
        });
      }
    }
    contentBlocks.push({ type: 'text', text: options.prompt });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model,
          max_tokens: options.maxOutputTokens ?? 2048,
          system: options.systemInstruction,
          messages: [{ role: 'user', content: contentBlocks }],
        }),
        signal: controller.signal,
      });
      const json = (await resp.json()) as {
        content?: Array<{ type: string; text?: string }>;
        usage?: { input_tokens?: number; output_tokens?: number };
        error?: { message?: string };
      };
      if (!resp.ok) {
        throw new Error(json.error?.message || `Anthropic API returned HTTP ${resp.status}`);
      }
      const text = (json.content || [])
        .filter((b) => b.type === 'text' && b.text)
        .map((b) => b.text)
        .join('\n')
        .trim();
      return {
        text,
        model,
        provider,
        inputTokens: json.usage?.input_tokens || 300,
        outputTokens: json.usage?.output_tokens || 200,
        durationMs: Date.now() - start,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  const userContent: Array<Record<string, unknown>> = [{ type: 'text', text: options.prompt }];
  for (const part of options.inlineParts || []) {
    if (part.mimeType.startsWith('image/')) {
      userContent.push({
        type: 'image_url',
        image_url: { url: `data:${part.mimeType};base64,${part.data}` },
      });
    }
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        ...(options.maxOutputTokens ? { max_tokens: options.maxOutputTokens } : {}),
        messages: [
          ...(options.systemInstruction ? [{ role: 'system', content: options.systemInstruction }] : []),
          { role: 'user', content: userContent },
        ],
        ...(options.expectJson ? { response_format: { type: 'json_object' } } : {}),
      }),
      signal: controller.signal,
    });
    const json = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
      error?: { message?: string };
    };
    if (!resp.ok) {
      throw new Error(json.error?.message || `OpenAI API returned HTTP ${resp.status}`);
    }
    const text = (json.choices?.[0]?.message?.content || '').trim();
    return {
      text,
      model,
      provider,
      inputTokens: json.usage?.prompt_tokens || 300,
      outputTokens: json.usage?.completion_tokens || 200,
      durationMs: Date.now() - start,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function generateText(options: GenerateTextOptions): Promise<AiRunResult<string>> {
  const res = await callProviderRaw(options);
  return {
    data: res.text,
    model: res.model,
    provider: res.provider,
    inputTokens: res.inputTokens,
    outputTokens: res.outputTokens,
    durationMs: res.durationMs,
  };
}

export type StreamChunkEvent =
  | { type: 'chunk'; text: string }
  | {
      type: 'done';
      text: string;
      model: string;
      provider: AiProvider;
      inputTokens: number;
      outputTokens: number;
      durationMs: number;
    };

export async function* generateTextStream(
  options: GenerateTextOptions
): AsyncGenerator<StreamChunkEvent> {
  const provider = resolveAiProvider();
  const apiKey = resolveApiKey(provider);
  if (!apiKey) {
    throw new Error(`AI API key is not configured for provider "${provider}".`);
  }
  const model = options.model || resolveAiModel(provider, false);
  const start = Date.now();

  if (provider === 'gemini') {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'al-sadie-server',
        },
      },
    });
    const config = buildGeminiGenerateConfig({
      systemInstruction: options.systemInstruction,
      thinkingLevel: options.thinkingLevel || 'LOW',
      vision: false,
      hasInlineParts: false,
      maxOutputTokens: options.maxOutputTokens ?? 400,
    });

    const stream = await withTimeout(
      ai.models.generateContentStream({
        model,
        contents: options.prompt,
        config,
      }),
      options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      'Gemini AI stream'
    );

    let fullText = '';
    let inputTokens = Math.max(120, Math.round(options.prompt.length / 4));
    let outputTokens = 0;

    for await (const part of stream) {
      const chunkText = part.text || '';
      if (chunkText) {
        fullText += chunkText;
        yield { type: 'chunk', text: chunkText };
      }
      if (part.usageMetadata?.promptTokenCount) {
        inputTokens = part.usageMetadata.promptTokenCount;
      }
      if (part.usageMetadata?.candidatesTokenCount) {
        outputTokens = part.usageMetadata.candidatesTokenCount;
      }
    }

    yield {
      type: 'done',
      text: fullText.trim(),
      model,
      provider,
      inputTokens,
      outputTokens: outputTokens || Math.max(40, Math.round(fullText.length / 4)),
      durationMs: Date.now() - start,
    };
    return;
  }

  const fallback = await callProviderRaw(options);
  yield { type: 'chunk', text: fallback.text };
  yield {
    type: 'done',
    text: fallback.text,
    model: fallback.model,
    provider: fallback.provider,
    inputTokens: fallback.inputTokens,
    outputTokens: fallback.outputTokens,
    durationMs: fallback.durationMs,
  };
}

export async function generateJSON<T>(options: GenerateJsonOptions<T>): Promise<AiRunResult<T>> {
  let lastError = 'Unknown JSON formatting error.';
  let totalInput = 0;
  let totalOutput = 0;
  const start = Date.now();

  for (let attempt = 0; attempt < 2; attempt++) {
    const prompt =
      attempt === 0
        ? options.prompt
        : `${options.prompt}\n\nIMPORTANT CORRECTION: Your previous output failed JSON validation (${lastError}). Return ONLY valid JSON matching the exact schema, with no markdown fences or extra text.`;

    const res = await callProviderRaw({
      ...options,
      prompt,
      expectJson: true,
      responseSchema: options.responseSchema,
    });
    totalInput += res.inputTokens;
    totalOutput += res.outputTokens;

    try {
      const cleaned = stripJsonCodeFences(res.text);
      const parsedJson = JSON.parse(cleaned);
      const checked = options.schema.safeParse(parsedJson);
      if (checked.success) {
        return {
          data: checked.data,
          model: res.model,
          provider: res.provider,
          inputTokens: totalInput,
          outputTokens: totalOutput,
          durationMs: Date.now() - start,
        };
      }
      lastError = checked.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).slice(0, 4).join('; ');
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Invalid JSON syntax';
    }
  }

  throw new Error(`AI returned invalid structured output after retry (${lastError}).`);
}
