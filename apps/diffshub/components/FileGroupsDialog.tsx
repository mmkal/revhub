'use client';

import { type FormEvent } from 'react';

import { Button } from '@/components/Button';

interface FileGroupsDialogProps {
  initialValue: string;
  onCancel(): void;
  // Called with the textarea contents on OK / Cmd+Enter. The parent decides
  // whether to close (valid or empty config) or keep the dialog open (parse
  // error, so the user can fix their YAML in place).
  onSubmit(text: string): void;
}

// Minimal modal for editing the file-groups YAML. Deliberately plain: a
// textarea plus OK/Cancel, the closest multiline equivalent of the
// window.prompt it replaced.
export function FileGroupsDialog({
  initialValue,
  onCancel,
  onSubmit,
}: FileGroupsDialogProps) {
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = new FormData(event.currentTarget).get('groups');
    onSubmit(typeof text === 'string' ? text : '');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onCancel}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-label="File groups"
        className="border-border bg-background w-[480px] max-w-full rounded-lg border p-4 shadow-xl"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            onCancel();
          } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.currentTarget.requestSubmit();
          }
        }}
        onSubmit={handleSubmit}
      >
        <h2 className="text-sm font-medium">File groups</h2>
        <p className="text-muted-foreground mt-1 text-xs">
          YAML mapping of group name to glob(s). Last matching group wins.
          Leave empty to remove grouping.
        </p>
        <textarea
          autoFocus
          name="groups"
          rows={10}
          spellCheck={false}
          defaultValue={initialValue}
          className="border-border focus-visible:border-ring focus-visible:ring-ring/50 mt-3 w-full resize-y rounded-md border bg-transparent p-2 font-mono text-xs outline-none focus-visible:ring-[3px]"
        />
        <div className="mt-3 flex justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" size="sm">
            OK
          </Button>
        </div>
      </form>
    </div>
  );
}
