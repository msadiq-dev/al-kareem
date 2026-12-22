'use client';

import React from 'react';
import Link from 'next/link';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface AdminErrorFallbackProps {
  error: Error & { digest?: string };
  reset: () => void;
  title?: string;
}

export function AdminErrorFallback({ error, reset, title }: AdminErrorFallbackProps) {
  const isDbError =
    error?.name === 'DbUnavailableError' ||
    /database|mongodb|unavailable|connection/i.test(error?.message || '');

  return (
    <section className="stack-md" aria-live="polite">
      <div className="card stack-sm" role="alert">
        <div className="row-wrap">
          <AlertTriangle size={22} className="text-danger" aria-hidden="true" />
          <h1 className="page-title">
            {isDbError ? 'Service Temporarily Busy' : title || 'Something Went Wrong'}
          </h1>
        </div>
        <p className="text-sm text-muted">
          {isDbError
            ? 'Service is busy, please try again in a minute.'
            : 'This admin page hit an unexpected error. Your data is safe — try again or reload the page.'}
        </p>
        <div className="row-wrap">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => {
              try {
                reset();
              } catch {
                window.location.reload();
              }
            }}
          >
            <RefreshCw size={14} aria-hidden="true" />
            <span>Retry</span>
          </button>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => window.location.reload()}
          >
            Reload Page
          </button>
          <Link href="/admin" prefetch={false} className="btn btn-outline btn-sm">
            Back to Overview
          </Link>
        </div>
      </div>
    </section>
  );
}
