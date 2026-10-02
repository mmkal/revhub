// Support for the "Mechanical" display setting: changes that carry no
// reviewable intent — file renames, a path string swapped for another path
// string (imports, YAML paths, globs, comments mentioning a file), edits to
// comment lines, markdown prose, lockfiles — are stripped from the raw patch
// text before parsing. Whole files with nothing left to show are dropped, so
// a 285-file "move apps/ to packages/" PR collapses to the handful of files
// that actually changed behaviour. Rewriting the patch text keeps the file
// tree, stats, tab counts and comment anchoring consistent for free.
//
// Unlike stripWhitespaceOnlyChanges, this works on whole change runs (a
// maximal block of -/+ lines) rather than line pairs, so a path swap that
// Prettier then re-wrapped across several lines still counts. A mechanical
// run is cut out by splitting its hunk in two around it, each half with a
// correct @@ header, exactly as if the diff had been generated with less
// context — line numbers stay true to the real files. Halves left with no
// changes are dropped.
//
// Prototype heuristics, deliberately generic (no rename map needed, so the
// streaming loader keeps working file by file):
//
//   1. Paths. A run is mechanical if its old and new text are equal once
//      every slash-containing token is masked and all whitespace removed.
//      Covers `import x from '../a/b'`, `working-directory: apps/dash`,
//      `- packages/dash/**`, `file:///apps/x/`, and a comment naming a file.
//   2. Comments. A run whose old lines and new lines are all comments is a
//      comment rewrite. Pure comment additions/removals stay visible (new
//      information rather than a rewording).
//   3. Markdown and lockfiles are dropped outright.
//   4. Pure renames (no hunks, or none left after 1–3) are dropped.

export type MechanicalMode = 'show' | 'hide';

const MARKDOWN_EXTENSIONS = new Set(['md', 'mdx', 'markdown']);

// Any run of non-delimiter characters that contains a slash: relative and
// absolute paths, globs, `file:///` and `https://` URLs, `@scope/pkg`. Spicy
// on purpose — a route string changing from `/api/a` to `/api/b` masks too.
const PATH_TOKEN_PATTERN = /[^\s'"`()[\]<>,;]*\/[^\s'"`()[\]<>,;]*/g;
const PATH_PLACEHOLDER = '\u0000';
const WHITESPACE_PATTERN = /\s+/g;
// After whitespace removal, a Prettier trailing comma is `,}` / `,]` / `,)`.
const TRAILING_COMMA_PATTERN = /,([}\])])/g;
const LOCKFILE_BASENAMES = [
  'pnpm-lock.yaml',
  'package-lock.json',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
  'cargo.lock',
  'poetry.lock',
  'uv.lock',
  'gemfile.lock',
  'composer.lock',
  'go.sum',
];

const HUNK_HEADER_PREFIX = '@@ ';
const NEW_FILE_HEADER_PREFIX = '+++ ';
const RENAME_TO_PREFIX = 'rename to ';
const FILE_BOUNDARY = 'diff --git ';

export function stripMechanicalChanges(
  patchText: string,
  mode: MechanicalMode
): string {
  if (mode === 'show') {
    return patchText;
  }
  // Split into per-file sections on `diff --git` boundaries. Text before the
  // first boundary (commit metadata in `format-patch` output, or the whole
  // thing for a non-git diff) is a section that can't be dropped.
  const boundaries: number[] = [];
  if (patchText.startsWith(FILE_BOUNDARY)) {
    boundaries.push(0);
  }
  let searchFrom = 0;
  for (;;) {
    const found = patchText.indexOf(`\n${FILE_BOUNDARY}`, searchFrom);
    if (found === -1) {
      break;
    }
    boundaries.push(found + 1);
    searchFrom = found + 1;
  }
  const sections: string[] = [];
  let sectionStart = 0;
  for (const boundary of boundaries) {
    if (boundary > sectionStart) {
      sections.push(patchText.slice(sectionStart, boundary));
    }
    sectionStart = boundary;
  }
  sections.push(patchText.slice(sectionStart));

  const output: string[] = [];
  for (const section of sections) {
    const isFile = section.startsWith(FILE_BOUNDARY);
    const rewritten = isFile ? rewriteFileSection(section) : section;
    if (rewritten != null) {
      output.push(rewritten);
    }
  }
  return output.join('');
}

// Returns the rewritten section, or null to drop the file entirely.
function rewriteFileSection(section: string): string | null {
  const lines = section.split('\n');
  let path = '';
  let isRename = false;
  for (const line of lines) {
    if (line.startsWith(NEW_FILE_HEADER_PREFIX)) {
      const newPath = line.slice(NEW_FILE_HEADER_PREFIX.length).trim();
      path = newPath.startsWith('b/') ? newPath.slice(2) : newPath;
    } else if (line.startsWith(RENAME_TO_PREFIX)) {
      isRename = true;
      if (path === '') {
        path = line.slice(RENAME_TO_PREFIX.length).trim();
      }
    } else if (line.startsWith(HUNK_HEADER_PREFIX)) {
      break;
    }
  }
  if (isMarkdownPath(path) || isLockfilePath(path)) {
    return null;
  }
  const commentMarkers = getCommentMarkers(path);

  const output: string[] = [];
  let index = 0;
  let hunkCount = 0;
  let keptHunkCount = 0;
  while (index < lines.length) {
    const line = lines[index]!;
    if (!line.startsWith(HUNK_HEADER_PREFIX)) {
      output.push(line);
      index++;
      continue;
    }
    hunkCount++;
    const headerLine = line;
    index++;
    const body: string[] = [];
    while (index < lines.length) {
      const bodyLine = lines[index]!;
      const first = bodyLine[0];
      if (
        first === ' ' ||
        first === '-' ||
        first === '+' ||
        first === '\\' ||
        bodyLine === ''
      ) {
        if (bodyLine === '' && index === lines.length - 1) {
          break;
        }
        body.push(bodyLine);
        index++;
      } else {
        break;
      }
    }
    const pieces = splitHunk(headerLine, body, commentMarkers);
    keptHunkCount += pieces.length;
    for (const piece of pieces) {
      output.push(...piece);
    }
  }

  if (keptHunkCount === 0 && (hunkCount > 0 || isRename)) {
    return null;
  }
  return output.join('\n');
}

function isLockfilePath(path: string): boolean {
  const basename = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
  return LOCKFILE_BASENAMES.some((name) => basename.startsWith(name));
}

function isMarkdownPath(path: string): boolean {
  const dotIndex = path.lastIndexOf('.');
  return (
    dotIndex !== -1 &&
    MARKDOWN_EXTENSIONS.has(path.slice(dotIndex + 1).toLowerCase())
  );
}

const HASH_COMMENT_EXTENSIONS = new Set([
  'yml',
  'yaml',
  'toml',
  'sh',
  'bash',
  'zsh',
  'py',
  'rb',
  'pl',
  'r',
  'ini',
  'conf',
  'cfg',
  'env',
  'sky',
  'bzl',
  'gitignore',
  'gitattributes',
  'dockerignore',
  'txt',
]);
const HASH_COMMENT_BASENAMES = new Set([
  'dockerfile',
  'makefile',
  'justfile',
  'build',
  'workspace',
]);
const SLASH_COMMENT_EXTENSIONS = new Set([
  'js',
  'jsx',
  'mjs',
  'cjs',
  'ts',
  'tsx',
  'mts',
  'cts',
  'json',
  'jsonc',
  'json5',
  'c',
  'h',
  'cc',
  'cpp',
  'cxx',
  'hh',
  'hpp',
  'cs',
  'java',
  'kt',
  'kts',
  'scala',
  'go',
  'rs',
  'swift',
  'php',
  'dart',
  'zig',
  'proto',
  'graphql',
  'gql',
  'css',
  'scss',
  'less',
  'prisma',
]);
const MARKUP_COMMENT_EXTENSIONS = new Set([
  'html',
  'htm',
  'xml',
  'svg',
  'vue',
  'svelte',
]);
const DASH_COMMENT_EXTENSIONS = new Set(['sql', 'lua', 'hs']);

// Line-start markers that mean "this whole line is a comment" for the file's
// language. A `*` continuation line counts for block-comment languages.
function getCommentMarkers(path: string): string[] {
  const slashIndex = path.lastIndexOf('/');
  const basename = path.slice(slashIndex + 1).toLowerCase();
  const dotIndex = basename.lastIndexOf('.');
  const extension = dotIndex === -1 ? '' : basename.slice(dotIndex + 1);
  if (HASH_COMMENT_BASENAMES.has(basename)) {
    return ['#'];
  }
  if (HASH_COMMENT_EXTENSIONS.has(extension)) {
    return ['#'];
  }
  if (SLASH_COMMENT_EXTENSIONS.has(extension)) {
    return ['//', '/*', '*', '{/*'];
  }
  if (MARKUP_COMMENT_EXTENSIONS.has(extension)) {
    return ['<!--', '-->', '//', '/*', '*'];
  }
  if (DASH_COMMENT_EXTENSIONS.has(extension)) {
    return ['--'];
  }
  return ['//', '/*', '*', '#'];
}

function isCommentLine(text: string, markers: string[]): boolean {
  const trimmed = text.trimStart();
  if (trimmed === '') {
    return false;
  }
  return markers.some((marker) => trimmed.startsWith(marker));
}

function normalizeRun(lines: string[]): string {
  return lines
    .join('\n')
    .replace(PATH_TOKEN_PATTERN, PATH_PLACEHOLDER)
    .replace(WHITESPACE_PATTERN, '')
    .replace(TRAILING_COMMA_PATTERN, '$1');
}

const HUNK_HEADER_PATTERN = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/;

interface HunkPiece {
  oldStart: number;
  newStart: number;
  lines: string[];
}

// Walks one hunk, cutting out mechanical change runs. Returns zero or more
// replacement hunks (each as header + body lines), every one with a correct
// header and at least one real change.
function splitHunk(
  headerLine: string,
  body: string[],
  commentMarkers: string[]
): string[][] {
  const header = HUNK_HEADER_PATTERN.exec(headerLine);
  // EOF-newline markers make line accounting lossy; leave such hunks alone.
  if (header == null || body.some((line) => line[0] === '\\')) {
    return [[headerLine, ...body]];
  }
  // Whole-hunk check first: git sometimes anchors on a shared `{` or `}`
  // line, splitting one re-wrapped path swap across two runs that don't
  // match on their own but do as a whole.
  const oldSide = body.filter((l) => l[0] !== '+').map((l) => l.slice(1));
  const newSide = body.filter((l) => l[0] !== '-').map((l) => l.slice(1));
  if (
    oldSide.length !== body.length &&
    normalizeRun(oldSide) === normalizeRun(newSide)
  ) {
    return [];
  }
  const trailer = header[3]!;
  let oldLine = Number(header[1]);
  let newLine = Number(header[2]);

  const pieces: HunkPiece[] = [];
  let piece: HunkPiece = { oldStart: oldLine, newStart: newLine, lines: [] };

  let index = 0;
  while (index < body.length) {
    const line = body[index]!;
    const first = line[0];
    if (first !== '-' && first !== '+') {
      piece.lines.push(line);
      oldLine++;
      newLine++;
      index++;
      continue;
    }
    // A change run: every consecutive -/+ line.
    const removed: string[] = [];
    const added: string[] = [];
    const runStart = index;
    while (index < body.length) {
      const runLine = body[index]!;
      if (runLine[0] === '-') {
        removed.push(runLine.slice(1));
      } else if (runLine[0] === '+') {
        added.push(runLine.slice(1));
      } else {
        break;
      }
      index++;
    }
    const runLines = body.slice(runStart, index);
    if (isMechanicalRun(removed, added, commentMarkers)) {
      // Cut it out: end the current hunk before the run, then start the next
      // one after it at the real line numbers.
      const before = piece;
      oldLine += removed.length;
      newLine += added.length;
      piece = { oldStart: oldLine, newStart: newLine, lines: [] };
      if (before.lines.some((l) => l[0] === '-' || l[0] === '+')) {
        pieces.push(before);
      }
    } else {
      piece.lines.push(...runLines);
      oldLine += removed.length;
      newLine += added.length;
    }
  }
  if (piece.lines.some((l) => l[0] === '-' || l[0] === '+')) {
    pieces.push(piece);
  }

  return pieces.map(({ oldStart, newStart, lines }) => {
    let oldCount = 0;
    let newCount = 0;
    for (const l of lines) {
      if (l[0] !== '+') oldCount++;
      if (l[0] !== '-') newCount++;
    }
    // git's convention for an empty side: the line *before* the insertion.
    const oldStartText = oldCount === 0 ? Math.max(0, oldStart - 1) : oldStart;
    const newStartText = newCount === 0 ? Math.max(0, newStart - 1) : newStart;
    return [
      `@@ -${oldStartText},${oldCount} +${newStartText},${newCount} @@${trailer}`,
      ...lines,
    ];
  });
}

function isMechanicalRun(
  removed: string[],
  added: string[],
  commentMarkers: string[]
): boolean {
  if (removed.length === 0 || added.length === 0) {
    return false;
  }
  if (normalizeRun(removed) === normalizeRun(added)) {
    return true;
  }
  return (
    removed.every((text) => isCommentLine(text, commentMarkers)) &&
    added.every((text) => isCommentLine(text, commentMarkers))
  );
}
