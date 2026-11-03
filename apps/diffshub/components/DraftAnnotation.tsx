import type { DiffLineAnnotation } from '@pierre/diffs';
import { IconRefresh } from '@pierre/icons';
import { FileDiff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { CommentAuthorAvatar } from './CommentAuthorAvatar';
import { Button } from '@/components/Button';
import { annotationCardBase } from '@/lib/annotation';
import {
  annotationThreadClassName,
  type AnnotationThreadPosition,
} from '@/lib/annotationThread';
import { cn } from '@/lib/cn';
import { formatSuggestionBlock } from '@/lib/localComments';
import type { DraftCommentMetadata } from '@/lib/types';

interface DraftAnnotationProps {
  annotation: DiffLineAnnotation<DraftCommentMetadata>;
  authorAvatarAlt: string;
  authorAvatarUrl: string | null;
  // The lines an "Add a suggestion" block starts from, read on click. Unset
  // for comments on deleted lines, which have nothing to suggest a change to.
  getSuggestionText: (() => string | undefined) | undefined;
  // True when this draft is a saved comment reopened for editing; cancel
  // then restores the comment rather than discarding it.
  isEditing?: boolean;
  itemId: string;
  threadPosition: AnnotationThreadPosition;
  onCancel(itemId: string, key: string): void;
  onSave(itemId: string, key: string, message: string): Promise<void> | void;
}

export function DraftAnnotation({
  annotation,
  authorAvatarAlt,
  authorAvatarUrl,
  getSuggestionText,
  isEditing = false,
  itemId,
  threadPosition,
  onCancel,
  onSave,
}: DraftAnnotationProps) {
  const [message, setMessage] = useState(annotation.metadata.message);
  const [isSaving, setIsSaving] = useState(false);
  const isMountedRef = useRef(false);
  const isSavingRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const trimmedMessage = message.trim();

  async function handleSave() {
    if (trimmedMessage.length === 0 || isSavingRef.current) {
      return;
    }

    isSavingRef.current = true;
    setIsSaving(true);
    try {
      await onSave(itemId, annotation.metadata.key, trimmedMessage);
    } finally {
      isSavingRef.current = false;
      if (isMountedRef.current) {
        setIsSaving(false);
      }
    }
  }

  // Like GitHub's "Add a suggestion": a ```suggestion block holding the
  // commented lines as they are, at the cursor, ready to edit.
  function insertSuggestion(text: string) {
    const textarea = textareaRef.current;
    if (textarea == null) {
      return;
    }
    const before = textarea.value.slice(0, textarea.selectionStart);
    const block = formatSuggestionBlock(text);
    const insertion =
      before === '' || before.endsWith('\n') ? block : `\n${block}`;
    textarea.focus();
    // execCommand keeps the insertion on the textarea's undo stack.
    if (!document.execCommand('insertText', false, insertion)) {
      textarea.setRangeText(
        insertion,
        textarea.selectionStart,
        textarea.selectionEnd,
        'end'
      );
      setMessage(textarea.value);
    }
  }

  function tryCancel() {
    if (isSavingRef.current) {
      return;
    }
    // A fresh draft warns when it has any content; an edit only warns when
    // the message actually changed.
    const shouldConfirm = isEditing
      ? trimmedMessage !== annotation.metadata.message.trim()
      : trimmedMessage.length > 0;
    const confirmMessage = isEditing
      ? 'Discard your changes to this comment?'
      : 'Discard this comment?';
    if (shouldConfirm && !window.confirm(confirmMessage)) {
      return;
    }
    onCancel(itemId, annotation.metadata.key);
  }

  useEffect(() => {
    isMountedRef.current = true;
    const textarea = textareaRef.current;
    if (textarea == null) {
      return () => {
        isMountedRef.current = false;
      };
    }

    textarea.focus({ preventScroll: true });
    const cursorIndex = textarea.value.length;
    textarea.setSelectionRange(cursorIndex, cursorIndex);
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  return (
    <form
      className={cn(
        annotationCardBase,
        annotationThreadClassName(threadPosition),
        'flex-col'
      )}
      onSubmit={(event) => {
        event.preventDefault();
        handleSave();
      }}
    >
      <div className="flex w-full gap-2.5">
        <CommentAuthorAvatar
          alt={authorAvatarAlt}
          seed={authorAvatarAlt}
          src={authorAvatarUrl}
        />
        <div className="min-w-0 flex-1 rounded-md border border-[#d0d7de] bg-[var(--diffshub-annotation-bg,var(--color-card))] dark:border-[#30363d]">
          <textarea
            ref={textareaRef}
            value={message}
            disabled={isSaving}
            onChange={({ currentTarget }) => setMessage(currentTarget.value)}
            onKeyDown={(event) => {
              if (isSaving) {
                return;
              }
              if (event.key === 'Escape') {
                event.preventDefault();
                tryCancel();
                return;
              }

              if (
                (!event.metaKey && !event.ctrlKey) ||
                event.key !== 'Enter'
              ) {
                return;
              }

              event.preventDefault();
              handleSave();
            }}
            placeholder="Add a comment..."
            rows={3}
            aria-busy={isSaving || undefined}
            className="field-sizing-content block min-h-22 w-full resize-y rounded-t-md bg-transparent px-3 py-2 text-[14px] leading-[1.5] text-inherit placeholder:text-[#57606a] disabled:cursor-wait disabled:opacity-70 focus:outline-none dark:placeholder:text-[#8b949e]"
          />
          <div className="flex w-full justify-end gap-2 border-t border-[#d0d7de] bg-[#f6f8fa] px-2 py-2 dark:border-[#30363d] dark:bg-[#161b22]">
            {getSuggestionText != null && (
              <Button
                type="button"
                variant="ghost"
                size="icon-md"
                disabled={isSaving}
                aria-label="Add a suggestion"
                title="Add a suggestion"
                className="mr-auto text-[#57606a] hover:text-[#24292f] dark:text-[#8b949e] dark:hover:text-[#c9d1d9]"
                onClick={() => {
                  const text = getSuggestionText();
                  if (text == null) {
                    toast.error('Could not find the commented lines in the diff.');
                    return;
                  }
                  insertSuggestion(text);
                }}
              >
                <FileDiff className="size-4" />
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isSaving}
              onClick={tryCancel}
              className="h-8 rounded-md border-[#d0d7de] bg-[#f6f8fa] px-3 text-[12px] font-medium text-[#24292f] shadow-none hover:bg-[#f3f4f6] dark:border-[#30363d] dark:bg-[#21262d] dark:text-[#c9d1d9] dark:hover:bg-[#30363d]"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="default"
              size="sm"
              disabled={trimmedMessage.length === 0 || isSaving}
              aria-busy={isSaving || undefined}
              className="h-8 rounded-md bg-[#1f883d] px-3 text-[12px] font-medium text-white shadow-none hover:bg-[#1a7f37] disabled:bg-[#95d8a6] disabled:text-white dark:bg-[#238636] dark:hover:bg-[#2ea043] dark:disabled:bg-[#2ea043]/50"
            >
              {isSaving && (
                <IconRefresh
                  aria-hidden="true"
                  className="size-3 -scale-x-100 animate-spin [animation-direction:reverse]"
                />
              )}
              {isSaving ? 'Posting...' : 'Comment'}
            </Button>
          </div>
        </div>
      </div>
    </form>
  );
}
