import { processFile } from '@pierre/diffs';
import { expect, test } from 'vitest';

import { getCommentLineStats } from './commentLineStats';

test('counts // and /* */ comment-only lines in TypeScript', () => {
  const fileDiff = parsePatch('src/foo.ts', [
    '+// explain the thing',
    '+const x = 1;',
    '+/* block comment */',
    '+const y = x + 1; // trailing comment counts as code',
    '-// old comment',
    '-const removed = true;',
  ]);
  expect(getCommentLineStats(fileDiff)).toMatchObject({
    commentAddedLines: 2,
    commentDeletedLines: 1,
  });
});

test('tracks multi-line block comments across added lines', () => {
  const fileDiff = parsePatch('src/foo.ts', [
    '+/**',
    '+ * What this function does.',
    '+ * @param input - the input',
    '+ */',
    '+function frobnicate(input: string) {}',
  ]);
  expect(getCommentLineStats(fileDiff)).toMatchObject({
    commentAddedLines: 4,
    commentDeletedLines: 0,
  });
});

test('treats JSDoc continuation lines as comments even when the hunk starts mid-block', () => {
  const fileDiff = parsePatch('src/foo.ts', [
    ' const before = 1;',
    '+ * an inserted doc line',
    '+ */',
    ' const after = 2;',
  ]);
  expect(getCommentLineStats(fileDiff)).toMatchObject({
    commentAddedLines: 2,
  });
});

test('a line with code before a block comment is code, and block state still tracks', () => {
  const fileDiff = parsePatch('src/foo.ts', [
    '+doWork(); /* begin explanation',
    '+still inside the comment',
    '+ends here */ moreWork();',
  ]);
  // Line 1 and 3 contain code; only the fully-inside line 2 is comment-only.
  expect(getCommentLineStats(fileDiff)).toMatchObject({
    commentAddedLines: 1,
  });
});

test('block comment opened in context lines carries into changed lines', () => {
  const fileDiff = parsePatch('styles/site.css', [
    ' /* theme',
    '+   new note inside the comment',
    ' */',
    '+.button { color: red; }',
  ]);
  expect(getCommentLineStats(fileDiff)).toMatchObject({
    commentAddedLines: 1,
  });
});

test('counts # comments in Python but not in unknown file types', () => {
  const lines = ['+# a comment', '+value = 1'];
  expect(getCommentLineStats(parsePatch('tool.py', lines))).toMatchObject({
    commentAddedLines: 1,
  });
  expect(
    getCommentLineStats(parsePatch('data.unknownext', lines))
  ).toMatchObject({
    commentAddedLines: 0,
  });
});

test('counts -- comments in SQL and <!-- --> comments in HTML/markdown', () => {
  expect(
    getCommentLineStats(
      parsePatch('db/schema.sql', [
        '+-- users table',
        '+CREATE TABLE users (id INT);',
      ])
    )
  ).toMatchObject({ commentAddedLines: 1 });

  expect(
    getCommentLineStats(
      parsePatch('readme.md', [
        '+<!--',
        '+hidden note',
        '+-->',
        '+# A heading, not a comment',
      ])
    )
  ).toMatchObject({ commentAddedLines: 3 });
});

test('urls and blank lines are not comments', () => {
  const fileDiff = parsePatch('src/foo.ts', [
    "+const url = 'https://example.com';",
    '+',
    '+const x = 1;',
  ]);
  expect(getCommentLineStats(fileDiff)).toMatchObject({
    commentAddedLines: 0,
  });
});

// Builds a single-hunk git patch from pre-prefixed lines (' ' context,
// '+' addition, '-' deletion) and parses it with the same processFile call
// the streaming loader uses.
function parsePatch(name: string, lines: string[]) {
  const deletionCount = lines.filter((line) => !line.startsWith('+')).length;
  const additionCount = lines.filter((line) => !line.startsWith('-')).length;
  const patch = [
    `diff --git a/${name} b/${name}`,
    `--- a/${name}`,
    `+++ b/${name}`,
    `@@ -1,${deletionCount} +1,${additionCount} @@`,
    ...lines,
    '',
  ].join('\n');
  const fileDiff = processFile(patch, { isGitDiff: true });
  if (fileDiff == null) {
    throw new Error(`Failed to parse test patch for ${name}`);
  }
  return fileDiff;
}
