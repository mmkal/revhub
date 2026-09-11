import { type NextRequest } from 'next/server';

import { ApiError, jsonError } from '@/lib/server/errors';
import { readGitHubSession } from '@/lib/server/session';

const OWNER_REPO_PATTERN = /^[A-Za-z0-9_.-]+$/;

// Returns the raw contents of one file at a ref, for the hunk-expansion
// feature ("expand unchanged lines" arrows on a diff). Goes through the
// server so the session token can be attached for private repos and so the
// browser isn't subject to GitHub CORS rules.
export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const owner = searchParams.get('owner') || '';
    const repo = searchParams.get('repo') || '';
    const ref = searchParams.get('ref') || '';
    const path = searchParams.get('path') || '';
    if (!OWNER_REPO_PATTERN.test(owner) || !OWNER_REPO_PATTERN.test(repo)) {
      throw new ApiError(400, 'Invalid owner or repo.');
    }
    if (ref === '' || path === '' || path.startsWith('/')) {
      throw new ApiError(400, 'Invalid ref or path.');
    }

    const session = await readGitHubSession(request);
    const token = session?.accessToken;
    const encodedPath = path.split('/').map(encodeURIComponent).join('/');
    const url = `https://api.github.com/repos/${owner}/${repo}/contents/${encodedPath}?ref=${encodeURIComponent(ref)}`;
    const response = await fetch(url, {
      headers: {
        // The raw media type streams file contents directly (works up to
        // 100MB, vs 1MB for the default base64 JSON envelope).
        Accept: 'application/vnd.github.raw+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'revhub-cloudflare',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
    if (!response.ok) {
      throw new ApiError(
        response.status,
        `GitHub file request failed (${response.status}).`
      );
    }

    return new Response(response.body, {
      status: 200,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}
