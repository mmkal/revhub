// Support for GitHub-style "expand unchanged lines" on diffs loaded from a
// patch. A patch only carries the changed hunks plus a little context, so
// expanding needs the full file. We fetch the new-side file once (via
// /api/file) and *derive* the old-side file from it: every line outside a
// hunk is identical on both sides, and inside a hunk the patch itself lists
// the old lines. Deriving also verifies the fetched contents still match the
// patch — if the branch moved since the diff was loaded, we bail instead of
// rendering context from the wrong version.

export interface PatchContentSource {
  owner: string;
  repo: string;
  ref: string;
  kind: 'pull' | 'commit' | 'compare';
}

const PATCH_PATH_PATTERN =
  /^\/([^/]+)\/([^/]+)\/(pull|commit|compare)\/(.+?)(?:\.(?:diff|patch))?$/;

// Maps a viewer patch path to the git ref holding the new side of the diff,
// or null when we don't know how to fetch file contents for it (arbitrary
// URLs, non-GitHub domains, multi-commit patch series...).
export function getPatchContentSource(
  patchPath: string
): PatchContentSource | null {
  const match = PATCH_PATH_PATTERN.exec(patchPath);
  if (match == null) {
    return null;
  }
  const [, owner, repo, kind, rest] = match;
  if (owner == null || repo == null || rest == null) {
    return null;
  }
  if (kind === 'pull') {
    const pullNumber = /^(\d+)(?:\/(?:files|changes))?$/.exec(rest)?.[1];
    if (pullNumber == null) {
      return null;
    }
    return { owner, repo, ref: `refs/pull/${pullNumber}/head`, kind: 'pull' };
  }
  if (kind === 'commit') {
    if (rest.includes('/')) {
      return null;
    }
    return { owner, repo, ref: rest, kind: 'commit' };
  }
  // compare/A...B (or A..B): the new side is B. B may itself contain slashes
  // (branch names), so split on the first separator only. compare/<branch>
  // with no separator is GitHub shorthand for default-branch...<branch>, so
  // the whole rest is the head ref.
  const separatorIndex = rest.indexOf('...');
  const head =
    separatorIndex >= 0
      ? rest.slice(separatorIndex + 3)
      : rest.includes('..')
        ? rest.slice(rest.indexOf('..') + 2)
        : rest;
  if (head === '') {
    return null;
  }
  return { owner, repo, ref: head, kind: 'compare' };
}

const HUNK_HEADER_PATTERN = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

interface ParsedHunkLine {
  prefix: ' ' | '-' | '+' | '\\';
  text: string;
}

interface ParsedHunk {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  lines: ParsedHunkLine[];
}

// Reads the `@@` hunks out of a single file's patch text. Returns null if the
// text isn't a well-formed patch (or the hunk bodies don't add up to the
// counts declared in the headers).
export function parsePatchHunks(rawFilePatch: string): ParsedHunk[] | null {
  const lines = rawFilePatch.split('\n');
  const hunks: ParsedHunk[] = [];
  let current: ParsedHunk | null = null;
  for (const [index, line] of lines.entries()) {
    const header = HUNK_HEADER_PATTERN.exec(line);
    if (header != null) {
      current = {
        oldStart: Number.parseInt(header[1]!, 10),
        oldCount: header[2] == null ? 1 : Number.parseInt(header[2], 10),
        newStart: Number.parseInt(header[3]!, 10),
        newCount: header[4] == null ? 1 : Number.parseInt(header[4], 10),
        lines: [],
      };
      hunks.push(current);
      continue;
    }
    if (current == null) {
      continue; // file header lines before the first hunk
    }
    const prefix = line[0];
    if (
      prefix === ' ' ||
      prefix === '-' ||
      prefix === '+' ||
      prefix === '\\'
    ) {
      current.lines.push({ prefix, text: line.slice(1) });
    } else if (line === '' && index === lines.length - 1) {
      // trailing newline at the end of the patch text
    } else {
      return null;
    }
  }
  if (hunks.length === 0) {
    return null;
  }
  for (const hunk of hunks) {
    let oldCount = 0;
    let newCount = 0;
    for (const { prefix } of hunk.lines) {
      if (prefix === ' ' || prefix === '-') oldCount++;
      if (prefix === ' ' || prefix === '+') newCount++;
    }
    if (oldCount !== hunk.oldCount || newCount !== hunk.newCount) {
      return null;
    }
  }
  return hunks;
}

// Rebuilds the old-side file contents from the new-side contents plus the
// patch. Returns null when the patch doesn't apply cleanly to `newContents`
// (i.e. the file on GitHub has drifted from the loaded diff).
export function deriveOldFileContents(
  rawFilePatch: string,
  newContents: string
): string | null {
  const hunks = parsePatchHunks(rawFilePatch);
  if (hunks == null) {
    return null;
  }

  const newHasTrailingNewline = newContents.endsWith('\n');
  const newLines =
    newContents === ''
      ? []
      : (newHasTrailingNewline ? newContents.slice(0, -1) : newContents).split(
          '\n'
        );

  const oldLines: string[] = [];
  let cursor = 0; // 0-based index of the next unconsumed line in newLines
  let oldEndsWithoutNewline = false;
  for (const hunk of hunks) {
    // A zero-count side positions its start on the line *before* the gap.
    const regionStart =
      hunk.newCount === 0 ? hunk.newStart : hunk.newStart - 1;
    if (regionStart < cursor || regionStart > newLines.length) {
      return null;
    }
    // Everything between hunks is unchanged, so it's shared verbatim.
    for (let index = cursor; index < regionStart; index++) {
      oldLines.push(newLines[index]!);
    }
    cursor = regionStart;

    let lastSide: 'old' | 'new' | 'both' | null = null;
    for (const { prefix, text } of hunk.lines) {
      if (prefix === ' ') {
        if (newLines[cursor] !== text) {
          return null;
        }
        oldLines.push(text);
        cursor++;
        lastSide = 'both';
      } else if (prefix === '-') {
        oldLines.push(text);
        lastSide = 'old';
      } else if (prefix === '+') {
        if (newLines[cursor] !== text) {
          return null;
        }
        cursor++;
        lastSide = 'new';
      } else {
        // "\ No newline at end of file" — applies to whichever side(s) the
        // previous line belongs to, and only ever appears on a file's final
        // line, which doubles as a drift check for the new side.
        if (lastSide === 'old' || lastSide === 'both') {
          oldEndsWithoutNewline = true;
        }
        if (lastSide === 'new' || lastSide === 'both') {
          if (cursor !== newLines.length || newHasTrailingNewline) {
            return null;
          }
        }
      }
    }
  }
  for (let index = cursor; index < newLines.length; index++) {
    oldLines.push(newLines[index]!);
  }

  if (oldLines.length === 0) {
    return '';
  }
  // If the shared tail extends past the last hunk, the old file ends exactly
  // like the new one. If the last hunk reaches the new EOF, the old EOF state
  // comes from the marker (its absence means a normal trailing newline).
  const oldHasTrailingNewline = oldEndsWithoutNewline
    ? false
    : cursor < newLines.length
      ? newHasTrailingNewline
      : true;
  return oldLines.join('\n') + (oldHasTrailingNewline ? '\n' : '');
}
