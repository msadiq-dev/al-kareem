import { NextResponse } from 'next/server';
import { apiError, handleRouteError } from '../../../../lib/apiResponse';
import { requireAuth } from '../../../../lib/auth';
import { buildSignedPrivateDownloadUrl } from '../../../../lib/cloudinary';
import { isValidPrivatePublicIdFormat } from '../../../../lib/customerLogic';
import { verifyMediaOwnership } from '../../../../lib/customerStore';
import { requireDb } from '../../../../lib/db';

export async function GET(req: Request) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const url = new URL(req.url);
    const publicId = (url.searchParams.get('publicId') || '').trim();
    const resourceType = url.searchParams.get('resourceType') === 'raw' ? 'raw' : 'image';

    if (!isValidPrivatePublicIdFormat(publicId)) {
      return apiError('Invalid media identifier.', 400);
    }

    const db = await requireDb();
    const ownsFile = await verifyMediaOwnership(db, auth.user.id, publicId);
    if (!ownsFile) {
      return apiError('You do not have permission to access this file.', 403);
    }

    const signedDownloadUrl = buildSignedPrivateDownloadUrl(
      publicId,
      resourceType,
      'authenticated',
      90
    );
    if (!signedDownloadUrl) {
      return apiError('Cloudinary is not configured.', 503);
    }

    const upstream = await fetch(signedDownloadUrl, { cache: 'no-store' });
    if (!upstream.ok) {
      return apiError(
        'Could not retrieve file preview from storage.',
        upstream.status === 404 ? 404 : 502
      );
    }

    const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
    const buffer = await upstream.arrayBuffer();

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Disposition': 'inline',
        'Cache-Control': 'private, max-age=60',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
