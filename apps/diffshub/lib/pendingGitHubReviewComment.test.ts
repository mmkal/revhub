import { expect, test } from 'vitest';

import {
  clearPendingGitHubReviewComment,
  loadPendingGitHubReviewComment,
  pendingGitHubReviewCommentMatches,
  savePendingGitHubReviewComment,
  type PendingGitHubReviewComment,
  type PendingGitHubReviewCommentStorage,
} from './pendingGitHubReviewComment';

test('stores pending GitHub review comments for the matching pull route', () => {
  const storage = new MemoryStorage();
  const comment: PendingGitHubReviewComment = {
    ref: { owner: 'mmkal', repo: 'hodor', pull: 24 },
    routePath: '/mmkal/hodor/pull/24',
    returnTo: '/mmkal/hodor/pull/24#target=readme.md&start=A70',
    filePath: 'readme.md',
    side: 'RIGHT',
    line: 70,
    body: 'looks wrong here',
    createdAt: 1000,
  };

  savePendingGitHubReviewComment(storage, comment);

  const loaded = loadPendingGitHubReviewComment(storage);
  expect(loaded).toMatchObject(comment);
  expect(
    loaded == null
      ? false
      : pendingGitHubReviewCommentMatches(
          loaded,
          { owner: 'mmkal', repo: 'hodor', pull: 24 },
          '/mmkal/hodor/pull/24',
          2000
        )
  ).toBe(true);
  expect(
    loaded == null
      ? false
      : pendingGitHubReviewCommentMatches(
          loaded,
          { owner: 'mmkal', repo: 'hodor', pull: 25 },
          '/mmkal/hodor/pull/25',
          2000
        )
  ).toBe(false);

  clearPendingGitHubReviewComment(storage);
  expect(loadPendingGitHubReviewComment(storage)).toBeNull();
});

test('ignores invalid or expired pending GitHub review comments', () => {
  const storage = new MemoryStorage();
  storage.setItem('revhub.pendingGitHubReviewComment.v1', '{bad json');
  expect(loadPendingGitHubReviewComment(storage)).toBeNull();

  const comment: PendingGitHubReviewComment = {
    ref: { owner: 'mmkal', repo: 'hodor', pull: 24 },
    routePath: '/mmkal/hodor/pull/24',
    returnTo: '/mmkal/hodor/pull/24',
    filePath: 'readme.md',
    side: 'RIGHT',
    line: 70,
    body: 'looks wrong here',
    createdAt: 1000,
  };
  savePendingGitHubReviewComment(storage, comment);

  const loaded = loadPendingGitHubReviewComment(storage);
  expect(
    loaded == null
      ? false
      : pendingGitHubReviewCommentMatches(
          loaded,
          { owner: 'mmkal', repo: 'hodor', pull: 24 },
          '/mmkal/hodor/pull/24',
          60 * 60 * 1000 + 1001
        )
  ).toBe(false);
});

class MemoryStorage implements PendingGitHubReviewCommentStorage {
  private values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) || null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }
}
