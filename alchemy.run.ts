import 'dotenv/config';

import { adopt } from 'alchemy/AdoptPolicy';
import * as Alchemy from 'alchemy';
import * as Build from 'alchemy/Build';
import * as Cloudflare from 'alchemy/Cloudflare';
import * as State from 'alchemy/State';
import * as Effect from 'effect/Effect';
import * as Redacted from 'effect/Redacted';

const compatibilityDate = '2026-06-17';
const appBaseUrl = process.env.APP_BASE_URL || '';
// Required, not optional: without it alchemy plans to *delete* the adopted
// Zone resource (revhub.sh DNS) rather than skip it. The prod values live in
// .env.revhub-prod.ignoreme, which `dotenv/config` does not load by default:
//   DOTENV_CONFIG_PATH=.env.revhub-prod.ignoreme pnpm run deploy
const zoneName = process.env.CLOUDFLARE_ZONE_NAME;
if (!zoneName) {
  throw new Error(
    'CLOUDFLARE_ZONE_NAME is not set. Refusing to deploy: an empty zone name would plan a Zone delete. Run with DOTENV_CONFIG_PATH=.env.revhub-prod.ignoreme.'
  );
}
const workerDomain = process.env.CLOUDFLARE_WORKER_DOMAIN || '';
const githubScope = process.env.GITHUB_OAUTH_SCOPE || 'read:user public_repo';
const githubClientId = process.env.GITHUB_CLIENT_ID || '';
const githubClientSecret = process.env.GITHUB_CLIENT_SECRET || '';
const sessionSecret = process.env.SESSION_SECRET || '';

if (!appBaseUrl) {
  throw new Error('APP_BASE_URL is required before deploying RevHub.');
}

if (!sessionSecret) {
  throw new Error('SESSION_SECRET is required before deploying RevHub.');
}

const workerEnv = {
  APP_BASE_URL: appBaseUrl,
  SESSION_SECRET: Redacted.make(sessionSecret),
  GITHUB_OAUTH_SCOPE: githubScope,
  ...(githubClientId ? { GITHUB_CLIENT_ID: githubClientId } : {}),
  ...(githubClientSecret
    ? { GITHUB_CLIENT_SECRET: Redacted.make(githubClientSecret) }
    : {}),
};

export default Alchemy.Stack(
  'RevHub',
  {
    providers: Cloudflare.providers(),
    state: State.localState(),
  },
  Effect.gen(function* () {
    const zone = yield* Cloudflare.Zone('Zone', { name: zoneName }).pipe(
      adopt(true)
    );

    const build = yield* Build.Command('OpenNextBuild', {
      command:
        'pnpm build:cloudflare && pnpm --dir apps/diffshub exec wrangler deploy --dry-run --outdir .open-next/cloudflare-bundle',
      outdir: 'apps/diffshub/.open-next',
      memo: {
        include: [
          'alchemy.run.ts',
          'apps/diffshub/**',
          'package.json',
          'packages/**',
          'pnpm-lock.yaml',
          'pnpm-workspace.yaml',
          'src/shared/**',
          'tsconfig*.json',
        ],
        exclude: [
          'apps/diffshub/.next/**',
          'apps/diffshub/.open-next/**',
          'node_modules/**',
          'packages/**/dist/**',
        ],
      },
    });

    const worker = yield* Cloudflare.Worker('Web', {
      name: 'revhub',
      main: './apps/diffshub/.open-next/cloudflare-bundle/worker.js',
      bundle: false,
      assets: {
        directory: './apps/diffshub/.open-next/assets',
        hash: build.hash,
      },
      compatibility: {
        date: compatibilityDate,
        flags: ['nodejs_compat', 'global_fetch_strictly_public'],
      },
      env: workerEnv,
      ...(workerDomain ? { domain: workerDomain } : {}),
      url: true,
    });

    return {
      url: worker.url,
      workerName: worker.workerName,
      zoneId: zone.zoneId,
    };
  })
);
