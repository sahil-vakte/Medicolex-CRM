import { appPath } from '@/lib/app-path';
import './globals.css';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Medicolex – Medico-legal case platform',
  description: 'Medicolex operations platform for solicitors, medical experts and claimants',
  manifest: appPath('/manifest.webmanifest'),
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB">
      <body>{children}</body>
    </html>
  );
}
