'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Loader2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { PublicShell } from './PublicShell';
import { createOnceNavigator, resolveOwnerPostLoginPath } from '../lib/publicNav';
import type { ShopSettings, UserProfile } from '../types/store';

interface AdminLoginClientProps {
  settings: ShopSettings;
  nextPath?: string;
  dbUnavailable: boolean;
  isBlocked: boolean;
  isCustomerSession: boolean;
}

const SERVICE_BUSY_MESSAGE = 'Service is busy, please try again in a minute';

export function AdminLoginClient({
  settings,
  nextPath,
  dbUnavailable,
  isBlocked,
  isCustomerSession,
}: AdminLoginClientProps) {
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [navigating, setNavigating] = useState(false);
  const [error, setError] = useState(
    isBlocked ? 'Your account is blocked. Please contact the shop owner.' : ''
  );
  const [busyNotice, setBusyNotice] = useState(dbUnavailable ? SERVICE_BUSY_MESSAGE : '');
  const [customerDenied, setCustomerDenied] = useState(isCustomerSession);

  const submittingRef = useRef(false);
  const navigatorRef = useRef(
    createOnceNavigator((target) => {
      window.location.assign(target);
    })
  );

  const safeTarget = resolveOwnerPostLoginPath(nextPath);

  useEffect(() => {
    function handlePageShow(event: PageTransitionEvent) {
      if (event.persisted) {
        submittingRef.current = false;
        navigatorRef.current.reset();
        setBusy(false);
        setNavigating(false);
      }
    }
    window.addEventListener('pageshow', handlePageShow);
    return () => window.removeEventListener('pageshow', handlePageShow);
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current || navigatorRef.current.hasNavigated()) {
      return;
    }

    submittingRef.current = true;
    setError('');
    setBusyNotice('');
    setBusy(true);

    let willNavigate = false;
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        cache: 'no-store',
        body: JSON.stringify({
          phone: phone.trim(),
          password,
        }),
      });

      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        data?: { user?: UserProfile };
      } | null;

      if (res.status === 503) {
        setBusyNotice(SERVICE_BUSY_MESSAGE);
        return;
      }

      if (!res.ok || !json?.success || !json.data?.user) {
        setError(json?.message || 'Invalid mobile number or password.');
        return;
      }

      if (json.data.user.role !== 'admin') {
        setCustomerDenied(true);
        return;
      }

      willNavigate = true;
      setPassword('');
      setNavigating(true);
      navigatorRef.current.go(safeTarget);
    } catch {
      setBusyNotice(SERVICE_BUSY_MESSAGE);
    } finally {
      if (!willNavigate) {
        submittingRef.current = false;
        setBusy(false);
      }
    }
  }

  return (
    <PublicShell settings={settings} activeRoute="admin">
      <section className="container page-section stack-md">
        {customerDenied ? (
          <div className="card stack-md" role="alert">
            <div className="row-wrap">
              <ShieldAlert size={22} className="text-danger" />
              <h1 className="page-title">This area is for the shop owner</h1>
            </div>
            <p className="text-sm text-muted">
              Customer accounts cannot open the Admin Console. Return to your My Kist portal to view your plans and payments.
            </p>
            <div className="row-wrap">
              <Link href="/account" className="btn btn-primary">
                Back to My Kist
              </Link>
              <Link href="/" className="btn btn-outline">
                Back to Storefront
              </Link>
            </div>
          </div>
        ) : (
          <>
            <div className="row-between">
              <div>
                <div className="row-wrap">
                  <ShieldCheck size={20} className="text-primary" />
                  <h1 className="page-title">Owner Sign In</h1>
                </div>
                <p className="text-sm text-muted">Use the owner mobile number and password</p>
              </div>
              <Link href="/" className="btn btn-outline btn-sm">
                Back to Storefront
              </Link>
            </div>

            {error && (
              <div className="alert alert-danger" role="alert">
                <span>{error}</span>
              </div>
            )}

            <div className="card stack-md">
              {busyNotice && (
                <div className="alert alert-warning" role="status">
                  <span>{busyNotice}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="stack-sm">
                <div>
                  <label htmlFor="admin-login-phone" className="label">
                    Mobile Number
                  </label>
                  <input
                    id="admin-login-phone"
                    name="phone"
                    type="tel"
                    autoComplete="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="03xx-xxxxxxx"
                    className="input font-mono-num"
                  />
                </div>

                <div>
                  <label htmlFor="admin-login-password" className="label">
                    Password
                  </label>
                  <input
                    id="admin-login-password"
                    name="password"
                    type="password"
                    autoComplete="current-password"
                    required
                    minLength={1}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter owner password"
                    className="input"
                  />
                </div>

                <button
                  type="submit"
                  disabled={busy || navigating}
                  aria-busy={busy || navigating}
                  className="btn btn-primary btn-full"
                >
                  {(busy || navigating) && (
                    <Loader2 size={16} className="btn-spinner" aria-hidden="true" />
                  )}
                  <span>
                    {navigating
                      ? 'Signing you in...'
                      : busy
                      ? 'Signing you in...'
                      : 'Sign In'}
                  </span>
                </button>
              </form>
            </div>
          </>
        )}
      </section>
    </PublicShell>
  );
}
