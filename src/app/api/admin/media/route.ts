import { NextResponse } from 'next/server';
import { apiError, handleRouteError } from '../../../../lib/apiResponse';
import { verifyAdminMediaExists } from '../../../../lib/adminStore';
import { requireAdmin } from '../../../../lib/auth';
import { buildSignedPrivateDownloadUrl } from '../../../../lib/cloudinary';
import { isValidPrivatePublicIdFormat } from '../../../../lib/customerLogic';
import { requireDb } from '../../../../lib/db';

export async function GET(req: Request) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const url = new URL(req.url);
    const publicId = (url.searchParams.get('publicId') || '').trim();
    const resourceType = url.searchParams.get('resourceType') === 'raw' ? 'raw' : 'image';

    if (!isValidPrivatePublicIdFormat(publicId)) {
      return apiError('Invalid private media identifier.', 400);
    }

    const db = await requireDb();
    const existsOnRecord = await verifyAdminMediaExists(db, publicId);
    if (!existsOnRecord) {
      return apiError('Media file does not match any application or payment record.', 404);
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
        'Could not retrieve file from Cloudinary.',
        upstream.status === 404 ? 404 : 502
      );
    }

    const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
    const buf = await upstream.arrayBuffer();

    return new NextResponse(buf, {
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
