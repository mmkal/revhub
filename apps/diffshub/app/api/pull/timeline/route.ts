import { type NextRequest, NextResponse } from 'next/server';

import { ApiError, jsonError } from '@/lib/server/errors';
import {
  githubPages,
  pullApiPath,
  pullRefFromSearchParams,
} from '@/lib/server/githubApi';
import { readGitHubSession } from '@/lib/server/session';
import {
  type GitHubPullCommit,
  type GitHubPullReview,
  normalizePullTimeline,
} from '../../../../../../src/shared/github-review-comments';

export async function GET(request: NextRequest) {
  try {
    const ref = pullRefFromSearchParams(request.nextUrl.searchParams);
    const session = await readGitHubSession(request);
    const token = session?.accessToken;
    try {
      const [commits, reviews] = await Promise.all([
        githubPages<GitHubPullCommit>(`${pullApiPath(ref)}/commits`, token),
        githubPages<GitHubPullReview>(`${pullApiPath(ref)}/reviews`, token),
      ]);
      return NextResponse.json({
        entries: normalizePullTimeline(commits, reviews),
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 403 && !token) {
        return NextResponse.json({
          entries: [],
          warning:
            'GitHub API request failed. Sign in with GitHub to load the pull request commits and reviews.',
        });
      }
      throw error;
    }
  } catch (error) {
    return jsonError(error);
  }
}
