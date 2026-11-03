'use client';

import type {
  CodeViewLineSelection,
  DiffIndicators,
  ThemeTypes,
} from '@pierre/diffs';
import { type CodeViewHandle, useStableCallback } from '@pierre/diffs/react';
import { memo, type RefObject, useEffect, useMemo, useRef } from 'react';

import {
  DiffsHubViewer,
  type ResolvePartialDiff,
} from './DiffsHubViewer';
import { cn } from '@/lib/cn';
import type { SessionUser } from '@/lib/githubReviewComments';
import { getTopVisibleItemId } from '@/lib/topVisibleItemId';
import type { DiffsHubFileGroup } from '@/lib/groupDiffsHubData';
import type {
  CommentMetadata,
  DiffsHubDeletedCommentEvent,
  DiffsHubDraftCommentSaveInput,
  DiffsHubDraftCommentSaveResult,
  DiffsHubSavedCommentEvent,
} from '@/lib/types';

type GroupHandle = CodeViewHandle<CommentMetadata>;

// The dispatcher handle, extended with the one query that needs to see across
// sections: the item at the top of the active group's viewport.
export interface GroupedCodeViewHandle extends GroupHandle {
  getTopVisibleItemId(): string | undefined;
}

export function isGroupedCodeViewHandle(
  handle: GroupHandle
): handle is GroupedCodeViewHandle {
  return 'getTopVisibleItemId' in handle;
}

interface DiffsHubGroupedViewerProps {
  // Which group's viewer is showing (driven by the tab row); null when a
  // non-group tab (the PR description) is selected and every group is hidden.
  activeGroupName: string | null;
  className?: string;
  currentUser: SessionUser | null;
  diffIndicators: DiffIndicators;
  diffStyle: 'split' | 'unified';
  groups: DiffsHubFileGroup[];
  lineNumbers: boolean;
  multiLineComments: boolean;
  // Called when an id-addressed interaction (tree click, search jump, line
  // hash) targets an item inside a group that isn't showing.
  onActivateGroup(name: string): void;
  onCommentDeleted(comment: DiffsHubDeletedCommentEvent): void;
  onCommentSaved(comment: DiffsHubSavedCommentEvent): void;
  onDeleteSavedComment?(comment: DiffsHubDeletedCommentEvent): Promise<void>;
  onLineLinkChange(selection: CodeViewLineSelection | null): void;
  onSaveDraftComment?(
    input: DiffsHubDraftCommentSaveInput
  ): Promise<DiffsHubDraftCommentSaveResult>;
  onViewerReady(): void;
  overflow: 'wrap' | 'scroll';
  resolvePartialDiff?: ResolvePartialDiff;
  scrollRef: RefObject<HTMLDivElement | null>;
  showBackgrounds: boolean;
  themeType: ThemeTypes;
  viewerRef: RefObject<GroupHandle | null>;
}

// Renders one DiffsHubViewer per file group, all mounted but only the active
// tab's group visible. A dispatcher CodeViewHandle is installed into the
// parent's viewerRef so all existing id-addressed viewer interactions (GitHub
// comment application, collapse-all, line-hash targets, tree-click scrolling)
// route transparently to whichever group's viewer owns the item, switching
// tabs when the owner is hidden.
export const DiffsHubGroupedViewer = memo(function DiffsHubGroupedViewer({
  activeGroupName,
  className,
  currentUser,
  diffIndicators,
  diffStyle,
  groups,
  lineNumbers,
  multiLineComments,
  onActivateGroup,
  onCommentDeleted,
  onCommentSaved,
  onDeleteSavedComment,
  onLineLinkChange,
  onSaveDraftComment,
  onViewerReady,
  overflow,
  resolvePartialDiff,
  scrollRef,
  showBackgrounds,
  themeType,
  viewerRef,
}: DiffsHubGroupedViewerProps) {
  const activeGroupNameRef = useRef(activeGroupName);
  activeGroupNameRef.current = activeGroupName;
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

  // Returns true when the group was already showing; otherwise selects its
  // tab so a scroll target inside it can become visible.
  const openGroup = useStableCallback((name: string): boolean => {
    if (activeGroupNameRef.current === name) {
      return true;
    }
    onActivateGroup(name);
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
          // The section was hidden; give it a couple of frames to show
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
        const name = activeGroupNameRef.current;
        const handle = name == null ? null : handles.get(name);
        return handle == null ? undefined : getTopVisibleItemId(handle);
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

  return (
    <div
      // className last so the parent's `hidden` (PR tab showing) can override
      // the display mode.
      className={cn(
        'flex h-full min-h-0 min-w-0 flex-col overflow-hidden',
        className
      )}
    >
      {groups.map((group) => (
        <div
          key={group.name}
          className={cn(
            'min-h-0 min-w-0 flex-1',
            group.name !== activeGroupName && 'hidden'
          )}
        >
          <DiffsHubViewer
            currentUser={currentUser}
            diffIndicators={diffIndicators}
            diffStyle={diffStyle}
            initialItems={group.items}
            lineNumbers={lineNumbers}
            multiLineComments={multiLineComments}
            overflow={overflow}
            scrollRef={groupScrollRefs.get(group.name) || { current: null }}
            showBackgrounds={showBackgrounds}
            themeType={themeType}
            viewerRef={groupViewerRefs.get(group.name) || { current: null }}
            onCommentDeleted={onCommentDeleted}
            onCommentSaved={onCommentSaved}
            onDeleteSavedComment={onDeleteSavedComment}
            onLineLinkChange={onLineLinkChange}
            onSaveDraftComment={onSaveDraftComment}
            onViewerReady={onViewerReady}
            resolvePartialDiff={resolvePartialDiff}
          />
        </div>
      ))}
    </div>
  );
});
