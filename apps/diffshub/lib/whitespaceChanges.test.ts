import { processFile } from '@pierre/diffs';
import { expect, test } from 'vitest';

import {
  isWhitespaceInsensitivePath,
  stripWhitespaceOnlyChanges,
} from './whitespaceChanges';

test('classifies languages by whitespace sensitivity', () => {
  expect(isWhitespaceInsensitivePath('src/app.ts')).toBe(true);
  expect(isWhitespaceInsensitivePath('lib/main.go')).toBe(true);
  expect(isWhitespaceInsensitivePath('style.css')).toBe(true);

  expect(isWhitespaceInsensitivePath('script.py')).toBe(false);
  expect(isWhitespaceInsensitivePath('config.yaml')).toBe(false);
  expect(isWhitespaceInsensitivePath('README.md')).toBe(false);
  expect(isWhitespaceInsensitivePath('Makefile')).toBe(false);
});

test('converts whitespace-only pairs to context, keeping real changes', () => {
  const patch = filePatch('src/app.ts', [
    '@@ -1,4 +1,4 @@',
    ' const a = 1;',
    '-const b=2;',
    '-const gone = 3;',
    '+const b = 2;',
    '+const added = 3;',
    ' const c = 4;',
  ]);
  const result = stripWhitespaceOnlyChanges(patch, 'auto');
  expect(result).toBe(
    filePatch('src/app.ts', [
      '@@ -1,4 +1,4 @@',
      ' const a = 1;',
      // The ws-equal pair becomes context with the addition-side text; the
      // real change stays a -/+ pair after it.
      ' const b = 2;',
      '-const gone = 3;',
      '+const added = 3;',
      ' const c = 4;',
    ])
  );
  // The rewritten patch still parses, with only the real change counted.
  const fileDiff = processFile(result, { isGitDiff: true })!;
  expect(fileDiff.hunks[0]).toMatchObject({
    additionLines: 1,
    deletionLines: 1,
    additionCount: 4,
    deletionCount: 4,
  });
});

test('drops hunks that become change-free, keeps whole file valid', () => {
  const patch = filePatch('src/app.ts', [
    '@@ -1,2 +1,2 @@',
    ' const a = 1;',
    '-const b =    2;',
    '+const b = 2;',
    '@@ -10,2 +10,2 @@',
    ' const x = 1;',
    '-const y = 1;',
    '+const y = 2;',
  ]);
  const result = stripWhitespaceOnlyChanges(patch, 'auto');
  expect(result).toBe(
    filePatch('src/app.ts', [
      '@@ -10,2 +10,2 @@',
      ' const x = 1;',
      '-const y = 1;',
      '+const y = 2;',
    ])
  );
});

test('auto mode leaves whitespace-sensitive languages untouched; hide strips all; show is identity', () => {
  const patch = filePatch('script.py', [
    '@@ -1,2 +1,2 @@',
    ' x = 1',
    '-  y = 2',
    '+    y = 2',
  ]);
  expect(stripWhitespaceOnlyChanges(patch, 'auto')).toBe(patch);
  expect(stripWhitespaceOnlyChanges(patch, 'show')).toBe(patch);
  // In hide mode the only change was whitespace, so the whole hunk drops.
  expect(stripWhitespaceOnlyChanges(patch, 'hide')).toBe(
    filePatch('script.py', [])
  );
});

test('multi-file patches apply per-file language rules', () => {
  const patch =
    filePatch('src/app.ts', [
      '@@ -1,1 +1,1 @@',
      '-const a=1;',
      '+const a = 1;',
    ]) +
    filePatch('notes.md', ['@@ -1,1 +1,1 @@', '-text  ', '+text']);
  const result = stripWhitespaceOnlyChanges(patch, 'auto');
  // The ts file's whitespace-only hunk disappears; markdown is untouched.
  expect(result).not.toContain('const a=1;');
  expect(result).toContain('-text  ');
});

test('bridges pairs across an absorbed context line, keeping the move visible', () => {
  // The differ anchored on a line that exists on both sides (c), splitting a
  // whitespace-only region into a deletion run, a context line, and an
  // addition run: old reads (a,b,c), new reads (c,a,b). Whole-hunk alignment
  // pairs a/b into context; c genuinely moved, so it stays a change — even
  // though it was written as context — with both sides' orders preserved.
  const patch = filePatch('src/app.ts', [
    '@@ -1,3 +1,3 @@',
    '-const a=1;',
    '-const b=2;',
    ' const c = 3;',
    '+const a = 1;',
    '+const b = 2;',
  ]);
  const result = stripWhitespaceOnlyChanges(patch, 'auto');
  expect(result).toBe(
    filePatch('src/app.ts', [
      '@@ -1,3 +1,3 @@',
      '+const c = 3;',
      ' const a = 1;',
      ' const b = 2;',
      '-const c = 3;',
    ])
  );
});

test('an addition duplicating a context line keeps hunk counts valid', () => {
  // The LCS may match the context line against the new duplicate; its twin
  // must then demote to a change (not double-count as context).
  const patch = filePatch('src/app.ts', [
    '@@ -1,2 +1,3 @@',
    '+const x = 1;',
    ' const x = 1;',
    ' const y = 2;',
  ]);
  const result = stripWhitespaceOnlyChanges(patch, 'auto');
  const body = result.split('\n').slice(4, -1);
  const oldLines = body.filter((l) => l[0] === ' ' || l[0] === '-').length;
  const newLines = body.filter((l) => l[0] === ' ' || l[0] === '+').length;
  expect({ oldLines, newLines }).toMatchObject({ oldLines: 2, newLines: 3 });
});

test('runs with EOF-newline markers are left alone', () => {
  const patch = filePatch('src/app.ts', [
    '@@ -1,1 +1,1 @@',
    '-const end = 1;',
    '+const end = 1; ',
    '\\ No newline at end of file',
  ]);
  expect(stripWhitespaceOnlyChanges(patch, 'auto')).toBe(patch);
});

function filePatch(name: string, lines: string[]): string {
  return [
    `diff --git a/${name} b/${name}`,
    'index 84c90a96..17a12f48 100644',
    `--- a/${name}`,
    `+++ b/${name}`,
    ...lines,
    '',
  ].join('\n');
}
