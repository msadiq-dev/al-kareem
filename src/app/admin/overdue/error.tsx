'use client';

import { AdminErrorFallback } from '../../../components/AdminErrorFallback';

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <AdminErrorFallback error={error} reset={reset} title="Could not load Overdue Accounts" />;
}
