import type { Metadata, Viewport } from 'next';
import './globals.css';
import { AppProviders } from '../components/AppProviders';

export const metadata: Metadata = {
  title: 'AL-Kareem — Electronics, Bikes & Easy Installment Store Peshawar',
  description:
    'AL-Kareem Electronics, Bikes and Home Appliances Store on Warsak Road Peshawar — Cash & Transparent Monthly Installments (Kist).',
  icons: {
    icon: '/favicon.svg',
  },
  openGraph: {
    title: 'AL-Kareem — Electronics, Bikes & Installment Store',
    description:
      'Browse freezers, 70cc bikes, split ACs, smartphones, and home appliances on cash or easy monthly kist plans at AL-Kareem Peshawar.',
    type: 'website',
  },
  twitter: {
    card: 'summary',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#0B6E4F',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600&family=Noto+Nastaliq+Urdu:wght@400;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
