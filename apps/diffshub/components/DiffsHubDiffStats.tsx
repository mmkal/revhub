'use client';

import { IconSymbolDiffstatFill } from '@pierre/icons';
import { memo, useEffect, useState } from 'react';

import { StatItem } from './StatItem';
import { StatusRow } from './StatusRow';
import { Switch } from './Switch';
import type {
  DiffsHubDiffStats as DiffsHubDiffStatsData,
  DiffsHubGroupDiffStats,
} from '@/lib/types';

interface DiffsHubDiffStatsProps {
  expanded: boolean;
  groupStats?: readonly DiffsHubGroupDiffStats[];
  onToggle(): void;
  stats: DiffsHubDiffStatsData | null;
  streaming: boolean;
}

export const DiffsHubDiffStats = memo(function DiffsHubDiffStats({
  expanded,
  groupStats,
  onToggle,
  stats,
  streaming,
}: DiffsHubDiffStatsProps) {
  // Subtracts heuristically-detected comment-only changed lines from the
  // Additions/Deletions counts, for a rough sense of how much actual code
  // complexity a diff adds. Presentation-only: nothing outside this panel
  // changes.
  const [excludeComments, setExcludeComments] = useState(false);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'F2') {
        event.preventDefault();
        onToggle();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onToggle]);

  if (stats == null) {
    return null;
  }

  return (
    <>
      <StatusRow icon={IconSymbolDiffstatFill}>
        <button
          type="button"
          onClick={onToggle}
          className="text-muted-foreground hover:text-foreground flex w-full cursor-pointer items-center gap-1 text-sm focus:outline-none"
          aria-expanded={expanded}
        >
          Diff Stats
          <span className="text-muted-foreground/50 hidden md:inline">
            (F2)
          </span>
          {streaming && <StreamingIndicator />}
        </button>
      </StatusRow>
      {expanded && (
        <div className="ml-10 md:mr-3">
          <StatItem
            label="Files"
            value={stats.fileCount}
            valueClassName="text-foreground font-semibold"
          />
          <StatItem
            label="Additions"
            value={
              excludeComments
                ? stats.addedLines - stats.commentAddedLines
                : stats.addedLines
            }
            valueClassName="text-green-600 dark:text-green-400 font-semibold"
          />
          <StatItem
            label="Deletions"
            value={
              excludeComments
                ? stats.deletedLines - stats.commentDeletedLines
                : stats.deletedLines
            }
            valueClassName="text-red-600 dark:text-red-400 font-semibold"
          />
          <StatItem
            label="Lines"
            value={stats.totalLinesOfCode}
            valueClassName="text-foreground font-semibold"
          />
          {groupStats != null && groupStats.length > 0 && (
            <div className="mt-1">
              {groupStats.map((group) => (
                <GroupStatRow
                  key={group.name}
                  excludeComments={excludeComments}
                  group={group}
                />
              ))}
            </div>
          )}
          <label className="border-border/75 flex cursor-pointer items-center justify-between border-t py-1 pr-4 text-[12px] md:pr-0">
            <span className="text-muted-foreground">Exclude comments</span>
            <Switch
              checked={excludeComments}
              onCheckedChange={setExcludeComments}
            />
          </label>
        </div>
      )}
    </>
  );
});

const GROUP_STAT_NUMBER_FORMATTER = new Intl.NumberFormat('en-US');

function GroupStatRow({
  excludeComments,
  group,
}: {
  excludeComments: boolean;
  group: DiffsHubGroupDiffStats;
}) {
  const addedLines = excludeComments
    ? group.addedLines - group.commentAddedLines
    : group.addedLines;
  const deletedLines = excludeComments
    ? group.deletedLines - group.commentDeletedLines
    : group.deletedLines;
  return (
    <div className="border-border/75 flex items-center justify-between gap-2 border-t py-1 pr-4 text-[12px] md:pr-0">
      <div className="text-muted-foreground min-w-0 truncate">{group.name}</div>
      <span
        className="flex shrink-0 items-center gap-1.5 text-right tabular-nums"
        style={{ fontFamily: 'var(--font-berkeley-mono)' }}
      >
        <span className="text-muted-foreground">
          {GROUP_STAT_NUMBER_FORMATTER.format(group.fileCount)}
        </span>
        <span className="font-semibold text-green-600 dark:text-green-400">
          +{GROUP_STAT_NUMBER_FORMATTER.format(addedLines)}
        </span>
        <span className="font-semibold text-red-600 dark:text-red-400">
          −{GROUP_STAT_NUMBER_FORMATTER.format(deletedLines)}
        </span>
      </span>
    </div>
  );
}

function StreamingIndicator() {
  return (
    <span className="-mr-2 ml-auto rounded-full border border-yellow-500/40 bg-yellow-500/10 px-1.5 py-0.5 text-[10px] leading-none font-medium tracking-wide text-yellow-700 uppercase dark:text-yellow-300">
      streaming
    </span>
  );
}
