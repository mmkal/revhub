import picomatch from 'picomatch';
import { parse as parseYaml } from 'yaml';


// Files that match none of the configured groups land here, appended as the
// final group so nothing silently disappears from the viewer.
export const UNGROUPED_GROUP_NAME = 'Other';

// Prefill for the Groups dialog when the user has never configured groups for
// this repo. Groups are matched in order and the last match wins, so the most
// general globs go first.
export const DEFAULT_SUGGESTED_GROUPINGS = `Default: "**/*"
Tests: ["**/*.test.ts", "**/test/**", "**/*.spec.ts"]
Docs: "**/*.md"
`;

export interface FileGroupsConfig {
  groupNames: string[];
  assignGroup(path: string): string;
}

// Parses the user's YAML groups config (Record<group name, glob | glob[]>)
// into an ordered matcher. Throws with a user-facing message on any shape the
// config UI should reject.
export function parseFileGroupsConfig(text: string): FileGroupsConfig {
  const parsed: unknown = parseYaml(text);
  if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(
      'Groups must be a YAML mapping of group name to glob(s), e.g. {Docs: "**/*.md"}.'
    );
  }

  const matchers: { name: string; isMatch: (path: string) => boolean }[] = [];
  for (const [name, patterns] of Object.entries(parsed)) {
    const globs = Array.isArray(patterns) ? patterns : [patterns];
    for (const glob of globs) {
      if (typeof glob !== 'string' || glob.length === 0) {
        throw new Error(
          `Group "${name}" must map to a glob string or a list of glob strings.`
        );
      }
    }
    matchers.push({ name, isMatch: picomatch(globs, { dot: true }) });
  }
  if (matchers.length === 0) {
    throw new Error('Define at least one group.');
  }

  return {
    groupNames: matchers.map((matcher) => matcher.name),
    assignGroup(path: string): string {
      // Last matching group wins, per the tiebreak rule.
      for (let index = matchers.length - 1; index >= 0; index--) {
        const matcher = matchers[index];
        if (matcher.isMatch(path)) {
          return matcher.name;
        }
      }
      return UNGROUPED_GROUP_NAME;
    },
  };
}

// Any GitHub-shaped diff route: pull, compare, or commit. Used to scope the
// groups config to the repo across all three, so a config written on a PR
// also applies to that repo's compare/commit views.
const GITHUB_REPO_DIFF_PATH_PATTERN =
  /^\/?([^/]+)\/([^/]+)\/(?:pull|compare|commit)(?:\/|$)/;

// Groups configs are scoped to the repo (not the individual PR/compare) so a
// config written while reviewing one diff applies to every diff in that
// repo. Unrecognized paths fall back to the full route path as the scope.
function getFileGroupsStorageKey(path: string): string {
  const match = GITHUB_REPO_DIFF_PATH_PATTERN.exec(path);
  const scope = match == null ? path : `${match[1]}/${match[2]}`;
  return `diffshub:file-groups:${scope}`;
}

export function loadFileGroupsText(
  storage: Storage,
  path: string
): string | null {
  return storage.getItem(getFileGroupsStorageKey(path));
}

export function saveFileGroupsText(
  storage: Storage,
  path: string,
  text: string | null
): void {
  const key = getFileGroupsStorageKey(path);
  if (text == null) {
    storage.removeItem(key);
  } else {
    storage.setItem(key, text);
  }
}
