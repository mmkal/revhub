// Support for the "Whitespace" display setting: change pairs that differ
// only in whitespace (git diff -w semantics: lines compare equal with every
// whitespace character removed) are rewritten into context lines in the raw
// patch text before parsing, so the viewer, stats, and comment anchoring all
// see them as unchanged. Rewriting the patch text (rather than the parsed
// structures) keeps every downstream consumer consistent for free.

export type WhitespaceMode = 'auto' | 'show' | 'hide';

// Extensions where whitespace is not semantically significant, so hiding
// whitespace-only changes in "auto" mode is safe. Deliberately excludes
// indentation-sensitive languages (python, yaml, haml/slim/pug/sass,
// makefiles), markdown (trailing double-space is a hard break), and shell
// (heredocs).
const WHITESPACE_INSENSITIVE_EXTENSIONS = new Set([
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
  'css',
  'scss',
  'less',
  'html',
  'htm',
  'xml',
  'svg',
  'vue',
  'svelte',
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
  'rb',
  'lua',
  'dart',
  'zig',
  'sql',
  'prisma',
  'proto',
  'graphql',
  'gql',
]);

export function isWhitespaceInsensitivePath(path: string): boolean {
  const dotIndex = path.lastIndexOf('.');
  if (dotIndex === -1) {
    return false;
  }
  return WHITESPACE_INSENSITIVE_EXTENSIONS.has(
    path.slice(dotIndex + 1).toLowerCase()
  );
}

const WHITESPACE_PATTERN = /\s+/g;

const HUNK_HEADER_PREFIX = '@@ ';
const NEW_FILE_HEADER_PREFIX = '+++ ';

// Rewrites a raw patch (one file's text or a whole multi-file patch) so that
// -/+ line pairs equal under whitespace-insensitive comparison become plain
// context lines, using the addition-side text (so later re-parses against
// fetched new-side file contents — hunk expansion — still line up). Hunks
// left with no changes at all are dropped; hunk headers never need
// rewriting because a converted pair counts one line on each side either
// way. Runs containing "\ No newline at end of file" markers are left
// untouched — EOF-newline differences are exactly whitespace, but the
// bookkeeping isn't worth the rarity.
export function stripWhitespaceOnlyChanges(
  patchText: string,
  mode: WhitespaceMode
): string {
  if (mode === 'show') {
    return patchText;
  }
  const lines = patchText.split('\n');
  const output: string[] = [];
  let index = 0;
  let currentFileEligible = mode === 'hide';

  while (index < lines.length) {
    const line = lines[index]!;
    if (line.startsWith(NEW_FILE_HEADER_PREFIX)) {
      // "+++ b/path/to/file" (or "+++ /dev/null"). Decides eligibility for
      // the hunks that follow in auto mode.
      const newPath = line.slice(NEW_FILE_HEADER_PREFIX.length).trim();
      const path = newPath.startsWith('b/') ? newPath.slice(2) : newPath;
      currentFileEligible =
        mode === 'hide' || isWhitespaceInsensitivePath(path);
      output.push(line);
      index++;
      continue;
    }
    if (!line.startsWith(HUNK_HEADER_PREFIX) || !currentFileEligible) {
      output.push(line);
      index++;
      continue;
    }

    // Collect the hunk body: everything until the next hunk header or
    // non-hunk (file metadata) line.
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
        // A trailing empty string from the final newline split isn't hunk
        // content; stop so it flows through the outer loop untouched.
        if (bodyLine === '' && index === lines.length - 1) {
          break;
        }
        body.push(bodyLine);
        index++;
      } else {
        break;
      }
    }

    const transformed = transformHunkBody(body);
    if (transformed.some((l) => l[0] === '-' || l[0] === '+')) {
      output.push(headerLine, ...transformed);
    }
    // else: the hunk became pure context — drop it (header and body).
  }
  return output.join('\n');
}

// Rewrites one hunk body by aligning the old-side line sequence (context +
// deletions, in order) against the new-side sequence (context + additions)
// with an LCS over whitespace-stripped text. Aligned pairs become context;
// the rest stay changes. Whole-sequence alignment matters: the differ often
// anchors on duplicated "furniture" lines (blank jsdoc separators, braces),
// splitting what is semantically one whitespace-only region into interleaved
// change runs that no run-local pairing can reconnect. Order preservation
// keeps real moves visible — a moved line can only match at one position.
function transformHunkBody(body: string[]): string[] {
  // EOF-newline markers make pair conversion lossy; leave such hunks alone.
  if (body.some((line) => line[0] === '\\')) {
    return body;
  }

  interface SideLine {
    text: string;
    stripped: string;
    original: string;
  }
  const oldSide: SideLine[] = [];
  const newSide: SideLine[] = [];
  for (const line of body) {
    const first = line[0];
    const text = line.slice(1);
    const entry: SideLine = {
      text,
      stripped: text.replace(WHITESPACE_PATTERN, ''),
      original: line,
    };
    if (first === '-') {
      oldSide.push(entry);
    } else if (first === '+') {
      newSide.push(entry);
    } else {
      // Context lines join both sequences as the same object, so a matched
      // pair of them can be recognized and re-emitted byte-for-byte.
      oldSide.push(entry);
      newSide.push(entry);
    }
  }

  const oldCount = oldSide.length;
  const newCount = newSide.length;
  // The DP table is O(old × new); truly enormous hunks (minified bundles)
  // aren't worth quadratic work — leave them as-is.
  if (oldCount * newCount > 4_000_000) {
    return body;
  }

  const width = newCount + 1;
  const lengths = new Uint32Array((oldCount + 1) * width);
  for (let o = oldCount - 1; o >= 0; o--) {
    for (let n = newCount - 1; n >= 0; n--) {
      lengths[o * width + n] =
        oldSide[o]!.stripped === newSide[n]!.stripped
          ? lengths[(o + 1) * width + n + 1]! + 1
          : Math.max(lengths[(o + 1) * width + n]!, lengths[o * width + n + 1]!);
    }
  }

  const result: string[] = [];
  let o = 0;
  let n = 0;
  while (o < oldCount && n < newCount) {
    const oldLine = oldSide[o]!;
    const newLine = newSide[n]!;
    if (oldLine.stripped === newLine.stripped) {
      // Same object means an untouched context pair: keep its exact bytes.
      // Otherwise emit context with the addition-side text so later
      // re-parses against fetched new-side contents (hunk expansion) align.
      result.push(oldLine === newLine ? oldLine.original : ` ${newLine.text}`);
      o++;
      n++;
    } else if (lengths[(o + 1) * width + n]! >= lengths[o * width + n + 1]!) {
      // Unmatched lines are always emitted as changes — even original
      // context lines. A context entry the LCS matched against the *other*
      // side's change leaves its own twin unpaired, and re-emitting that
      // twin as context would consume a line the opposite side doesn't
      // have, corrupting the hunk's counts.
      result.push(`-${oldLine.text}`);
      o++;
    } else {
      result.push(`+${newLine.text}`);
      n++;
    }
  }
  for (; o < oldCount; o++) {
    result.push(`-${oldSide[o]!.text}`);
  }
  for (; n < newCount; n++) {
    result.push(`+${newSide[n]!.text}`);
  }
  return result;
}
