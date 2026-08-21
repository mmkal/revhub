import { processFile } from '@pierre/diffs';
import { expect, test } from 'vitest';

import { searchDiffItems } from './searchDiffHunks';
import type { CommentMetadata } from './types';
import type { CodeViewItem } from '@pierre/diffs';

test('finds matches in added, deleted and context lines with real line numbers', () => {
  const item = parseItem('src/app.ts', 10, [
    ' const keep = 1;',
    '-const Removed = "needle";',
    '+const added = "NEEDLE";',
    '+const other = 2;',
    ' const context = "needle too";',
  ]);
  // Hunk starts at old line 10 / new line 10: context(10/10), deletion(11 old),
  // additions (11, 12 new), context (12 old / 13 new).
  expect(searchDiffItems([item], 'needle')).toEqual([
    { itemId: 'src/app.ts', lineNumber: 11, side: 'deletions' },
    { itemId: 'src/app.ts', lineNumber: 11, side: 'additions' },
    { itemId: 'src/app.ts', lineNumber: 13, side: 'additions' },
  ]);
});

test('is case-insensitive and reports one match per line', () => {
  const item = parseItem('a.ts', 1, ['+Foo foo FOO', '+bar']);
  expect(searchDiffItems([item], 'fOo')).toEqual([
    { itemId: 'a.ts', lineNumber: 1, side: 'additions' },
  ]);
});

test('walks items in the given order and returns nothing for an empty query', () => {
  const first = parseItem('b.ts', 1, ['+x = needle']);
  const second = parseItem('a.ts', 1, ['+y = needle']);
  expect(searchDiffItems([first, second], 'needle').map((m) => m.itemId)).toEqual(['b.ts', 'a.ts']);
  expect(searchDiffItems([first, second], '')).toEqual([]);
});

// Builds a single-hunk git patch from pre-prefixed lines (' ' context,
// '+' addition, '-' deletion) starting at the given line number on both sides.
function parseItem(
  name: string,
  startLine: number,
  lines: string[]
): CodeViewItem<CommentMetadata> {
  const deletionCount = lines.filter((line) => !line.startsWith('+')).length;
  const additionCount = lines.filter((line) => !line.startsWith('-')).length;
  const patch = [
    `diff --git a/${name} b/${name}`,
    `--- a/${name}`,
    `+++ b/${name}`,
    `@@ -${startLine},${deletionCount} +${startLine},${additionCount} @@`,
    ...lines,
    '',
  ].join('\n');
  const fileDiff = processFile(patch, { isGitDiff: true });
  if (fileDiff == null) {
    throw new Error(`Failed to parse test patch for ${name}`);
  }
  return { id: name, type: 'diff', fileDiff, version: 0 };
}
