import type { GitHubPullRef } from './githubReviewComments';

const PENDING_GITHUB_REVIEW_COMMENT_KEY =
  'revhub.pendingGitHubReviewComment.v1';
const PENDING_GITHUB_REVIEW_COMMENT_MAX_AGE_MS = 60 * 60 * 1000;

export interface PendingGitHubReviewComment {
  ref: GitHubPullRef;
  routePath: string;
  returnTo: string;
  filePath: string;
  side: 'LEFT' | 'RIGHT';
  line: number;
  body: string;
  createdAt: number;
}

export interface PendingGitHubReviewCommentStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function savePendingGitHubReviewComment(
  storage: PendingGitHubReviewCommentStorage,
  comment: PendingGitHubReviewComment
): void {
  storage.setItem(PENDING_GITHUB_REVIEW_COMMENT_KEY, JSON.stringify(comment));
}

export function loadPendingGitHubReviewComment(
  storage: PendingGitHubReviewCommentStorage
): PendingGitHubReviewComment | null {
  const text = storage.getItem(PENDING_GITHUB_REVIEW_COMMENT_KEY);
  if (!text) {
    return null;
  }

  try {
    return parsePendingGitHubReviewComment(JSON.parse(text));
  } catch {
    return null;
  }
}

export function clearPendingGitHubReviewComment(
  storage: PendingGitHubReviewCommentStorage
): void {
  storage.removeItem(PENDING_GITHUB_REVIEW_COMMENT_KEY);
}

export function pendingGitHubReviewCommentMatches(
  comment: PendingGitHubReviewComment,
  ref: GitHubPullRef,
  routePath: string,
  now: number
): boolean {
  const age = now - comment.createdAt;
  return (
    comment.routePath === routePath &&
    comment.ref.owner === ref.owner &&
    comment.ref.repo === ref.repo &&
    comment.ref.pull === ref.pull &&
    age >= 0 &&
    age <= PENDING_GITHUB_REVIEW_COMMENT_MAX_AGE_MS
  );
}

function parsePendingGitHubReviewComment(
  value: unknown
): PendingGitHubReviewComment | null {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const record = value as Partial<PendingGitHubReviewComment>;
  const ref = record.ref as Partial<GitHubPullRef> | undefined;
  if (
    ref == null ||
    typeof ref.owner !== 'string' ||
    typeof ref.repo !== 'string' ||
    typeof ref.pull !== 'number' ||
    !Number.isSafeInteger(ref.pull) ||
    ref.pull < 1 ||
    typeof record.routePath !== 'string' ||
    typeof record.returnTo !== 'string' ||
    typeof record.filePath !== 'string' ||
    (record.side !== 'LEFT' && record.side !== 'RIGHT') ||
    typeof record.line !== 'number' ||
    !Number.isSafeInteger(record.line) ||
    record.line < 1 ||
    typeof record.body !== 'string' ||
    typeof record.createdAt !== 'number' ||
    !Number.isFinite(record.createdAt)
  ) {
    return null;
  }

  return {
    ref: {
      owner: ref.owner,
      repo: ref.repo,
      pull: ref.pull,
    },
    routePath: record.routePath,
    returnTo: record.returnTo,
    filePath: record.filePath,
    side: record.side,
    line: record.line,
    body: record.body,
    createdAt: record.createdAt,
  };
}
