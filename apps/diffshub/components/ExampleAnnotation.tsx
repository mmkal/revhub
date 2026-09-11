import type { CodeViewLineSelection, DiffLineAnnotation } from '@pierre/diffs';
import {
  ChevronRight,
  CircleDot,
  Ellipsis,
  EyeOff,
  FileCode2,
  LinkIcon,
  MessageSquareWarning,
  Pencil,
  TextQuote,
  Trash2,
} from 'lucide-react';
import { memo, type ReactNode } from 'react';

import { CommentMarkdown } from './CommentMarkdown';
import { CommentAuthorAvatar } from './CommentAuthorAvatar';
import { Button } from '@/components/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/DropdownMenu';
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
  // Only editable comments (browser-local ones) pass this; without it the
  // Edit menu item stays disabled.
  onEdit?(itemId: string, key: string): void;
  onReply(initialMessage: string): void;
  onToggleSelection(selection: CodeViewLineSelection): void;
}

export const ExampleAnnotation = memo(function ExampleAnnotation({
  annotation,
  itemId,
  showReplyBox,
  threadPosition,
  onDelete,
  onEdit,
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
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex min-w-0 items-start gap-2 pr-8">
          <strong className="mt-1 block min-w-0 flex-1 truncate text-[14px]">
            {annotation.metadata.author}
          </strong>
          <CommentActionsMenu
            htmlUrl={annotation.metadata.htmlUrl}
            message={annotation.metadata.message}
            onDelete={() => onDelete(itemId, annotation.metadata.key)}
            onEdit={
              onEdit == null
                ? undefined
                : () => onEdit(itemId, annotation.metadata.key)
            }
            onQuoteReply={() =>
              onReply(quotedReplyMarkdown(annotation.metadata.message))
            }
          />
        </div>
        <CommentMarkdown>{annotation.metadata.message}</CommentMarkdown>
        {showReplyBox && (
          <button
            type="button"
            className="mt-3 flex min-h-8 w-full items-center rounded-md border border-[#d0d7de] bg-[#f6f8fa] px-3 py-1 text-left text-[13px] text-[#57606a] hover:bg-[#f3f4f6] focus-visible:ring-2 focus-visible:ring-[#0969da] focus-visible:outline-none dark:border-[#30363d] dark:bg-[#161b22] dark:text-[#8b949e] dark:hover:bg-[#1c2128]"
            onClick={(event) => {
              event.stopPropagation();
              onReply('');
            }}
          >
            Reply...
          </button>
        )}
      </div>
    </div>
  );
});

interface CommentActionsMenuProps {
  htmlUrl: string | null;
  message: string;
  onDelete(): void;
  onEdit?(): void;
  onQuoteReply(): void;
}

function CommentActionsMenu({
  htmlUrl,
  message,
  onDelete,
  onEdit,
  onQuoteReply,
}: CommentActionsMenuProps) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-md"
          aria-label="Comment actions"
          title="Comment actions"
          className="absolute top-2 right-2 size-8 rounded-md border border-transparent text-[#57606a] opacity-0 shadow-none hover:border-[#d0d7de] hover:bg-[#f6f8fa] hover:text-[#24292f] group-hover:opacity-100 data-[state=open]:border-[#d0d7de] data-[state=open]:bg-[#f6f8fa] data-[state=open]:opacity-100 dark:text-[#8b949e] dark:hover:border-[#30363d] dark:hover:bg-[#21262d] dark:hover:text-[#f0f6fc] dark:data-[state=open]:border-[#30363d] dark:data-[state=open]:bg-[#21262d]"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
        >
          <Ellipsis className="size-5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={8}
        className="w-64 rounded-xl border-[#d0d7de] bg-white p-0 text-[14px] text-[#24292f] shadow-[0_8px_24px_rgb(140_149_159_/_20%)] dark:border-[#30363d] dark:bg-[#010409] dark:text-[#f0f6fc] dark:shadow-[0_8px_24px_rgb(1_4_9_/_80%)]"
      >
        <CommentMenuItem
          disabled={htmlUrl == null}
          icon={<LinkIcon className="size-4" />}
          onSelect={() => {
            if (htmlUrl != null) {
              copyText(htmlUrl);
            }
          }}
        >
          Copy link
        </CommentMenuItem>
        <CommentMenuItem
          icon={<FileCode2 className="size-4" />}
          onSelect={() => copyText(message)}
        >
          Copy Markdown
        </CommentMenuItem>
        <CommentMenuItem
          icon={<TextQuote className="size-4" />}
          onSelect={onQuoteReply}
        >
          Quote reply
        </CommentMenuItem>
        <DropdownMenuSeparator className="mx-0 my-0 bg-[#d8dee4] dark:bg-[#30363d]" />
        <CommentMenuItem disabled icon={<CircleDot className="size-4" />}>
          Reference in a new issue
        </CommentMenuItem>
        <DropdownMenuSeparator className="mx-0 my-0 bg-[#d8dee4] dark:bg-[#30363d]" />
        <CommentMenuItem
          disabled={onEdit == null}
          icon={<Pencil className="size-4" />}
          onSelect={onEdit}
        >
          Edit
        </CommentMenuItem>
        <CommentMenuItem
          disabled
          icon={<EyeOff className="size-4" />}
          trailingIcon={<ChevronRight className="size-4" />}
        >
          Hide
        </CommentMenuItem>
        <CommentMenuItem
          danger
          icon={<Trash2 className="size-4" />}
          onSelect={onDelete}
        >
          Delete
        </CommentMenuItem>
        <DropdownMenuSeparator className="mx-0 my-0 bg-[#d8dee4] dark:bg-[#30363d]" />
        <CommentMenuItem
          disabled
          icon={<MessageSquareWarning className="size-4" />}
        >
          Report content
        </CommentMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

interface CommentMenuItemProps {
  children: string;
  danger?: boolean;
  disabled?: boolean;
  icon: ReactNode;
  trailingIcon?: ReactNode;
  onSelect?(): void;
}

function CommentMenuItem({
  children,
  danger = false,
  disabled = false,
  icon,
  trailingIcon,
  onSelect,
}: CommentMenuItemProps) {
  return (
    <DropdownMenuItem
      disabled={disabled}
      variant={danger ? 'danger' : 'default'}
      className="h-12 gap-3 rounded-none px-4 text-[14px] font-medium focus:bg-[#f6f8fa] dark:focus:bg-[#161b22]"
      onSelect={(event) => {
        event.stopPropagation();
        onSelect?.();
      }}
    >
      <span className="flex size-5 items-center justify-center opacity-80">
        {icon}
      </span>
      <span className="min-w-0 flex-1">{children}</span>
      {trailingIcon}
    </DropdownMenuItem>
  );
}

function quotedReplyMarkdown(message: string) {
  return `${message
    .trim()
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n')}\n\n`;
}

function copyText(text: string) {
  if (navigator.clipboard != null && window.isSecureContext) {
    void navigator.clipboard.writeText(text);
    return;
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.append(textarea);
  textarea.select();
  try {
    document.execCommand('copy');
  } finally {
    textarea.remove();
  }
}
