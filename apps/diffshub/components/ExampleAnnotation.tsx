import type { CodeViewLineSelection, DiffLineAnnotation } from '@pierre/diffs';
import { IconX } from '@pierre/icons';
import { memo } from 'react';

import { CommentMarkdown } from './CommentMarkdown';
import { CommentAuthorAvatar } from './CommentAuthorAvatar';
import { Button } from '@/components/Button';
import { annotationCardBase } from '@/lib/annotation';
import {
  annotationThreadClassName,
  type AnnotationThreadPosition,
} from '@/lib/annotationThread';
import { cn } from '@/lib/cn';
import type { SavedCommentMetadata } from '@/lib/types';

interface ExampleAnnotationProps {
  annotation: DiffLineAnnotation<SavedCommentMetadata>;
  itemId: string;
  showReplyBox: boolean;
  threadPosition: AnnotationThreadPosition;
  onDelete(itemId: string, key: string): void;
  onReply(): void;
  onToggleSelection(selection: CodeViewLineSelection): void;
}

export const ExampleAnnotation = memo(function ExampleAnnotation({
  annotation,
  itemId,
  showReplyBox,
  threadPosition,
  onDelete,
  onReply,
  onToggleSelection,
}: ExampleAnnotationProps) {
  const selection = { id: itemId, range: annotation.metadata.range };
  return (
    <div
      role="button"
      tabIndex={0}
      className={cn(
        annotationCardBase,
        annotationThreadClassName(threadPosition),
        'group relative cursor-pointer hover:border-[var(--diffshub-annotation-hover-border,var(--diffshub-annotation-border,var(--color-border)))]'
      )}
      onClick={() => onToggleSelection(selection)}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) {
          return;
        }
        if (event.key !== 'Enter' && event.key !== ' ') {
          return;
        }
        event.preventDefault();
        onToggleSelection(selection);
      }}
    >
      <CommentAuthorAvatar
        alt={annotation.metadata.author}
        seed={annotation.metadata.author}
        src={annotation.metadata.avatarUrl}
      />
      <Button
        variant="default"
        size="icon-sm"
        aria-label="Delete comment"
        onClick={(event) => {
          event.stopPropagation();
          onDelete(itemId, annotation.metadata.key);
        }}
        className="pointer-events-none absolute top-0 right-0 z-1 inline-flex translate-x-[35%] -translate-y-[35%] cursor-pointer items-center justify-center rounded-full bg-neutral-500 opacity-0 shadow-[inherit] transition-opacity duration-100 group-hover:pointer-events-auto group-hover:opacity-100"
      >
        <IconX size={12} />
      </Button>
      <div className="flex min-w-0 flex-1 flex-col">
        <strong className="mt-1 block text-[14px]">
          {annotation.metadata.author}
        </strong>
        <CommentMarkdown>{annotation.metadata.message}</CommentMarkdown>
        {showReplyBox && (
          <button
            type="button"
            className="mt-3 flex min-h-8 w-full items-center rounded-md border border-[#d0d7de] bg-[#f6f8fa] px-3 py-1 text-left text-[13px] text-[#57606a] hover:bg-[#f3f4f6] focus-visible:ring-2 focus-visible:ring-[#0969da] focus-visible:outline-none dark:border-[#30363d] dark:bg-[#161b22] dark:text-[#8b949e] dark:hover:bg-[#1c2128]"
            onClick={(event) => {
              event.stopPropagation();
              onReply();
            }}
          >
            Reply...
          </button>
        )}
      </div>
    </div>
  );
});
