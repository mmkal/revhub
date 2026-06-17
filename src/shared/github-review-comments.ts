export type GitHubUser = {
  login: string;
  avatar_url: string;
  html_url: string;
  name?: string | null;
};

export type SessionUser = {
  login: string;
  avatarUrl: string;
  htmlUrl: string;
  name: string | null;
};

export type GitHubReviewComment = {
  id: number;
  body: string;
  path: string;
  line: number | null;
  original_line: number | null;
  side: "LEFT" | "RIGHT" | null;
  html_url: string;
  created_at: string;
  updated_at: string;
  user: GitHubUser | null;
};

export type ReviewComment = {
  id: number;
  body: string;
  path: string;
  line: number;
  side: "LEFT" | "RIGHT";
  htmlUrl: string;
  createdAt: string;
  updatedAt: string;
  user: SessionUser;
};

export type ReviewCommentInput = {
  body: string;
  commitId: string;
  path: string;
  side: "LEFT" | "RIGHT";
  line: number;
};

export type ValidReviewCommentBody = {
  owner: string;
  repo: string;
  pull: number;
  path: string;
  side: "LEFT" | "RIGHT";
  line: number;
  body: string;
};

export type ValidReviewCommentDeleteRequest = {
  owner: string;
  repo: string;
  commentId: number;
};

export class ReviewCommentInputError extends Error {
  status = 400;
}

export function validateReviewCommentBody(body: any): ValidReviewCommentBody {
  const owner = String(body?.owner || "");
  const repo = String(body?.repo || "");
  const pull = Number(body?.pull);
  const path = String(body?.path || "");
  const commentBody = String(body?.body || "").trim();
  const side = body?.side;
  const line = Number(body?.line);

  if (!owner || !repo || !Number.isInteger(pull) || pull < 1 || !path) {
    throw new ReviewCommentInputError("Provide owner, repo, pull, and path.");
  }
  if (side !== "LEFT" && side !== "RIGHT") {
    throw new ReviewCommentInputError("Comment side must be LEFT or RIGHT.");
  }
  if (!Number.isInteger(line) || line < 1) {
    throw new ReviewCommentInputError("Comment line must be a positive integer.");
  }
  if (!commentBody) {
    throw new ReviewCommentInputError("Comment body cannot be empty.");
  }

  return {
    owner,
    repo,
    pull,
    path,
    side,
    line,
    body: commentBody,
  };
}

export function reviewCommentsApiPath(input: { owner: string; repo: string; pull: number }) {
  return `/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}/pulls/${input.pull}/comments`;
}

export function reviewCommentApiPath(input: { owner: string; repo: string; commentId: number }) {
  return `/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}/pulls/comments/${input.commentId}`;
}

export function validateReviewCommentDeleteRequest(input: any): ValidReviewCommentDeleteRequest {
  const owner = String(input?.owner || "");
  const repo = String(input?.repo || "");
  const commentId = Number(input?.commentId);

  if (!owner || !repo || !Number.isInteger(commentId) || commentId < 1) {
    throw new ReviewCommentInputError("Provide owner, repo, and commentId.");
  }

  return { owner, repo, commentId };
}

export function buildCreateReviewCommentPayload(input: ReviewCommentInput) {
  return {
    body: input.body.trim(),
    commit_id: input.commitId,
    path: input.path,
    side: input.side,
    line: input.line,
  };
}

export function normalizeUser(user: GitHubUser | null | undefined): SessionUser {
  if (!user) {
    return {
      login: "ghost",
      avatarUrl: "https://github.com/ghost.png",
      htmlUrl: "https://github.com/ghost",
      name: null,
    };
  }

  return {
    login: user.login,
    avatarUrl: user.avatar_url,
    htmlUrl: user.html_url,
    name: typeof user.name === "string" ? user.name : null,
  };
}

export function normalizeComment(comment: GitHubReviewComment): ReviewComment | null {
  const line = comment.line || comment.original_line;
  const side = comment.side || "RIGHT";
  if (!line) {
    return null;
  }

  return {
    id: comment.id,
    body: comment.body,
    path: comment.path,
    line,
    side,
    htmlUrl: comment.html_url,
    createdAt: comment.created_at,
    updatedAt: comment.updated_at,
    user: normalizeUser(comment.user),
  };
}
