'use client';

import type {
  CodeViewLineSelection,
  DiffIndicators,
  ThemeTypes,
} from '@pierre/diffs';
import { type CodeViewHandle, useStableCallback } from '@pierre/diffs/react';
import { IconChevronSm } from '@pierre/icons';
import {
  memo,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { DiffsHubViewer } from './DiffsHubViewer';
import { useChromeThemeProps } from './useChromeThemeProps';
import { cn } from '@/lib/cn';
import type { SessionUser } from '@/lib/githubReviewComments';
import { getTopVisibleItemId } from '@/lib/topVisibleItemId';
import type { DiffsHubFileGroup } from '@/lib/groupDiffsHubData';
import { diffshubChromeMapping } from '@/lib/theme/diffshubChromeMapping';
import type {
  CommentMetadata,
  DiffsHubDeletedCommentEvent,
  DiffsHubDraftCommentSaveInput,
  DiffsHubDraftCommentSaveResult,
  DiffsHubSavedCommentEvent,
} from '@/lib/types';

type GroupHandle = CodeViewHandle<CommentMetadata>;

// The dispatcher handle, extended with the one query that needs to see across
// sections: the item at the top of the first open section's viewport.
export interface GroupedCodeViewHandle extends GroupHandle {
  getTopVisibleItemId(): string | undefined;
}

export function isGroupedCodeViewHandle(
  handle: GroupHandle
): handle is GroupedCodeViewHandle {
  return 'getTopVisibleItemId' in handle;
}

interface DiffsHubGroupedViewerProps {
  className?: string;
  currentUser: SessionUser | null;
  diffIndicators: DiffIndicators;
  diffStyle: 'split' | 'unified';
  groups: DiffsHubFileGroup[];
  lineNumbers: boolean;
  onCommentDeleted(comment: DiffsHubDeletedCommentEvent): void;
  onCommentSaved(comment: DiffsHubSavedCommentEvent): void;
  onDeleteSavedComment?(comment: DiffsHubDeletedCommentEvent): Promise<void>;
  onLineLinkChange(selection: CodeViewLineSelection | null): void;
  onSaveDraftComment?(
    input: DiffsHubDraftCommentSaveInput
  ): Promise<DiffsHubDraftCommentSaveResult>;
  onViewerReady(): void;
  overflow: 'wrap' | 'scroll';
  scrollRef: RefObject<HTMLDivElement | null>;
  // Present only while a search query is active; shows per-group hit counts.
  searchMatchCountsByGroup?: ReadonlyMap<string, number>;
  showBackgrounds: boolean;
  themeType: ThemeTypes;
  viewerRef: RefObject<GroupHandle | null>;
}

// Renders one collapsible section per file group, each with its own
// DiffsHubViewer holding just that group's items. Open sections share the
// available height. A dispatcher CodeViewHandle is installed into the parent's
// viewerRef so all existing id-addressed viewer interactions (GitHub comment
// application, collapse-all, line-hash targets, tree-click scrolling) route
// transparently to whichever group's viewer owns the item.
export const DiffsHubGroupedViewer = memo(function DiffsHubGroupedViewer({
  className,
  currentUser,
  diffIndicators,
  diffStyle,
  groups,
  lineNumbers,
  onCommentDeleted,
  onCommentSaved,
  onDeleteSavedComment,
  onLineLinkChange,
  onSaveDraftComment,
  onViewerReady,
  overflow,
  scrollRef,
  searchMatchCountsByGroup,
  showBackgrounds,
  themeType,
  viewerRef,
}: DiffsHubGroupedViewerProps) {
  const [closedGroups, setClosedGroups] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const closedGroupsRef = useRef(closedGroups);
  closedGroupsRef.current = closedGroups;
  // One long-lived map of group name -> mounted viewer handle. The per-group
  // ref objects below write into it and the dispatcher reads from it.
  const groupHandlesRef = useRef(new Map<string, GroupHandle | null>());

  const groupViewerRefs = useMemo(() => {
    const handles = groupHandlesRef.current;
    return new Map<string, RefObject<GroupHandle | null>>(
      groups.map((group) => [
        group.name,
        {
          get current() {
            return handles.get(group.name) || null;
          },
          set current(value: GroupHandle | null) {
            handles.set(group.name, value);
          },
        },
      ])
    );
  }, [groups]);

  // Each viewer is its own scroll container. The parent's scrollRef (used by
  // the sidebar's mobile scroll lock) tracks the first group's container.
  const groupScrollRefs = useMemo(() => {
    return new Map<string, RefObject<HTMLDivElement | null>>(
      groups.map((group, index) => [
        group.name,
        index === 0 ? scrollRef : { current: null },
      ])
    );
  }, [groups, scrollRef]);

  // Returns true when the group was already open; otherwise opens it so a
  // scroll target inside it can become visible.
  const openGroup = useStableCallback((name: string): boolean => {
    if (!closedGroupsRef.current.has(name)) {
      return true;
    }
    setClosedGroups((prev) => {
      const next = new Set(prev);
      next.delete(name);
      return next;
    });
    return false;
  });

  const dispatcher = useMemo<GroupedCodeViewHandle>(() => {
    const handles = groupHandlesRef.current;
    let lastRouted: GroupHandle | undefined;
    const findOwnerName = (id: string): string | undefined => {
      for (const [name, handle] of handles) {
        if (handle != null && handle.getItem(id) != null) {
          lastRouted = handle;
          return name;
        }
      }
      return undefined;
    };
    const findOwner = (id: string): GroupHandle | undefined => {
      const name = findOwnerName(id);
      return name == null ? undefined : handles.get(name) || undefined;
    };
    return {
      addItems(items) {
        // Grouped mode only mounts once the patch has fully loaded, so no new
        // items should ever arrive. Drop them loudly if that assumption breaks.
        console.warn(
          'DiffsHubGroupedViewer: dropping addItems call for',
          items.length,
          'items'
        );
      },
      getItem(id) {
        return findOwner(id)?.getItem(id);
      },
      updateItem(item) {
        return findOwner(item.id)?.updateItem(item) || false;
      },
      updateItemId(oldId, newId) {
        return findOwner(oldId)?.updateItemId(oldId, newId) || false;
      },
      scrollTo(target) {
        if (target.type === 'position') {
          lastRouted?.scrollTo(target);
          return;
        }
        const name = findOwnerName(target.id);
        const handle = name == null ? undefined : handles.get(name);
        if (name == null || handle == null) {
          return;
        }
        if (openGroup(name)) {
          handle.scrollTo(target);
        } else {
          // The section was collapsed; give it a couple of frames to expand
          // and relayout before scrolling within it.
          window.requestAnimationFrame(() => {
            window.requestAnimationFrame(() => handle.scrollTo(target));
          });
        }
      },
      setSelectedLines(selection) {
        if (selection == null) {
          for (const handle of handles.values()) {
            handle?.setSelectedLines(null);
          }
          return;
        }
        findOwner(selection.id)?.setSelectedLines(selection);
      },
      getSelectedLines() {
        for (const handle of handles.values()) {
          const selection = handle?.getSelectedLines();
          if (selection != null) {
            return selection;
          }
        }
        return null;
      },
      clearSelectedLines() {
        for (const handle of handles.values()) {
          handle?.clearSelectedLines();
        }
      },
      getInstance() {
        return lastRouted?.getInstance();
      },
      getTopVisibleItemId() {
        for (const [name, handle] of handles) {
          if (handle == null || closedGroupsRef.current.has(name)) {
            continue;
          }
          const itemId = getTopVisibleItemId(handle);
          if (itemId != null) {
            return itemId;
          }
        }
        return undefined;
      },
    };
  }, [openGroup]);

  useEffect(() => {
    viewerRef.current = dispatcher;
    return () => {
      if (viewerRef.current === dispatcher) {
        viewerRef.current = null;
      }
    };
  }, [dispatcher, viewerRef]);

  // Match the header/sidebar chrome so the section bars sit on the same
  // themed surface instead of the global palette.
  const { style: chromeStyle } = useChromeThemeProps(diffshubChromeMapping);
  const barStyle = Object.keys(chromeStyle).length > 0 ? chromeStyle : undefined;

  return (
    <div
      className={cn(
        className,
        'flex h-full min-h-0 min-w-0 flex-col overflow-hidden'
      )}
    >
      {groups.map((group) => {
        const open = !closedGroups.has(group.name);
        return (
          <section
            key={group.name}
            className={cn('flex min-h-0 min-w-0 flex-col', open && 'flex-1')}
          >
            <button
              type="button"
              aria-expanded={open}
              className={cn(
                'flex w-full shrink-0 cursor-pointer items-center gap-2 border-b border-[var(--color-border-opaque)] px-4 py-2 text-left text-sm',
                barStyle == null && 'bg-[var(--diffshub-sidebar-bg)]'
              )}
              style={barStyle}
              onClick={() =>
                setClosedGroups((prev) => {
                  const next = new Set(prev);
                  if (next.has(group.name)) {
                    next.delete(group.name);
                  } else {
                    next.add(group.name);
                  }
                  return next;
                })
              }
            >
              <IconChevronSm
                aria-hidden="true"
                className={cn(
                  'size-4 transition-transform',
                  !open && '-rotate-90'
                )}
              />
              <span className="font-medium">{group.name}</span>
              <span className="text-xs opacity-60">
                {group.items.length}{' '}
                {group.items.length === 1 ? 'file' : 'files'}
              </span>
              {searchMatchCountsByGroup != null && (
                <span
                  className={cn(
                    'rounded-full px-1.5 text-[11px] tabular-nums',
                    (searchMatchCountsByGroup.get(group.name) || 0) > 0
                      ? 'bg-[color-mix(in_srgb,currentColor_15%,transparent)]'
                      : 'opacity-40'
                  )}
                >
                  {searchMatchCountsByGroup.get(group.name) || 0}{' '}
                  {searchMatchCountsByGroup.get(group.name) === 1
                    ? 'match'
                    : 'matches'}
                </span>
              )}
              <span className="ml-auto flex items-center gap-2 font-mono text-xs">
                <span className="text-[light-dark(#16a994,#00cab1)]">
                  +{group.addedLines}
                </span>
                <span className="text-[light-dark(#ff2e3f,#ff6762)]">
                  −{group.deletedLines}
                </span>
              </span>
            </button>
            <div className={cn('min-h-0 min-w-0 flex-1', !open && 'hidden')}>
              <DiffsHubViewer
                currentUser={currentUser}
                diffIndicators={diffIndicators}
                diffStyle={diffStyle}
                initialItems={group.items}
                lineNumbers={lineNumbers}
                overflow={overflow}
                scrollRef={groupScrollRefs.get(group.name) || { current: null }}
                showBackgrounds={showBackgrounds}
                themeType={themeType}
                viewerRef={
                  groupViewerRefs.get(group.name) || { current: null }
                }
                onCommentDeleted={onCommentDeleted}
                onCommentSaved={onCommentSaved}
                onDeleteSavedComment={onDeleteSavedComment}
                onLineLinkChange={onLineLinkChange}
                onSaveDraftComment={onSaveDraftComment}
                onViewerReady={onViewerReady}
              />
            </div>
          </section>
        );
      })}
    </div>
  );
});
