import type { DiffsHubSavedCommentItem } from './types';

// 'time': in the order they were written. 'file': by file, then line.
export type CommentOrder = 'time' | 'file';

// Sections arrive in file order (by file, then line), which is how they're
// built and kept up to date. For 'time', the comments are re-sorted oldest
// first and split into runs of consecutive comments on the same file, so a
// file shows up once per run rather than gathering all its comments.
export function orderCommentSections(
  sections: readonly DiffsHubSavedCommentItem[],
  order: CommentOrder
): DiffsHubSavedCommentItem[] {
  if (order === 'file') {
    return [...sections];
  }
  const comments = sections
    .flatMap((section) =>
      section.comments.map((comment) => ({ comment, section }))
    )
    .sort(
      (left, right) =>
        Date.parse(left.comment.createdAt) - Date.parse(right.comment.createdAt)
    );
  const runs: DiffsHubSavedCommentItem[] = [];
  for (const { comment, section } of comments) {
    const run = runs.at(-1);
    if (run != null && run.itemId === section.itemId) {
      run.comments.push(comment);
    } else {
      runs.push({ ...section, comments: [comment] });
    }
  }
  return runs;
}
