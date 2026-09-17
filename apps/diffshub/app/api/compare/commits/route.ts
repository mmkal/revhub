import { type NextRequest, NextResponse } from 'next/server';

import { ApiError, jsonError } from '@/lib/server/errors';
import { githubJson } from '@/lib/server/githubApi';
import { readGitHubSession } from '@/lib/server/session';
import {
  type GitHubPullCommit,
  normalizeCompareCommits,
} from '../../../../../../src/shared/github-review-comments';

const OWNER_REPO_PATTERN = /^[A-Za-z0-9_.-]+$/;

// The commits of a compare view (base...head), newest first, for the
// "Commits" tab. Mirrors /api/pull/timeline's auth behavior: the session
// token is attached when present, and unauthenticated failures soften to a
// warning instead of an error.
export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const owner = searchParams.get('owner') || '';
    const repo = searchParams.get('repo') || '';
    const basehead = searchParams.get('basehead') || '';
    if (!OWNER_REPO_PATTERN.test(owner) || !OWNER_REPO_PATTERN.test(repo)) {
      throw new ApiError(400, 'Invalid owner or repo.');
    }
    if (basehead === '' || /[?#\s]/.test(basehead)) {
      throw new ApiError(400, 'Invalid basehead.');
    }

    const session = await readGitHubSession(request);
    const token = session?.accessToken;
    try {
      // The compare API caps the commits array at 250; fine for a viewer.
      // basehead goes in raw: branch names legitimately contain slashes and
      // dots, and the character guard above keeps it a single path segment
      // group.
      const { data } = await githubJson<{ commits: GitHubPullCommit[] }>(
        `/repos/${owner}/${repo}/compare/${basehead}?per_page=250`,
        { token }
      );
      return NextResponse.json({
        commits: normalizeCompareCommits(data.commits),
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 403 && !token) {
        return NextResponse.json({
          commits: [],
          warning:
            'GitHub API request failed. Sign in with GitHub to load the commit list.',
        });
      }
      throw error;
    }
  } catch (error) {
    return jsonError(error);
  }
}
