import type { DiffLineAnnotation, FileDiffMetadata } from '@pierre/diffs';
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
  range: { start: number; side?: 'additions' | 'deletions'; end: number };
  createdAt: string;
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
}: ApplyLocalCommentsInput): DiffsHubSavedCommentItem[] {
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

  for (const comment of comments) {
    const itemId = pathToItemId.get(comment.path);
    if (itemId == null) {
      continue;
    }

    const item = viewer.getItem(itemId);
    const file = commentFileByItemId.get(itemId);
    if (item == null || file == null || !isDiffItem(item)) {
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
    const annotations = annotationsByItemId.get(itemId) || [];
    const annotationsWithoutLocal = existingAnnotations.filter(
      (annotation) =>
        !isSavedAnnotation(annotation) ||
        !annotation.metadata.key.startsWith(LOCAL_COMMENT_KEY_PREFIX)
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

  return Array.from(sectionsByItemId.values()).sort(
    (left, right) => left.fileOrder - right.fileOrder
  );
}

// Looks up the text of a 1-based line number on one side of a diff. Only
// lines present in the patch (hunk content) are reachable, which is exactly
// where comments can be anchored.
export function getDiffLineText(
  fileDiff: FileDiffMetadata,
  side: 'additions' | 'deletions',
  lineNumber: number
): string | undefined {
  for (const hunk of fileDiff.hunks) {
    const start = side === 'additions' ? hunk.additionStart : hunk.deletionStart;
    const count = side === 'additions' ? hunk.additionCount : hunk.deletionCount;
    if (lineNumber < start || lineNumber >= start + count) {
      continue;
    }
    const lineIndex =
      (side === 'additions' ? hunk.additionLineIndex : hunk.deletionLineIndex) +
      (lineNumber - start);
    const lines =
      side === 'additions' ? fileDiff.additionLines : fileDiff.deletionLines;
    const text = lines[lineIndex];
    return text?.replace(/\n$/, '');
  }
  return undefined;
}

interface FormatLocalCommentsMarkdownInput {
  // What's being reviewed, e.g. "iterate/iterate/compare/main...codex/foo".
  title: string;
  sections: readonly DiffsHubSavedCommentItem[];
  getFileDiff(itemId: string): FileDiffMetadata | undefined;
}

// Renders the review as agent-friendly markdown: `path:line` headings agents
// can grep for, with the anchored line quoted so the comment survives drift.
export function formatLocalCommentsMarkdown({
  title,
  sections,
  getFileDiff,
}: FormatLocalCommentsMarkdownInput): string {
  const parts: string[] = [`Review comments for ${title}`];
  for (const section of sections) {
    const fileDiff = getFileDiff(section.itemId);
    for (const comment of section.comments) {
      const { start, end } = comment.range;
      const lineLabel = start === end ? `${end}` : `${start}-${end}`;
      // Deletion-side line numbers refer to the old version of the file.
      const sideLabel = comment.side === 'deletions' ? ' (old version)' : '';
      const lines = [`### ${section.path}:${lineLabel}${sideLabel}`];
      const lineText =
        fileDiff == null
          ? undefined
          : getDiffLineText(fileDiff, comment.side, comment.lineNumber);
      if (lineText != null && lineText.trim() !== '') {
        lines.push(`> ${lineText.trim()}`);
      }
      lines.push('', comment.message.trim());
      parts.push(lines.join('\n'));
    }
  }
  return parts.join('\n\n') + '\n';
}
