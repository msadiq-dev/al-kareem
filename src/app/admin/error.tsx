'use client';

import React from 'react';
import { AdminErrorFallback } from '../../components/AdminErrorFallback';

export default function AdminErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <AdminErrorFallback error={error} reset={reset} />;
}
