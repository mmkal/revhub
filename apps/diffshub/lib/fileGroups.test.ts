import { expect, test } from 'vitest';

import { loadFileGroupsText, saveFileGroupsText } from './fileGroups';

test('groups config is repo-scoped across pull, compare, and commit views', () => {
  const stored = new Map<string, string>();
  const storage = {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  } as Storage;

  saveFileGroupsText(storage, '/iterate/iterate/pull/2523', 'Docs: "**/*.md"');

  // The same repo's other diff views see the config saved from the PR.
  expect(loadFileGroupsText(storage, '/iterate/iterate/pull/999')).toBe(
    'Docs: "**/*.md"'
  );
  expect(
    loadFileGroupsText(
      storage,
      '/iterate/iterate/compare/main...codex/ci-version-readiness-tracing'
    )
  ).toBe('Docs: "**/*.md"');
  expect(loadFileGroupsText(storage, '/iterate/iterate/commit/abc123')).toBe(
    'Docs: "**/*.md"'
  );

  // Other repos and non-GitHub-shaped paths don't.
  expect(loadFileGroupsText(storage, '/iterate/other/pull/1')).toBeNull();
  expect(loadFileGroupsText(storage, '/some/arbitrary/url.diff')).toBeNull();

  // Clearing from a compare view clears it for the whole repo.
  saveFileGroupsText(storage, '/iterate/iterate/compare/a...b', null);
  expect(loadFileGroupsText(storage, '/iterate/iterate/pull/2523')).toBeNull();
});
