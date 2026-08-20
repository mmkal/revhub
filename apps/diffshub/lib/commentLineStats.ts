import type { FileDiffMetadata } from '@pierre/diffs';

// Heuristic counter for changed lines that are comment-only, powering the
// "Exclude comments" toggle in the Diff Stats panel. Comment syntax is keyed
// off the file extension and lines are classified with a small scanner that
// tracks block-comment state per diff side within each hunk. Known limits
// (accepted — this feeds a rough complexity signal, nothing load-bearing):
// - Comment markers inside string literals read as comments ("http://…" is
//   fine because the scanner sees code first, but `x = "# not a comment"` on
//   its own line after `#` languages would miscount — rare in practice).
// - A hunk that starts mid-block-comment can't know it; JSDoc-style `* …`
//   continuation lines are still caught for /* */ languages.
export interface CommentLineStats {
  commentAddedLines: number;
  commentDeletedLines: number;
}

const ZERO_STATS: CommentLineStats = {
  commentAddedLines: 0,
  commentDeletedLines: 0,
};

// Comment scans run once per file per load, but the same FileDiffMetadata is
// walked again whenever groups recompute — cache per diff object.
const statsCache = new WeakMap<FileDiffMetadata, CommentLineStats>();

export function getCommentLineStats(
  fileDiff: FileDiffMetadata
): CommentLineStats {
  const cached = statsCache.get(fileDiff);
  if (cached != null) {
    return cached;
  }

  const syntax = getCommentSyntax(fileDiff.name);
  if (syntax == null) {
    statsCache.set(fileDiff, ZERO_STATS);
    return ZERO_STATS;
  }

  let commentAddedLines = 0;
  let commentDeletedLines = 0;
  const additionState: ScanState = { inBlock: null };
  const deletionState: ScanState = { inBlock: null };
  for (const hunk of fileDiff.hunks) {
    // Unseen lines sit between hunks, so block-comment state cannot carry
    // across the gap.
    additionState.inBlock = null;
    deletionState.inBlock = null;
    for (const content of hunk.hunkContent) {
      if (content.type === 'context') {
        for (let index = 0; index < content.lines; index++) {
          scanLine(
            fileDiff.additionLines[content.additionLineIndex + index],
            syntax,
            additionState
          );
          scanLine(
            fileDiff.deletionLines[content.deletionLineIndex + index],
            syntax,
            deletionState
          );
        }
      } else {
        for (let index = 0; index < content.deletions; index++) {
          if (
            scanLine(
              fileDiff.deletionLines[content.deletionLineIndex + index],
              syntax,
              deletionState
            )
          ) {
            commentDeletedLines++;
          }
        }
        for (let index = 0; index < content.additions; index++) {
          if (
            scanLine(
              fileDiff.additionLines[content.additionLineIndex + index],
              syntax,
              additionState
            )
          ) {
            commentAddedLines++;
          }
        }
      }
    }
  }

  const stats = { commentAddedLines, commentDeletedLines };
  statsCache.set(fileDiff, stats);
  return stats;
}

interface BlockDelimiter {
  open: string;
  close: string;
}

interface CommentSyntax {
  line: string[];
  block: BlockDelimiter[];
  // Treat `* …` / `*/` lines as comment continuations even without an open
  // block in scanner state (JSDoc bodies whose `/*` sits above the hunk).
  starContinuation?: boolean;
}

interface ScanState {
  inBlock: BlockDelimiter | null;
}

// Returns true when the line holds comment content and nothing else. Blank
// lines are not comments. Always advances block-comment state, including on
// code lines that open a block (`foo(); /* trailing`).
function scanLine(
  text: string,
  syntax: CommentSyntax,
  state: ScanState
): boolean {
  if (state.inBlock == null && syntax.starContinuation === true) {
    const trimmed = text.trimStart();
    if (trimmed === '*' || trimmed.startsWith('* ')) {
      return true;
    }
    if (trimmed.startsWith('*/')) {
      const rest = trimmed.slice('*/'.length);
      return rest.trim() === '' ? true : scanLine(rest, syntax, state);
    }
  }

  let pos = 0;
  let sawCode = false;
  let sawComment = false;
  while (pos < text.length) {
    if (state.inBlock != null) {
      sawComment = true;
      const closeIndex = text.indexOf(state.inBlock.close, pos);
      if (closeIndex === -1) {
        pos = text.length;
        break;
      }
      pos = closeIndex + state.inBlock.close.length;
      state.inBlock = null;
      continue;
    }

    // Parsed diff lines keep their trailing newline, so \n\r are whitespace.
    const char = text[pos];
    if (char === ' ' || char === '\t' || char === '\n' || char === '\r') {
      pos++;
      continue;
    }
    const block = syntax.block.find((delimiter) =>
      text.startsWith(delimiter.open, pos)
    );
    if (block != null) {
      sawComment = true;
      state.inBlock = block;
      pos += block.open.length;
      continue;
    }
    if (syntax.line.some((prefix) => text.startsWith(prefix, pos))) {
      sawComment = true;
      pos = text.length;
      break;
    }
    sawCode = true;
    pos++;
  }

  // An empty line inside an open block comment still counts as comment.
  if (text.trim() === '' && state.inBlock != null) {
    return true;
  }
  return sawComment && !sawCode;
}

const C_LIKE: CommentSyntax = {
  line: ['//'],
  block: [{ open: '/*', close: '*/' }],
  starContinuation: true,
};
const HASH: CommentSyntax = { line: ['#'], block: [] };
const HTML: CommentSyntax = {
  line: [],
  block: [{ open: '<!--', close: '-->' }],
};
const DOUBLE_DASH_SQL: CommentSyntax = {
  line: ['--'],
  block: [{ open: '/*', close: '*/' }],
  starContinuation: true,
};
const CSS: CommentSyntax = {
  line: [],
  block: [{ open: '/*', close: '*/' }],
  starContinuation: true,
};
const SEMICOLON: CommentSyntax = { line: [';'], block: [] };
const PERCENT: CommentSyntax = { line: ['%'], block: [] };

const SYNTAX_BY_EXTENSION: Record<string, CommentSyntax> = {
  // prettier-ignore
  ...fromExtensions(C_LIKE, ['js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs', 'mts', 'cts', 'c', 'h', 'cpp', 'cc', 'cxx', 'hpp', 'hh', 'cs', 'java', 'kt', 'kts', 'scala', 'swift', 'go', 'rs', 'dart', 'groovy', 'm', 'mm', 'proto', 'jsonc', 'json5', 'scss', 'less', 'sass']),
  // prettier-ignore
  ...fromExtensions(HASH, ['py', 'rb', 'sh', 'bash', 'zsh', 'fish', 'yml', 'yaml', 'toml', 'r', 'pl', 'pm', 'ex', 'exs', 'tf', 'tfvars', 'mk', 'cmake', 'nix', 'jl', 'gemspec', 'rake']),
  ...fromExtensions(HTML, ['html', 'htm', 'xml', 'svg', 'md', 'markdown', 'mdx', 'vue', 'svelte', 'astro']),
  ...fromExtensions(SEMICOLON, ['clj', 'cljs', 'cljc', 'edn', 'lisp', 'el', 'scm']),
  ...fromExtensions(PERCENT, ['tex', 'erl', 'hrl']),
  sql: DOUBLE_DASH_SQL,
  css: CSS,
  php: { ...C_LIKE, line: ['//', '#'] },
  lua: { line: ['--'], block: [{ open: '--[[', close: ']]' }] },
  hs: { line: ['--'], block: [{ open: '{-', close: '-}' }] },
  elm: { line: ['--'], block: [{ open: '{-', close: '-}' }] },
  ini: { line: ['#', ';'], block: [] },
  ps1: { line: ['#'], block: [{ open: '<#', close: '#>' }] },
  psm1: { line: ['#'], block: [{ open: '<#', close: '#>' }] },
};

const SYNTAX_BY_FILENAME: Record<string, CommentSyntax> = {
  dockerfile: HASH,
  makefile: HASH,
  gemfile: HASH,
  rakefile: HASH,
  '.gitignore': HASH,
  '.gitattributes': HASH,
  '.env': HASH,
};

function fromExtensions(
  syntax: CommentSyntax,
  extensions: string[]
): Record<string, CommentSyntax> {
  return Object.fromEntries(extensions.map((extension) => [extension, syntax]));
}

function getCommentSyntax(path: string): CommentSyntax | undefined {
  const basename = (path.split('/').pop() || '').toLowerCase();
  const byFilename = SYNTAX_BY_FILENAME[basename];
  if (byFilename != null) {
    return byFilename;
  }
  const dotIndex = basename.lastIndexOf('.');
  if (dotIndex <= 0) {
    return undefined;
  }
  return SYNTAX_BY_EXTENSION[basename.slice(dotIndex + 1)];
}
