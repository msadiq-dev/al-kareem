import dotenv from 'dotenv';
import { z } from 'zod';
import {
  SHOP_ADDRESS_FALLBACK,
  SHOP_BRAND_FALLBACK,
  WEAK_ADMIN_PASSWORDS,
} from './constants';

if (typeof window !== 'undefined') {
  throw new Error('src/lib/env.ts is server-only and must never be imported in browser code.');
}

// Only read local .env files outside Next.js/Vercel runtime when running CLI scripts (e.g. npm run seed).
if (!process.env.VERCEL && !process.env.NEXT_RUNTIME) {
  dotenv.config({ path: '.env.local' });
  dotenv.config();
}

const emptyToUndefined = (val: unknown) =>
  typeof val === 'string' && val.trim() === '' ? undefined : typeof val === 'string' ? val.trim() : val;

const rawEnvSchema = z.object({
  NODE_ENV: z.preprocess(
    emptyToUndefined,
    z.enum(['development', 'production', 'test']).default('development')
  ),
  STRICT_ENV: z.string().trim().optional(),
  VERCEL: z.string().trim().optional().default(''),
  VERCEL_ENV: z.string().trim().optional().default(''),
  VERCEL_URL: z.string().trim().optional().default(''),
  VERCEL_PROJECT_PRODUCTION_URL: z.string().trim().optional().default(''),

  // Database (strictly server-side — never prefix with NEXT_PUBLIC_)
  MONGODB_URI: z.string().trim().optional().default(''),
  MONGODB_DB_NAME: z.string().trim().optional().default(''),

  // Auth & Security
  JWT_SECRET: z.string().trim().optional().default(''),
  CRON_SECRET: z.string().trim().optional().default(''),
  ADMIN_PHONE: z.string().trim().optional().default(''),
  ADMIN_PASSWORD: z.string().trim().optional().default(''),

  // Cloudinary
  CLOUDINARY_CLOUD_NAME: z.string().trim().optional().default(''),
  CLOUDINARY_API_KEY: z.string().trim().optional().default(''),
  CLOUDINARY_API_SECRET: z.string().trim().optional().default(''),
  NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME: z.string().trim().optional().default(''),

  // AI (optional)
  AI_ENABLED: z.string().trim().optional().default('false'),
  AI_PROVIDER: z.preprocess(
    (val) => {
      const cleaned = emptyToUndefined(val);
      return typeof cleaned === 'string' ? cleaned.toLowerCase() : cleaned;
    },
    z.enum(['gemini', 'anthropic', 'openai', 'claude']).default('gemini')
  ),
  GEMINI_API_KEY: z.string().trim().optional().default(''),
  AI_API_KEY: z.string().trim().optional().default(''),
  AI_MODEL_FAST: z.string().trim().optional().default(''),
  AI_MODEL_VISION: z.string().trim().optional().default(''),

  // Public site & first-time shop seed defaults
  NEXT_PUBLIC_SITE_URL: z.string().trim().optional().default(''),
  APP_URL: z.string().trim().optional().default(''),
  NEXT_PUBLIC_SHOP_NAME: z.string().trim().optional().default(''),
  NEXT_PUBLIC_SHOP_PHONE: z.string().trim().optional().default(''),
  NEXT_PUBLIC_SHOP_WHATSAPP: z.string().trim().optional().default(''),
  NEXT_PUBLIC_SHOP_ADDRESS: z.string().trim().optional().default(''),
  NEXT_PUBLIC_MAPS_LINK: z.string().trim().optional().default(''),
});

export interface ServerEnv {
  readonly nodeEnv: 'development' | 'production' | 'test';
  readonly isProd: boolean;
  readonly isVercel: boolean;
  readonly mongodbUri: string;
  readonly mongodbDbName: string;
  readonly jwtSecret: string;
  readonly cronSecret: string;
  readonly adminPhone: string;
  readonly adminPassword: string;
  readonly cloudinaryCloudName: string;
  readonly cloudinaryApiKey: string;
  readonly cloudinaryApiSecret: string;
  readonly aiEnabled: boolean;
  readonly aiProvider: 'gemini' | 'anthropic' | 'openai';
  readonly geminiApiKey: string;
  readonly aiApiKey: string;
  readonly aiModelFast: string;
  readonly aiModelVision: string;
  readonly siteUrl: string;
  readonly shopName: string;
  readonly shopPhone: string;
  readonly shopWhatsapp: string;
  readonly shopAddress: string;
  readonly mapsLink: string;
  readonly missingOrInvalid: readonly string[];
}

function cleanPlaceholder(value: string, prefixes: string[] = ['MY_']): string {
  const v = value.trim();
  if (!v) return '';
  for (const p of prefixes) {
    if (v.startsWith(p)) return '';
  }
  return v;
}

export function resolveVercelSiteUrl(input: {
  explicitSiteUrl?: string;
  appUrl?: string;
  vercelEnv?: string;
  vercelUrl?: string;
  vercelProjectProductionUrl?: string;
}): string {
  const explicit = cleanPlaceholder(input.explicitSiteUrl || '');
  if (explicit) return explicit.replace(/\/$/, '');
  const appUrl = cleanPlaceholder(input.appUrl || '');
  if (appUrl) return appUrl.replace(/\/$/, '');

  const prodHost = (input.vercelProjectProductionUrl || '').trim().replace(/^https?:\/\//i, '').replace(/\/$/, '');
  const deployHost = (input.vercelUrl || '').trim().replace(/^https?:\/\//i, '').replace(/\/$/, '');
  const envName = (input.vercelEnv || '').trim().toLowerCase();

  if (envName === 'preview' || envName === 'development') {
    const host = deployHost || prodHost;
    return host ? `https://${host}` : '';
  }

  const host = prodHost || deployHost;
  return host ? `https://${host}` : '';
}

function collectValidationErrors(cfg: {
  mongodbUri: string;
  jwtSecret: string;
  cronSecret: string;
  adminPhone: string;
  adminPassword: string;
  cloudinaryCloudName: string;
  cloudinaryApiKey: string;
  cloudinaryApiSecret: string;
  aiEnabled: boolean;
  aiProvider: 'gemini' | 'anthropic' | 'openai';
  geminiApiKey: string;
  aiApiKey: string;
}): string[] {
  const issues: string[] = [];

  if (!cfg.mongodbUri || !/^mongodb(?:\+srv)?:\/\/.+/i.test(cfg.mongodbUri)) {
    issues.push('MONGODB_URI (must be a valid mongodb:// or mongodb+srv:// connection string)');
  }

  if (!cfg.jwtSecret || cfg.jwtSecret.length < 32) {
    issues.push('JWT_SECRET (must be at least 32 characters)');
  }

  if (!cfg.cronSecret || cfg.cronSecret.length < 16) {
    issues.push('CRON_SECRET (must be at least 16 characters)');
  }

  const adminDigits = cfg.adminPhone.replace(/\D/g, '');
  if (!cfg.adminPhone || adminDigits.length < 10) {
    issues.push('ADMIN_PHONE (must be a valid phone number with at least 10 digits)');
  }

  if (
    !cfg.adminPassword ||
    cfg.adminPassword.length < 8 ||
    WEAK_ADMIN_PASSWORDS.has(cfg.adminPassword.toLowerCase())
  ) {
    issues.push('ADMIN_PASSWORD (must be at least 8 characters and not a common/weak default)');
  }

  if (!cfg.cloudinaryCloudName) issues.push('CLOUDINARY_CLOUD_NAME');
  if (!cfg.cloudinaryApiKey) issues.push('CLOUDINARY_API_KEY');
  if (!cfg.cloudinaryApiSecret) issues.push('CLOUDINARY_API_SECRET');

  if (cfg.aiEnabled) {
    const hasAiKey =
      cfg.aiProvider === 'gemini'
        ? Boolean(cfg.geminiApiKey || cfg.aiApiKey)
        : Boolean(cfg.aiApiKey);
    if (!hasAiKey) {
      issues.push(
        cfg.aiProvider === 'gemini'
          ? 'GEMINI_API_KEY (required when AI_ENABLED=true)'
          : 'AI_API_KEY (required when AI_ENABLED=true)'
      );
    }
  }

  return issues;
}

function loadServerEnv(): ServerEnv {
  const parsed = rawEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const names = parsed.error.issues.map((i) => i.path.join('.') || 'ENV').join(', ');
    throw new Error(`Invalid environment configuration for: ${names}`);
  }

  const raw = parsed.data;
  const isVercel = Boolean(raw.VERCEL && raw.VERCEL !== '0' && raw.VERCEL.toLowerCase() !== 'false');
  const isProd = raw.NODE_ENV === 'production' || isVercel;
  const mongodbUri = cleanPlaceholder(raw.MONGODB_URI);
  const jwtSecret = cleanPlaceholder(raw.JWT_SECRET);
  const cronSecret = cleanPlaceholder(raw.CRON_SECRET);
  const adminPhone = cleanPlaceholder(raw.ADMIN_PHONE);
  const adminPassword = cleanPlaceholder(raw.ADMIN_PASSWORD);
  const cloudinaryCloudName =
    cleanPlaceholder(raw.CLOUDINARY_CLOUD_NAME) || cleanPlaceholder(raw.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME);
  const cloudinaryApiKey = cleanPlaceholder(raw.CLOUDINARY_API_KEY);
  const cloudinaryApiSecret = cleanPlaceholder(raw.CLOUDINARY_API_SECRET);
  const aiEnabled = raw.AI_ENABLED.toLowerCase() === 'true';
  const aiProvider = raw.AI_PROVIDER === 'claude' ? 'anthropic' : raw.AI_PROVIDER;
  const geminiApiKey = cleanPlaceholder(raw.GEMINI_API_KEY);
  const aiApiKey = cleanPlaceholder(raw.AI_API_KEY);

  const siteUrl = resolveVercelSiteUrl({
    explicitSiteUrl: raw.NEXT_PUBLIC_SITE_URL,
    appUrl: raw.APP_URL,
    vercelEnv: raw.VERCEL_ENV,
    vercelUrl: raw.VERCEL_URL,
    vercelProjectProductionUrl: raw.VERCEL_PROJECT_PRODUCTION_URL,
  });

  const missingOrInvalid = collectValidationErrors({
    mongodbUri,
    jwtSecret,
    cronSecret,
    adminPhone,
    adminPassword,
    cloudinaryCloudName,
    cloudinaryApiKey,
    cloudinaryApiSecret,
    aiEnabled,
    aiProvider,
    geminiApiKey,
    aiApiKey,
  });

  const config: ServerEnv = {
    nodeEnv: raw.NODE_ENV,
    isProd,
    isVercel,
    mongodbUri,
    mongodbDbName: raw.MONGODB_DB_NAME,
    jwtSecret,
    cronSecret,
    adminPhone,
    adminPassword,
    cloudinaryCloudName,
    cloudinaryApiKey,
    cloudinaryApiSecret,
    aiEnabled,
    aiProvider,
    geminiApiKey,
    aiApiKey,
    aiModelFast: raw.AI_MODEL_FAST || (aiProvider === 'anthropic' ? 'claude-haiku-4-5' : aiProvider === 'openai' ? 'gpt-4o-mini' : 'gemini-4-hydrogen'),
    aiModelVision: raw.AI_MODEL_VISION || (aiProvider === 'anthropic' ? 'claude-sonnet-4-5' : aiProvider === 'openai' ? 'gpt-4o-mini' : 'gemini-4-hydrogen'),
    siteUrl,
    shopName: raw.NEXT_PUBLIC_SHOP_NAME || SHOP_BRAND_FALLBACK,
    shopPhone: raw.NEXT_PUBLIC_SHOP_PHONE,
    shopWhatsapp: raw.NEXT_PUBLIC_SHOP_WHATSAPP || raw.NEXT_PUBLIC_SHOP_PHONE.replace(/\D/g, ''),
    shopAddress: raw.NEXT_PUBLIC_SHOP_ADDRESS || SHOP_ADDRESS_FALLBACK,
    mapsLink: raw.NEXT_PUBLIC_MAPS_LINK,
    missingOrInvalid: Object.freeze(missingOrInvalid),
  };

  return Object.freeze(config);
}

export const env: ServerEnv = loadServerEnv();

/**
 * Enforces strict production environment configuration on startup.
 * On Vercel serverless, warns instead of crashing module import so /api/health
 * and JSON error handlers still return structured diagnostic responses.
 * Never logs or exposes variable values — lists variable names only.
 */
export function validateServerStartupEnv(): void {
  const strict = (env.isProd && !env.isVercel) || process.env.STRICT_ENV === 'true';
  if (env.missingOrInvalid.length === 0) return;

  const list = env.missingOrInvalid.map((name) => `  - ${name}`).join('\n');
  if (strict) {
    throw new Error(
      `Startup aborted: missing or invalid required environment variables:\n${list}\nSet them in .env.local or your host environment panel.`
    );
  }
  console.warn(
    `[Env] Running with incomplete environment variables:\n${list}`
  );
}

/**
 * Refuses to boot in production runtime if JWT_SECRET is < 32 chars or ADMIN_PASSWORD is weak/missing.
 * Skipped during `next build` (`phase-production-build`) so CI builds without runtime secrets still compile.
 */
export function validateProductionSecurityEnv(): void {
  if (!env.isProd || process.env.NEXT_PHASE === 'phase-production-build') {
    return;
  }

  const errors: string[] = [];
  if (!env.jwtSecret || env.jwtSecret.length < 32) {
    errors.push('JWT_SECRET must be at least 32 characters in production.');
  }
  if (
    !env.adminPassword ||
    env.adminPassword.length < 8 ||
    WEAK_ADMIN_PASSWORDS.has(env.adminPassword.toLowerCase())
  ) {
    errors.push('ADMIN_PASSWORD must be at least 8 characters and not a common/weak password in production.');
  }

  if (errors.length > 0) {
    throw new Error(`Startup refused: ${errors.join(' ')}`);
  }
}
