import crypto from 'node:crypto';
import { MAX_DOCUMENT_BYTES } from './constants';
import { env } from './env';

export interface CloudinaryCredentials {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
  configured: boolean;
}

export interface CloudinaryAssetMetadata {
  public_id?: string;
  format?: string;
  resource_type?: string;
  type?: string;
  bytes?: number;
  asset_folder?: string;
}

export interface VerifiedCloudinaryAsset {
  publicId: string;
  resourceType: 'image' | 'raw';
  format: string;
  bytes: number;
}

export class CloudinaryVerificationError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'CloudinaryVerificationError';
    this.statusCode = statusCode;
  }
}

export function getCloudinaryCredentials(): CloudinaryCredentials {
  return {
    cloudName: env.cloudinaryCloudName,
    apiKey: env.cloudinaryApiKey,
    apiSecret: env.cloudinaryApiSecret,
    configured: Boolean(env.cloudinaryCloudName && env.cloudinaryApiKey && env.cloudinaryApiSecret),
  };
}

export function signCloudinaryParams(
  params: Record<string, string | number | undefined>,
  apiSecret: string
): string {
  const toSign = Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== '')
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('&');
  return crypto.createHash('sha1').update(`${toSign}${apiSecret}`).digest('hex');
}

function encodePublicIdSegments(publicId: string): string {
  return publicId
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

/**
 * Pure validator for Cloudinary Admin Resource API metadata.
 * Enforces exact folder ownership, authenticated delivery type, allowed format, and max byte size.
 */
export function validateCloudinaryAssetMetadata(input: {
  meta: CloudinaryAssetMetadata | null | undefined;
  expectedPublicId: string;
  expectedFolder: string;
  allowedFormats: readonly string[];
  maxBytes?: number;
}): VerifiedCloudinaryAsset {
  const {
    meta,
    expectedPublicId,
    expectedFolder,
    allowedFormats,
    maxBytes = MAX_DOCUMENT_BYTES,
  } = input;

  if (!meta || !meta.public_id) {
    throw new CloudinaryVerificationError('Uploaded file was not found in Cloudinary storage.', 400);
  }

  if (meta.public_id !== expectedPublicId) {
    throw new CloudinaryVerificationError('Uploaded file identifier mismatch.', 403);
  }

  const normalizedFolder = expectedFolder.replace(/\/+$/, '');
  const expectedPrefix = `${normalizedFolder}/`;
  if (!meta.public_id.startsWith(expectedPrefix)) {
    throw new CloudinaryVerificationError('Uploaded file is not inside your authorized folder.', 403);
  }

  const tail = meta.public_id.slice(expectedPrefix.length);
  if (!tail || tail.includes('/') || tail.includes('..') || tail.includes('%') || tail.includes('\\')) {
    throw new CloudinaryVerificationError('Invalid uploaded file identifier.', 403);
  }

  if (meta.asset_folder && meta.asset_folder !== normalizedFolder) {
    throw new CloudinaryVerificationError('Uploaded file folder does not match your account.', 403);
  }

  if (meta.type !== 'authenticated') {
    throw new CloudinaryVerificationError(
      'Private files must be uploaded with authenticated access.',
      400
    );
  }

  const bytes = Number(meta.bytes ?? 0);
  if (!Number.isFinite(bytes) || bytes <= 0) {
    throw new CloudinaryVerificationError('Uploaded file appears to be empty or invalid.', 400);
  }
  if (bytes > maxBytes) {
    throw new CloudinaryVerificationError(
      `Uploaded file exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB size limit.`,
      400
    );
  }

  const rawRt = meta.resource_type === 'raw' ? 'raw' : 'image';
  const extMatch = meta.public_id.match(/\.([a-zA-Z0-9]+)$/);
  const resolvedFormat = (meta.format || extMatch?.[1] || '').trim().toLowerCase();
  const allowedLower = allowedFormats.map((f) => f.toLowerCase());

  if (!resolvedFormat || !allowedLower.includes(resolvedFormat)) {
    throw new CloudinaryVerificationError(
      `Unsupported uploaded file format (${resolvedFormat || 'unknown'}). Allowed: ${allowedLower.join(', ').toUpperCase()}.`,
      400
    );
  }

  return {
    publicId: meta.public_id,
    resourceType: rawRt,
    format: resolvedFormat,
    bytes: Math.round(bytes),
  };
}

/**
 * Queries Cloudinary Admin Resource API to verify an uploaded private file really exists,
 * has type "authenticated", allowed format, size <= maxBytes, and sits inside `expectedFolder`.
 */
export async function verifyCloudinaryPrivateAsset(input: {
  publicId: string;
  resourceType?: 'image' | 'raw';
  expectedFolder: string;
  allowedFormats: readonly string[];
  maxBytes?: number;
}): Promise<VerifiedCloudinaryAsset> {
  const cld = getCloudinaryCredentials();
  if (!cld.configured) {
    throw new CloudinaryVerificationError(
      'Cloudinary storage is not configured on the server. Cannot verify uploaded files.',
      503
    );
  }

  const primaryRt: 'image' | 'raw' = input.resourceType === 'raw' ? 'raw' : 'image';
  const allowPdfFallback = input.allowedFormats.some((f) => f.toLowerCase() === 'pdf');
  const candidateRts: Array<'image' | 'raw'> = allowPdfFallback
    ? [primaryRt, primaryRt === 'image' ? 'raw' : 'image']
    : [primaryRt];

  const authHeader = `Basic ${Buffer.from(`${cld.apiKey}:${cld.apiSecret}`).toString('base64')}`;
  const encodedId = encodePublicIdSegments(input.publicId);

  let lastNotFound = false;
  for (const rt of candidateRts) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(
        cld.cloudName
      )}/resources/${rt}/authenticated/${encodedId}`;
      const resp = await fetch(endpoint, {
        method: 'GET',
        headers: {
          Authorization: authHeader,
          Accept: 'application/json',
        },
        cache: 'no-store',
        signal: controller.signal,
      });

      if (resp.status === 404) {
        lastNotFound = true;
        continue;
      }

      if (!resp.ok) {
        throw new CloudinaryVerificationError(
          `Could not verify uploaded file with Cloudinary (HTTP ${resp.status}).`,
          502
        );
      }

      const meta = (await resp.json()) as CloudinaryAssetMetadata;
      return validateCloudinaryAssetMetadata({
        meta: { ...meta, resource_type: meta.resource_type || rt },
        expectedPublicId: input.publicId,
        expectedFolder: input.expectedFolder,
        allowedFormats: input.allowedFormats,
        maxBytes: input.maxBytes,
      });
    } catch (err) {
      if (err instanceof CloudinaryVerificationError) throw err;
      throw new CloudinaryVerificationError(
        'Timed out or failed while verifying uploaded file with Cloudinary.',
        502
      );
    } finally {
      clearTimeout(timer);
    }
  }

  if (lastNotFound) {
    throw new CloudinaryVerificationError(
      'Uploaded file was not found in your authenticated Cloudinary folder. Please re-upload it.',
      400
    );
  }

  throw new CloudinaryVerificationError('Could not verify uploaded file with Cloudinary.', 502);
}

export interface VerifiedCloudinaryPublicAsset extends VerifiedCloudinaryAsset {
  url: string;
}

/**
 * Pure validator for public Cloudinary image uploads (e.g. homepage banners).
 * Enforces exact folder ownership, public "upload" delivery type, image resource type,
 * allowed format, and max byte size.
 */
export function validateCloudinaryPublicAssetMetadata(input: {
  meta: (CloudinaryAssetMetadata & { secure_url?: string }) | null | undefined;
  expectedPublicId: string;
  expectedFolder: string;
  allowedFormats: readonly string[];
  maxBytes?: number;
  cloudName: string;
}): VerifiedCloudinaryPublicAsset {
  const { meta, expectedPublicId, expectedFolder, allowedFormats, maxBytes = MAX_DOCUMENT_BYTES, cloudName } = input;

  if (!meta || !meta.public_id) {
    throw new CloudinaryVerificationError('Uploaded banner image was not found in Cloudinary.', 400);
  }
  if (meta.public_id !== expectedPublicId) {
    throw new CloudinaryVerificationError('Uploaded banner identifier mismatch.', 403);
  }

  const normalizedFolder = expectedFolder.replace(/\/+$/, '');
  const expectedPrefix = `${normalizedFolder}/`;
  if (!meta.public_id.startsWith(expectedPrefix)) {
    throw new CloudinaryVerificationError('Banner image is not inside the authorized banners folder.', 403);
  }

  const tail = meta.public_id.slice(expectedPrefix.length);
  if (!tail || tail.includes('/') || tail.includes('..') || tail.includes('%') || tail.includes('\\')) {
    throw new CloudinaryVerificationError('Invalid banner image identifier.', 403);
  }

  if (meta.asset_folder && meta.asset_folder !== normalizedFolder) {
    throw new CloudinaryVerificationError('Banner image folder does not match authorized banners folder.', 403);
  }

  if (meta.resource_type && meta.resource_type !== 'image') {
    throw new CloudinaryVerificationError('Banner must be an image file.', 400);
  }

  if (meta.type !== 'upload') {
    throw new CloudinaryVerificationError('Banner image must be uploaded as a public Cloudinary image.', 400);
  }

  const bytes = Number(meta.bytes ?? 0);
  if (!Number.isFinite(bytes) || bytes <= 0) {
    throw new CloudinaryVerificationError('Uploaded banner image appears to be empty or invalid.', 400);
  }
  if (bytes > maxBytes) {
    throw new CloudinaryVerificationError(
      `Banner image exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB size limit.`,
      400
    );
  }

  const extMatch = meta.public_id.match(/\.([a-zA-Z0-9]+)$/);
  const resolvedFormat = (meta.format || extMatch?.[1] || '').trim().toLowerCase();
  const allowedLower = allowedFormats.map((f) => f.toLowerCase());
  if (!resolvedFormat || !allowedLower.includes(resolvedFormat)) {
    throw new CloudinaryVerificationError(
      `Unsupported banner format (${resolvedFormat || 'unknown'}). Allowed: ${allowedLower.join(', ').toUpperCase()}.`,
      400
    );
  }

  const encodedId = encodePublicIdSegments(meta.public_id);
  const url = `https://res.cloudinary.com/${encodeURIComponent(cloudName)}/image/upload/f_auto,q_auto/${encodedId}.${resolvedFormat}`;

  return {
    publicId: meta.public_id,
    resourceType: 'image',
    format: resolvedFormat,
    bytes: Math.round(bytes),
    url,
  };
}

/**
 * Verifies a public image really exists in Cloudinary under `expectedFolder`
 * with type "upload", resource_type "image", allowed format, and size <= maxBytes.
 */
export async function verifyCloudinaryPublicAsset(input: {
  publicId: string;
  expectedFolder: string;
  allowedFormats: readonly string[];
  maxBytes?: number;
}): Promise<VerifiedCloudinaryPublicAsset> {
  const cld = getCloudinaryCredentials();
  if (!cld.configured) {
    throw new CloudinaryVerificationError(
      'Cloudinary storage is not configured on the server. Cannot verify uploaded banner.',
      503
    );
  }

  const authHeader = `Basic ${Buffer.from(`${cld.apiKey}:${cld.apiSecret}`).toString('base64')}`;
  const encodedId = encodePublicIdSegments(input.publicId);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(
      cld.cloudName
    )}/resources/image/upload/${encodedId}`;
    const resp = await fetch(endpoint, {
      method: 'GET',
      headers: {
        Authorization: authHeader,
        Accept: 'application/json',
      },
      cache: 'no-store',
      signal: controller.signal,
    });

    if (resp.status === 404) {
      throw new CloudinaryVerificationError(
        'Uploaded banner image was not found in Cloudinary. Please re-upload it.',
        400
      );
    }

    if (!resp.ok) {
      throw new CloudinaryVerificationError(
        `Could not verify banner image with Cloudinary (HTTP ${resp.status}).`,
        502
      );
    }

    const meta = (await resp.json()) as CloudinaryAssetMetadata & { secure_url?: string };
    return validateCloudinaryPublicAssetMetadata({
      meta: { ...meta, resource_type: meta.resource_type || 'image' },
      expectedPublicId: input.publicId,
      expectedFolder: input.expectedFolder,
      allowedFormats: input.allowedFormats,
      maxBytes: input.maxBytes,
      cloudName: cld.cloudName,
    });
  } catch (err) {
    if (err instanceof CloudinaryVerificationError) throw err;
    throw new CloudinaryVerificationError(
      'Timed out or failed while verifying banner image with Cloudinary.',
      502
    );
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Generates a short-lived signed Cloudinary authenticated download URL
 * used strictly server-side inside /api/me/media or /api/admin/media.
 * Never returns a public /image/upload URL or leaks Cloudinary credentials to browsers.
 */
export function buildSignedPrivateDownloadUrl(
  publicId: string,
  resourceType: 'image' | 'raw' = 'image',
  type: 'authenticated' | 'upload' = 'authenticated',
  ttlSeconds = 120
): string | null {
  const cld = getCloudinaryCredentials();
  if (!cld.configured || !publicId) return null;

  const timestamp = Math.floor(Date.now() / 1000);
  const expiresAt = timestamp + Math.max(30, Math.min(300, ttlSeconds));
  const paramsToSign: Record<string, string | number> = {
    expires_at: expiresAt,
    public_id: publicId,
    timestamp,
    type,
  };
  const signature = signCloudinaryParams(paramsToSign, cld.apiSecret);
  const qs = new URLSearchParams({
    api_key: cld.apiKey,
    expires_at: String(expiresAt),
    public_id: publicId,
    timestamp: String(timestamp),
    type,
    signature,
  });

  return `https://api.cloudinary.com/v1_1/${cld.cloudName}/${resourceType}/download?${qs.toString()}`;
}

export interface FetchedCloudinaryBytes {
  publicId: string;
  resourceType: 'image' | 'raw';
  format: string;
  mimeType: string;
  bytes: number;
  base64: string;
  buffer: Buffer;
  sha256: string;
}

/**
 * Verifies a Cloudinary asset belongs in `expectedFolder` and matches type/format/size,
 * then downloads its bytes server-side so files never pass through app API request bodies.
 */
export async function fetchCloudinaryAssetBytes(input: {
  publicId: string;
  resourceType?: 'image' | 'raw';
  expectedFolder?: string;
  uploadType?: 'authenticated' | 'upload';
  allowedFormats: readonly string[];
  maxBytes?: number;
}): Promise<FetchedCloudinaryBytes> {
  const {
    publicId,
    resourceType = 'image',
    expectedFolder,
    uploadType = 'authenticated',
    allowedFormats,
    maxBytes = MAX_DOCUMENT_BYTES,
  } = input;

  const cld = getCloudinaryCredentials();
  if (!cld.configured) {
    throw new CloudinaryVerificationError('Cloudinary is not configured on the server.', 503);
  }

  let verified: VerifiedCloudinaryAsset;
  if (uploadType === 'authenticated' && expectedFolder) {
    verified = await verifyCloudinaryPrivateAsset({
      publicId,
      resourceType,
      expectedFolder,
      allowedFormats,
      maxBytes,
    });
  } else {
    // Public upload asset check (e.g. product catalogue image)
    const authHeader = `Basic ${Buffer.from(`${cld.apiKey}:${cld.apiSecret}`).toString('base64')}`;
    const encodedId = encodePublicIdSegments(publicId);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(
        cld.cloudName
      )}/resources/${resourceType}/${uploadType}/${encodedId}`;
      const resp = await fetch(endpoint, {
        method: 'GET',
        headers: { Authorization: authHeader, Accept: 'application/json' },
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!resp.ok) {
        throw new CloudinaryVerificationError('Uploaded file was not found in Cloudinary.', 400);
      }
      const meta = (await resp.json()) as CloudinaryAssetMetadata;
      const bytes = Number(meta.bytes ?? 0);
      if (!Number.isFinite(bytes) || bytes <= 0 || bytes > maxBytes) {
        throw new CloudinaryVerificationError('Uploaded file exceeds allowed size limit.', 400);
      }
      const fmt = (meta.format || '').trim().toLowerCase();
      if (!fmt || !allowedFormats.map((f) => f.toLowerCase()).includes(fmt)) {
        throw new CloudinaryVerificationError('Unsupported uploaded file format.', 400);
      }
      if (expectedFolder) {
        const normFolder = expectedFolder.replace(/\/+$/, '');
        if (!meta.public_id?.startsWith(`${normFolder}/`)) {
          throw new CloudinaryVerificationError('File is outside the expected folder.', 403);
        }
      }
      verified = {
        publicId: meta.public_id || publicId,
        resourceType,
        format: fmt,
        bytes: Math.round(bytes),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  const downloadUrl = buildSignedPrivateDownloadUrl(
    verified.publicId,
    verified.resourceType,
    uploadType,
    120
  );
  if (!downloadUrl) {
    throw new CloudinaryVerificationError('Could not generate Cloudinary download URL.', 503);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const resp = await fetch(downloadUrl, { signal: controller.signal, cache: 'no-store' });
    if (!resp.ok) {
      throw new CloudinaryVerificationError(
        `Could not download uploaded file from Cloudinary (HTTP ${resp.status}).`,
        502
      );
    }
    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.byteLength === 0 || buf.byteLength > maxBytes) {
      throw new CloudinaryVerificationError('Downloaded Cloudinary file size is invalid.', 400);
    }
    const mimeType =
      verified.format === 'pdf'
        ? 'application/pdf'
        : verified.format === 'png'
        ? 'image/png'
        : verified.format === 'webp'
        ? 'image/webp'
        : 'image/jpeg';

    return {
      publicId: verified.publicId,
      resourceType: verified.resourceType,
      format: verified.format,
      mimeType,
      bytes: buf.byteLength,
      base64: buf.toString('base64'),
      buffer: buf,
      sha256: crypto.createHash('sha256').update(buf).digest('hex').slice(0, 24),
    };
  } catch (err) {
    if (err instanceof CloudinaryVerificationError) throw err;
    throw new CloudinaryVerificationError('Timed out fetching file from Cloudinary.', 502);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Deletes a temporary Cloudinary upload after AI extraction/alt-text completes.
 */
export async function deleteCloudinaryAsset(
  publicId: string,
  resourceType: 'image' | 'raw' = 'image',
  type: 'authenticated' | 'upload' = 'authenticated'
): Promise<boolean> {
  const cld = getCloudinaryCredentials();
  if (!cld.configured || !publicId) return false;

  const timestamp = Math.floor(Date.now() / 1000);
  const signature = signCloudinaryParams(
    { public_id: publicId, timestamp, type },
    cld.apiSecret
  );
  const form = new FormData();
  form.append('public_id', publicId);
  form.append('api_key', cld.apiKey);
  form.append('timestamp', String(timestamp));
  form.append('type', type);
  form.append('signature', signature);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const resp = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(cld.cloudName)}/${resourceType}/destroy`,
      {
        method: 'POST',
        body: form,
        signal: controller.signal,
      }
    );
    return resp.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

