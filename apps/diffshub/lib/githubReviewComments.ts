import type {
  CommitTimelineEntry,
  PullTimelineEntry,
} from '../../../src/shared/github-review-comments';
import type { AnnotationSide } from '@pierre/diffs';

import type { CommentLineType } from './types';

export interface GitHubPullRef {
  owner: string;
  repo: string;
  pull: number;
}

export interface SessionUser {
  login: string;
  avatarUrl: string;
  htmlUrl: string;
  name: string | null;
}

export interface ReviewComment {
  id: number;
  body: string;
  path: string;
  line: number;
  side: 'LEFT' | 'RIGHT';
  htmlUrl: string;
  createdAt: string;
  updatedAt: string;
  user: SessionUser;
}

export interface CommentsResponse {
  comments: ReviewComment[];
  warning?: string;
}

export interface AppConfig {
  githubOAuthConfigured: boolean;
  githubCliAuthConfigured: boolean;
  githubSignInConfigured: boolean;
  appBaseUrl: string;
  requiredCallbackUrl: string;
  scope: string;
}

const GITHUB_PULL_PATH_PATTERN = /^\/?([^/]+)\/([^/]+)\/pull\/(\d+)(?:\/|$)/;

export class GitHubApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'GitHubApiError';
    this.status = status;
  }
}

export class RedirectingToGitHubSignInError extends Error {
  constructor() {
    super('Redirecting to GitHub sign-in.');
    this.name = 'RedirectingToGitHubSignInError';
  }
}

export function isAuthRequiredError(error: unknown): boolean {
  return error instanceof GitHubApiError && error.status === 401;
}

export function isRedirectingToGitHubSignInError(error: unknown): boolean {
  return error instanceof RedirectingToGitHubSignInError;
}

export function parseGitHubPullRef(path: string): GitHubPullRef | null {
  const match = GITHUB_PULL_PATH_PATTERN.exec(path);
  if (match == null) {
    return null;
  }

  const owner = match[1] || '';
  const repo = match[2] || '';
  const pull = Number.parseInt(match[3] || '', 10);
  if (!owner || !repo || !Number.isSafeInteger(pull) || pull < 1) {
    return null;
  }

  return { owner, repo, pull };
}

export function reviewCommentKey(id: number): string {
  return `github-${id}`;
}

export function parseReviewCommentKey(key: string): number | null {
  const match = /^github-(\d+)$/.exec(key);
  if (match == null) {
    return null;
  }

  const id = Number.parseInt(match[1] || '', 10);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function githubSideToAnnotationSide(side: 'LEFT' | 'RIGHT'): AnnotationSide {
  return side === 'LEFT' ? 'deletions' : 'additions';
}

export function annotationSideToGitHubSide(
  side: AnnotationSide,
  lineType: CommentLineType
): 'LEFT' | 'RIGHT' {
  if (lineType === 'context') {
    return 'RIGHT';
  }

  return side === 'deletions' ? 'LEFT' : 'RIGHT';
}

export function githubOAuthSignInPath(returnTo: string): string {
  return `/api/auth/github?returnTo=${encodeURIComponent(returnTo)}`;
}

export function getConfig() {
  return apiFetch<AppConfig>('/api/config');
}

export function getMe() {
  return apiFetch<{ user: SessionUser | null }>('/api/me');
}

export function getComments(ref: GitHubPullRef) {
  return apiFetch<CommentsResponse>(
    `/api/comments?owner=${encodeURIComponent(ref.owner)}&repo=${encodeURIComponent(ref.repo)}&pull=${ref.pull}`
  );
}

export interface PullRequestInfo {
  number: number;
  title: string;
  body: string;
  state: string;
  htmlUrl: string;
  author: SessionUser;
  headSha: string;
  // The PR's source branch, e.g. "my-feature".
  headRef: string;
}

export type {
  CommitTimelineEntry,
  PullTimelineEntry,
} from '../../../src/shared/github-review-comments';

export function getPullTimeline(ref: GitHubPullRef) {
  return apiFetch<{ entries: PullTimelineEntry[]; warning?: string }>(
    `/api/pull/timeline?owner=${encodeURIComponent(ref.owner)}&repo=${encodeURIComponent(ref.repo)}&pull=${ref.pull}`
  );
}

export function getCompareCommits(input: {
  owner: string;
  repo: string;
  basehead: string;
}) {
  return apiFetch<{ commits: CommitTimelineEntry[]; warning?: string }>(
    `/api/compare/commits?owner=${encodeURIComponent(input.owner)}&repo=${encodeURIComponent(input.repo)}&basehead=${encodeURIComponent(input.basehead)}`
  );
}

export function getPullRequest(ref: GitHubPullRef) {
  return apiFetch<{ pull: PullRequestInfo | null; warning?: string }>(
    `/api/pull?owner=${encodeURIComponent(ref.owner)}&repo=${encodeURIComponent(ref.repo)}&pull=${ref.pull}`
  );
}

export function postReviewComment(input: {
  ref: GitHubPullRef;
  path: string;
  side: 'LEFT' | 'RIGHT';
  line: number;
  body: string;
}) {
  return apiFetch<{ comment: ReviewComment }>('/api/comments', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      owner: input.ref.owner,
      repo: input.ref.repo,
      pull: input.ref.pull,
      path: input.path,
      side: input.side,
      line: input.line,
      body: input.body,
    }),
  });
}

export function deleteReviewComment(input: {
  ref: GitHubPullRef;
  commentId: number;
}) {
  return apiFetch<null>(
    `/api/comments/${input.commentId}?owner=${encodeURIComponent(input.ref.owner)}&repo=${encodeURIComponent(input.ref.repo)}`,
    { method: 'DELETE' }
  );
}

export function logout() {
  return apiFetch<{ ok: true }>('/api/logout', { method: 'POST' });
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    ...init,
    credentials: 'include',
  });
  const text = await response.text();
  const payload = parseApiResponseBody(text);

  if (!response.ok) {
    throw new GitHubApiError(
      apiErrorMessage(payload, response.statusText),
      response.status
    );
  }

  return payload as T;
}

function parseApiResponseBody(text: string): unknown {
  if (!text) {
    return null;
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

export function apiErrorMessage(payload: unknown, statusText: string): string {
  if (payload && typeof payload === 'object') {
    const error = (payload as { error?: unknown }).error;
    if (typeof error === 'string' && error) {
      return error;
    }

    const message = (payload as { message?: unknown }).message;
    if (typeof message === 'string' && message) {
      return message;
    }
  }

  if (typeof payload === 'string' && payload) {
    return payload;
  }

  return statusText;
}
