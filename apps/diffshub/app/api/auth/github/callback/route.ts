import { type NextRequest, NextResponse } from 'next/server';

import { ApiError, jsonError } from '@/lib/server/errors';
import {
  exchangeOAuthCode,
  getAppBaseUrl,
  loadGitHubUser,
} from '@/lib/server/githubApi';
import {
  clearGitHubOAuthState,
  readGitHubOAuthState,
  setGitHubSession,
} from '@/lib/server/session';

export async function GET(request: NextRequest) {
  try {
    const code = request.nextUrl.searchParams.get('code') || '';
    const state = request.nextUrl.searchParams.get('state') || '';
    const oauth = await readGitHubOAuthState(request);
    if (!code || !state || oauth == null || oauth.state !== state) {
      throw new ApiError(400, 'GitHub OAuth state did not match.');
    }

    const appBaseUrl = getAppBaseUrl(request);
    const accessToken = await exchangeOAuthCode({
      code,
      redirectUri: `${appBaseUrl}/api/auth/github/callback`,
    });
    const user = await loadGitHubUser(accessToken);
    const response = NextResponse.redirect(
      new URL(oauth.returnTo, request.nextUrl.origin)
    );

    await setGitHubSession({
      request,
      response,
      session: { accessToken, user },
    });
    clearGitHubOAuthState(response);
    return response;
  } catch (error) {
    return jsonError(error);
  }
}
