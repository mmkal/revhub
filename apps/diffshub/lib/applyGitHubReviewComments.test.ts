import { expect, test } from 'vitest';

import { applyGitHubReviewComments } from './applyGitHubReviewComments';

test('removes stale GitHub annotations when the latest GitHub comment list is empty', () => {
  const item = {
    type: 'diff',
    version: 0,
    annotations: [
      savedAnnotation('github-1', 'old GitHub comment'),
      savedAnnotation('local-1', 'local example comment'),
      {
        side: 'additions',
        lineNumber: 12,
        metadata: {
          kind: 'draft',
          key: 'draft-1',
          message: 'draft comment',
          range: { start: 12, end: 12, side: 'additions' },
        },
      },
    ],
    fileDiff: diffWithContextLines(),
  };
  const viewer = fakeViewer({ 'file-1': item });

  const sections = applyGitHubReviewComments({
    commentFileByItemId: new Map([
      ['file-1', { fileOrder: 0, path: 'readme.md' }],
    ]),
    comments: [],
    sides: ['LEFT', 'RIGHT'],
    viewer,
  });

  expect(sections).toMatchObject([]);
  expect(item).toMatchObject({
    version: 1,
    annotations: [
      { metadata: { key: 'local-1' } },
      { metadata: { key: 'draft-1' } },
    ],
  });
  expect(viewer.updatedItems).toMatchObject(['file-1']);
});

test('replaces the GitHub annotation set while preserving local annotations', () => {
  const item = {
    type: 'diff',
    version: 0,
    annotations: [
      savedAnnotation('github-1', 'old GitHub comment'),
      savedAnnotation('local-1', 'local example comment'),
    ],
    fileDiff: diffWithContextLines(),
  };
  const viewer = fakeViewer({ 'file-1': item });

  const sections = applyGitHubReviewComments({
    commentFileByItemId: new Map([
      ['file-1', { fileOrder: 0, path: 'readme.md' }],
    ]),
    comments: [
      {
        id: 2,
        body: 'new GitHub comment',
        path: 'readme.md',
        line: 10,
        side: 'RIGHT',
        htmlUrl: 'https://github.com/mmkal/hodor/pull/24#discussion_r2',
        createdAt: '2026-06-17T12:00:00Z',
        updatedAt: '2026-06-17T12:00:00Z',
        user: {
          login: 'mmkal',
          avatarUrl: 'https://avatars.githubusercontent.com/u/15040698?v=4',
          htmlUrl: 'https://github.com/mmkal',
          name: null,
        },
      },
    ],
    sides: ['LEFT', 'RIGHT'],
    viewer,
  });

  expect(sections).toMatchObject([
    {
      itemId: 'file-1',
      path: 'readme.md',
      comments: [
        {
          author: 'mmkal',
          avatarUrl: 'https://avatars.githubusercontent.com/u/15040698?v=4',
          key: 'github-2',
          lineNumber: 10,
          lineType: 'context',
          message: 'new GitHub comment',
        },
      ],
    },
  ]);
  expect(item).toMatchObject({
    version: 1,
    annotations: [
      { metadata: { key: 'local-1' } },
      {
        metadata: {
          avatarUrl: 'https://avatars.githubusercontent.com/u/15040698?v=4',
          key: 'github-2',
          message: 'new GitHub comment',
        },
      },
    ],
  });
  expect(viewer.updatedItems).toMatchObject(['file-1']);
});

function savedAnnotation(key: string, message: string) {
  return {
    side: 'additions',
    lineNumber: 10,
    metadata: {
      kind: 'saved',
      key,
      author: 'mmkal',
      avatarUrl: null,
      message,
      range: { start: 10, end: 10, side: 'additions' },
    },
  };
}

function diffWithContextLines() {
  return {
    hunks: [
      {
        additionStart: 1,
        additionCount: 20,
        deletionStart: 1,
        deletionCount: 20,
        hunkContent: [{ type: 'context', lines: 20 }],
      },
    ],
  };
}

function fakeViewer(items: Record<string, any>) {
  const updatedItems: string[] = [];
  return {
    updatedItems,
    getItem(itemId: string) {
      return items[itemId];
    },
    updateItem(item: any) {
      const itemId = Object.entries(items).find(
        ([, candidate]) => candidate === item
      )?.[0];
      if (itemId) {
        updatedItems.push(itemId);
      }
      return true;
    },
  } as any;
}
