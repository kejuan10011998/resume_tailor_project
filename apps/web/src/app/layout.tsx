import type { Metadata } from 'next';
import { Providers } from '@/components/Providers';
import {
  BRAND_APP_ICON,
  BRAND_DESCRIPTION,
  BRAND_LOGO_ALT,
  BRAND_LOGO_FULL_SVG,
  BRAND_SITE_TITLE,
} from '@/lib/branding';
import './globals.css';

export const metadata: Metadata = {
  title: BRAND_SITE_TITLE,
  description: BRAND_DESCRIPTION,
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_APP_URL?.trim() || 'https://www.aicraftrp.com',
  ),
  icons: {
    icon: [{ url: BRAND_APP_ICON, type: 'image/svg+xml' }],
    apple: [{ url: BRAND_APP_ICON }],
    shortcut: BRAND_APP_ICON,
  },
  openGraph: {
    title: BRAND_SITE_TITLE,
    description: BRAND_DESCRIPTION,
    images: [{ url: BRAND_LOGO_FULL_SVG, alt: BRAND_LOGO_ALT }],
  },
  twitter: {
    card: 'summary_large_image',
    title: BRAND_SITE_TITLE,
    description: BRAND_DESCRIPTION,
    images: [BRAND_LOGO_FULL_SVG],
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
