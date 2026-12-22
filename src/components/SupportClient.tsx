'use client';

import React from 'react';
import { PublicShell } from './PublicShell';
import { SupportPages } from './SupportPages';
import type { ShopSettings, UserRole } from '../types/store';

interface SupportClientProps {
  settings: ShopSettings;
  userRole?: UserRole | null;
}

export function SupportClient({ settings, userRole }: SupportClientProps) {
  return (
    <PublicShell settings={settings} activeRoute="support" userRole={userRole}>
      <SupportPages settings={settings} onMessageSubmitted={async () => {}} />
    </PublicShell>
  );
}
