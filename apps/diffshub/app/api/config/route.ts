import { type NextRequest, NextResponse } from 'next/server';

import {
  getAppBaseUrl,
  githubScope,
  isGitHubOAuthConfigured,
} from '@/lib/server/githubApi';

export async function GET(request: NextRequest) {
  const appBaseUrl = getAppBaseUrl(request);
  const githubOAuthConfigured = isGitHubOAuthConfigured();

  return NextResponse.json({
    githubOAuthConfigured,
    githubCliAuthConfigured: false,
    githubSignInConfigured: githubOAuthConfigured,
    githubDeviceFlowConfigured: false,
    appBaseUrl,
    requiredCallbackUrl: `${appBaseUrl}/api/auth/github/callback`,
    scope: githubScope,
  });
}
