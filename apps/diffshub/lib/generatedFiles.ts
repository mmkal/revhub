import type { FileDiffMetadata } from '@pierre/diffs';
import picomatch from 'picomatch';

import { getCommentLineStats } from './commentLineStats';
import type { DiffsHubGeneratedLineStats } from './types';

// Support for the "Exclude generated" toggle in the Diff Stats panel: files
// the repo marks `linguist-generated` in its root .gitattributes (the same
// signal GitHub uses to collapse them in PR views) can be subtracted from
// the Additions/Deletions counts, like heuristically-detected comment lines.
// Only the root .gitattributes is consulted — nested ones are rare enough
// not to bother with.

// Parses .gitattributes text into a path predicate for linguist-generated.
// Returns null when no linguist-generated rules exist (the common case for
// repos without one), so callers can skip per-file matching entirely. Per
// git attribute semantics the last matching pattern wins, and
// `-linguist-generated` / `=false` un-mark a path.
export function parseGitattributesGeneratedMatcher(
  text: string
): ((path: string) => boolean) | null {
  const rules: { isMatch: (path: string) => boolean; generated: boolean }[] =
    [];
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#')) {
      continue;
    }
    const [pattern, ...attributes] = line.split(/\s+/);
    let generated: boolean | null = null;
    for (const attribute of attributes) {
      if (
        attribute === 'linguist-generated' ||
        attribute === 'linguist-generated=true'
      ) {
        generated = true;
      } else if (
        attribute === '-linguist-generated' ||
        attribute === 'linguist-generated=false'
      ) {
        generated = false;
      }
    }
    if (pattern == null || pattern === '' || generated == null) {
      continue;
    }
    try {
      rules.push({
        isMatch: picomatch(gitattributesPatternToGlob(pattern), { dot: true }),
        generated,
      });
    } catch {
      // An unparsable pattern shouldn't take down the whole matcher.
    }
  }
  if (rules.length === 0) {
    return null;
  }
  return (path: string) => {
    let generated = false;
    for (const rule of rules) {
      if (rule.isMatch(path)) {
        generated = rule.generated;
      }
    }
    return generated;
  };
}

// Git attribute patterns are gitignore-shaped: a leading slash anchors to
// the repo root, a pattern with no slash matches the basename at any depth,
// and anything else is root-relative as written.
function gitattributesPatternToGlob(pattern: string): string {
  let glob = pattern;
  if (glob.endsWith('/')) {
    glob += '**';
  }
  if (glob.startsWith('/')) {
    return glob.slice(1);
  }
  if (!glob.includes('/')) {
    return `**/${glob}`;
  }
  return glob;
}

export const EMPTY_GENERATED_LINE_STATS: DiffsHubGeneratedLineStats =
  Object.freeze({
    addedLines: 0,
    commentAddedLines: 0,
    commentDeletedLines: 0,
    deletedLines: 0,
    fileCount: 0,
  });

// Sums the changed lines of the generated files among `files`. Comment-line
// counts are tracked alongside so the panel can combine the "Exclude
// comments" and "Exclude generated" toggles without double-subtracting
// comment lines that live inside generated files.
export function computeGeneratedLineStats(
  files: Iterable<FileDiffMetadata>,
  isGenerated: (path: string) => boolean
): DiffsHubGeneratedLineStats {
  const stats = { ...EMPTY_GENERATED_LINE_STATS };
  for (const fileDiff of files) {
    if (!isGenerated(fileDiff.name)) {
      continue;
    }
    stats.fileCount++;
    for (const hunk of fileDiff.hunks) {
      stats.addedLines += hunk.additionLines;
      stats.deletedLines += hunk.deletionLines;
    }
    const commentStats = getCommentLineStats(fileDiff);
    stats.commentAddedLines += commentStats.commentAddedLines;
    stats.commentDeletedLines += commentStats.commentDeletedLines;
  }
  return stats;
}

// The Additions (or Deletions) count after applying the active exclusions.
// Comment lines inside generated files are counted in both exclusion
// buckets, so when both toggles are on they're added back once.
export function excludedLineCount(input: {
  totalLines: number;
  commentLines: number;
  generated: DiffsHubGeneratedLineStats | null;
  generatedLines: number;
  generatedCommentLines: number;
  excludeComments: boolean;
  excludeGenerated: boolean;
}): number {
  let excluded = 0;
  if (input.excludeComments) {
    excluded += input.commentLines;
  }
  if (input.excludeGenerated && input.generated != null) {
    excluded += input.generatedLines;
    if (input.excludeComments) {
      excluded -= input.generatedCommentLines;
    }
  }
  return input.totalLines - excluded;
}
