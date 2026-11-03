import type { DiffLineAnnotation } from '@pierre/diffs';
import type { CodeViewHandle } from '@pierre/diffs/react';

import { classifyCommentLineType } from './classifyCommentLineType';
import {
  githubSideToAnnotationSide,
  reviewCommentKey,
  type ReviewComment,
} from './githubReviewComments';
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

interface ApplyGitHubReviewCommentsInput {
  commentFileByItemId: DiffsHubCommentFileByItemId;
  comments: readonly ReviewComment[];
  // Which diff sides to place comments on. "Diff since commit" views pass
  // ['RIGHT'] only: their LEFT side is the since-commit's tree, not the PR
  // base, so LEFT line numbers would land on the wrong lines.
  sides: readonly ('LEFT' | 'RIGHT')[];
  viewer: CodeViewHandle<CommentMetadata>;
}

export function applyGitHubReviewComments({
  commentFileByItemId,
  comments,
  sides,
  viewer,
}: ApplyGitHubReviewCommentsInput): DiffsHubSavedCommentItem[] {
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
    if (!sides.includes(comment.side)) {
      continue;
    }
    const itemId = pathToItemId.get(comment.path);
    if (itemId == null) {
      continue;
    }

    const item = viewer.getItem(itemId);
    const file = commentFileByItemId.get(itemId);
    if (item == null || file == null || !isDiffItem(item)) {
      continue;
    }

    const side = githubSideToAnnotationSide(comment.side);
    const range = {
      start: comment.line,
      side,
      end: comment.line,
    };
    const key = reviewCommentKey(comment.id);
    const lineType = classifyCommentLineType(item.fileDiff, side, comment.line);
    const annotation: DiffLineAnnotation<CommentMetadata> = {
      side,
      lineNumber: comment.line,
      metadata: {
        kind: 'saved',
        key,
        author: comment.user.login,
        avatarUrl: comment.user.avatarUrl,
        htmlUrl: comment.htmlUrl,
        message: comment.body,
        range,
      },
    };

    const itemAnnotations = annotationsByItemId.get(itemId) || [];
    itemAnnotations.push(annotation);
    annotationsByItemId.set(itemId, itemAnnotations);

    const entry: DiffsHubSavedCommentEntry = {
      author: comment.user.login,
      avatarUrl: comment.user.avatarUrl,
      createdAt: comment.createdAt,
      itemId,
      key,
      lineNumber: comment.line,
      lineType,
      htmlUrl: comment.htmlUrl,
      message: comment.body,
      range,
      side,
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
    const annotationsWithoutGitHub = existingAnnotations.filter(
      (annotation) =>
        !isSavedAnnotation(annotation) ||
        !annotation.metadata.key.startsWith('github-')
    );
    if (
      annotationsWithoutGitHub.length === existingAnnotations.length &&
      annotations.length === 0
    ) {
      continue;
    }
    item.annotations = [...annotationsWithoutGitHub, ...annotations];
    incrementItemVersion(item);
    viewer.updateItem(item);
  }

  return Array.from(sectionsByItemId.values()).sort(
    (left, right) => left.fileOrder - right.fileOrder
  );
}
