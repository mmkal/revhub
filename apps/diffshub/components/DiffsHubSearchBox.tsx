'use client';

import { IconChevronSm, IconSearch } from '@pierre/icons';
import { useEffect, useRef } from 'react';

import { CHROME_ICON_BUTTON_CLASS } from './chromeButtonStyles';
import { Button } from '@/components/Button';
import { cn } from '@/lib/cn';

const SEARCH_DEBOUNCE_MS = 250;

interface DiffsHubSearchBoxProps {
  className?: string;
  // Index of the match currently navigated to, or -1 when there is none.
  currentMatchIndex: number;
  matchCount: number;
  onNext(): void;
  onPrevious(): void;
  onQueryChange(query: string): void;
  queryActive: boolean;
}

// Browser-style find for the virtualized diff viewer (native Cmd+F can't see
// unrendered hunks). The input is uncontrolled and debounced; Cmd/Ctrl+F
// focuses it, Enter / Shift+Enter step through matches, Escape clears.
export function DiffsHubSearchBox({
  className,
  currentMatchIndex,
  matchCount,
  onNext,
  onPrevious,
  onQueryChange,
  queryActive,
}: DiffsHubSearchBoxProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const debounceRef = useRef<number | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.shiftKey &&
        !event.altKey &&
        event.key.toLowerCase() === 'f'
      ) {
        event.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const scheduleQueryChange = (query: string) => {
    if (debounceRef.current != null) {
      window.clearTimeout(debounceRef.current);
    }
    debounceRef.current = window.setTimeout(() => {
      debounceRef.current = null;
      onQueryChange(query);
    }, SEARCH_DEBOUNCE_MS);
  };

  const clear = () => {
    if (inputRef.current != null) {
      inputRef.current.value = '';
      inputRef.current.blur();
    }
    if (debounceRef.current != null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    onQueryChange('');
  };

  return (
    <div className={cn('flex items-center gap-0.5', className)}>
      <div className="relative flex items-center">
        <IconSearch className="pointer-events-none absolute left-2 size-3 opacity-50" />
        <input
          ref={inputRef}
          type="search"
          placeholder="Search diff (⌘F)"
          aria-label="Search diff"
          autoComplete="off"
          spellCheck={false}
          className="h-7 w-44 rounded-md border border-[var(--color-border-opaque)] bg-transparent pr-14 pl-7 text-xs outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] [&::-webkit-search-cancel-button]:hidden"
          onChange={(event) => scheduleQueryChange(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              if (event.shiftKey) {
                onPrevious();
              } else {
                onNext();
              }
            } else if (event.key === 'Escape') {
              event.preventDefault();
              clear();
            }
          }}
        />
        {queryActive && (
          <span
            className={cn(
              'pointer-events-none absolute right-2 text-[11px] tabular-nums',
              matchCount === 0 ? 'text-red-500 dark:text-red-400' : 'opacity-60'
            )}
          >
            {matchCount === 0
              ? '0/0'
              : `${currentMatchIndex + 1}/${matchCount}`}
          </span>
        )}
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon-md"
        aria-label="Previous match"
        title="Previous match (Shift+Enter)"
        disabled={matchCount === 0}
        className={CHROME_ICON_BUTTON_CLASS}
        onClick={onPrevious}
      >
        <IconChevronSm className="size-4 rotate-180 md:size-3" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-md"
        aria-label="Next match"
        title="Next match (Enter)"
        disabled={matchCount === 0}
        className={CHROME_ICON_BUTTON_CLASS}
        onClick={onNext}
      >
        <IconChevronSm className="size-4 md:size-3" />
      </Button>
    </div>
  );
}
