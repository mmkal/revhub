import { expect, test } from 'vitest';

import { orderCommentSections } from './orderCommentSections';
import type { DiffsHubSavedCommentItem } from './types';

test('time order lists comments as written, grouping only consecutive ones per file', () => {
  const sections: DiffsHubSavedCommentItem[] = [
    section('a.ts', 0, [
      comment('a.ts', 'first', 10, '2026-11-03T09:00:00.000Z'),
      comment('a.ts', 'fourth', 20, '2026-11-03T09:03:00.000Z'),
    ]),
    section('b.ts', 1, [
      comment('b.ts', 'second', 5, '2026-11-03T09:01:00.000Z'),
      comment('b.ts', 'third', 50, '2026-11-03T09:02:00.000Z'),
    ]),
  ];

  expect(summarize(orderCommentSections(sections, 'time'))).toEqual([
    { path: 'a.ts', messages: ['first'] },
    { path: 'b.ts', messages: ['second', 'third'] },
    { path: 'a.ts', messages: ['fourth'] },
  ]);
  expect(summarize(orderCommentSections(sections, 'file'))).toEqual([
    { path: 'a.ts', messages: ['first', 'fourth'] },
    { path: 'b.ts', messages: ['second', 'third'] },
  ]);
});

test('GitHub timestamps without milliseconds sort alongside local ones', () => {
  const sections = [
    section('a.ts', 0, [
      comment('a.ts', 'local', 1, '2026-11-03T09:00:00.500Z'),
      comment('a.ts', 'github', 2, '2026-11-03T09:00:00Z'),
    ]),
  ];

  expect(summarize(orderCommentSections(sections, 'time'))).toEqual([
    { path: 'a.ts', messages: ['github', 'local'] },
  ]);
});

function summarize(sections: DiffsHubSavedCommentItem[]) {
  return sections.map((section) => ({
    path: section.path,
    messages: section.comments.map((comment) => comment.message),
  }));
}

function section(
  path: string,
  fileOrder: number,
  comments: DiffsHubSavedCommentItem['comments']
): DiffsHubSavedCommentItem {
  return { itemId: path, path, fileOrder, comments };
}

function comment(
  itemId: string,
  message: string,
  lineNumber: number,
  createdAt: string
): DiffsHubSavedCommentItem['comments'][number] {
  return {
    author: '(local)',
    avatarUrl: null,
    createdAt,
    htmlUrl: null,
    itemId,
    key: `local-${message}`,
    lineNumber,
    lineType: 'change',
    message,
    range: { start: lineNumber, side: 'additions', end: lineNumber },
    side: 'additions',
  };
}
