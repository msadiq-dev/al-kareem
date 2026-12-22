import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE_NAME, verifySessionJwt } from './lib/jwt';
import { resolveOwnerPostLoginPath } from './lib/publicNav';

function extractToken(req: NextRequest): string {
  const auth = req.headers.get('authorization');
  if (auth && auth.startsWith('Bearer ')) {
    const bearer = auth.slice(7).trim();
    if (bearer) return bearer;
  }
  return req.cookies.get(SESSION_COOKIE_NAME)?.value || '';
}

export async function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const isAdminApi = pathname === '/api/admin' || pathname.startsWith('/api/admin/');
  const isAdminPage = pathname === '/admin' || pathname.startsWith('/admin/');

  if (!isAdminApi && !isAdminPage) {
    return NextResponse.next();
  }

  const token = extractToken(req);
  const payload = token ? await verifySessionJwt(token) : null;

  if (isAdminApi) {
    if (!payload) {
      return NextResponse.json(
        {
          success: false,
          data: null,
          message: 'Owner sign-in required for Admin Console.',
        },
        { status: 401 }
      );
    }
    if (payload.role !== 'admin') {
      return NextResponse.json(
        {
          success: false,
          data: null,
          message: 'Forbidden: Shop Owner (admin) role required.',
        },
        { status: 403 }
      );
    }
    return NextResponse.next();
  }

  const requestHeaders = new Headers(req.headers);
  requestHeaders.set('x-alsadie-admin-path', `${pathname}${search || ''}`);

  // /admin/login itself must not be protected by the owner check.
  if (pathname === '/admin/login' || pathname.startsWith('/admin/login/')) {
    const res = NextResponse.next({
      request: { headers: requestHeaders },
    });
    res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res;
  }

  // /admin/* page protection
  if (!payload) {
    const loginUrl = new URL('/admin/login', req.url);
    const requested = resolveOwnerPostLoginPath(`${pathname}${search || ''}`);
    loginUrl.searchParams.set('next', requested);
    const res = NextResponse.redirect(loginUrl);
    res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.headers.set('Pragma', 'no-cache');
    res.headers.set('Vary', 'Cookie');
    return res;
  }

  if (payload.role !== 'admin') {
    const forbiddenUrl = new URL('/forbidden', req.url);
    const res = NextResponse.rewrite(forbiddenUrl, { status: 403 });
    res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res;
  }

  const res = NextResponse.next({
    request: { headers: requestHeaders },
  });
  res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
  return res;
}

export const config = {
  matcher: ['/admin/:path*', '/api/admin/:path*'],
};
