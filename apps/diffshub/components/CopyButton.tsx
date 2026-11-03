'use client';

import { IconCopy } from '@pierre/icons';
import { toast } from 'sonner';

import { cn } from '@/lib/cn';

interface CopyButtonProps {
  className?: string;
  label: string;
  text: string;
}

// Small icon button that copies `text` (a file path, a branch name) and
// confirms with a toast, like GitHub's copy buttons next to those.
export function CopyButton({ className, label, text }: CopyButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        'text-muted-foreground hover:bg-muted hover:text-foreground inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md transition',
        className
      )}
      onClick={async (event) => {
        // File headers handle clicks themselves (collapse, line selection).
        event.preventDefault();
        event.stopPropagation();
        try {
          await navigator.clipboard.writeText(text);
          toast.success(`Copied ${text}`);
        } catch (error) {
          console.warn('Failed to copy', error);
          toast.error('Could not copy to the clipboard.');
        }
      }}
    >
      <IconCopy aria-hidden="true" className="size-3.5" />
    </button>
  );
}
