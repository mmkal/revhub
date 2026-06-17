import type { DiffLineAnnotation } from '@pierre/diffs';
import { IconArrowRight, IconRefresh } from '@pierre/icons';
import { useEffect, useRef, useState } from 'react';

import { CommentAuthorAvatar } from './CommentAuthorAvatar';
import { Button } from '@/components/Button';
import {
  annotationCardBase,
  type AvatarName,
  getRandomPersona,
} from '@/lib/annotation';
import { cn } from '@/lib/cn';
import type { DraftCommentMetadata } from '@/lib/types';

interface DraftAnnotationProps {
  annotation: DiffLineAnnotation<DraftCommentMetadata>;
  itemId: string;
  onCancel(itemId: string, key: string): void;
  onSave(
    itemId: string,
    key: string,
    message: string,
    author: AvatarName
  ): Promise<void> | void;
}

export function DraftAnnotation({
  annotation,
  itemId,
  onCancel,
  onSave,
}: DraftAnnotationProps) {
  const [message, setMessage] = useState(annotation.metadata.message);
  const [isSaving, setIsSaving] = useState(false);
  const [persona] = useState(getRandomPersona);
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
      await onSave(itemId, annotation.metadata.key, trimmedMessage, persona.name);
    } finally {
      isSavingRef.current = false;
      if (isMountedRef.current) {
        setIsSaving(false);
      }
    }
  }

  function tryCancel() {
    if (isSavingRef.current) {
      return;
    }
    if (trimmedMessage.length > 0 && !window.confirm('Discard this comment?')) {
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
      className={cn(annotationCardBase, 'flex-col md:flex-row')}
      onSubmit={(event) => {
        event.preventDefault();
        handleSave();
      }}
    >
      <div className="flex w-full gap-2.5">
        <CommentAuthorAvatar seed={persona.name} />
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

            if ((!event.shiftKey && !event.metaKey) || event.key !== 'Enter') {
              return;
            }

            event.preventDefault();
            handleSave();
          }}
          placeholder="Add a comment…"
          rows={2}
          aria-busy={isSaving || undefined}
          className="field-sizing-content w-full resize-none rounded-sm bg-transparent py-1.5 text-[14px] text-inherit placeholder:text-[var(--diffshub-popover-muted-fg,var(--color-muted-foreground))] disabled:cursor-wait disabled:opacity-70 focus:outline-none"
        />
      </div>
      <div className="flex w-full justify-between gap-3 pl-10.5 md:w-auto md:justify-end md:pl-0">
        <Button
          type="button"
          variant="muted"
          disabled={isSaving}
          onClick={tryCancel}
          className="text-muted-foreground hover:text-foreground gap-1 font-normal hover:no-underline md:hidden"
        >
          Cancel
        </Button>
        <Button
          type="submit"
          variant="default"
          size="icon-md"
          disabled={trimmedMessage.length === 0 || isSaving}
          aria-label={isSaving ? 'Posting comment' : 'Submit comment'}
          aria-busy={isSaving || undefined}
          className="hidden rounded-full bg-blue-500 hover:bg-blue-600 md:flex"
        >
          {isSaving ? (
            <IconRefresh
              aria-hidden="true"
              className="size-4 -scale-x-100 animate-spin [animation-direction:reverse]"
            />
          ) : (
            <IconArrowRight className="size-4 rotate-[-90deg]" />
          )}
        </Button>
        <Button
          type="submit"
          variant="default"
          disabled={trimmedMessage.length === 0 || isSaving}
          aria-busy={isSaving || undefined}
          className="gap-1.5 bg-blue-500 hover:bg-blue-600 md:hidden"
        >
          {isSaving ? 'Posting' : 'Submit'}
          {isSaving ? (
            <IconRefresh
              aria-hidden="true"
              className="-mr-0.5 size-3 -scale-x-100 animate-spin [animation-direction:reverse]"
            />
          ) : (
            <IconArrowRight className="-mr-0.5 size-3" />
          )}
        </Button>
      </div>
    </form>
  );
}
