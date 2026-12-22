import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import type { NextResponse } from 'next/server';
import { apiError } from './apiResponse';
import { collections, DbUnavailableError, requireDb, stripMongoId } from './db';
import { env } from './env';
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  signSessionJwt,
  verifySessionJwt,
} from './jwt';
import { resolveOwnerPostLoginPath } from './publicNav';
import type { UserProfile } from '../types/store';

if (typeof window !== 'undefined') {
  throw new Error('src/lib/auth.ts is server-only and must never be imported in browser code.');
}

export type SessionResolution =
  | { status: 'authenticated'; user: UserProfile }
  | { status: 'blocked'; user: null }
  | { status: 'unauthenticated'; user: null };

export type ServerComponentAuthState =
  | SessionResolution
  | { status: 'db_unavailable'; user: null };

export function sanitizeUserProfile(user: UserProfile): UserProfile {
  return {
    id: String(user.id),
    name: String(user.name),
    phone: String(user.phone),
    role: user.role,
    ...(user.cnic ? { cnic: String(user.cnic) } : {}),
    ...(user.fatherName ? { fatherName: String(user.fatherName) } : {}),
    ...(user.address ? { address: String(user.address) } : {}),
    ...(user.city ? { city: String(user.city) } : {}),
    ...(user.occupation ? { occupation: String(user.occupation) } : {}),
    ...(typeof user.monthlyIncome === 'number' ? { monthlyIncome: user.monthlyIncome } : {}),
    isBlocked: Boolean(user.isBlocked),
    aiDocCheckConsent: Boolean(user.aiDocCheckConsent),
    ...(user.aiDocCheckConsentAt ? { aiDocCheckConsentAt: String(user.aiDocCheckConsentAt) } : {}),
  };
}

export function setSessionCookie(res: NextResponse, token: string): void {
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.isProd,
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.isProd,
    path: '/',
    maxAge: 0,
  });
}

export async function createSessionTokenForUser(user: Pick<UserProfile, 'id' | 'role'>): Promise<string> {
  return signSessionJwt({
    userId: user.id,
    role: user.role,
  });
}

export async function readSessionToken(req?: Request): Promise<string> {
  if (req) {
    const authHeader = req.headers.get('authorization');
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const bearer = authHeader.slice(7).trim();
      if (bearer) return bearer;
    }
    const cookieHeader = req.headers.get('cookie');
    if (cookieHeader) {
      for (const part of cookieHeader.split(';')) {
        const eqIdx = part.indexOf('=');
        if (eqIdx === -1) continue;
        const name = part.slice(0, eqIdx).trim();
        if (name === SESSION_COOKIE_NAME) {
          const val = part.slice(eqIdx + 1).trim();
          try {
            return decodeURIComponent(val);
          } catch {
            return val;
          }
        }
      }
    }
  }
  try {
    const cookieStore = await cookies();
    return cookieStore.get(SESSION_COOKIE_NAME)?.value || '';
  } catch {
    return '';
  }
}

/**
 * Verifies the session JWT AND looks up the user in MongoDB on every request
 * so blocked or removed accounts are rejected immediately.
 */
export async function resolveSessionState(req?: Request): Promise<SessionResolution> {
  const token = await readSessionToken(req);
  if (!token) {
    return { status: 'unauthenticated', user: null };
  }

  const payload = await verifySessionJwt(token);
  if (!payload) {
    return { status: 'unauthenticated', user: null };
  }

  const db = await requireDb();
  const doc = await collections(db).users.findOne({ _id: payload.userId });
  const rawUser = stripMongoId<UserProfile>(doc);
  if (!rawUser || rawUser.role !== payload.role) {
    return { status: 'unauthenticated', user: null };
  }

  if (rawUser.isBlocked) {
    return { status: 'blocked', user: null };
  }

  return {
    status: 'authenticated',
    user: sanitizeUserProfile(rawUser),
  };
}

export async function getSessionUser(req?: Request): Promise<UserProfile | null> {
  const state = await resolveSessionState(req);
  return state.status === 'authenticated' ? state.user : null;
}

/**
 * Safe wrapper for Server Components that handles DB outages without crashing page renders.
 */
export async function getServerAuthState(): Promise<ServerComponentAuthState> {
  try {
    return await resolveSessionState();
  } catch (err) {
    if (err instanceof DbUnavailableError) {
      return { status: 'db_unavailable', user: null };
    }
    return { status: 'unauthenticated', user: null };
  }
}

export type AuthGuardResult =
  | { ok: true; user: UserProfile; response?: undefined }
  | { ok: false; user?: undefined; response: NextResponse };

export async function requireAuth(req?: Request): Promise<AuthGuardResult> {
  const state = await resolveSessionState(req);
  if (state.status === 'blocked') {
    const response = apiError('Your account is blocked. Please contact the shop owner.', 403);
    clearSessionCookie(response);
    return { ok: false, response };
  }
  if (state.status !== 'authenticated') {
    return {
      ok: false,
      response: apiError('Please sign in to continue.', 401),
    };
  }
  return { ok: true, user: state.user };
}

export async function requireAdmin(req?: Request): Promise<AuthGuardResult> {
  const state = await resolveSessionState(req);
  if (state.status === 'blocked') {
    const response = apiError('Your account is blocked. Please contact the shop owner.', 403);
    clearSessionCookie(response);
    return { ok: false, response };
  }
  if (state.status !== 'authenticated') {
    return {
      ok: false,
      response: apiError('Owner sign-in required for Admin Console.', 401),
    };
  }
  if (state.user.role !== 'admin') {
    return {
      ok: false,
      response: apiError('Forbidden: Shop Owner (admin) role required.', 403),
    };
  }
  return { ok: true, user: state.user };
}

export async function requireOwnerPage(): Promise<UserProfile> {
  const state = await getServerAuthState();
  if (state.status === 'db_unavailable') {
    throw new DbUnavailableError('Database connection temporarily unavailable');
  }
  if (state.status === 'unauthenticated' || state.status === 'blocked') {
    let targetPath = '/admin';
    try {
      const reqHeaders = await headers();
      const rawPath = reqHeaders.get('x-alsadie-admin-path');
      if (rawPath) {
        targetPath = resolveOwnerPostLoginPath(rawPath);
      }
    } catch {
      targetPath = '/admin';
    }
    redirect(`/admin/login?next=${encodeURIComponent(targetPath)}`);
  }
  if (state.user?.role !== 'admin') {
    redirect('/forbidden');
  }
  return state.user;
}

