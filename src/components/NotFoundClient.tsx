'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { NotFoundView } from './NotFoundView';
import { PublicShell } from './PublicShell';
import type { ShopSettings } from '../types/store';

export function NotFoundClient({ settings }: { settings: ShopSettings }) {
  const router = useRouter();
  return (
    <PublicShell settings={settings} activeRoute="shop">
      <NotFoundView
        onGoShop={() => router.push('/')}
        onGoCalculator={() => router.push('/calculator')}
        onGoSupport={() => router.push('/support')}
      />
    </PublicShell>
  );
}
