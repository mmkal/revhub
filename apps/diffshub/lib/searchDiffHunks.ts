import type { CodeViewItem } from '@pierre/diffs';

import { isDiffItem } from './isDiffItem';
import type { CommentMetadata } from './types';

export interface DiffSearchMatch {
  itemId: string;
  lineNumber: number;
  side: 'additions' | 'deletions';
}

// Case-insensitive substring search over every line inside the diff hunks, in
// viewer order (items as given, then hunk order, then line order). One match
// per line: navigation is line-granular, so several hits on one line collapse
// into one. Context lines are reported once, on the additions side.
export function searchDiffItems(
  items: readonly CodeViewItem<CommentMetadata>[],
  query: string
): DiffSearchMatch[] {
  const needle = query.toLowerCase();
  if (needle === '') {
    return [];
  }

  const matches: DiffSearchMatch[] = [];
  const lineMatches = (text: string) => text.toLowerCase().includes(needle);
  for (const item of items) {
    if (!isDiffItem(item)) {
      continue;
    }
    const { additionLines, deletionLines, hunks } = item.fileDiff;
    for (const hunk of hunks) {
      let additionLineNumber = hunk.additionStart;
      let deletionLineNumber = hunk.deletionStart;
      for (const content of hunk.hunkContent) {
        if (content.type === 'context') {
          for (let index = 0; index < content.lines; index++) {
            if (lineMatches(additionLines[content.additionLineIndex + index])) {
              matches.push({
                itemId: item.id,
                lineNumber: additionLineNumber,
                side: 'additions',
              });
            }
            additionLineNumber++;
            deletionLineNumber++;
          }
        } else {
          for (let index = 0; index < content.deletions; index++) {
            if (lineMatches(deletionLines[content.deletionLineIndex + index])) {
              matches.push({
                itemId: item.id,
                lineNumber: deletionLineNumber,
                side: 'deletions',
              });
            }
            deletionLineNumber++;
          }
          for (let index = 0; index < content.additions; index++) {
            if (lineMatches(additionLines[content.additionLineIndex + index])) {
              matches.push({
                itemId: item.id,
                lineNumber: additionLineNumber,
                side: 'additions',
              });
            }
            additionLineNumber++;
          }
        }
      }
    }
  }
  return matches;
}
