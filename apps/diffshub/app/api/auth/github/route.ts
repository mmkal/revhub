import { type NextRequest, NextResponse } from 'next/server';

import { ApiError, jsonError } from '@/lib/server/errors';
import {
  getAppBaseUrl,
  githubScope,
  isGitHubOAuthConfigured,
} from '@/lib/server/githubApi';
import {
  normalizeReturnTo,
  randomState,
  setGitHubOAuthState,
} from '@/lib/server/session';

export async function GET(request: NextRequest) {
  try {
    if (!isGitHubOAuthConfigured()) {
      throw new ApiError(
        501,
        'GitHub sign-in is not configured. Fill GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET.'
      );
    }

    const appBaseUrl = getAppBaseUrl(request);
    const redirectUri = `${appBaseUrl}/api/auth/github/callback`;
    const returnTo = normalizeReturnTo(
      request.nextUrl.searchParams.get('returnTo') || '/'
    );
    const state = randomState();
    const params = new URLSearchParams({
      client_id: process.env.GITHUB_CLIENT_ID || '',
      redirect_uri: redirectUri,
      scope: githubScope,
      state,
    });
    const response = NextResponse.redirect(
      `https://github.com/login/oauth/authorize?${params.toString()}`
    );

    await setGitHubOAuthState({
      request,
      response,
      oauth: { state, returnTo },
    });
    return response;
  } catch (error) {
    return jsonError(error);
  }
}
