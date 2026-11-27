import { appPath } from '@/lib/app-path';
import './globals.css';
import type { Metadata, Viewport } from 'next';

export const metadata: Metadata = {
  title: 'Medicolex – Medico-legal case platform',
  description: 'Medicolex operations platform for solicitors, medical experts and claimants',
  manifest: appPath('/manifest.webmanifest'),
  appleWebApp: { capable: true, title: 'Medicolex' },
  icons: { apple: appPath('/brand/apple-touch-icon.png') },
};

export const viewport: Viewport = { themeColor: '#0B1F3A' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB">
      <body>{children}</body>
    </html>
  );
}
