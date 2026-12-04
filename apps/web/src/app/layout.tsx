import './globals.css';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || 'https://actfoundations.org'),
  title: {
    default: 'Act Foundations | Verified Islamic Humanitarian Relief in India',
    template: '%s | Act Foundations',
  },
  description:
    'Fulfill Qurbani, Aqiqah, Zakat, Ramadan rations, and Sadaqah Jariyah water wells directly on the ground in India with photo & video proof.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
