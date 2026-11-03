import { processFile, type SelectedLineRange } from '@pierre/diffs';
import { expect, test } from 'vitest';

import {
  applyLocalComments,
  formatLocalCommentsMarkdown,
  formatSuggestionBlock,
  getCommentRangeText,
  getSuggestionText,
  loadLocalComments,
  localCommentAuthor,
  localCommentMatchesFileDiff,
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
    sections: [
      {
        itemId: 'greek.txt',
        path: 'greek.txt',
        fileOrder: 0,
        comments: [
          {
            author: 'mmkal (local)',
            avatarUrl: null,
            createdAt: '2026-09-11T00:00:00.000Z',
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
            createdAt: '2026-09-11T00:00:00.000Z',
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
    outdated: false,
  });

  expect(markdown).toBe(`Code review comments I wrote in a local diff viewer. They aren't on GitHub or anywhere else, so there's nothing to reply to or resolve: this message is the only copy.

### greek.txt:3
> B2

why B2 and not b2?

### greek.txt:6-7 (old version)
> f
> g

this used to be lowercase
and had a second line
`);
});

test('finds the text of a whole range, however it was dragged', () => {
  const fileDiff = processFile(EXAMPLE_PATCH, { isGitDiff: true })!;
  const rangeText = (range: SelectedLineRange) =>
    getCommentRangeText(fileDiff, { range, side: range.endSide || range.side! });

  expect(rangeText({ start: 3, side: 'additions', end: 3 })).toBe('B2');
  expect(rangeText({ start: 2, side: 'additions', end: 4 })).toBe('b\nB2\nc');
  // Upwards: the drag's start is the higher line number.
  expect(rangeText({ start: 4, side: 'additions', end: 2 })).toBe('b\nB2\nc');
  // One side only: the other side's lines in between aren't part of it.
  expect(rangeText({ start: 7, side: 'additions', end: 9 })).toBe('f\nG\nh');
  expect(rangeText({ start: 6, side: 'deletions', end: 8 })).toBe('f\ng\nh');
  // From a deleted line to its replacement, in either direction.
  expect(
    rangeText({ start: 7, side: 'deletions', end: 8, endSide: 'additions' })
  ).toBe('g\nG');
  expect(
    rangeText({ start: 8, side: 'additions', end: 7, endSide: 'deletions' })
  ).toBe('g\nG');
  // Line outside every hunk's context window: not in the patch.
  expect(rangeText({ start: 100, side: 'additions', end: 100 })).toBeUndefined();
});

test('suggestions start from the new version of the commented lines', () => {
  const fileDiff = processFile(EXAMPLE_PATCH, { isGitDiff: true })!;
  const suggestion = (range: SelectedLineRange) =>
    getSuggestionText(fileDiff, { range, side: range.endSide || range.side! });

  expect(suggestion({ start: 7, side: 'additions', end: 9 })).toBe('f\nG\nh');
  // From the deleted `g` down to its replacement: only `G` gets replaced.
  expect(
    suggestion({ start: 7, side: 'deletions', end: 8, endSide: 'additions' })
  ).toBe('G');
  // Deleted lines aren't in the new version, so there's nothing to suggest.
  expect(suggestion({ start: 7, side: 'deletions', end: 7 })).toBeUndefined();

  expect(formatSuggestionBlock('f\nG')).toBe('```suggestion\nf\nG\n```');
  expect(formatSuggestionBlock('```ts\nfoo()\n```')).toBe(
    '````suggestion\n```ts\nfoo()\n```\n````'
  );
});

test('ranges only reach lines between hunks once the diff has the full file', () => {
  const partial = processFile(GAPPED_PATCH, { isGitDiff: true })!;
  const full = processFile(GAPPED_PATCH, {
    isGitDiff: true,
    oldFile: {
      name: 'numbers.txt',
      contents: 'one\ntwo\nthree\nfour\nfive\nsix\nseven\n',
    },
    newFile: {
      name: 'numbers.txt',
      contents: 'ONE\ntwo\nthree\nfour\nfive\nsix\nSEVEN\n',
    },
  })!;
  const acrossTheGap = {
    range: { start: 2, side: 'additions', end: 6 },
    side: 'additions',
  } as const;
  const insideTheGap = {
    range: { start: 4, side: 'additions', end: 4 },
    side: 'additions',
  } as const;

  expect(getCommentRangeText(partial, acrossTheGap)).toBe('two\nsix');
  expect(getCommentRangeText(partial, insideTheGap)).toBeUndefined();

  expect(getCommentRangeText(full, acrossTheGap)).toBe(
    'two\nthree\nfour\nfive\nsix'
  );
  expect(getCommentRangeText(full, insideTheGap)).toBe('four');
});

test('quotes multi-line ranges keeping their relative indentation', () => {
  const markdown = formatLocalCommentsMarkdown({
    sections: [
      {
        itemId: 'outdated:foo.ts',
        path: 'foo.ts',
        fileOrder: 0,
        comments: [
          {
            author: '(local)',
            avatarUrl: null,
            createdAt: '2026-09-11T00:00:00.000Z',
            htmlUrl: null,
            itemId: 'outdated:foo.ts',
            key: 'local-1',
            lineNumber: 10,
            lineType: 'context',
            lineText: '    if (a) {\n      b();\n\n    }',
            message: 'dragged upwards',
            range: { start: 13, side: 'additions', end: 10 },
            side: 'additions',
          },
        ],
      },
    ],
    getFileDiff: () => undefined,
    outdated: false,
  });

  expect(markdown).toBe(`${HEADER}

### foo.ts:10-13
> if (a) {
>   b();
>
> }

dragged upwards
`);
});

test('comments go outdated when their file version changes', () => {
  const fileDiff = processFile(EXAMPLE_PATCH, { isGitDiff: true })!;
  // The example patch's index line is 84c90a96..17a12f48.
  const comment = (overrides: Partial<LocalComment>): LocalComment => ({
    key: 'local-x',
    path: 'greek.txt',
    side: 'additions',
    lineNumber: 3,
    message: 'm',
    range: { start: 3, side: 'additions', end: 3 },
    createdAt: '2026-09-11T00:00:00.000Z',
    ...overrides,
  });

  // Matching (or prefix-matching) oid: still current.
  expect(
    localCommentMatchesFileDiff(comment({ anchorOid: '17a12f48' }), fileDiff)
  ).toBe(true);
  expect(
    localCommentMatchesFileDiff(comment({ anchorOid: '17a12f48abcd' }), fileDiff)
  ).toBe(true);
  // Deletions side anchors to the old blob.
  expect(
    localCommentMatchesFileDiff(
      comment({ side: 'deletions', anchorOid: '84c90a96' }),
      fileDiff
    )
  ).toBe(true);

  // File content changed since the comment was written: outdated.
  expect(
    localCommentMatchesFileDiff(comment({ anchorOid: 'deadbeef' }), fileDiff)
  ).toBe(false);
  expect(
    localCommentMatchesFileDiff(
      comment({ side: 'deletions', anchorOid: '17a12f48' }),
      fileDiff
    )
  ).toBe(false);

  // Legacy entries without an oid can't be verified: treated as current.
  expect(localCommentMatchesFileDiff(comment({}), fileDiff)).toBe(true);
});

test('resolved comments leave the diff and the live list for their own section', () => {
  const item = {
    type: 'diff',
    version: 0,
    annotations: [],
    fileDiff: processFile(EXAMPLE_PATCH, { isGitDiff: true })!,
  };
  const comment = (overrides: Partial<LocalComment>): LocalComment => ({
    key: 'local-x',
    path: 'greek.txt',
    side: 'additions',
    lineNumber: 3,
    message: 'm',
    range: { start: 3, side: 'additions', end: 3 },
    createdAt: '2026-09-11T00:00:00.000Z',
    ...overrides,
  });

  const applied = applyLocalComments({
    author: 'mmkal (local)',
    avatarUrl: null,
    commentFileByItemId: new Map([
      ['greek.txt', { fileOrder: 0, path: 'greek.txt' }],
    ]),
    comments: [
      comment({ key: 'local-open', message: 'still open' }),
      comment({
        key: 'local-done',
        message: 'fixed now',
        lineText: 'B2',
        resolvedAt: '2026-09-12T00:00:00.000Z',
      }),
    ],
    viewer: fakeViewer({ 'greek.txt': item }),
  });

  expect(applied).toMatchObject({
    sections: [{ comments: [{ key: 'local-open', message: 'still open' }] }],
    outdatedSections: [],
    resolvedSections: [
      {
        path: 'greek.txt',
        comments: [{ key: 'local-done', message: 'fixed now', lineText: 'B2' }],
      },
    ],
  });
  expect(item.annotations).toMatchObject([
    { metadata: { key: 'local-open' } },
  ]);
});

test('formatter falls back to the stored line text for outdated comments', () => {
  const markdown = formatLocalCommentsMarkdown({
    sections: [
      {
        itemId: 'outdated:greek.txt',
        path: 'greek.txt',
        fileOrder: 0,
        comments: [
          {
            author: '(local)',
            avatarUrl: null,
            createdAt: '2026-09-11T00:00:00.000Z',
            htmlUrl: null,
            itemId: 'outdated:greek.txt',
            key: 'local-1',
            lineNumber: 3,
            lineType: 'context',
            lineText: 'B2',
            message: 'from an older push',
            range: { start: 3, side: 'additions', end: 3 },
            side: 'additions',
          },
        ],
      },
    ],
    getFileDiff: () => undefined,
    outdated: true,
  });
  expect(markdown).toContain(
    'so line numbers may have shifted.\n\n### greek.txt:3'
  );
  expect(markdown).toContain('### greek.txt:3\n> B2\n\nfrom an older push');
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

function fakeViewer(items: Record<string, any>) {
  return {
    getItem: (itemId: string) => items[itemId],
    updateItem: () => true,
  } as any;
}

const HEADER =
  "Code review comments I wrote in a local diff viewer. They aren't on GitHub or anywhere else, so there's nothing to reply to or resolve: this message is the only copy.";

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

// Two hunks with three unchanged lines between them that the patch omits.
const GAPPED_PATCH = [
  'diff --git a/numbers.txt b/numbers.txt',
  'index 84c90a96..17a12f48 100644',
  '--- a/numbers.txt',
  '+++ b/numbers.txt',
  '@@ -1,2 +1,2 @@',
  '-one',
  '+ONE',
  ' two',
  '@@ -6,2 +6,2 @@',
  ' six',
  '-seven',
  '+SEVEN',
  '',
].join('\n');
