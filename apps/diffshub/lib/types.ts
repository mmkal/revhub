import type { AnnotationSide, SelectedLineRange } from '@pierre/diffs';
import type { FileTreeGitStatusPatch, GitStatusEntry } from '@pierre/trees';

export type ViewerLoadState =
  | 'fetching'
  | 'streaming'
  | 'parsing'
  | 'ready'
  | 'error';

export interface SavedCommentMetadata {
  kind: 'saved';
  key: string;
  author: string;
  avatarUrl: string | null;
  htmlUrl: string | null;
  message: string;
  range: SelectedLineRange;
}

export interface DraftCommentMetadata {
  kind: 'draft';
  key: string;
  message: string;
  range: SelectedLineRange;
}

export type CommentMetadata = SavedCommentMetadata | DraftCommentMetadata;

export interface DiffsHubCommentSidebarFile {
  fileOrder: number;
  path: string;
}

export type DiffsHubCommentFileByItemId = ReadonlyMap<
  string,
  DiffsHubCommentSidebarFile
>;

// Whether the line the comment is anchored to is a real addition/deletion or
// an unchanged context line shown in the diff. Tracked so the sidebar can
// render "Line N" without a misleading + / - sigil for context lines.
export type CommentLineType = 'change' | 'context';

export interface DiffsHubSavedCommentEvent {
  author: string;
  avatarUrl: string | null;
  // ISO timestamp, for listing comments in the order they were written.
  createdAt: string;
  itemId: string;
  key: string;
  lineNumber: number;
  lineType: CommentLineType;
  htmlUrl: string | null;
  message: string;
  range: SelectedLineRange;
  side: AnnotationSide;
}

export interface DiffsHubDraftCommentSaveInput {
  itemId: string;
  key: string;
  lineNumber: number;
  lineType: CommentLineType;
  message: string;
  range: SelectedLineRange;
  side: AnnotationSide;
}

export interface DiffsHubDraftCommentSaveResult {
  author: string;
  avatarUrl: string | null;
  createdAt: string;
  htmlUrl: string | null;
  key: string;
  message: string;
}

export interface DiffsHubDeletedCommentEvent {
  itemId: string;
  key: string;
}

export interface DiffsHubSavedCommentEntry {
  author: string;
  avatarUrl: string | null;
  createdAt: string;
  itemId: string;
  key: string;
  lineNumber: number;
  lineType: CommentLineType;
  // The commented range's text as captured when the comment was written. Only
  // set for local comments whose file has since changed (outdated), where
  // the current diff can no longer supply it.
  lineText?: string;
  htmlUrl: string | null;
  message: string;
  range: SelectedLineRange;
  side: AnnotationSide;
}

export interface DiffsHubSavedCommentItem {
  comments: DiffsHubSavedCommentEntry[];
  fileOrder: number;
  itemId: string;
  path: string;
}

// The fully pre-computed input this tree needs for a given fetch. It is built
// once at fetch time by snapshotDiffsHubTreeSource and stored alongside the
// viewer items, so later per-item annotation updates do not feed into the
// tree and do not cause it to rebuild.
//
// Streamed publishes link successive snapshots through `previousSource` so the
// tree consumer can recognize append-only growth and apply the delta as
// `model.batch` adds instead of rebuilding the entire path store. The link is
// present only on snapshots that share the same underlying accumulator; the
// initial publish and any non-streamed source leave it undefined and force a
// full reset.
//
// `paths` and `pathToItemId` may alias the live accumulator state for
// streamed sources, so consumers must treat them as read-only and must use
// `pathCount` (captured at snapshot time) as the exclusive upper bound when
// iterating `paths`. The `readonly` markers and ReadonlyMap type enforce the
// read-only side; pathCount is what keeps later in-place growth invisible to
// this snapshot.
export interface DiffsHubFileTreeSource {
  gitStatus: readonly GitStatusEntry[];
  gitStatusPatch?: FileTreeGitStatusPatch;
  pathCount: number;
  paths: readonly string[];
  pathToItemId: ReadonlyMap<string, string>;
  previousSource?: DiffsHubFileTreeSource;
}

export interface DiffsHubDiffStats {
  addedLines: number;
  // How many of addedLines/deletedLines are comment-only, per the heuristic
  // in commentLineStats.ts. Powers the Diff Stats "Exclude comments" toggle.
  commentAddedLines: number;
  commentDeletedLines: number;
  deletedLines: number;
  fileCount: number;
  totalLinesOfCode: number;
}

// Changed-line totals for files marked linguist-generated in the repo's
// .gitattributes, powering the "Exclude generated" toggle in the Diff Stats
// panel. Comment-line counts within those files are tracked so the two
// exclusion toggles compose without double-subtracting.
export interface DiffsHubGeneratedLineStats {
  addedLines: number;
  commentAddedLines: number;
  commentDeletedLines: number;
  deletedLines: number;
  fileCount: number;
}

// Per-group slice of the diff stats, shown in the Diff Stats panel when file
// groups are active. Derived client-side from the grouped viewer items.
export interface DiffsHubGroupDiffStats {
  addedLines: number;
  commentAddedLines: number;
  commentDeletedLines: number;
  deletedLines: number;
  fileCount: number;
  // Present once the repo's .gitattributes has loaded and marks files
  // generated; the group rows then honor the "Exclude generated" toggle.
  generated?: DiffsHubGeneratedLineStats;
  name: string;
}
