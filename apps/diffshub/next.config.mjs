import { loadWorktreeEnv } from '../../scripts/load-worktree-env.mjs';

// `next dev` runs under Node, which (like Bun) only auto-loads the standard
// `.env*` names. Our worktree helper writes `PIERRE_WORKTREE_SLUG` /
// `PIERRE_PORT_OFFSET` into `.env.worktree` at the worktree root, so pull
// those in manually before Next inspects `process.env`. moon tasks load the
// same file via their envFile option; the loader preserves existing values.
loadWorktreeEnv();

// The browser title prefix (see `app/layout.tsx`) reads
// `NEXT_PUBLIC_WORKTREE_SLUG` so the value survives into the client bundle.
// Bridge it from the non-prefixed worktree slug so `.env.worktree` stays the
// single source of truth.
if (
  process.env.PIERRE_WORKTREE_SLUG &&
  !process.env.NEXT_PUBLIC_WORKTREE_SLUG
) {
  process.env.NEXT_PUBLIC_WORKTREE_SLUG = process.env.PIERRE_WORKTREE_SLUG;
}

const useLocalApiProxy =
  process.env.NODE_ENV !== 'production' &&
  process.env.REVHUB_LOCAL_API_PROXY !== 'false';

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Strict mode is disabled here to avoid GitHub request thrash in dev: the
  // viewer fires upstream patch fetches on mount, and double-invoked effects
  // would double those requests.
  reactStrictMode: false,
  reactCompiler: true,
  devIndicators: false,
  // The README (and the API server's OAuth appBaseUrl) use 127.0.0.1, but
  // Next 16 serves dev resources from localhost and blocks other origins by
  // default — leaving the page server-rendered but never hydrated. Allow the
  // loopback IP so both hostnames work in dev.
  allowedDevOrigins: ['127.0.0.1'],
  experimental: {
    cssChunking: 'strict',
  },
  // Resolve and transpile workspace packages so subpath exports (e.g. @pierre/trees/react)
  // resolve correctly when Next follows client-component imports from the server.
  transpilePackages: ['@pierre/trees', '@pierre/diffs', '@pierre/truncate'],
  turbopack: {
    resolveAlias: {
      '@pierre/truncate/style.css': '../../packages/truncate/src/style.css',
    },
  },
  ...(useLocalApiProxy
    ? {
        async rewrites() {
          return [
            {
              source: '/api/config',
              destination: 'http://127.0.0.1:8787/api/config',
            },
            {
              source: '/api/me',
              destination: 'http://127.0.0.1:8787/api/me',
            },
            {
              source: '/api/logout',
              destination: 'http://127.0.0.1:8787/api/logout',
            },
            {
              source: '/api/pull',
              destination: 'http://127.0.0.1:8787/api/pull',
            },
            {
              source: '/api/pull/:path*',
              destination: 'http://127.0.0.1:8787/api/pull/:path*',
            },
            {
              source: '/api/comments',
              destination: 'http://127.0.0.1:8787/api/comments',
            },
            {
              source: '/api/comments/:path*',
              destination: 'http://127.0.0.1:8787/api/comments/:path*',
            },
            {
              source: '/api/auth/:path*',
              destination: 'http://127.0.0.1:8787/api/auth/:path*',
            },
          ];
        },
      }
    : {}),
};

export default nextConfig;
