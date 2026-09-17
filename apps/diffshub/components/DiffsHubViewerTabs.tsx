'use client';

import { IconCheck, IconChevronSm } from '@pierre/icons';
import { useMemo } from 'react';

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
  CommitTimelineEntry,
  PullRequestInfo,
  PullTimelineEntry,
} from '@/lib/githubReviewComments';
import { diffshubChromeMapping } from '@/lib/theme/diffshubChromeMapping';
import { getDropdownThemeStyle } from '@/lib/theme/dropdownChromeStyle';

export interface ViewerTab {
  id: string;
  label: string;
  // Group tabs only: shown as "+N −N" in the tab (replaced by the match-count
  // badge while a search is active).
  addedLines?: number;
  deletedLines?: number;
}

interface DiffsHubViewerTabsProps {
  activeTabId: string;
  // Newest-first commits shown in the Commits tab (compare views) and below
  // the PR description (pull views). Each row expands to the full message.
  commits: readonly CommitTimelineEntry[];
  onSelectTab(id: string): void;
  onSinceChange(sha: string | null): void;
  // Null for non-PR diffs (no PR tab, no since-picker), where the row holds
  // just the group tabs.
  pull: PullRequestInfo | null;
  // Present only while a search query is active; shows per-tab hit counts.
  searchMatchCountsByTabId?: ReadonlyMap<string, number>;
  sinceSha: string | null;
  tabs: readonly ViewerTab[];
  timeline: readonly PullTimelineEntry[];
}

// The single tab row above the file diffs: one tab per file group (or a lone
// "Files" tab when ungrouped) plus a "PR" tab holding the pull request
// description, so many groups cost one row of vertical space instead of a
// stack of section bars. The row also hosts the "diff since…" picker: pick any
// commit or submitted review on the PR to view only the changes after it
// (GitHub's compare/<sha>...<head> diff). The picker trigger doubles as the
// indicator that a partial diff is showing.
export function DiffsHubViewerTabs({
  activeTabId,
  commits,
  onSelectTab,
  onSinceChange,
  pull,
  searchMatchCountsByTabId,
  sinceSha,
  tabs,
  timeline,
}: DiffsHubViewerTabsProps) {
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

  const prTabActive = activeTabId === 'pr' && pull != null;
  const commitsTabActive = activeTabId === 'commits';
  const panelActive = prTabActive || commitsTabActive;

  return (
    <section
      className={cn('flex min-h-0 flex-col', panelActive ? 'flex-1' : 'shrink-0')}
    >
      <div
        className={cn(
          'flex w-full shrink-0 items-stretch gap-2 border-b border-[var(--color-border-opaque)] pr-2 md:pr-4',
          barStyle == null && 'bg-[var(--diffshub-sidebar-bg)]'
        )}
        style={barStyle}
      >
        <div
          role="tablist"
          className="cv-mini-scrollbar flex min-w-0 flex-1 items-stretch overflow-x-auto px-1"
        >
          {tabs.map((tab) => {
            const active = tab.id === activeTabId;
            const matchCount = searchMatchCountsByTabId?.get(tab.id);
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                title={tab.label}
                className={cn(
                  '-mb-px flex shrink-0 cursor-pointer items-center gap-1.5 border-b-2 px-3 py-2 text-sm whitespace-nowrap',
                  active
                    ? 'border-current font-medium'
                    : 'border-transparent opacity-60 hover:opacity-100'
                )}
                onClick={() => onSelectTab(tab.id)}
              >
                <span className="max-w-40 truncate">{tab.label}</span>
                {matchCount != null ? (
                  <span
                    className={cn(
                      'rounded-full px-1.5 text-[11px] tabular-nums',
                      matchCount > 0
                        ? 'bg-[color-mix(in_srgb,currentColor_15%,transparent)]'
                        : 'opacity-40'
                    )}
                  >
                    {matchCount}
                  </span>
                ) : (
                  tab.addedLines != null &&
                  tab.deletedLines != null && (
                    <span className="flex items-center gap-1 font-mono text-[11px] tabular-nums">
                      <span className="text-[light-dark(#16a994,#00cab1)]">
                        +{tab.addedLines}
                      </span>
                      <span className="text-[light-dark(#ff2e3f,#ff6762)]">
                        −{tab.deletedLines}
                      </span>
                    </span>
                  )
                )}
              </button>
            );
          })}
        </div>
        {pull != null && (
          <div className="flex shrink-0 items-center gap-2 text-sm">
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
                      Since{' '}
                      <span className="font-mono">{sinceSha.slice(0, 7)}</span>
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
                      key={
                        entry.kind === 'commit'
                          ? entry.sha
                          : `review-${entry.id}`
                      }
                      entry={entry}
                      selected={
                        sinceSha != null && entry.sha.startsWith(sinceSha)
                      }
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
        )}
      </div>
      {panelActive && (
        <div
          className={cn(
            'min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3',
            barStyle == null && 'bg-[var(--diffshub-sidebar-bg)]'
          )}
          style={barStyle}
        >
          {prTabActive && (
            <>
              <h1 className="mb-2 text-lg font-semibold">{pull.title}</h1>
              {pull.body.trim() === '' ? (
                <p className="text-sm italic opacity-60">
                  No description provided.
                </p>
              ) : (
                <CommentMarkdown>{pull.body}</CommentMarkdown>
              )}
            </>
          )}
          {commits.length > 0 && (
            <div className={cn(prTabActive && 'mt-6')}>
              {prTabActive && (
                <h2 className="mb-1 text-sm font-semibold opacity-70">
                  Commits
                </h2>
              )}
              <CommitsList commits={commits} />
            </div>
          )}
        </div>
      )}
    </section>
  );
}

// Newest-first commit rows: short hash, headline, relative time. Rows with a
// message body expand on click (native <details>) to the rest of the message
// rendered as markdown.
function CommitsList({
  commits,
}: {
  commits: readonly CommitTimelineEntry[];
}) {
  return (
    <div className="border-border/75 divide-border/75 max-w-[900px] divide-y rounded-md border">
      {commits.map((commit) => {
        const body = commit.message
          .split('\n')
          .slice(1)
          .join('\n')
          .trim();
        const row = (
          <>
            <span className="shrink-0 font-mono text-xs opacity-60">
              {commit.sha.slice(0, 7)}
            </span>
            <span className="min-w-0 flex-1 truncate text-sm">
              {commit.subject}
            </span>
            {commit.isMerge && (
              <span className="shrink-0 rounded-full bg-yellow-500/15 px-1.5 text-[10px] text-yellow-700 dark:text-yellow-300">
                merge
              </span>
            )}
            {commit.author.avatarUrl !== '' && (
              <img
                src={commit.author.avatarUrl}
                alt={commit.author.login}
                title={commit.author.login}
                className="size-4 shrink-0 rounded-full"
              />
            )}
            <span
              className="shrink-0 text-xs whitespace-nowrap opacity-60"
              title={new Date(commit.date).toLocaleString()}
            >
              {formatRelativeDate(commit.date)}
            </span>
          </>
        );
        if (body === '') {
          return (
            <div
              key={commit.sha}
              className="flex items-center gap-2 px-3 py-2"
            >
              <span aria-hidden className="size-3 shrink-0" />
              {row}
            </div>
          );
        }
        return (
          <details key={commit.sha} className="group">
            <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 hover:bg-[color-mix(in_srgb,currentColor_5%,transparent)] [&::-webkit-details-marker]:hidden">
              <IconChevronSm
                aria-hidden
                className="size-3 shrink-0 -rotate-90 opacity-50 transition-transform group-open:rotate-0"
              />
              {row}
            </summary>
            <div className="border-border/50 ml-8 border-l py-2 pr-3 pl-3 text-sm">
              <CommentMarkdown>{body}</CommentMarkdown>
            </div>
          </details>
        );
      })}
    </div>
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
