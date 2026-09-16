import type { Metadata, Viewport } from 'next';

import { RegisterServiceWorker } from '@/components/pwa/register-sw';
import { ThemeProvider } from '@/components/theme-provider';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'TradeVector',
    template: '%s · TradeVector',
  },
  description:
    'Cost-honest paper trading for NSE and BSE equity — measure prediction accuracy net of real Indian brokerage charges.',
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'TradeVector', statusBarStyle: 'black-translucent' },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#101114' },
  ],
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-dvh antialiased">
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          {children}
        </ThemeProvider>
        <RegisterServiceWorker />
      </body>
    </html>
  );
}
