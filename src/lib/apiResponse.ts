import { NextResponse } from 'next/server';
import { CloudinaryVerificationError } from './cloudinary';
import { DomainValidationError } from './customerLogic';
import { DbUnavailableError } from './db';

export function apiOk<T>(data: T, message = 'OK', status = 200): NextResponse {
  return NextResponse.json(
    {
      success: true,
      data: data === undefined ? null : data,
      message,
    },
    { status }
  );
}

export function apiError(message: string, status = 400, data: unknown = null): NextResponse {
  return NextResponse.json(
    {
      success: false,
      data,
      message,
    },
    { status }
  );
}

export function handleRouteError(err: unknown): NextResponse {
  if (err instanceof DomainValidationError || err instanceof CloudinaryVerificationError) {
    return apiError(err.message, err.statusCode);
  }
  if (err instanceof DbUnavailableError) {
    return apiError(err.message, err.statusCode);
  }
  if (err instanceof SyntaxError) {
    return apiError('Invalid JSON request body.', 400);
  }
  const message =
    err instanceof Error && err.message.includes('JWT_SECRET')
      ? err.message
      : 'Internal server error.';
  const status = message.includes('JWT_SECRET') ? 503 : 500;
  if (status === 500) {
    console.error('[API Error]', err instanceof Error ? err.name : 'Unknown error');
  }
  return apiError(message, status);
}
