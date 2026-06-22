import { type NextRequest, NextResponse } from 'next/server';

import { ApiError, jsonError } from '@/lib/server/errors';
import {
  githubGraphql,
  githubJson,
  githubPages,
  loadDiffFiles,
  pullApiPath,
  pullRefFromSearchParams,
} from '@/lib/server/githubApi';
import { readGitHubSession } from '@/lib/server/session';
import { diffContainsCommentLocation } from '../../../../../src/shared/diff';
import {
  buildCreateReviewCommentPayload,
  normalizeComment,
  normalizeReviewThreads,
  REVIEW_THREADS_QUERY,
  reviewCommentsApiPath,
  validateReviewCommentBody,
  type GitHubReviewComment,
  type GitHubReviewThread,
  type GitHubReviewThreadsQueryData,
  type ReviewComment,
} from '../../../../../src/shared/github-review-comments';
import type { PullRequestRef } from '../../../../../src/shared/github';

type GitHubPull = {
  head: {
    sha: string;
  };
};

export async function GET(request: NextRequest) {
  try {
    const ref = pullRefFromSearchParams(request.nextUrl.searchParams);
    const session = await readGitHubSession(request);
    if (session) {
      return NextResponse.json({
        comments: await loadVisibleReviewComments(ref, session.accessToken),
      });
    }

    const comments = await githubPages<GitHubReviewComment>(
      `${pullApiPath(ref)}/comments`,
      undefined
    ).catch((error) => {
      if (error instanceof ApiError && error.status === 403) {
        return null;
      }
      throw error;
    });

    if (comments == null) {
      return NextResponse.json({
        comments: [],
        warning:
          'GitHub API request failed. Sign in with GitHub to load comments with an authenticated rate limit.',
      });
    }

    return NextResponse.json({
      comments: comments
        .map(normalizeComment)
        .filter((comment): comment is ReviewComment => Boolean(comment)),
    });
  } catch (error) {
    return jsonError(error);
  }
}

async function loadVisibleReviewComments(
  ref: PullRequestRef,
  token: string
): Promise<ReviewComment[]> {
  const threads: GitHubReviewThread[] = [];
  let after: string | null = null;

  while (true) {
    const response: { data: GitHubReviewThreadsQueryData } =
      await githubGraphql<GitHubReviewThreadsQueryData>(
      REVIEW_THREADS_QUERY,
      {
        owner: ref.owner,
        repo: ref.repo,
        pull: ref.pull,
        after,
      },
      token
    );
    const reviewThreads = response.data.repository?.pullRequest?.reviewThreads;
    if (reviewThreads == null) {
      throw new ApiError(404, 'GitHub pull request was not found.');
    }

    threads.push(...reviewThreads.nodes);
    if (!reviewThreads.pageInfo.hasNextPage) {
      return normalizeReviewThreads(threads);
    }
    after = reviewThreads.pageInfo.endCursor;
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await readGitHubSession(request);
    if (!session) {
      throw new ApiError(401, 'Sign in with GitHub before managing comments.');
    }

    const commentInput = validateReviewCommentBody(await request.json());
    const ref = {
      owner: commentInput.owner,
      repo: commentInput.repo,
      pull: commentInput.pull,
      githubUrl: `https://github.com/${commentInput.owner}/${commentInput.repo}/pull/${commentInput.pull}`,
      appPath: `/${commentInput.owner}/${commentInput.repo}/pull/${commentInput.pull}`,
    };
    const files = await loadDiffFiles(ref, session.accessToken);
    if (!diffContainsCommentLocation(files, commentInput)) {
      throw new ApiError(
        422,
        'Selected line is not present in the current pull request diff.'
      );
    }

    const pull = await githubJson<GitHubPull>(pullApiPath(ref), {
      token: session.accessToken,
    });
    const response = await githubJson<GitHubReviewComment>(
      reviewCommentsApiPath(commentInput),
      {
        method: 'POST',
        token: session.accessToken,
        body: JSON.stringify(
          buildCreateReviewCommentPayload({
            body: commentInput.body,
            commitId: pull.data.head.sha,
            path: commentInput.path,
            side: commentInput.side,
            line: commentInput.line,
          })
        ),
      }
    );

    const comment = normalizeComment(response.data);
    if (!comment) {
      throw new ApiError(
        502,
        'GitHub created a review comment without an inline line location.'
      );
    }

    return NextResponse.json({ comment }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
