'use client';

import type { AnnotationSide } from '@pierre/diffs';
import { IconChevronSm, IconConvoFill, IconPlus } from '@pierre/icons';
import { Copy, Trash2 } from 'lucide-react';
import { memo, type KeyboardEvent, type MouseEvent } from 'react';

import { CommentMarkdown } from './CommentMarkdown';
import { CommentAuthorAvatar } from './CommentAuthorAvatar';
import { setCommentOrder, useCommentOrder } from './useCommentOrder';
import { ButtonGroup, ButtonGroupItem } from '@/components/ButtonGroup';
import { cn } from '@/lib/cn';
import type { CommentOrder } from '@/lib/orderCommentSections';
import type {
  CommentLineType,
  DiffsHubSavedCommentEntry,
  DiffsHubSavedCommentItem,
} from '@/lib/types';

interface DiffsHubCommentsListProps {
  commentSections: readonly DiffsHubSavedCommentItem[];
  // Local comments written against file versions no longer in the diff.
  // Rendered collapsed below the live comments with their own copy/clear
  // actions.
  outdatedSections?: readonly DiffsHubSavedCommentItem[];
  onClearOutdated?(): void;
  // Set on diffs whose comments are browser-local (no PR to post to): shows
  // the "Copy as Markdown" button and adjusts the empty-state copy.
  onCopyMarkdown?(): void;
  onCopyOutdatedMarkdown?(): void;
  onSelectComment?(comment: DiffsHubSavedCommentEntry): void;
  onSelectItem?(itemId: string): void;
}

function getCommentLineLabel(
  side: AnnotationSide,
  lineNumber: number,
  lineType: CommentLineType
): string {
  if (lineType === 'context') {
    return `Line ${lineNumber}`;
  }
  const sigil = side === 'additions' ? '+' : '-';
  return `Line ${sigil}${lineNumber}`;
}

function getCommentLineClassName(
  side: AnnotationSide,
  lineType: CommentLineType
): string {
  if (lineType === 'context') {
    return 'text-muted-foreground';
  }
  // The themed chrome sets --diffshub-comment-add-fg / -del-fg with a shade
  // chosen from the active Shiki surface's luminance, so addition/deletion
  // labels stay legible even on mixed-palette themes (e.g. slack-ochin's
  // "light" classification with a dark navy sidebar, where the global
  // `dark:` variant would otherwise leave us with low-contrast 700 shades
  // on a dark card). The Tailwind shades stay as fallbacks for the
  // first-render window before the chrome style applies.
  return side === 'additions'
    ? 'text-[var(--diffshub-comment-add-fg,#047857)] dark:text-[var(--diffshub-comment-add-fg,#34d399)]'
    : 'text-[var(--diffshub-comment-del-fg,#be123c)] dark:text-[var(--diffshub-comment-del-fg,#fb7185)]';
}

// Wraps a click handler so users can drag-select text inside the row without
// also triggering navigation. mouseup after a selection fires click on the
// button; bail out only when the resulting selection is anchored inside this
// row, so a pre-existing selection elsewhere on the page (e.g. in the diff
// viewer) does not block keyboard/mouse activation of the row.
function handleRowClick(
  event: MouseEvent<HTMLElement>,
  run: () => void
): void {
  if (event.button !== 0) {
    return;
  }
  const selection =
    typeof window !== 'undefined' ? window.getSelection() : null;
  if (selection != null && selection.toString().length > 0) {
    const row = event.currentTarget;
    const anchorInRow =
      selection.anchorNode != null && row.contains(selection.anchorNode);
    const focusInRow =
      selection.focusNode != null && row.contains(selection.focusNode);
    if (anchorInRow || focusInRow) {
      event.preventDefault();
      return;
    }
  }
  run();
}

function handleRowKeyDown(
  event: KeyboardEvent<HTMLElement>,
  run: () => void
): void {
  if (event.target !== event.currentTarget) {
    return;
  }
  if (event.key !== 'Enter' && event.key !== ' ') {
    return;
  }
  event.preventDefault();
  run();
}

export const DiffsHubCommentsList = memo(function DiffsHubCommentsList({
  commentSections,
  outdatedSections,
  onClearOutdated,
  onCopyMarkdown,
  onCopyOutdatedMarkdown,
  onSelectComment,
  onSelectItem,
}: DiffsHubCommentsListProps) {
  // ReviewUI orders the sections; this only drives the toggle.
  const commentOrder = useCommentOrder();
  const outdated = outdatedSections ?? [];
  let outdatedCount = 0;
  for (const section of outdated) {
    outdatedCount += section.comments.length;
  }
  if (commentSections.length === 0 && outdatedCount === 0) {
    return (
      <div className="text-muted-foreground flex h-full min-h-0 flex-col items-center justify-center gap-2 px-7 text-center text-sm">
        <IconConvoFill size={24} className="mb-2" />
        <div className="flex flex-col">
          <strong className="font-medium">No comments yet</strong>
          <p>
            Hover over a line and click the{' '}
            <span className="light:text-white light:bg-[rgb(0,159,255)] inline-flex h-[20px] w-[20px] items-center justify-center rounded-[4px] align-top dark:bg-[rgb(0,159,255)] dark:text-black">
              <IconPlus />
            </span>{' '}
            button to add {onCopyMarkdown == null ? 'GitHub review' : 'local'}{' '}
            comments.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'cv-mini-scrollbar',
        'h-full min-h-0 overflow-auto overscroll-contain pl-3 pb-3 pr-[max(0px,calc(12px-var(--cv-mini-gutter-vertical)))]'
      )}
    >
      <div className="flex flex-col gap-2 px-3 pt-3">
        {onCopyMarkdown != null && (
          <button
            type="button"
            className="text-muted-foreground hover:text-foreground focus-visible:ring-ring flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-[var(--diffshub-card-border,rgb(0_0_0_/_0.1))] bg-[var(--diffshub-card-bg,var(--color-card))] px-3 py-2 text-sm font-medium outline-none hover:bg-[var(--diffshub-card-hover-bg,var(--color-muted))] focus-visible:ring-2 dark:border-[var(--diffshub-card-border,rgb(255_255_255_/_0.15))]"
            onClick={onCopyMarkdown}
          >
            <Copy className="size-4" />
            Copy as Markdown
          </button>
        )}
        <div className="text-muted-foreground flex items-center justify-end gap-2 text-xs">
          Sort by
          <ButtonGroup
            aria-label="Sort comments"
            value={commentOrder}
            onValueChange={(value) => setCommentOrder(value as CommentOrder)}
          >
            <ButtonGroupItem
              value="time"
              className="h-6 px-2 text-xs"
              title="In the order they were written"
            >
              Time
            </ButtonGroupItem>
            <ButtonGroupItem
              value="file"
              className="h-6 px-2 text-xs"
              title="By file and line"
            >
              File
            </ButtonGroupItem>
          </ButtonGroup>
        </div>
      </div>
      {commentSections.map((section) => (
        // In time order a file can have several runs of comments, so its
        // itemId alone isn't unique.
        <section key={`${section.itemId}:${section.comments[0]?.key}`}>
          {onSelectItem != null ? (
            <button
              type="button"
              className="text-muted-foreground hover:text-foreground focus-visible:ring-ring block w-full cursor-pointer p-3 pb-2 text-left text-sm font-medium break-all outline-none focus-visible:ring-2"
              onClick={(event) =>
                handleRowClick(event, () => onSelectItem(section.itemId))
              }
            >
              <span className="select-text">{section.path}</span>
            </button>
          ) : (
            <div className="text-muted-foreground p-3 pb-2 text-sm font-medium break-all">
              {section.path}
            </div>
          )}
          <div className="rounded-lg border border-[var(--diffshub-card-border,rgb(0_0_0_/_0.1))] dark:border-[var(--diffshub-card-border,rgb(255_255_255_/_0.15))]">
            {section.comments.map((comment) => (
              <div
                key={comment.key}
                role="button"
                tabIndex={0}
                // Card surface, hover, and border come from the themed
                // chrome (set on the sidebar wrapper) so cards stay
                // on-palette for mixed-light/dark themes like slack-ochin
                // (light-typed but uses a dark navy sidebar). The
                // hardcoded fallbacks cover the brief window before the
                // Shiki theme resolves on first render.
                // No `transition-colors` here: the bg / border / text
                // colors are driven by CSS variables that flip the entire
                // chrome on every theme swap, so a smooth color transition
                // on each card visibly trails the rest of the UI (header,
                // file tree, diff body) which snap instantly. Hover bg is
                // snappy enough without an interpolated transition.
                className="focus-visible:ring-ring flex w-full cursor-pointer items-start gap-2 border-b border-[var(--diffshub-card-border,rgb(0_0_0_/_0.1))] bg-[var(--diffshub-card-bg,var(--color-card))] p-3 text-left text-sm outline-none first:rounded-t-lg last:rounded-b-lg last:border-b-0 hover:bg-[var(--diffshub-card-hover-bg,var(--color-muted))] focus-visible:ring-2 dark:border-[var(--diffshub-card-border,rgb(255_255_255_/_0.15))]"
                onClick={(event) =>
                  handleRowClick(event, () => onSelectComment?.(comment))
                }
                onKeyDown={(event) =>
                  handleRowKeyDown(event, () => onSelectComment?.(comment))
                }
              >
                <CommentAuthorAvatar
                  alt={comment.author}
                  seed={comment.author}
                  src={comment.avatarUrl}
                  className="size-5"
                />
                <div className="flex min-w-0 flex-1 flex-col items-start gap-0.5 select-text">
                  <div className="text-muted-foreground flex gap-1">
                    {comment.author} commented on{' '}
                    <span
                      className={cn(
                        getCommentLineClassName(comment.side, comment.lineType),
                        'font-medium'
                      )}
                    >
                      {getCommentLineLabel(
                        comment.side,
                        comment.lineNumber,
                        comment.lineType
                      )}
                    </span>
                  </div>
                  <CommentMarkdown className="text-foreground w-full">
                    {comment.message}
                  </CommentMarkdown>
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
      {outdatedCount > 0 && (
        <details className="mt-3 px-3">
          <summary className="text-muted-foreground hover:text-foreground cursor-pointer list-none p-0 text-sm font-medium select-none [&::-webkit-details-marker]:hidden">
            <IconChevronSm
              aria-hidden
              className="mr-1 inline-block size-3 align-middle transition-transform [details[open]>summary>&]:rotate-180"
            />
            {outdatedCount} outdated comment{outdatedCount === 1 ? '' : 's'}
          </summary>
          <p className="text-muted-foreground mt-1 text-xs">
            Written against earlier versions of these files — line numbers may
            have shifted.
          </p>
          <div className="mt-2 flex gap-2">
            {onCopyOutdatedMarkdown != null && (
              <button
                type="button"
                className="text-muted-foreground hover:text-foreground focus-visible:ring-ring flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border border-[var(--diffshub-card-border,rgb(0_0_0_/_0.1))] bg-[var(--diffshub-card-bg,var(--color-card))] px-3 py-1.5 text-xs font-medium outline-none hover:bg-[var(--diffshub-card-hover-bg,var(--color-muted))] focus-visible:ring-2 dark:border-[var(--diffshub-card-border,rgb(255_255_255_/_0.15))]"
                onClick={onCopyOutdatedMarkdown}
              >
                <Copy className="size-3" />
                Copy as Markdown
              </button>
            )}
            {onClearOutdated != null && (
              <button
                type="button"
                className="text-muted-foreground hover:text-foreground focus-visible:ring-ring flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-[var(--diffshub-card-border,rgb(0_0_0_/_0.1))] bg-[var(--diffshub-card-bg,var(--color-card))] px-3 py-1.5 text-xs font-medium outline-none hover:bg-[var(--diffshub-card-hover-bg,var(--color-muted))] focus-visible:ring-2 dark:border-[var(--diffshub-card-border,rgb(255_255_255_/_0.15))]"
                onClick={() => {
                  if (window.confirm('Delete all outdated comments?')) {
                    onClearOutdated();
                  }
                }}
              >
                <Trash2 className="size-3" />
                Clear
              </button>
            )}
          </div>
          {outdated.map((section) => (
            <section
              key={`${section.itemId}:${section.comments[0]?.key}`}
              className="-mx-3"
            >
              <div className="text-muted-foreground p-3 pb-2 text-sm font-medium break-all">
                {section.path}
              </div>
              <div className="mx-3 rounded-lg border border-[var(--diffshub-card-border,rgb(0_0_0_/_0.1))] opacity-80 dark:border-[var(--diffshub-card-border,rgb(255_255_255_/_0.15))]">
                {section.comments.map((comment) => (
                  <div
                    key={comment.key}
                    className="flex w-full items-start gap-2 border-b border-[var(--diffshub-card-border,rgb(0_0_0_/_0.1))] bg-[var(--diffshub-card-bg,var(--color-card))] p-3 text-left text-sm first:rounded-t-lg last:rounded-b-lg last:border-b-0 dark:border-[var(--diffshub-card-border,rgb(255_255_255_/_0.15))]"
                  >
                    <CommentAuthorAvatar
                      alt={comment.author}
                      seed={comment.author}
                      src={comment.avatarUrl}
                      className="size-5"
                    />
                    <div className="flex min-w-0 flex-1 flex-col items-start gap-0.5 select-text">
                      <div className="text-muted-foreground flex gap-1">
                        {comment.author} commented on Line {comment.lineNumber}
                      </div>
                      {comment.lineText != null &&
                        comment.lineText.trim() !== '' && (
                          <code className="text-muted-foreground w-full truncate border-l-2 border-[var(--diffshub-card-border,rgb(0_0_0_/_0.15))] pl-2 font-mono text-xs dark:border-[var(--diffshub-card-border,rgb(255_255_255_/_0.2))]">
                            {comment.lineText.trim()}
                          </code>
                        )}
                      <CommentMarkdown className="text-foreground w-full">
                        {comment.message}
                      </CommentMarkdown>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </details>
      )}
    </div>
  );
});
