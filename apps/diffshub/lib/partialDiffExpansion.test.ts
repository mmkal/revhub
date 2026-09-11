import { processFile } from '@pierre/diffs';
import { expect, test } from 'vitest';

import {
  deriveOldFileContents,
  getPatchContentSource,
} from './partialDiffExpansion';

test('maps patch paths to the git ref holding the new side', () => {
  expect(getPatchContentSource('/mmkal/expect-type/pull/1234')).toMatchObject({
    owner: 'mmkal',
    repo: 'expect-type',
    ref: 'refs/pull/1234/head',
    kind: 'pull',
  });
  expect(getPatchContentSource('/mmkal/expect-type/pull/1234/files')).toMatchObject(
    { ref: 'refs/pull/1234/head' }
  );
  expect(getPatchContentSource('/mmkal/expect-type/commit/abc123')).toMatchObject(
    { ref: 'abc123', kind: 'commit' }
  );
  expect(
    getPatchContentSource('/mmkal/expect-type/compare/v1.0...feature/foo')
  ).toMatchObject({ ref: 'feature/foo', kind: 'compare' });
  expect(
    getPatchContentSource('/mmkal/expect-type/compare/abc..def')
  ).toMatchObject({ ref: 'def' });

  // compare/<branch> with no separator: GitHub shorthand for
  // default-branch...<branch>, including branch names with slashes.
  expect(
    getPatchContentSource('/iterate/iterate/compare/codex/mobile-fetch-egress')
  ).toMatchObject({ ref: 'codex/mobile-fetch-egress', kind: 'compare' });

  expect(getPatchContentSource('/mmkal/expect-type/pull/not-a-number')).toBeNull();
  expect(getPatchContentSource('/gist/whatever')).toBeNull();
});

test('derives the old file from the new file plus the patch', () => {
  const newContents = lines('a', 'b', 'B2', 'c', 'd', 'e', 'f', 'G', 'h');
  const oldContents = deriveOldFileContents(EXAMPLE_PATCH, newContents);
  expect(oldContents).toBe(lines('a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'));
});

test('derived contents upgrade a partial diff to a full one via processFile', () => {
  const newContents = lines('a', 'b', 'B2', 'c', 'd', 'e', 'f', 'G', 'h');
  const oldContents = deriveOldFileContents(EXAMPLE_PATCH, newContents)!;

  const partial = processFile(EXAMPLE_PATCH, { isGitDiff: true })!;
  expect(partial).toMatchObject({ isPartial: true });

  const full = processFile(EXAMPLE_PATCH, {
    isGitDiff: true,
    oldFile: { name: 'greek.txt', contents: oldContents },
    newFile: { name: 'greek.txt', contents: newContents },
  })!;
  // The package keeps each line's trailing newline when splitting contents.
  expect(full).toMatchObject({
    isPartial: false,
    additionLines: ['a\n', 'b\n', 'B2\n', 'c\n', 'd\n', 'e\n', 'f\n', 'G\n', 'h\n'],
    deletionLines: ['a\n', 'b\n', 'c\n', 'd\n', 'e\n', 'f\n', 'g\n', 'h\n'],
  });
  // Same hunks either way — upgrading must not move any diffed line.
  expect(full.hunks.map((h) => h.hunkSpecs)).toEqual(
    partial.hunks.map((h) => h.hunkSpecs)
  );
});

test('returns null when the fetched file drifted from the patch', () => {
  const drifted = lines('a', 'CHANGED', 'B2', 'c', 'd', 'e', 'f', 'G', 'h');
  expect(deriveOldFileContents(EXAMPLE_PATCH, drifted)).toBeNull();
  // Too-short file: the patch's context reaches past the end.
  expect(deriveOldFileContents(EXAMPLE_PATCH, lines('a', 'b'))).toBeNull();
  // Not a patch at all.
  expect(deriveOldFileContents('hello world', lines('a'))).toBeNull();
});

test('handles insertion-only and deletion-only hunks', () => {
  const insertionPatch = filePatch(
    '@@ -2,0 +3,2 @@',
    '+x',
    '+y'
  );
  expect(deriveOldFileContents(insertionPatch, lines('a', 'b', 'x', 'y', 'c'))).toBe(
    lines('a', 'b', 'c')
  );

  const deletionPatch = filePatch(
    '@@ -3,2 +2,0 @@',
    '-x',
    '-y'
  );
  expect(deriveOldFileContents(deletionPatch, lines('a', 'b', 'c'))).toBe(
    lines('a', 'b', 'x', 'y', 'c')
  );
});

test('handles missing trailing newlines on either side', () => {
  // Old file had no trailing newline; the new one does.
  const addedNewline = filePatch(
    '@@ -1,2 +1,2 @@',
    ' a',
    '-b',
    '\\ No newline at end of file',
    '+b!'
  );
  expect(deriveOldFileContents(addedNewline, 'a\nb!\n')).toBe('a\nb');

  // New file has no trailing newline; patch and fetched contents agree.
  const removedNewline = filePatch(
    '@@ -1,2 +1,2 @@',
    ' a',
    '-b',
    '+b!',
    '\\ No newline at end of file'
  );
  expect(deriveOldFileContents(removedNewline, 'a\nb!')).toBe('a\nb\n');

  // Patch says the new file ends without a newline but the fetched file has
  // one: that's drift.
  expect(deriveOldFileContents(removedNewline, 'a\nb!\n')).toBeNull();
});

function lines(...content: string[]): string {
  return content.join('\n') + '\n';
}

function filePatch(...patchLines: string[]): string {
  return [
    'diff --git a/greek.txt b/greek.txt',
    'index 84c90a96..17a12f48 100644',
    '--- a/greek.txt',
    '+++ b/greek.txt',
    ...patchLines,
    '',
  ].join('\n');
}

// Two hunks: an insertion after "b" near the top, and a change of "g" further
// down, with context lines around both.
const EXAMPLE_PATCH = filePatch(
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
  ' h'
);
