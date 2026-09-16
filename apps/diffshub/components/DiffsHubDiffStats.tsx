'use client';

import { IconSymbolDiffstatFill } from '@pierre/icons';
import { memo, useEffect } from 'react';

import { StatItem } from './StatItem';
import { StatusRow } from './StatusRow';
import { Switch } from './Switch';
import { excludedLineCount } from '@/lib/generatedFiles';
import type {
  DiffsHubDiffStats as DiffsHubDiffStatsData,
  DiffsHubGeneratedLineStats,
  DiffsHubGroupDiffStats,
} from '@/lib/types';

interface DiffsHubDiffStatsProps {
  excludeComments: boolean;
  excludeGenerated: boolean;
  expanded: boolean;
  // Line totals of the repo's linguist-generated files in this diff. Null
  // until the .gitattributes fetch and full item list settle; the "Exclude
  // generated" toggle only shows when the diff actually touches any.
  generatedStats?: DiffsHubGeneratedLineStats | null;
  groupStats?: readonly DiffsHubGroupDiffStats[];
  onExcludeCommentsChange(checked: boolean): void;
  onExcludeGeneratedChange(checked: boolean): void;
  onToggle(): void;
  stats: DiffsHubDiffStatsData | null;
  streaming: boolean;
}

export const DiffsHubDiffStats = memo(function DiffsHubDiffStats({
  excludeComments,
  excludeGenerated,
  expanded,
  generatedStats,
  groupStats,
  onExcludeCommentsChange,
  onExcludeGeneratedChange,
  onToggle,
  stats,
  streaming,
}: DiffsHubDiffStatsProps) {
  // The exclusion toggles subtract heuristically-detected comment-only lines
  // and linguist-generated files from the Additions/Deletions counts, for a
  // rough sense of how much actual code complexity a diff adds. State lives
  // in ReviewUI because the group tabs' +/- counts follow the same
  // exclusions.
  const generated =
    generatedStats != null && generatedStats.fileCount > 0
      ? generatedStats
      : null;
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
            value={excludedLineCount({
              totalLines: stats.addedLines,
              commentLines: stats.commentAddedLines,
              generated,
              generatedLines: generated?.addedLines ?? 0,
              generatedCommentLines: generated?.commentAddedLines ?? 0,
              excludeComments,
              excludeGenerated,
            })}
            valueClassName="text-green-600 dark:text-green-400 font-semibold"
          />
          <StatItem
            label="Deletions"
            value={excludedLineCount({
              totalLines: stats.deletedLines,
              commentLines: stats.commentDeletedLines,
              generated,
              generatedLines: generated?.deletedLines ?? 0,
              generatedCommentLines: generated?.commentDeletedLines ?? 0,
              excludeComments,
              excludeGenerated,
            })}
            valueClassName="text-red-600 dark:text-red-400 font-semibold"
          />
          <StatItem
            label="Lines"
            value={stats.totalLinesOfCode}
            valueClassName="text-foreground font-semibold"
          />
          {groupStats != null && groupStats.length > 0 && (
            <div className="border-border/75 border-t pt-1 pb-1.5">
              <div className="text-muted-foreground/60 py-0.5 text-[10px] font-medium tracking-wider uppercase">
                Groups
              </div>
              {groupStats.map((group) => (
                <GroupStatRow
                  key={group.name}
                  excludeComments={excludeComments}
                  excludeGenerated={excludeGenerated && generated != null}
                  group={group}
                />
              ))}
            </div>
          )}
          <label className="border-border/75 flex cursor-pointer items-center justify-between border-t py-1 pr-4 text-[12px] md:pr-0">
            <span className="text-muted-foreground">Exclude comments</span>
            <Switch
              checked={excludeComments}
              onCheckedChange={onExcludeCommentsChange}
            />
          </label>
          {generated != null && (
            <label
              className="border-border/75 flex cursor-pointer items-center justify-between border-t py-1 pr-4 text-[12px] md:pr-0"
              title={`${generated.fileCount} file${generated.fileCount === 1 ? '' : 's'} marked linguist-generated in .gitattributes`}
            >
              <span className="text-muted-foreground">Exclude generated</span>
              <Switch
                checked={excludeGenerated}
                onCheckedChange={onExcludeGeneratedChange}
              />
            </label>
          )}
        </div>
      )}
    </>
  );
});


const GROUP_STAT_NUMBER_FORMATTER = new Intl.NumberFormat('en-US');

function GroupStatRow({
  excludeComments,
  excludeGenerated,
  group,
}: {
  excludeComments: boolean;
  excludeGenerated: boolean;
  group: DiffsHubGroupDiffStats;
}) {
  const generated = group.generated ?? null;
  const addedLines = excludedLineCount({
    totalLines: group.addedLines,
    commentLines: group.commentAddedLines,
    generated,
    generatedLines: generated?.addedLines ?? 0,
    generatedCommentLines: generated?.commentAddedLines ?? 0,
    excludeComments,
    excludeGenerated,
  });
  const deletedLines = excludedLineCount({
    totalLines: group.deletedLines,
    commentLines: group.commentDeletedLines,
    generated,
    generatedLines: generated?.deletedLines ?? 0,
    generatedCommentLines: generated?.commentDeletedLines ?? 0,
    excludeComments,
    excludeGenerated,
  });
  return (
    <div className="flex items-center justify-between gap-2 py-0.5 pr-4 text-[12px] md:pr-0">
      <div className="text-muted-foreground min-w-0 truncate pl-2">
        {group.name}
      </div>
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
