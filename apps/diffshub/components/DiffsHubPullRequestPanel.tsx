'use client';

import { IconChevronSm } from '@pierre/icons';
import { useState } from 'react';

import { CommentMarkdown } from './CommentMarkdown';
import { useChromeThemeProps } from './useChromeThemeProps';
import { cn } from '@/lib/cn';
import type { PullRequestInfo } from '@/lib/githubReviewComments';
import { diffshubChromeMapping } from '@/lib/theme/diffshubChromeMapping';

// Collapsible pull request description shown above the file diffs. The body
// renders with the same GFM markdown component as review comments and scrolls
// internally past a height cap so long descriptions don't crowd out the diffs.
export function DiffsHubPullRequestPanel({ pull }: { pull: PullRequestInfo }) {
  const [open, setOpen] = useState(true);
  // Match the header/sidebar/group-bar chrome so the panel sits on the same
  // themed surface.
  const { style: chromeStyle } = useChromeThemeProps(diffshubChromeMapping);
  const barStyle = Object.keys(chromeStyle).length > 0 ? chromeStyle : undefined;

  return (
    <section className="flex min-h-0 shrink-0 flex-col">
      <div
        className={cn(
          'flex w-full items-center gap-2 border-b border-[var(--color-border-opaque)] px-4 py-2 text-sm',
          barStyle == null && 'bg-[var(--diffshub-sidebar-bg)]'
        )}
        style={barStyle}
      >
        <button
          type="button"
          aria-expanded={open}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
          onClick={() => setOpen((prev) => !prev)}
        >
          <IconChevronSm
            aria-hidden="true"
            className={cn(
              'size-4 shrink-0 transition-transform',
              !open && '-rotate-90'
            )}
          />
          <span className="min-w-0 truncate font-medium">{pull.title}</span>
        </button>
        <a
          href={pull.htmlUrl}
          target="_blank"
          rel="noreferrer noopener"
          className="shrink-0 opacity-60 transition-opacity hover:opacity-100"
        >
          #{pull.number}
        </a>
        <span className="flex shrink-0 items-center gap-1.5 text-xs opacity-60">
          <img
            src={pull.author.avatarUrl}
            alt=""
            className="size-4 rounded-full"
          />
          {pull.author.login}
        </span>
      </div>
      {open && (
        <div
          className={cn(
            'max-h-[40vh] overflow-y-auto overscroll-contain border-b border-[var(--color-border-opaque)] px-4 py-3',
            barStyle == null && 'bg-[var(--diffshub-sidebar-bg)]'
          )}
          style={barStyle}
        >
          {pull.body.trim() === '' ? (
            <p className="text-sm italic opacity-60">
              No description provided.
            </p>
          ) : (
            <CommentMarkdown>{pull.body}</CommentMarkdown>
          )}
        </div>
      )}
    </section>
  );
}
