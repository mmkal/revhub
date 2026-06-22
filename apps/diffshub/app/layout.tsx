import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';

import './globals.css';
import { getRequestOrigin } from '@/lib/requestOrigin';
import { SITE_DESCRIPTION, SITE_NAME } from '@/lib/site';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  userScalable: false,
  maximumScale: 1,
  viewportFit: 'cover',
  // diffshub body uses --diffshub-sidebar-bg (#f7f7f7 / #101010) rather than
  // the plain neutral background, so it gets its own theme-color pair for the
  // browser chrome address bar.
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f7f7f7' },
    { media: '(prefers-color-scheme: dark)', color: '#101010' },
  ],
};

// When running in a worktree, prefix the title with a stable emoji + slug so
// browser tabs for different worktrees are distinguishable at a glance. The
// slug reaches this file via `next.config.mjs`, which loads `.env.worktree`
// and bridges `PIERRE_WORKTREE_SLUG` into `NEXT_PUBLIC_WORKTREE_SLUG`. No-op
// in the main clone.
const WORKTREE_EMOJI_PALETTE = [
  '🟢',
  '🔵',
  '🟡',
  '🟠',
  '🟣',
  '🔴',
  '🟤',
  '⚪',
] as const;

function worktreeTitlePrefix(): string {
  const slug = process.env.NEXT_PUBLIC_WORKTREE_SLUG;
  if (!slug) return '';
  let hash = 0;
  for (let i = 0; i < slug.length; i++) {
    hash = (hash * 31 + slug.charCodeAt(i)) >>> 0;
  }
  const emoji = WORKTREE_EMOJI_PALETTE[hash % WORKTREE_EMOJI_PALETTE.length];
  return `${emoji} [${slug}] `;
}

const WORKTREE_PREFIX = worktreeTitlePrefix();

const baseTitle = `${SITE_NAME}, from Pierre`;
const taggedTitle = `${WORKTREE_PREFIX}${baseTitle}`;
const description = SITE_DESCRIPTION;
const SITE_ICONS: Metadata['icons'] = {
  icon: [
    { url: '/diffshub-brand/icon.svg', type: 'image/svg+xml' },
    { url: '/diffshub-brand/icon.ico', sizes: '32x32' },
  ],
  apple: '/diffshub-brand/apple-icon.png',
};
const SITE_SOCIAL_IMAGE = '/revhub-brand/social-image.png?v=20260617';
const SITE_SOCIAL_IMAGE_METADATA = {
  url: SITE_SOCIAL_IMAGE,
  width: 2400,
  height: 1350,
  alt: 'RevHub - DiffsHub by Pierre + GitHub comments',
};

export async function generateMetadata(): Promise<Metadata> {
  const siteOrigin = getRequestOrigin(await headers());

  return {
    metadataBase: new URL(siteOrigin),
    title: {
      default: taggedTitle,
      template: `${WORKTREE_PREFIX}%s`,
    },
    description,
    icons: SITE_ICONS,
    applicationName: SITE_NAME,
    openGraph: {
      title: {
        default: taggedTitle,
        template: `${WORKTREE_PREFIX}%s`,
      },
      description,
      siteName: SITE_NAME,
      url: siteOrigin,
      images: [SITE_SOCIAL_IMAGE_METADATA],
    },
    twitter: {
      card: 'summary_large_image',
      title: {
        default: taggedTitle,
        template: `${WORKTREE_PREFIX}%s`,
      },
      description,
      images: [SITE_SOCIAL_IMAGE_METADATA],
    },
  };
}

export { RootLayout as default } from '@/components/RootLayout';
