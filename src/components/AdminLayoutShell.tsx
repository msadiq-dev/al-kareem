'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  FileText,
  CreditCard,
  Users,
  AlertTriangle,
  Package,
  FolderTree,
  UserCheck,
  ShoppingBag,
  MessageSquare,
  BarChart3,
  Settings,
  Brain,
  Menu,
  X,
  LogOut,
  ShieldCheck,
  ExternalLink,
} from 'lucide-react';
import type { ShopSettings, UserProfile } from '../types/store';

interface AdminLayoutShellProps {
  owner: UserProfile;
  settings: ShopSettings;
  counts: {
    applications: number;
    payments: number;
    overdue: number;
    messages: number;
  };
  children: React.ReactNode;
}

export function AdminLayoutShell({
  owner,
  settings,
  counts,
  children,
}: AdminLayoutShellProps) {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  async function handleLogout() {
    setSigningOut(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin', cache: 'no-store' });
    } finally {
      window.location.assign('/account');
    }
  }

  const navItems = [
    { href: '/admin', label: 'Overview', icon: LayoutDashboard },
    { href: '/admin/applications', label: 'Applications', icon: FileText, count: counts.applications, badgeColor: 'gold' },
    { href: '/admin/payments', label: 'Payments', icon: CreditCard, count: counts.payments, badgeColor: 'red' },
    { href: '/admin/accounts', label: 'Accounts', icon: Users },
    { href: '/admin/overdue', label: 'Overdue', icon: AlertTriangle, count: counts.overdue, badgeColor: 'red' },
    { href: '/admin/products', label: 'Products', icon: Package },
    { href: '/admin/categories', label: 'Categories', icon: FolderTree },
    { href: '/admin/customers', label: 'Customers', icon: UserCheck },
    { href: '/admin/orders', label: 'Orders', icon: ShoppingBag },
    { href: '/admin/messages', label: 'Messages', icon: MessageSquare, count: counts.messages, badgeColor: 'gold' },
    { href: '/admin/reports', label: 'Reports', icon: BarChart3 },
    { href: '/admin/settings', label: 'Settings', icon: Settings },
    { href: '/admin/ai', label: 'AI Management', icon: Brain },
  ];

  return (
    <div className="admin-layout">
      {/* Top Bar */}
      <header className="admin-topbar">
        <div className="admin-topbar-left">
          <button
            type="button"
            className="admin-hamburger-btn md-hidden"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            aria-label="Toggle navigation menu"
          >
            {mobileMenuOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
          <div className="admin-brand">
            <span className="shop-name-title">{settings.shopName || 'AL-Kareem'}</span>
            <span className="admin-badge">Admin Console</span>
          </div>
        </div>

        <div className="admin-topbar-right">
          <div className="admin-owner-info hidden-sm">
            <ShieldCheck size={16} className="text-primary" />
            <span className="text-sm font-medium">{owner.name}</span>
          </div>
          <Link href="/" className="btn btn-outline btn-sm hidden-sm" target="_blank" rel="noopener noreferrer">
            <span>Storefront</span>
            <ExternalLink size={13} />
          </Link>
          <button
            type="button"
            onClick={() => void handleLogout()}
            disabled={signingOut}
            className="btn btn-outline-danger btn-sm"
          >
            <LogOut size={14} />
            <span className="hidden-sm">{signingOut ? 'Signing out...' : 'Sign Out'}</span>
          </button>
        </div>
      </header>

      <div className="admin-body">
        {/* Sidebar Desktop */}
        <aside className="admin-sidebar hidden-mobile">
          <div className="admin-nav-stack">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = pathname === item.href || (item.href !== '/admin' && pathname.startsWith(item.href));
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch={false}
                  aria-current={isActive ? 'page' : undefined}
                  className={`admin-nav-link ${isActive ? 'active' : ''}`}
                >
                  <Icon size={18} />
                  <span className="admin-nav-label">{item.label}</span>
                  {Boolean(item.count && item.count > 0) && (
                    <span className={`admin-count-badge ${item.badgeColor || 'red'}`}>
                      {item.count}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        </aside>

        {/* Mobile Off-Canvas Drawer */}
        {mobileMenuOpen && (
          <div className="admin-drawer-backdrop" onClick={() => setMobileMenuOpen(false)}>
            <div className="admin-drawer" onClick={(e) => e.stopPropagation()}>
              <div className="admin-drawer-header">
                <span className="font-semibold">{settings.shopName || 'AL-Kareem'} Admin</span>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => setMobileMenuOpen(false)}
                >
                  <X size={18} />
                </button>
              </div>
              <div className="admin-nav-stack">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = pathname === item.href || (item.href !== '/admin' && pathname.startsWith(item.href));
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      prefetch={false}
                      onClick={() => setMobileMenuOpen(false)}
                      aria-current={isActive ? 'page' : undefined}
                      className={`admin-nav-link ${isActive ? 'active' : ''}`}
                    >
                      <Icon size={18} />
                      <span className="admin-nav-label">{item.label}</span>
                      {Boolean(item.count && item.count > 0) && (
                        <span className={`admin-count-badge ${item.badgeColor || 'red'}`}>
                          {item.count}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Main Content Area */}
        <main className="admin-content-area">{children}</main>
      </div>
    </div>
  );
}
