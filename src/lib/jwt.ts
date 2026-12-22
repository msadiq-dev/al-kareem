import { jwtVerify, SignJWT } from 'jose';

export const SESSION_COOKIE_NAME = 'alsadie_session';
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

export interface SessionJwtPayload {
  userId: string;
  role: 'customer' | 'admin' | 'staff';
  iat?: number;
  exp?: number;
}

const globalForJwt = globalThis as typeof globalThis & {
  __alsadieDevJwtKey?: Uint8Array;
};

function isProdOrVercel(): boolean {
  const vercelFlag = (process.env.VERCEL || '').trim().toLowerCase();
  const isVercel = Boolean(vercelFlag && vercelFlag !== '0' && vercelFlag !== 'false');
  return process.env.NODE_ENV === 'production' || isVercel;
}

function getJwtKey(): Uint8Array | null {
  const raw = (process.env.JWT_SECRET || '').trim();
  const secret = raw && !raw.startsWith('MY_') ? raw : '';

  if (secret.length >= 32) {
    return new TextEncoder().encode(secret);
  }

  // Never generate ephemeral cold-start keys in production or Vercel serverless.
  if (isProdOrVercel()) {
    return null;
  }

  if (!globalForJwt.__alsadieDevJwtKey) {
    const devBytes = new Uint8Array(32);
    globalThis.crypto.getRandomValues(devBytes);
    globalForJwt.__alsadieDevJwtKey = devBytes;
  }
  return globalForJwt.__alsadieDevJwtKey;
}

export async function signSessionJwt(payload: {
  userId: string;
  role: 'customer' | 'admin' | 'staff';
}): Promise<string> {
  const key = getJwtKey();
  if (!key) {
    throw new Error('Server authentication secret (JWT_SECRET) is not configured.');
  }
  return new SignJWT({
    userId: payload.userId,
    role: payload.role,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(key);
}

export async function verifySessionJwt(token: string): Promise<SessionJwtPayload | null> {
  if (!token) return null;
  const key = getJwtKey();
  if (!key) return null;

  try {
    const { payload } = await jwtVerify(token, key, {
      algorithms: ['HS256'],
    });
    const userId = typeof payload.userId === 'string' ? payload.userId : '';
    const role = payload.role;
    if (!userId || (role !== 'customer' && role !== 'admin' && role !== 'staff')) {
      return null;
    }
    return {
      userId,
      role,
      iat: typeof payload.iat === 'number' ? payload.iat : undefined,
      exp: typeof payload.exp === 'number' ? payload.exp : undefined,
    };
  } catch {
    return null;
  }
}
