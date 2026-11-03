import {
  cleanLastNewline,
  iterateOverDiff,
  type AnnotationSide,
  type DiffLineAnnotation,
  type FileDiffMetadata,
  type SelectedLineRange,
} from '@pierre/diffs';
import type { CodeViewHandle } from '@pierre/diffs/react';

import { classifyCommentLineType } from './classifyCommentLineType';
import type { SessionUser } from './githubReviewComments';
import { incrementItemVersion } from './incrementItemVersion';
import { insertCommentInLineOrder } from './insertCommentInLineOrder';
import { isDiffItem } from './isDiffItem';
import { isSavedAnnotation } from './isSavedAnnotation';
import type {
  CommentMetadata,
  DiffsHubCommentFileByItemId,
  DiffsHubSavedCommentEntry,
  DiffsHubSavedCommentItem,
} from './types';

// Local comments: line comments on diffs that have no PR to attach GitHub
// review comments to (compare/commit/arbitrary-URL views). They live only in
// this browser's localStorage — the "(local)" author suffix is the signal
// that nothing was posted to a server — and exist to be copied out as
// markdown and pasted to an agent.

export interface LocalComment {
  key: string;
  // File path within the diff (matches DiffsHubCommentSidebarFile.path).
  path: string;
  side: 'additions' | 'deletions';
  lineNumber: number;
  message: string;
  range: SelectedLineRange;
  createdAt: string;
  // Abbreviated git blob oid (from the patch's `index` line) of the file
  // version the comment anchors to: newObjectId for additions-side comments,
  // prevObjectId for deletions-side. Line numbers only stay meaningful while
  // the blob is unchanged, so a mismatch marks the comment outdated — like
  // GitHub's "outdated" review comments, but per file instead of per push.
  anchorOid?: string;
  // The text of the commented range captured at save time, so outdated
  // comments can still quote what they were about. Comments saved before
  // multi-line quoting only hold the range's last line.
  lineText?: string;
  // Set when the comment is marked resolved from the sidebar. Resolved
  // comments leave the diff and Copy as Markdown, so the next copy only has
  // what's still open.
  resolvedAt?: string;
}

export const LOCAL_COMMENT_KEY_PREFIX = 'local-';

export function createLocalCommentKey(): string {
  return `${LOCAL_COMMENT_KEY_PREFIX}${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;
}

// The display name for locally-saved comments. Authorship is derived at
// render/copy time (not stored) so signing in retroactively names your
// earlier local comments.
export function localCommentAuthor(user: SessionUser | null): string {
  return user == null ? '(local)' : `${user.login} (local)`;
}

function getStorageKey(scope: string): string {
  return `diffshub:local-comments:${scope}`;
}

export function loadLocalComments(
  storage: Storage,
  scope: string
): LocalComment[] {
  try {
    const raw = storage.getItem(getStorageKey(scope));
    if (raw == null) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(
      (comment): comment is LocalComment =>
        comment != null &&
        typeof comment === 'object' &&
        typeof (comment as LocalComment).key === 'string' &&
        typeof (comment as LocalComment).path === 'string' &&
        typeof (comment as LocalComment).message === 'string' &&
        typeof (comment as LocalComment).lineNumber === 'number'
    );
  } catch (error) {
    console.warn('Failed to load local comments', error);
    return [];
  }
}

export function saveLocalComments(
  storage: Storage,
  scope: string,
  comments: readonly LocalComment[]
): void {
  try {
    const key = getStorageKey(scope);
    if (comments.length === 0) {
      storage.removeItem(key);
    } else {
      storage.setItem(key, JSON.stringify(comments));
    }
  } catch (error) {
    console.warn('Failed to save local comments', error);
  }
}

// The blob oid the given comment must match in the current diff.
function currentAnchorOid(
  fileDiff: FileDiffMetadata,
  side: 'additions' | 'deletions'
): string | undefined {
  return side === 'deletions' ? fileDiff.prevObjectId : fileDiff.newObjectId;
}

// Whether a stored comment still anchors to the right file version. Oids in
// patches are abbreviated to varying lengths, so compare by prefix. Comments
// or diffs without oids (legacy entries, exotic patch sources) can't be
// verified and get the benefit of the doubt.
export function localCommentMatchesFileDiff(
  comment: LocalComment,
  fileDiff: FileDiffMetadata
): boolean {
  const stored = comment.anchorOid;
  const current = currentAnchorOid(fileDiff, comment.side);
  if (stored == null || current == null) {
    return true;
  }
  return stored.startsWith(current) || current.startsWith(stored);
}

export interface AppliedLocalComments {
  sections: DiffsHubSavedCommentItem[];
  // Comments whose file is gone from the diff or whose file content changed
  // since they were written (line numbers no longer meaningful). Not
  // rendered inline; surfaced in a collapsed sidebar section instead.
  outdatedSections: DiffsHubSavedCommentItem[];
  // Comments marked resolved, outdated or not. Also collapsed in the sidebar.
  resolvedSections: DiffsHubSavedCommentItem[];
}

interface ApplyLocalCommentsInput {
  author: string;
  avatarUrl: string | null;
  commentFileByItemId: DiffsHubCommentFileByItemId;
  comments: readonly LocalComment[];
  viewer: CodeViewHandle<CommentMetadata>;
}

// Attaches stored local comments to the loaded diff items as saved
// annotations, replacing any previously-applied local annotations, and
// returns the sidebar sections. Mirrors applyGitHubReviewComments.
export function applyLocalComments({
  author,
  avatarUrl,
  commentFileByItemId,
  comments,
  viewer,
}: ApplyLocalCommentsInput): AppliedLocalComments {
  const pathToItemId = new Map<string, string>();
  for (const [itemId, file] of commentFileByItemId) {
    if (!pathToItemId.has(file.path)) {
      pathToItemId.set(file.path, itemId);
    }
  }

  const annotationsByItemId = new Map<
    string,
    DiffLineAnnotation<CommentMetadata>[]
  >();
  const sectionsByItemId = new Map<string, DiffsHubSavedCommentItem>();

  const outdated: LocalComment[] = [];
  const resolved: LocalComment[] = [];
  for (const comment of comments) {
    if (comment.resolvedAt != null) {
      resolved.push(comment);
      continue;
    }
    const itemId = pathToItemId.get(comment.path);
    const item = itemId == null ? undefined : viewer.getItem(itemId);
    const file = itemId == null ? undefined : commentFileByItemId.get(itemId);
    if (
      itemId == null ||
      item == null ||
      file == null ||
      !isDiffItem(item) ||
      !localCommentMatchesFileDiff(comment, item.fileDiff)
    ) {
      outdated.push(comment);
      continue;
    }

    const lineType = classifyCommentLineType(
      item.fileDiff,
      comment.side,
      comment.lineNumber
    );
    const annotation: DiffLineAnnotation<CommentMetadata> = {
      side: comment.side,
      lineNumber: comment.lineNumber,
      metadata: {
        kind: 'saved',
        key: comment.key,
        author,
        avatarUrl,
        htmlUrl: null,
        message: comment.message,
        range: comment.range,
      },
    };

    const itemAnnotations = annotationsByItemId.get(itemId) || [];
    itemAnnotations.push(annotation);
    annotationsByItemId.set(itemId, itemAnnotations);

    const entry: DiffsHubSavedCommentEntry = {
      author,
      avatarUrl,
      createdAt: comment.createdAt,
      itemId,
      key: comment.key,
      lineNumber: comment.lineNumber,
      lineType,
      htmlUrl: null,
      message: comment.message,
      range: comment.range,
      side: comment.side,
    };
    const existingSection = sectionsByItemId.get(itemId);
    sectionsByItemId.set(itemId, {
      comments:
        existingSection == null
          ? [entry]
          : insertCommentInLineOrder(existingSection.comments, entry),
      fileOrder: file.fileOrder,
      itemId,
      path: file.path,
    });
  }

  for (const [itemId] of commentFileByItemId) {
    const item = viewer.getItem(itemId);
    if (item == null || !isDiffItem(item)) {
      continue;
    }

    const existingAnnotations = item.annotations || [];
    const annotationsWithoutLocal = existingAnnotations.filter(
      (annotation) =>
        !isSavedAnnotation(annotation) ||
        !annotation.metadata.key.startsWith(LOCAL_COMMENT_KEY_PREFIX)
    );
    // A comment open for editing is a draft with the comment's key. Keep the
    // draft rather than adding the saved copy next to it.
    const draftKeys = new Set(
      annotationsWithoutLocal.map((annotation) => annotation.metadata.key)
    );
    const annotations = (annotationsByItemId.get(itemId) || []).filter(
      (annotation) => !draftKeys.has(annotation.metadata.key)
    );
    if (
      annotationsWithoutLocal.length === existingAnnotations.length &&
      annotations.length === 0
    ) {
      continue;
    }
    item.annotations = [...annotationsWithoutLocal, ...annotations];
    incrementItemVersion(item);
    viewer.updateItem(item);
  }

  return {
    sections: Array.from(sectionsByItemId.values()).sort(
      (left, right) => left.fileOrder - right.fileOrder
    ),
    outdatedSections: buildDisplayOnlySections(
      'outdated',
      outdated,
      author,
      avatarUrl
    ),
    resolvedSections: buildDisplayOnlySections(
      'resolved',
      resolved,
      author,
      avatarUrl
    ),
  };
}

// Groups comments that aren't shown in the diff by file path into the same
// section shape the sidebar renders, in stored (chronological) order. The
// synthetic item ids never match viewer items, so these sections are
// display-only.
function buildDisplayOnlySections(
  kind: 'outdated' | 'resolved',
  comments: readonly LocalComment[],
  author: string,
  avatarUrl: string | null
): DiffsHubSavedCommentItem[] {
  const sectionsByPath = new Map<string, DiffsHubSavedCommentItem>();
  for (const comment of comments) {
    const entry: DiffsHubSavedCommentEntry = {
      author,
      avatarUrl,
      createdAt: comment.createdAt,
      itemId: `${kind}:${comment.path}`,
      key: comment.key,
      lineNumber: comment.lineNumber,
      // 'context' renders a neutral "Line N" label — whether the line was an
      // addition or deletion may be unknowable against the current diff.
      lineType: 'context',
      lineText: comment.lineText,
      htmlUrl: null,
      message: comment.message,
      range: comment.range,
      side: comment.side,
    };
    const section = sectionsByPath.get(comment.path);
    if (section == null) {
      sectionsByPath.set(comment.path, {
        comments: [entry],
        fileOrder: sectionsByPath.size,
        itemId: `${kind}:${comment.path}`,
        path: comment.path,
      });
    } else {
      section.comments.push(entry);
    }
  }
  return Array.from(sectionsByPath.values());
}

interface DiffRow {
  additions?: number;
  deletions?: number;
  text: string;
}

// The diff's rows in unified display order. Context rows have a line number on
// both sides, change rows on one. Unchanged lines between hunks are included
// once the diff has been upgraded to the full file; a partial diff has none.
function getDiffRows(fileDiff: FileDiffMetadata): DiffRow[] {
  const rows: DiffRow[] = [];
  iterateOverDiff({
    diff: fileDiff,
    diffStyle: 'unified',
    expandedHunks: true,
    callback: ({ additionLine, deletionLine }) => {
      const text =
        additionLine != null
          ? fileDiff.additionLines[additionLine.lineIndex]
          : fileDiff.deletionLines[deletionLine.lineIndex];
      rows.push({
        additions: additionLine?.lineNumber,
        deletions: deletionLine?.lineNumber,
        text: cleanLastNewline(text),
      });
    },
  });
  return rows;
}

interface CommentRange {
  range: SelectedLineRange;
  side: AnnotationSide;
}

// The diff rows from a comment's range start to its end. A range records
// where a drag began and ended, so `start` can be the higher line and the two
// ends can be on different sides (a deleted line down to its replacement).
// Comments anchor to the end of their range, so `side` is the end's side.
function getRangeRows(
  fileDiff: FileDiffMetadata,
  { range, side }: CommentRange
): DiffRow[] | undefined {
  const startSide = range.side || side;
  const rows = getDiffRows(fileDiff);
  const startIndex = rows.findIndex((row) => row[startSide] === range.start);
  const endIndex = rows.findIndex((row) => row[side] === range.end);
  if (startIndex === -1 || endIndex === -1) {
    return undefined;
  }
  return rows.slice(
    Math.min(startIndex, endIndex),
    Math.max(startIndex, endIndex) + 1
  );
}

// The text of a comment's whole range, newline-separated. A range on one
// side only covers that side's lines; one across sides covers both.
export function getCommentRangeText(
  fileDiff: FileDiffMetadata,
  comment: CommentRange
): string | undefined {
  const startSide = comment.range.side || comment.side;
  return getRangeRows(fileDiff, comment)
    ?.filter((row) => startSide !== comment.side || row[comment.side] != null)
    .map((row) => row.text)
    .join('\n');
}

// The lines a GitHub-style suggestion would replace: the new version's lines
// in the range. Undefined for comments on a deleted line, which have nothing
// in the new version to replace.
export function getSuggestionText(
  fileDiff: FileDiffMetadata,
  comment: CommentRange
): string | undefined {
  if (comment.side === 'deletions') {
    return undefined;
  }
  return getRangeRows(fileDiff, comment)
    ?.filter((row) => row.additions != null)
    .map((row) => row.text)
    .join('\n');
}

// A ```suggestion block for `text`, fenced with more backticks than any run
// inside it so suggesting changes to markdown doesn't close the block early.
export function formatSuggestionBlock(text: string): string {
  const longestRun = Math.max(
    0,
    ...(text.match(/`+/g) || []).map((run) => run.length)
  );
  const fence = '`'.repeat(Math.max(3, longestRun + 1));
  return `${fence}suggestion\n${text}\n${fence}`;
}

// Renders code as a markdown blockquote, minus the indent all its lines share.
function formatQuote(text: string): string {
  const lines = text.split('\n').map((line) => line.trimEnd());
  const indent = Math.min(
    ...lines
      .filter((line) => line !== '')
      .map((line) => line.length - line.trimStart().length)
  );
  return lines
    .map((line) => (line === '' ? '>' : `> ${line.slice(indent)}`))
    .join('\n');
}

interface FormatLocalCommentsMarkdownInput {
  // In the order to list them; see orderCommentSections.
  sections: readonly DiffsHubSavedCommentItem[];
  getFileDiff(itemId: string): FileDiffMetadata | undefined;
  // Written against earlier versions of the files (line numbers may be off).
  outdated: boolean;
}

// Renders the review as agent-friendly markdown: `path:line` headings agents
// can grep for, with the commented lines quoted so the comment survives drift.
// `### path:line` headings look like GitHub review comments, and agents went
// looking for them on the PR (more so when a header named the PR), so the
// header says plainly that this message is the only copy.
export function formatLocalCommentsMarkdown({
  sections,
  getFileDiff,
  outdated,
}: FormatLocalCommentsMarkdownInput): string {
  const header = [
    "Code review comments I wrote in a local diff viewer. They aren't on GitHub or anywhere else, so there's nothing to reply to or resolve: this message is the only copy.",
  ];
  if (outdated) {
    header.push(
      'They were written against earlier versions of these files, so line numbers may have shifted.'
    );
  }
  const parts: string[] = [header.join(' ')];
  for (const section of sections) {
    const fileDiff = getFileDiff(section.itemId);
    for (const comment of section.comments) {
      const start = Math.min(comment.range.start, comment.range.end);
      const end = Math.max(comment.range.start, comment.range.end);
      const lineLabel = start === end ? `${end}` : `${start}-${end}`;
      // Deletion-side line numbers refer to the old version of the file.
      const sideLabel = comment.side === 'deletions' ? ' (old version)' : '';
      const lines = [`### ${section.path}:${lineLabel}${sideLabel}`];
      const lineText =
        (fileDiff == null
          ? undefined
          : getCommentRangeText(fileDiff, comment)) || comment.lineText;
      if (lineText != null && lineText.trim() !== '') {
        lines.push(formatQuote(lineText));
      }
      lines.push('', comment.message.trim());
      parts.push(lines.join('\n'));
    }
  }
  return parts.join('\n\n') + '\n';
}
