import { NextResponse } from 'next/server';

import {
  clearGitHubOAuthState,
  clearGitHubSession,
} from '@/lib/server/session';

export async function POST() {
  const response = NextResponse.json({ ok: true });
  clearGitHubSession(response);
  clearGitHubOAuthState(response);
  return response;
}
