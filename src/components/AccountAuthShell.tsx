'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Loader2, LogIn, LogOut, ShieldCheck, UserPlus } from 'lucide-react';
import { ApplicationWizardModal } from './ApplicationWizardModal';
import { CustomerPortal } from './CustomerPortal';
import { PublicShell } from './PublicShell';
import {
  createOnceNavigator,
  getActiveNavKey,
  resolveCustomerPostLoginPath,
  sanitizeInternalNextPath,
} from '../lib/publicNav';
import type {
  CalculatedTerms,
  InAppNotification,
  InstallmentAccount,
  InstallmentApplication,
  KistPayment,
  Product,
  ShopSettings,
  UserProfile,
} from '../types/store';

interface AccountAuthShellProps {
  initialUser: UserProfile | null;
  isBlocked: boolean;
  dbUnavailable: boolean;
  nextPath?: string;
  settings: ShopSettings;
  initialAccounts?: InstallmentAccount[];
  initialApplications?: InstallmentApplication[];
  initialPayments?: KistPayment[];
  initialNotifications?: InAppNotification[];
  initialApplyIntent?: { product: Product; terms: CalculatedTerms } | null;
}

const SERVICE_BUSY_MESSAGE = 'Service is busy, please try again in a minute';
const EMPTY_ACCOUNTS: InstallmentAccount[] = [];
const EMPTY_APPLICATIONS: InstallmentApplication[] = [];
const EMPTY_PAYMENTS: KistPayment[] = [];
const EMPTY_NOTIFICATIONS: InAppNotification[] = [];

export function AccountAuthShell({
  initialUser,
  isBlocked,
  dbUnavailable,
  nextPath,
  settings,
  initialAccounts = EMPTY_ACCOUNTS,
  initialApplications = EMPTY_APPLICATIONS,
  initialPayments = EMPTY_PAYMENTS,
  initialNotifications = EMPTY_NOTIFICATIONS,
  initialApplyIntent = null,
}: AccountAuthShellProps) {
  const router = useRouter();
  const [user, setUser] = useState<UserProfile | null>(initialUser);
  const [portalSettings, setPortalSettings] = useState<ShopSettings>(settings);
  const [accounts, setAccounts] = useState<InstallmentAccount[]>(initialAccounts);
  const [applications, setApplications] = useState<InstallmentApplication[]>(initialApplications);
  const [payments, setPayments] = useState<KistPayment[]>(initialPayments);
  const [notifications, setNotifications] = useState<InAppNotification[]>(initialNotifications);
  const [applyIntent, setApplyIntent] = useState<{ product: Product; terms: CalculatedTerms } | null>(
    initialApplyIntent
  );

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [city, setCity] = useState('');
  const [busy, setBusy] = useState(false);
  const [navigating, setNavigating] = useState(false);
  const [error, setError] = useState(
    isBlocked ? 'Your account is blocked. Please contact the shop owner.' : ''
  );
  const [busyNotice, setBusyNotice] = useState(dbUnavailable ? SERVICE_BUSY_MESSAGE : '');
  const [notice, setNotice] = useState('');

  const submittingRef = useRef(false);
  const navigatorRef = useRef(
    createOnceNavigator((target) => {
      window.location.assign(target);
    })
  );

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

  useEffect(() => {
    setUser(initialUser);
  }, [initialUser]);

  useEffect(() => {
    setPortalSettings(settings);
  }, [settings]);

  useEffect(() => {
    setAccounts(initialAccounts);
  }, [initialAccounts]);

  useEffect(() => {
    setApplications(initialApplications);
  }, [initialApplications]);

  useEffect(() => {
    setPayments(initialPayments);
  }, [initialPayments]);

  useEffect(() => {
    setNotifications(initialNotifications);
  }, [initialNotifications]);

  useEffect(() => {
    setApplyIntent(initialApplyIntent);
  }, [initialApplyIntent]);

  const safeNext = sanitizeInternalNextPath(nextPath);
  const activeRoute = getActiveNavKey('/account');

  async function refreshPortalData() {
    try {
      const res = await fetch('/api/me/portal', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: {
          user?: UserProfile;
          accounts?: InstallmentAccount[];
          applications?: InstallmentApplication[];
          payments?: KistPayment[];
          notifications?: InAppNotification[];
          settings?: ShopSettings;
        };
      } | null;

      if (res.ok && json?.success && json.data) {
        if (json.data.user) setUser(json.data.user);
        if (Array.isArray(json.data.accounts)) setAccounts(json.data.accounts);
        if (Array.isArray(json.data.applications)) setApplications(json.data.applications);
        if (Array.isArray(json.data.payments)) setPayments(json.data.payments);
        if (Array.isArray(json.data.notifications)) setNotifications(json.data.notifications);
        if (json.data.settings) setPortalSettings(json.data.settings);
      }
    } finally {
      router.refresh();
    }
  }

  async function handleConsentChange(consent: boolean) {
    const res = await fetch('/api/me/ai-consent', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'AL-Sadie-Web',
      },
      credentials: 'same-origin',
      body: JSON.stringify({ consent }),
    });
    const json = await res.json().catch(() => null);
    if (res.ok && json?.success && json.data) {
      setUser(json.data as UserProfile);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current || navigatorRef.current.hasNavigated()) {
      return;
    }

    submittingRef.current = true;
    setError('');
    setNotice('');
    setBusyNotice('');
    setBusy(true);

    let willNavigate = false;
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const payload =
        mode === 'login'
          ? { phone: phone.trim(), password }
          : {
              name: name.trim(),
              phone: phone.trim(),
              password,
              ...(city.trim() ? { city: city.trim() } : {}),
            };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        cache: 'no-store',
        body: JSON.stringify(payload),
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
        setError(json?.message || 'Unable to sign in. Please try again.');
        return;
      }

      const signedInUser = json.data.user;
      setPassword('');
      setNotice(mode === 'login' ? 'Signed in successfully.' : 'Account created and signed in.');

      const target =
        signedInUser.role === 'admin'
          ? '/account'
          : safeNext
          ? resolveCustomerPostLoginPath(nextPath)
          : '/account';

      willNavigate = true;
      setNavigating(true);
      navigatorRef.current.go(target);
    } catch {
      setBusyNotice(SERVICE_BUSY_MESSAGE);
    } finally {
      if (!willNavigate) {
        submittingRef.current = false;
        setBusy(false);
      }
    }
  }

  async function handleLogout() {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
      });
      setUser(null);
      setAccounts([]);
      setApplications([]);
      setPayments([]);
      setNotifications([]);
      setApplyIntent(null);
      setNotice('Signed out.');
      router.refresh();
    } catch {
      setError('Failed to sign out cleanly.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <PublicShell
      settings={portalSettings}
      activeRoute={activeRoute}
      userRole={user?.role ?? null}
      hasBottomBar={Boolean(user && user.role === 'customer')}
    >
      {user && user.role === 'customer' ? (
        <>
          <CustomerPortal
            customer={user}
            onLogout={() => void handleLogout()}
            accounts={accounts}
            applications={applications}
            payments={payments}
            notifications={notifications}
            settings={portalSettings}
            onConsentChange={handleConsentChange}
            onRefresh={refreshPortalData}
          />
          {applyIntent && (
            <ApplicationWizardModal
              product={applyIntent.product}
              terms={applyIntent.terms}
              customer={user}
              onClose={() => setApplyIntent(null)}
              onConsentChange={handleConsentChange}
              onSubmitted={refreshPortalData}
            />
          )}
        </>
      ) : (
        <section className="container page-section stack-md">
          <div className="row-between">
            <div>
              <h1 className="page-title">Account &amp; Sign In</h1>
              <p className="text-sm text-muted">
                Sign in with your mobile number or register a customer account.
              </p>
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

          {notice && (
            <div className="alert alert-success" role="status">
              <span>{notice}</span>
            </div>
          )}

          {user && user.role === 'admin' ? (
            <div className="card stack-md">
              <div className="row-between">
                <div className="stack-xs">
                  <div className="row-wrap">
                    <ShieldCheck size={18} className="text-primary" />
                    <h2 className="card-title">{user.name}</h2>
                  </div>
                  <p className="text-sm text-muted">
                    Mobile: <span className="font-mono-num">{user.phone}</span> · Role:{' '}
                    <strong>Shop Owner</strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  disabled={busy}
                  className="btn btn-outline-danger btn-sm"
                >
                  <LogOut size={15} />
                  <span>{busy ? 'Signing out...' : 'Sign Out'}</span>
                </button>
              </div>

              <div className="row-wrap">
                <Link href="/admin" prefetch={false} className="btn btn-primary">
                  Open Admin Console
                </Link>
                <Link href="/" className="btn btn-outline">
                  Browse Catalogue
                </Link>
              </div>
            </div>
          ) : (
            <div className="card stack-md">
              {busyNotice && (
                <div className="alert alert-warning mb-sm" role="status">
                  <span>{busyNotice}</span>
                </div>
              )}

              <div className="row-wrap">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError('');
                  }}
                  className={`btn btn-sm ${mode === 'login' ? 'btn-primary' : 'btn-outline'}`}
                >
                  <LogIn size={15} />
                  <span>Sign In</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setError('');
                  }}
                  className={`btn btn-sm ${mode === 'register' ? 'btn-primary' : 'btn-outline'}`}
                >
                  <UserPlus size={15} />
                  <span>Create Customer Account</span>
                </button>
              </div>

              <form onSubmit={handleSubmit} className="stack-sm">
                {mode === 'register' && (
                  <div>
                    <label htmlFor="auth-name" className="label">
                      Full Name
                    </label>
                    <input
                      id="auth-name"
                      name="name"
                      type="text"
                      autoComplete="name"
                      required
                      minLength={2}
                      maxLength={80}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Muhammad Bilal"
                      className="input"
                    />
                  </div>
                )}

                <div>
                  <label htmlFor="auth-phone" className="label">
                    Mobile Number
                  </label>
                  <input
                    id="auth-phone"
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
                  <label htmlFor="auth-password" className="label">
                    Password
                  </label>
                  <input
                    id="auth-password"
                    name="password"
                    type="password"
                    autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                    required
                    minLength={mode === 'register' ? 6 : 1}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'register' ? 'Minimum 6 characters' : 'Enter password'}
                    className="input"
                  />
                </div>

                {mode === 'register' && (
                  <div>
                    <label htmlFor="auth-city" className="label">
                      City (optional)
                    </label>
                    <input
                      id="auth-city"
                      name="city"
                      type="text"
                      autoComplete="address-level2"
                      maxLength={50}
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="Peshawar"
                      className="input"
                    />
                  </div>
                )}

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
                      ? mode === 'login'
                        ? 'Signing you in...'
                        : 'Creating account...'
                      : mode === 'login'
                      ? 'Sign In'
                      : 'Create Customer Account'}
                  </span>
                </button>
              </form>
            </div>
          )}
        </section>
      )}
    </PublicShell>
  );
}
