'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Calculator, ChevronRight, Menu, Phone, X } from 'lucide-react';
import { useLang } from './AppProviders';
import { ChatWidget } from './ChatWidget';
import { COPY } from '../lib/i18n';
import { buildWhatsAppLink } from '../lib/installment';
import { getActiveNavKey, getHeaderApplyHref, type ActivePublicRoute } from '../lib/publicNav';
import type { ShopSettings, UserRole } from '../types/store';

export type { ActivePublicRoute };

interface PublicShellProps {
  settings: ShopSettings;
  activeRoute?: ActivePublicRoute;
  userRole?: UserRole | null;
  hasStickyDetailBar?: boolean;
  hasBottomBar?: boolean;
  primaryProductSlug?: string;
  children: React.ReactNode;
}

export function PublicShell({
  settings,
  activeRoute: initialActiveRoute,
  userRole = null,
  hasStickyDetailBar = false,
  hasBottomBar = false,
  children,
}: PublicShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { lang } = useLang();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [copyrightYear, setCopyrightYear] = useState<number>(2026);
  const t = COPY[lang];

  useEffect(() => {
    setCopyrightYear(new Date().getFullYear());
  }, []);

  const activeRoute: ActivePublicRoute = pathname
    ? getActiveNavKey(pathname)
    : initialActiveRoute || 'shop';

  const navItems: Array<{ key: ActivePublicRoute; href: string; label: string }> = [
    { key: 'shop', href: '/', label: t.nav.shop },
    { key: 'calculator', href: '/calculator', label: t.nav.calculator },
    { key: 'my_kist', href: '/account', label: t.nav.myKist },
    { key: 'admin', href: '/admin', label: t.nav.admin },
    { key: 'support', href: '/support', label: t.nav.contact },
  ];

  const footerQuickLinks: Array<{
    key: ActivePublicRoute | null;
    href: string;
    label: string;
    showCalcIcon?: boolean;
  }> = [
    { key: 'shop', href: '/', label: 'Browse Catalogue' },
    { key: 'calculator', href: '/calculator', label: 'Live Kist Calculator', showCalcIcon: true },
    { key: 'my_kist', href: '/account', label: 'Customer Portal & Receipts' },
    { key: 'support', href: '/support', label: 'Contact & FAQ' },
    { key: null, href: '/privacy', label: 'Privacy & AI Policy' },
    { key: null, href: '/terms', label: 'Installment Terms' },
  ];

  const applyHref = getHeaderApplyHref(userRole, pathname || undefined);

  return (
    <div
      className={`app-shell ${hasStickyDetailBar ? 'has-sticky-detail-bar' : ''} ${
        hasBottomBar ? 'has-bottom-bar' : ''
      }`.trim()}
    >
      <header className="no-print site-header">
        <div className="container navbar-inner">
          <Link href="/" className="brand-btn" onClick={() => setMobileMenuOpen(false)}>
            {settings.shopName}
          </Link>

          <nav className="navbar-desktop-nav" aria-label="Primary">
            {navItems.map((item) => {
              const isActive = activeRoute === item.key;
              return (
                <Link
                  key={item.key}
                  href={item.href}
                  prefetch={item.key === 'admin' ? false : undefined}
                  aria-current={isActive ? 'page' : undefined}
                  className={`nav-link${isActive ? ' nav-link--active' : ''}`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="navbar-actions">
            <Link href={applyHref} className="btn btn-primary navbar-apply-btn">
              {t.nav.applyNow}
            </Link>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle mobile menu"
              aria-expanded={mobileMenuOpen}
              className="icon-btn navbar-hamburger"
            >
              {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
          </div>
        </div>
      </header>

      {mobileMenuOpen && (
        <>
          <div
            className="no-print drawer-backdrop"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside
            className="no-print navbar-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation Menu"
          >
            <div className="drawer-header">
              <span className="brand-btn">{settings.shopName}</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="icon-btn"
              >
                <X size={20} />
              </button>
            </div>
            <div className="drawer-links">
              {navItems.map((item) => {
                const isActive = activeRoute === item.key;
                return (
                  <Link
                    key={item.key}
                    href={item.href}
                    prefetch={item.key === 'admin' ? false : undefined}
                    onClick={() => setMobileMenuOpen(false)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`drawer-link-btn${isActive ? ' drawer-link-btn--active' : ''}`}
                  >
                    <span>{item.label}</span>
                    <ChevronRight size={18} />
                  </Link>
                );
              })}
            </div>
          </aside>
        </>
      )}

      <main className="app-main">{children}</main>

      <footer className="no-print site-footer">
        <div className="container footer-grid">
          <div className="stack-xs">
            <p className="footer-brand">{settings.shopName}</p>
            <p className="text-footer-muted">{settings.tagline}</p>
          </div>

          <div>
            <p className="footer-heading">Quick Links</p>
            <div className="footer-links">
              {footerQuickLinks.map((item) => {
                const isActive = item.key !== null && activeRoute === item.key;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={isActive ? 'page' : undefined}
                    className={`footer-link-btn${isActive ? ' footer-link-btn--active' : ''}`}
                  >
                    {item.showCalcIcon && <Calculator size={14} />}
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>

          <div className="stack-xs">
            <p className="footer-heading">Showroom Address</p>
            <p className="text-footer-muted">
              {settings.address}, {settings.city}
            </p>
            <a
              href={
                settings.mapLink ||
                `https://maps.google.com/?q=${encodeURIComponent(
                  `${settings.address}, ${settings.city}`
                )}`
              }
              target="_blank"
              rel="noopener noreferrer"
              className="footer-link-btn"
            >
              Open in Google Maps
            </a>
          </div>

          <div className="stack-xs">
            <p className="footer-heading">Showroom Support</p>
            {settings.phones[0] && (
              <p className="font-mono-num row-wrap text-footer-phone">
                <Phone size={14} className="icon-accent" />
                <span>{settings.phones[0]}</span>
              </p>
            )}
            <p className="text-footer-subtle">{settings.timings}</p>
            {settings.whatsapp && (
              <div className="mt-xs">
                <a
                  href={buildWhatsAppLink(
                    settings.whatsapp,
                    `Assalam-o-Alaikum ${settings.shopName}!`
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-primary btn-sm"
                >
                  WhatsApp Shop Desk
                </a>
              </div>
            )}
          </div>
        </div>
        <div className="footer-bottom">
          &copy; {copyrightYear} {settings.shopName} Electronics &amp; Appliances. All rights
          reserved.
        </div>
      </footer>

      {activeRoute !== 'admin' && (
        <ChatWidget
          settings={settings}
          onSelectProduct={(prod) => router.push(`/product/${prod.slug}`)}
          onOpenFaq={() => router.push('/support')}
        />
      )}
    </div>
  );
}
