import {
  areSelectionsEqual,
  type CodeViewDiffItem,
  type CodeViewItem,
  type CodeViewLineSelection,
  type CodeViewOptions,
  type DiffIndicators,
  type DiffLineAnnotation,
  type ExpansionDirections,
  type FileDiffMetadata,
  type LineAnnotation,
  type SelectedLineRange,
  type ThemeTypes,
} from '@pierre/diffs';
import { type CodeViewHandle, useStableCallback } from '@pierre/diffs/react';
import { IconChevronSm } from '@pierre/icons';
import { memo, type RefObject, useMemo, useRef, useState } from 'react';

import { CopyButton } from './CopyButton';
import { DraftAnnotation } from './DraftAnnotation';
import { ExampleAnnotation } from './ExampleAnnotation';
import { ThemedCodeView } from './ThemedCodeView';
import { useChromeThemeProps } from './useChromeThemeProps';
import { getAnnotationThreadState } from '@/lib/annotationThread';
import { buildAnnotationThemeStyle } from '@/lib/annotationThemeStyle';
import { classifyCommentLineType } from '@/lib/classifyCommentLineType';
import { cn } from '@/lib/cn';
import { CODE_VIEW_CUSTOM_CSS, CODE_VIEW_LAYOUT } from '@/lib/constants';
import {
  isRedirectingToGitHubSignInError,
  type SessionUser,
} from '@/lib/githubReviewComments';
import { isDiffItem } from '@/lib/isDiffItem';
import { isDraftAnnotation } from '@/lib/isDraftAnnotation';
import { isDraftMetadata } from '@/lib/isDraftMetadata';
import { isSavedAnnotation } from '@/lib/isSavedAnnotation';
import {
  getSuggestionText,
  LOCAL_COMMENT_KEY_PREFIX,
  localCommentAuthor,
} from '@/lib/localComments';
import { diffshubChromeMapping } from '@/lib/theme/diffshubChromeMapping';
import type {
  CommentMetadata,
  DiffsHubDeletedCommentEvent,
  SavedCommentMetadata,
  DiffsHubDraftCommentSaveInput,
  DiffsHubDraftCommentSaveResult,
  DiffsHubSavedCommentEvent,
} from '@/lib/types';

function getNextItemVersion(item: CodeViewItem<CommentMetadata>): number {
  return typeof item.version === 'number' ? item.version + 1 : 1;
}

function updateViewerDiffItem(
  viewer: CodeViewHandle<CommentMetadata>,
  itemId: string,
  updateItem: (item: CodeViewDiffItem<CommentMetadata>) => boolean
): CodeViewDiffItem<CommentMetadata> | undefined {
  const item = viewer.getItem(itemId);
  if (item == null || !isDiffItem(item)) {
    return undefined;
  }

  if (!updateItem(item)) {
    return undefined;
  }

  item.version = getNextItemVersion(item);
  return viewer.updateItem(item) ? item : undefined;
}

interface ActiveDraftComment {
  itemId: string;
  key: string;
}

// See DiffsHubViewerProps.resolvePartialDiff.
export type ResolvePartialDiff = (
  item: CodeViewDiffItem<CommentMetadata>
) => Promise<FileDiffMetadata | null>;

interface DiffsHubViewerProps {
  className?: string;
  diffStyle: 'split' | 'unified';
  onCommentDeleted(comment: DiffsHubDeletedCommentEvent): void;
  onCommentSaved(comment: DiffsHubSavedCommentEvent): void;
  overflow: 'wrap' | 'scroll';
  showBackgrounds: boolean;
  diffIndicators: DiffIndicators;
  lineNumbers: boolean;
  // Whether a saved comment keeps its whole line range (local comments) or
  // attaches to the range's last line only (GitHub comments, as posted).
  multiLineComments: boolean;
  scrollRef: RefObject<HTMLDivElement | null>;
  themeType: ThemeTypes;
  viewerRef: RefObject<CodeViewHandle<CommentMetadata> | null>;
  initialItems: CodeViewItem<CommentMetadata>[];
  currentUser: SessionUser | null;
  onDeleteSavedComment?(comment: DiffsHubDeletedCommentEvent): Promise<void>;
  onSaveDraftComment?(
    input: DiffsHubDraftCommentSaveInput
  ): Promise<DiffsHubDraftCommentSaveResult>;
  onLineLinkChange(selection: CodeViewLineSelection | null): void;
  onViewerReady(): void;
  // When set, partial diffs (parsed from a patch) show GitHub-style "expand
  // unchanged lines" buttons; the first click resolves the full file contents
  // through this callback (null = unavailable, e.g. the file drifted or the
  // fetch failed) and the item is upgraded in place. Must be referentially
  // stable for the viewer's lifetime.
  resolvePartialDiff?: ResolvePartialDiff;
}

export const DiffsHubViewer = memo(function DiffsHubViewer({
  className,
  diffStyle,
  onCommentDeleted,
  onCommentSaved,
  overflow,
  showBackgrounds,
  diffIndicators,
  lineNumbers,
  multiLineComments,
  scrollRef,
  themeType,
  viewerRef,
  initialItems,
  currentUser,
  onDeleteSavedComment,
  onSaveDraftComment,
  onLineLinkChange,
  onViewerReady,
  resolvePartialDiff,
}: DiffsHubViewerProps) {
  const nextCommentKeyRef = useRef(0);
  const activeDraftRef = useRef<ActiveDraftComment | null>(null);
  // Saved comments currently reopened for editing, keyed by comment key.
  // The value is the pre-edit metadata so cancel restores the comment
  // instead of deleting it.
  const editingCommentsRef = useRef(new Map<string, SavedCommentMetadata>());
  const [selectedLines, setSelectedLines] =
    useState<CodeViewLineSelection | null>(null);
  const { style: chromeStyle } = useChromeThemeProps(diffshubChromeMapping);
  // Preserve the previous `undefined`-means-not-resolved contract that
  // buildAnnotationThemeStyle and the className fallbacks depend on.
  const themeChromeStyle =
    Object.keys(chromeStyle).length > 0 ? chromeStyle : undefined;
  const annotationThemeStyle = useMemo(
    () => buildAnnotationThemeStyle(themeChromeStyle),
    [themeChromeStyle]
  );

  const handleSetSelection = useStableCallback(
    (selection: CodeViewLineSelection | null) => {
      setSelectedLines(selection);
    }
  );

  const handleToggleCommentSelection = useStableCallback(
    (selection: CodeViewLineSelection) => {
      setSelectedLines((prev) =>
        prev?.id === selection.id &&
        areSelectionsEqual(prev.range, selection.range)
          ? null
          : selection
      );
    }
  );

  const handleLineSelectionEnd = useStableCallback(
    (range: SelectedLineRange | null, item: CodeViewItem<CommentMetadata>) => {
      if (range == null || item.type !== 'diff') {
        onLineLinkChange(null);
      } else {
        onLineLinkChange({ id: item.id, range });
      }
    }
  );

  const handleViewerRef = useStableCallback(
    (viewer: CodeViewHandle<CommentMetadata> | null) => {
      viewerRef.current = viewer;
      if (viewer != null) {
        onViewerReady();
      }
    }
  );

  // Drafts being cleared fall into two kinds: brand-new drafts are dropped,
  // while a saved comment reopened for editing is restored to its pre-edit
  // state so the comment itself survives.
  const restoreOrDropDraft = (
    annotation: DiffLineAnnotation<CommentMetadata>
  ): DiffLineAnnotation<CommentMetadata> | null => {
    const original = editingCommentsRef.current.get(annotation.metadata.key);
    if (original == null) {
      return null;
    }
    editingCommentsRef.current.delete(annotation.metadata.key);
    return { ...annotation, metadata: original };
  };

  // Reopens a saved comment in the draft form (same key, message prefilled).
  // Saving overwrites the stored comment; cancel restores it unchanged.
  const handleEditComment = useStableCallback(
    (itemId: string, key: string) => {
      const { current: viewer } = viewerRef;
      if (viewer == null) {
        return;
      }

      const updatedItem = updateViewerDiffItem(viewer, itemId, (item) => {
        const annotation = item.annotations?.find(
          (candidate) => candidate.metadata.key === key
        );
        if (annotation == null || !isSavedAnnotation(annotation)) {
          return false;
        }
        editingCommentsRef.current.set(key, annotation.metadata);
        item.annotations = (item.annotations ?? []).map((candidate) =>
          candidate === annotation
            ? {
                ...candidate,
                metadata: {
                  kind: 'draft',
                  key,
                  message: annotation.metadata.message,
                  range: annotation.metadata.range,
                },
              }
            : candidate
        );
        return true;
      });

      if (updatedItem != null) {
        activeDraftRef.current = { itemId, key };
      }
    }
  );

  const handleCreateDraftComment = useStableCallback(
    (range: SelectedLineRange, itemId: string, initialMessage: string) => {
      const side = range.endSide ?? range.side;
      if (side == null) {
        return;
      }

      const lineNumber = range.end;
      const commentKey = `draft-${nextCommentKeyRef.current++}`;
      const { current: viewer } = viewerRef;
      if (viewer == null) {
        return;
      }

      const draftAnnotation: DiffLineAnnotation<CommentMetadata> = {
        side,
        lineNumber,
        metadata: {
          kind: 'draft',
          key: commentKey,
          message: initialMessage,
          range,
        },
      };

      const { current: activeDraft } = activeDraftRef;
      if (activeDraft != null && activeDraft.itemId !== itemId) {
        updateViewerDiffItem(viewer, activeDraft.itemId, (item) => {
          if (item.annotations == null) {
            return false;
          }

          const nextAnnotations = item.annotations.flatMap((annotation) => {
            if (annotation.metadata.key !== activeDraft.key) {
              return [annotation];
            }
            const restored = restoreOrDropDraft(annotation);
            return restored == null ? [] : [restored];
          });
          if (
            nextAnnotations.length === item.annotations.length &&
            nextAnnotations.every(
              (annotation, index) => annotation === item.annotations?.[index]
            )
          ) {
            return false;
          }

          item.annotations = nextAnnotations;
          return true;
        });
      }

      const updatedItem = updateViewerDiffItem(viewer, itemId, (item) => {
        const nonDraftAnnotations = (item.annotations ?? []).flatMap(
          (annotation) => {
            if (!isDraftMetadata(annotation.metadata)) {
              return [annotation];
            }
            const restored = restoreOrDropDraft(annotation);
            return restored == null ? [] : [restored];
          }
        );
        item.annotations = [...nonDraftAnnotations, draftAnnotation];
        return true;
      });

      if (updatedItem != null) {
        activeDraftRef.current = { itemId, key: commentKey };
      }
    }
  );

  const handleRemoveComment = useStableCallback(
    async (itemId: string, key: string) => {
      const { current: viewer } = viewerRef;
      if (viewer == null) {
        return;
      }

      // Canceling an edit: put the saved comment back instead of removing.
      if (editingCommentsRef.current.has(key)) {
        updateViewerDiffItem(viewer, itemId, (editedItem) => {
          if (editedItem.annotations == null) {
            return false;
          }
          editedItem.annotations = editedItem.annotations.map((annotation) => {
            if (annotation.metadata.key !== key) {
              return annotation;
            }
            return restoreOrDropDraft(annotation) ?? annotation;
          });
          return true;
        });
        editingCommentsRef.current.delete(key);
        const { current: activeDraft } = activeDraftRef;
        if (activeDraft?.itemId === itemId && activeDraft.key === key) {
          activeDraftRef.current = null;
        }
        return;
      }

      const item = viewer.getItem(itemId);
      const removedAnnotation =
        item != null && isDiffItem(item)
          ? item.annotations?.find(
              (annotation) => annotation.metadata.key === key
            )
          : undefined;

      if (removedAnnotation != null && isSavedAnnotation(removedAnnotation)) {
        try {
          await onDeleteSavedComment?.({ itemId, key });
        } catch (error) {
          window.alert(
            error instanceof Error ? error.message : 'Failed to delete comment.'
          );
          return;
        }
      }

      updateViewerDiffItem(viewer, itemId, (item) => {
        if (item.annotations == null) {
          return false;
        }

        const nextAnnotations = item.annotations.filter(
          (annotation) => annotation.metadata.key !== key
        );

        if (nextAnnotations.length === item.annotations.length) {
          return false;
        }

        item.annotations = nextAnnotations;
        return true;
      });

      const { current: activeDraft } = activeDraftRef;
      if (activeDraft?.itemId === itemId && activeDraft.key === key) {
        activeDraftRef.current = null;
      }

      setSelectedLines(null);
      onLineLinkChange(null);
      if (removedAnnotation != null && isSavedAnnotation(removedAnnotation)) {
        onCommentDeleted({ itemId, key });
      }
    }
  );

  const handleSaveDraftComment = useStableCallback(
    async (itemId: string, key: string, message: string) => {
      const trimmedMessage = message.trim();
      const { current: viewer } = viewerRef;
      if (trimmedMessage.length === 0 || viewer == null) {
        return;
      }

      const item = viewer.getItem(itemId);
      if (item == null || !isDiffItem(item)) {
        return;
      }

      const draftAnnotation = item?.annotations?.find(
        (annotation) => annotation.metadata.key === key
      );
      if (draftAnnotation == null || !isDraftAnnotation(draftAnnotation)) {
        return;
      }

      const lineType = classifyCommentLineType(
        item.fileDiff,
        draftAnnotation.side,
        draftAnnotation.lineNumber
      );
      let savedComment: DiffsHubDraftCommentSaveResult;
      if (onSaveDraftComment) {
        try {
          savedComment = await onSaveDraftComment({
            itemId,
            key,
            lineNumber: draftAnnotation.lineNumber,
            lineType,
            message: trimmedMessage,
            range: draftAnnotation.metadata.range,
            side: draftAnnotation.side,
          });
        } catch (error) {
          if (!isRedirectingToGitHubSignInError(error)) {
            window.alert(
              error instanceof Error ? error.message : 'Failed to post comment.'
            );
          }
          return;
        }
      } else {
        // No save destination (e.g. a compare diff with no local-comments
        // handler wired): keep the comment in memory only, clearly labeled
        // as local rather than under a made-up persona name.
        savedComment = {
          author: localCommentAuthor(currentUser),
          avatarUrl: currentUser?.avatarUrl || null,
          createdAt: new Date().toISOString(),
          htmlUrl: null,
          key,
          message: trimmedMessage,
        };
      }

      editingCommentsRef.current.delete(key);
      const updatedItem = updateViewerDiffItem(viewer, itemId, (item) => {
        if (item.annotations == null) {
          return false;
        }

        const nextAnnotations: DiffLineAnnotation<CommentMetadata>[] =
          item.annotations.map((annotation) => {
            if (
              annotation.metadata.key !== key ||
              !isDraftAnnotation(annotation)
            ) {
              return annotation;
            }

            return {
              ...annotation,
              metadata: {
                kind: 'saved',
                key: savedComment.key,
                author: savedComment.author,
                avatarUrl: savedComment.avatarUrl,
                htmlUrl: savedComment.htmlUrl,
                message: savedComment.message,
                range: annotation.metadata.range,
              },
            };
          });

        let didChange = false;
        for (let index = 0; index < nextAnnotations.length; index++) {
          if (nextAnnotations[index] !== item.annotations[index]) {
            didChange = true;
            break;
          }
        }

        if (!didChange) {
          return false;
        }

        item.annotations = nextAnnotations;
        return true;
      });

      if (updatedItem == null) {
        return;
      }

      const { current: activeDraft } = activeDraftRef;
      if (activeDraft?.itemId === itemId && activeDraft.key === key) {
        activeDraftRef.current = null;
      }

      setSelectedLines(null);
      onLineLinkChange(null);
      onCommentSaved({
        author: savedComment.author,
        avatarUrl: savedComment.avatarUrl,
        createdAt: savedComment.createdAt,
        itemId,
        key: savedComment.key,
        lineNumber: draftAnnotation.lineNumber,
        lineType,
        htmlUrl: savedComment.htmlUrl,
        message: savedComment.message,
        range: draftAnnotation.metadata.range,
        side: draftAnnotation.side,
      });
    }
  );

  const handleToggleItemCollapsed = useStableCallback((itemId: string) => {
    const { current: viewerHandle } = viewerRef;
    const viewer = viewerHandle?.getInstance();
    const item = viewerHandle?.getItem(itemId);
    if (viewerHandle == null || viewer == null || item == null) {
      return;
    }

    // NOTE(amadeus): If the top of the item is before the scrollTop, then
    // we'll want to apply a scroll fix on the next render to ensure we
    // keep the collapsed file in view and anchored.
    const itemTop = viewer.getTopForItem(itemId);
    item.collapsed = item.collapsed !== true;
    item.version = getNextItemVersion(item);
    if (!viewerHandle.updateItem(item)) {
      return;
    }

    if (itemTop != null && itemTop < viewer.getScrollTop()) {
      viewer.scrollTo({
        type: 'item',
        id: item.id,
        align: 'start',
      });
    }
  });

  // First click on an expand button of a still-partial diff: resolve the full
  // file contents, upgrade the item in place, then re-run the requested
  // expansion natively. Later clicks skip straight to the native path because
  // the upgraded diff is no longer partial.
  const handlePartialExpandHunk = useStableCallback(
    async (
      context: {
        item: CodeViewDiffItem<CommentMetadata>;
        instance: {
          expandHunk(
            hunkIndex: number,
            direction: ExpansionDirections,
            expansionLineCountOverride?: number
          ): void;
        };
      },
      hunkIndex: number,
      direction: ExpansionDirections,
      expansionLineCountOverride?: number
    ) => {
      if (resolvePartialDiff == null) {
        return;
      }
      const upgraded = await resolvePartialDiff(context.item);
      if (upgraded == null) {
        return;
      }
      const viewer = viewerRef.current;
      const item = viewer?.getItem(context.item.id);
      if (viewer == null || item == null || !isDiffItem(item)) {
        return;
      }
      // A concurrent click on another button of the same file may have
      // already swapped in the upgraded diff; only the first one updates.
      if (item.fileDiff.isPartial) {
        item.fileDiff = upgraded;
        item.version = getNextItemVersion(item);
        if (!viewer.updateItem(item)) {
          return;
        }
      }
      context.instance.expandHunk(
        hunkIndex,
        direction,
        expansionLineCountOverride
      );
    }
  );

  const renderCommentAnnotation = useStableCallback(
    (
      annotation:
        | DiffLineAnnotation<CommentMetadata>
        | LineAnnotation<CommentMetadata>,
      item: CodeViewItem<CommentMetadata>
    ) => {
      if (!('side' in annotation) || item.type !== 'diff') {
        return null;
      }

      if (isDraftAnnotation(annotation)) {
        const threadState = getAnnotationThreadState(
          annotation,
          item.annotations
        );
        return (
          <DraftAnnotation
            annotation={annotation}
            authorAvatarAlt={currentUser?.login || 'GitHub user'}
            authorAvatarUrl={currentUser?.avatarUrl || null}
            getSuggestionText={
              annotation.side === 'deletions'
                ? undefined
                : () =>
                    getSuggestionText(item.fileDiff, {
                      // GitHub comments only attach to their last line, so
                      // that's all a suggestion there can replace.
                      range: multiLineComments
                        ? annotation.metadata.range
                        : {
                            start: annotation.lineNumber,
                            side: annotation.side,
                            end: annotation.lineNumber,
                          },
                      side: annotation.side,
                    })
            }
            isEditing={editingCommentsRef.current.has(annotation.metadata.key)}
            itemId={item.id}
            threadPosition={threadState.position}
            onCancel={handleRemoveComment}
            onSave={handleSaveDraftComment}
          />
        );
      }

      if (!isSavedAnnotation(annotation)) {
        return null;
      }

      const threadState = getAnnotationThreadState(annotation, item.annotations);
      return (
        <ExampleAnnotation
          annotation={annotation}
          itemId={item.id}
          showReplyBox={threadState.isLast && !threadState.hasDraft}
          threadPosition={threadState.position}
          onDelete={handleRemoveComment}
          onEdit={
            annotation.metadata.key.startsWith(LOCAL_COMMENT_KEY_PREFIX)
              ? handleEditComment
              : undefined
          }
          onReply={(initialMessage) =>
            handleCreateDraftComment(
              annotation.metadata.range,
              item.id,
              initialMessage
            )
          }
          onToggleSelection={handleToggleCommentSelection}
        />
      );
    }
  );

  const renderHeaderPrefix = useStableCallback(
    (item: CodeViewItem<CommentMetadata>) => {
      if (item.type !== 'diff') {
        return null;
      }

      return (
        <>
          <CollapseDiffButton
            disabled={
              item.fileDiff.splitLineCount === 0 &&
              item.fileDiff.unifiedLineCount === 0
            }
            collapsed={item.collapsed}
            onToggle={() => handleToggleItemCollapsed(item.id)}
          />
          {/* order-1 moves this after the file name: the prefix slot is
              flattened into the header row (see CODE_VIEW_CUSTOM_CSS). */}
          <CopyButton
            className="order-1"
            label="Copy file path"
            text={item.fileDiff.name}
          />
        </>
      );
    }
  );

  // NOTE(amadeus): For some insane reason, the react compiler did not know how
  // to properly memoize this, so we pulled it into a `useMemo` for safety...
  const options: CodeViewOptions<CommentMetadata> = useMemo(
    () =>
      ({
        // Use this to validate itemMetrics when changing layout with unsafeCSS.
        // __devOnlyValidateItemHeights: true,
        layout: CODE_VIEW_LAYOUT,
        themeType,
        diffStyle,
        diffIndicators,
        overflow,
        disableBackground: !showBackgrounds,
        disableLineNumbers: !lineNumbers,
        lineHoverHighlight: 'number',
        // hunkSeparators: 'line-info-basic',
        enableLineSelection: true,
        enableGutterUtility: true,
        stickyHeaders: true,
        unsafeCSS: CODE_VIEW_CUSTOM_CSS,
        // FIXME(amadeus): Move all `onX` methods onto the react component maybe?
        onGutterUtilityClick(range, context) {
          if (context.item.type !== 'diff') {
            return;
          }
          handleCreateDraftComment(range, context.item.id, '');
        },
        onLineSelectionEnd(range, context) {
          handleLineSelectionEnd(range, context.item);
        },
        ...(resolvePartialDiff == null
          ? undefined
          : {
              onPartialExpandHunk(
                hunkIndex,
                direction,
                expansionLineCountOverride,
                context
              ) {
                void handlePartialExpandHunk(
                  context,
                  hunkIndex,
                  direction,
                  expansionLineCountOverride
                );
              },
            }),
      }) satisfies CodeViewOptions<CommentMetadata>,
    [
      diffIndicators,
      diffStyle,
      handleCreateDraftComment,
      handleLineSelectionEnd,
      handlePartialExpandHunk,
      lineNumbers,
      overflow,
      resolvePartialDiff,
      showBackgrounds,
      themeType,
    ]
  );
  return (
    <ThemedCodeView<CommentMetadata>
      ref={handleViewerRef}
      containerRef={scrollRef}
      initialItems={initialItems}
      className={cn(
        className,
        'cv-scrollbar relative h-full min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-clip overscroll-contain border-b border-border w-full [contain:strict] [overflow-anchor:none] [will-change:scroll-position] md:border-b-0 [&_diffs-container]:overflow-clip [&_diffs-container]:[contain:layout_paint_style] [&_diffs-container]:shadow-[0_-1px_0_var(--diffshub-diff-separator,var(--color-border-opaque)),0_1px_0_var(--diffshub-diff-separator,var(--color-border-opaque))]'
      )}
      options={options}
      style={annotationThemeStyle}
      selectedLines={selectedLines}
      onSelectedLinesChange={handleSetSelection}
      renderAnnotation={renderCommentAnnotation}
      renderHeaderPrefix={renderHeaderPrefix}
    />
  );
});

interface CollapseDiffButtonProps {
  disabled?: boolean;
  collapsed?: boolean;
  onToggle(): void;
}

function CollapseDiffButton({
  disabled = false,
  collapsed = false,
  onToggle,
}: CollapseDiffButtonProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-expanded={!disabled && !collapsed}
      aria-hidden={disabled}
      aria-label={
        disabled ? undefined : collapsed ? 'Expand diff' : 'Collapse diff'
      }
      className="text-muted-foreground hover:bg-muted hover:text-foreground ml-[-8px] inline-flex size-6 cursor-pointer items-center justify-center rounded-md transition disabled:pointer-events-none disabled:opacity-50"
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onToggle();
      }}
    >
      <IconChevronSm
        aria-hidden="true"
        className={cn(
          'size-4 transition-transform',
          (disabled || collapsed) && '-rotate-90'
        )}
      />
    </button>
  );
}
