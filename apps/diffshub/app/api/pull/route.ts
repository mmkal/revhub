import { type NextRequest, NextResponse } from 'next/server';

import { ApiError, jsonError } from '@/lib/server/errors';
import {
  githubJson,
  pullApiPath,
  pullRefFromSearchParams,
} from '@/lib/server/githubApi';
import { readGitHubSession } from '@/lib/server/session';
import {
  type GitHubPullSummary,
  normalizePullRequestInfo,
} from '../../../../../src/shared/github-review-comments';

export async function GET(request: NextRequest) {
  try {
    const ref = pullRefFromSearchParams(request.nextUrl.searchParams);
    const session = await readGitHubSession(request);
    const token = session?.accessToken;
    const pull = await githubJson<GitHubPullSummary>(pullApiPath(ref), {
      token,
    }).catch((error) => {
      if (error instanceof ApiError && error.status === 403 && !token) {
        return null;
      }
      throw error;
    });

    if (pull == null) {
      return NextResponse.json({
        pull: null,
        warning:
          'GitHub API request failed. Sign in with GitHub to load the pull request description.',
      });
    }

    return NextResponse.json({ pull: normalizePullRequestInfo(pull.data) });
  } catch (error) {
    return jsonError(error);
  }
}
