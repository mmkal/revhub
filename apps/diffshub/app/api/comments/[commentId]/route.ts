import { type NextRequest } from 'next/server';

import { ApiError, jsonError } from '@/lib/server/errors';
import { githubJson } from '@/lib/server/githubApi';
import { readGitHubSession } from '@/lib/server/session';
import {
  reviewCommentApiPath,
  validateReviewCommentDeleteRequest,
} from '../../../../../../src/shared/github-review-comments';

interface CommentRouteContext {
  params: Promise<{
    commentId: string;
  }>;
}

export async function DELETE(
  request: NextRequest,
  context: CommentRouteContext
) {
  try {
    const session = await readGitHubSession(request);
    if (!session) {
      throw new ApiError(401, 'Sign in with GitHub before managing comments.');
    }

    const { commentId } = await context.params;
    const deleteInput = validateReviewCommentDeleteRequest({
      owner: request.nextUrl.searchParams.get('owner'),
      repo: request.nextUrl.searchParams.get('repo'),
      commentId,
    });
    await githubJson<unknown>(reviewCommentApiPath(deleteInput), {
      method: 'DELETE',
      token: session.accessToken,
    });

    return new Response(null, { status: 204 });
  } catch (error) {
    return jsonError(error);
  }
}
