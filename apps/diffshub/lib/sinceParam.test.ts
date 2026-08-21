import { expect, test } from 'vitest';

import { readSinceSha } from './sinceParam';

test('reads a valid ?since sha and ignores junk', () => {
  expect(readSinceSha('?since=2cbd1d5')).toBe('2cbd1d5');
  expect(
    readSinceSha('?foo=1&since=2CBD1D5BE12EC192735F6EF71C862FC03C4FECA1')
  ).toBe('2cbd1d5be12ec192735f6ef71c862fc03c4feca1');
  expect(readSinceSha('')).toBeNull();
  expect(readSinceSha('?since=')).toBeNull();
  expect(readSinceSha('?since=main')).toBeNull();
  expect(readSinceSha('?since=abc')).toBeNull();
  expect(readSinceSha('?since=../../etc')).toBeNull();
});
