'use client';

import { IconCheck, IconChevronSm } from '@pierre/icons';
import { useMemo, useState } from 'react';

import { CommentMarkdown } from './CommentMarkdown';
import { useChromeThemeProps } from './useChromeThemeProps';
import { Button } from '@/components/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/DropdownMenu';
import { cn } from '@/lib/cn';
import type {
  PullRequestInfo,
  PullTimelineEntry,
} from '@/lib/githubReviewComments';
import { diffshubChromeMapping } from '@/lib/theme/diffshubChromeMapping';
import { getDropdownThemeStyle } from '@/lib/theme/dropdownChromeStyle';

interface DiffsHubPullRequestPanelProps {
  onSinceChange(sha: string | null): void;
  pull: PullRequestInfo;
  sinceSha: string | null;
  timeline: readonly PullTimelineEntry[];
}

// Collapsible pull request description shown above the file diffs, plus the
// "diff since…" picker: pick any commit or submitted review on the PR to view
// only the changes after it (GitHub's compare/<sha>...<head> diff). The picker
// trigger doubles as the indicator that a partial diff is showing.
export function DiffsHubPullRequestPanel({
  onSinceChange,
  pull,
  sinceSha,
  timeline,
}: DiffsHubPullRequestPanelProps) {
  const [open, setOpen] = useState(true);
  const { style: chromeStyle } = useChromeThemeProps(diffshubChromeMapping);
  const barStyle = Object.keys(chromeStyle).length > 0 ? chromeStyle : undefined;
  const dropdownThemeStyle = useMemo(
    () => getDropdownThemeStyle(barStyle),
    [barStyle]
  );

  // Commits newer than the selected sha, for the "· N commits" summary and
  // the merge warning. Null when the sha isn't in the commit list (e.g. a
  // review against a since-force-pushed head).
  const sinceSummary = useMemo(() => {
    if (sinceSha == null) {
      return null;
    }
    const commits = timeline.filter((entry) => entry.kind === 'commit');
    const sinceIndex = commits.findIndex((commit) =>
      commit.sha.startsWith(sinceSha)
    );
    if (sinceIndex === -1) {
      return { commitCount: null, mergeCount: 0 };
    }
    const newer = commits.slice(0, sinceIndex);
    return {
      commitCount: newer.length,
      mergeCount: newer.filter((commit) => commit.isMerge).length,
    };
  }, [sinceSha, timeline]);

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
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={timeline.length === 0}
              title={
                timeline.length === 0
                  ? 'Commits and reviews are unavailable for this pull request'
                  : 'Show only changes since a commit or review'
              }
              className={cn(
                'shrink-0 gap-1 border border-[var(--color-border-opaque)] font-normal',
                sinceSha != null && 'font-medium'
              )}
            >
              {sinceSha == null ? (
                'Full diff'
              ) : (
                <>
                  Since <span className="font-mono">{sinceSha.slice(0, 7)}</span>
                  {sinceSummary?.commitCount != null && (
                    <span className="opacity-60">
                      · {sinceSummary.commitCount}{' '}
                      {sinceSummary.commitCount === 1 ? 'commit' : 'commits'}
                    </span>
                  )}
                  {sinceSummary != null && sinceSummary.mergeCount > 0 && (
                    <span
                      className="rounded-full bg-yellow-500/15 px-1.5 text-[10px] text-yellow-700 dark:text-yellow-300"
                      title="Merge commits from the base branch are in this range, so their changes show up here too"
                    >
                      {sinceSummary.mergeCount}{' '}
                      {sinceSummary.mergeCount === 1 ? 'merge' : 'merges'}
                    </span>
                  )}
                </>
              )}
              <IconChevronSm aria-hidden="true" className="size-3" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="w-[420px] max-w-[90vw] p-2"
            style={dropdownThemeStyle}
          >
            <DropdownMenuLabel className="flex flex-col px-2 font-normal">
              Show changes since…
              <small className="text-muted-foreground text-xs">
                The selected commit's own changes are not included.
              </small>
            </DropdownMenuLabel>
            <DropdownMenuSeparator className="mx-2" />
            <DropdownMenuItem
              className="gap-2"
              onSelect={() => onSinceChange(null)}
            >
              <span className="flex-1">Full diff</span>
              {sinceSha == null && <IconCheck />}
            </DropdownMenuItem>
            <DropdownMenuSeparator className="mx-2" />
            <div className="cv-mini-scrollbar max-h-[60vh] overflow-y-auto overscroll-contain">
              {timeline.map((entry) => (
                <TimelineMenuItem
                  key={entry.kind === 'commit' ? entry.sha : `review-${entry.id}`}
                  entry={entry}
                  selected={sinceSha != null && entry.sha.startsWith(sinceSha)}
                  onSelect={() => onSinceChange(entry.sha)}
                />
              ))}
            </div>
          </DropdownMenuContent>
        </DropdownMenu>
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

const REVIEW_STATE_STYLES: Record<string, { label: string; className: string }> =
  {
    APPROVED: {
      label: 'approved',
      className: 'text-[light-dark(#16a994,#00cab1)]',
    },
    CHANGES_REQUESTED: {
      label: 'changes requested',
      className: 'text-[light-dark(#ff2e3f,#ff6762)]',
    },
    COMMENTED: { label: 'commented', className: 'opacity-60' },
    DISMISSED: { label: 'dismissed', className: 'opacity-60' },
  };

function TimelineMenuItem({
  entry,
  onSelect,
  selected,
}: {
  entry: PullTimelineEntry;
  onSelect(): void;
  selected: boolean;
}) {
  if (entry.kind === 'commit') {
    return (
      <DropdownMenuItem className="gap-2" onSelect={onSelect}>
        <span className="shrink-0 font-mono text-xs opacity-60">
          {entry.sha.slice(0, 7)}
        </span>
        <span className="min-w-0 flex-1 truncate">{entry.subject}</span>
        {entry.isMerge && (
          <span className="shrink-0 rounded-full bg-yellow-500/15 px-1.5 text-[10px] text-yellow-700 dark:text-yellow-300">
            merge
          </span>
        )}
        <span className="shrink-0 text-xs opacity-60">
          {formatRelativeDate(entry.date)}
        </span>
        {selected ? <IconCheck /> : <span className="size-4" />}
      </DropdownMenuItem>
    );
  }

  const state = REVIEW_STATE_STYLES[entry.state] || {
    label: entry.state.toLowerCase(),
    className: 'opacity-60',
  };
  return (
    <DropdownMenuItem className="gap-2" onSelect={onSelect}>
      <img
        src={entry.reviewer.avatarUrl}
        alt=""
        className="size-4 shrink-0 rounded-full"
      />
      <span className="min-w-0 truncate">{entry.reviewer.login}</span>
      <span className={cn('shrink-0 text-xs', state.className)}>
        {state.label}
      </span>
      <span className="min-w-0 flex-1" />
      <span className="shrink-0 text-xs opacity-60">
        {formatRelativeDate(entry.date)}
      </span>
      {selected ? <IconCheck /> : <span className="size-4" />}
    </DropdownMenuItem>
  );
}

const RELATIVE_TIME_FORMATTER = new Intl.RelativeTimeFormat('en', {
  numeric: 'auto',
});
const RELATIVE_TIME_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 1000 * 60 * 60 * 24 * 365],
  ['month', 1000 * 60 * 60 * 24 * 30],
  ['day', 1000 * 60 * 60 * 24],
  ['hour', 1000 * 60 * 60],
  ['minute', 1000 * 60],
];

function formatRelativeDate(iso: string): string {
  const elapsed = new Date(iso).getTime() - Date.now();
  if (Number.isNaN(elapsed)) {
    return '';
  }
  for (const [unit, ms] of RELATIVE_TIME_UNITS) {
    if (Math.abs(elapsed) >= ms) {
      return RELATIVE_TIME_FORMATTER.format(Math.round(elapsed / ms), unit);
    }
  }
  return 'just now';
}
