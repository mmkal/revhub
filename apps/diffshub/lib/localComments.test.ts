import { processFile } from '@pierre/diffs';
import { expect, test } from 'vitest';

import {
  formatLocalCommentsMarkdown,
  getDiffLineText,
  loadLocalComments,
  localCommentAuthor,
  saveLocalComments,
  type LocalComment,
} from './localComments';

test('local author label', () => {
  expect(localCommentAuthor(null)).toBe('(local)');
  expect(
    localCommentAuthor({ login: 'mmkal', avatarUrl: 'x', name: null })
  ).toBe('mmkal (local)');
});

test('formats comments as agent-friendly markdown', () => {
  const fileDiff = processFile(EXAMPLE_PATCH, { isGitDiff: true })!;
  const markdown = formatLocalCommentsMarkdown({
    title: 'iterate/iterate/compare/main...codex/foo',
    sections: [
      {
        itemId: 'greek.txt',
        path: 'greek.txt',
        fileOrder: 0,
        comments: [
          {
            author: 'mmkal (local)',
            avatarUrl: null,
            htmlUrl: null,
            itemId: 'greek.txt',
            key: 'local-1',
            lineNumber: 3,
            lineType: 'change',
            message: 'why B2 and not b2?',
            range: { start: 3, side: 'additions', end: 3 },
            side: 'additions',
          },
          {
            author: 'mmkal (local)',
            avatarUrl: null,
            htmlUrl: null,
            itemId: 'greek.txt',
            key: 'local-2',
            lineNumber: 7,
            lineType: 'change',
            message: 'this used to be lowercase\nand had a second line',
            range: { start: 6, side: 'deletions', end: 7 },
            side: 'deletions',
          },
        ],
      },
    ],
    getFileDiff: () => fileDiff,
  });

  expect(markdown).toBe(`Review comments for iterate/iterate/compare/main...codex/foo

### greek.txt:3
> B2

why B2 and not b2?

### greek.txt:6-7 (old version)
> g

this used to be lowercase
and had a second line
`);
});

test('looks up line text on either side of a partial diff', () => {
  const fileDiff = processFile(EXAMPLE_PATCH, { isGitDiff: true })!;
  expect(getDiffLineText(fileDiff, 'additions', 3)).toBe('B2');
  expect(getDiffLineText(fileDiff, 'additions', 4)).toBe('c');
  expect(getDiffLineText(fileDiff, 'deletions', 7)).toBe('g');
  // Line outside every hunk's context window: not in the patch.
  expect(getDiffLineText(fileDiff, 'additions', 100)).toBeUndefined();
});

test('storage round-trip drops malformed entries', () => {
  const stored = new Map<string, string>();
  const storage = {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  } as Storage;

  const comment: LocalComment = {
    key: 'local-abc',
    path: 'greek.txt',
    side: 'additions',
    lineNumber: 3,
    message: 'hello',
    range: { start: 3, side: 'additions', end: 3 },
    createdAt: '2026-09-11T00:00:00.000Z',
  };
  saveLocalComments(storage, '/o/r/compare/a...b', [comment]);
  expect(loadLocalComments(storage, '/o/r/compare/a...b')).toEqual([comment]);
  // A different scope is empty.
  expect(loadLocalComments(storage, '/o/r/compare/a...c')).toEqual([]);

  // Corrupt/foreign data never throws.
  storage.setItem('diffshub:local-comments:/bad', '{"not":"an array"}');
  expect(loadLocalComments(storage, '/bad')).toEqual([]);
  storage.setItem('diffshub:local-comments:/bad2', '[{"key":123},null]');
  expect(loadLocalComments(storage, '/bad2')).toEqual([]);

  // Saving an empty list clears the entry.
  saveLocalComments(storage, '/o/r/compare/a...b', []);
  expect(stored.has('diffshub:local-comments:/o/r/compare/a...b')).toBe(false);
});

// One insertion hunk and one change hunk over an 8-line file.
const EXAMPLE_PATCH = [
  'diff --git a/greek.txt b/greek.txt',
  'index 84c90a96..17a12f48 100644',
  '--- a/greek.txt',
  '+++ b/greek.txt',
  '@@ -1,4 +1,5 @@',
  ' a',
  ' b',
  '+B2',
  ' c',
  ' d',
  '@@ -5,4 +6,4 @@',
  ' e',
  ' f',
  '-g',
  '+G',
  ' h',
  '',
].join('\n');
