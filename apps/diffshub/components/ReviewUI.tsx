'use client';

import {
  type DiffIndicators,
  type FileDiffMetadata,
  processFile,
} from '@pierre/diffs';
import {
  type CodeViewHandle,
  useStableCallback,
  useWorkerPool,
} from '@pierre/diffs/react';
import { type ColorMode } from '@pierre/theming';
import { useThemeController } from '@pierre/theming/react';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { toast } from 'sonner';

import {
  DiffsHubGroupedViewer,
  isGroupedCodeViewHandle,
} from './DiffsHubGroupedViewer';
import { FileGroupsDialog } from './FileGroupsDialog';
import { DiffsHubHeader } from './DiffsHubHeader';
import { DiffsHubSidebar } from './DiffsHubSidebar';
import { DiffsHubViewerTabs, type ViewerTab } from './DiffsHubViewerTabs';
import { DiffsHubStatusPanel } from './DiffsHubStatusPanel';
import { DiffsHubViewer, type ResolvePartialDiff } from './DiffsHubViewer';
import { ThemeSourceProvider } from './ThemeSourceProvider';
import { useCommentOrder } from './useCommentOrder';
import { applyDiffsHubLineHashTarget, usePatchLoader } from './usePatchLoader';
import { useThemeCycle } from './useThemeCycle';
import {
  docsThemeCatalog,
  themeController,
} from '@/components/themeController';
import { applyGitHubReviewComments } from '@/lib/applyGitHubReviewComments';
import { preloadAvatars } from '@/lib/annotation';
import {
  DEFAULT_SUGGESTED_GROUPINGS,
  loadFileGroupsText,
  parseFileGroupsConfig,
  saveFileGroupsText,
} from '@/lib/fileGroups';
import {
  computeGeneratedLineStats,
  excludedLineCount,
  parseGitattributesGeneratedMatcher,
} from '@/lib/generatedFiles';
import { groupDiffsHubData } from '@/lib/groupDiffsHubData';
import { isDiffItem } from '@/lib/isDiffItem';
import {
  applyLocalComments,
  createLocalCommentKey,
  formatLocalCommentsMarkdown,
  getCommentRangeText,
  loadLocalComments,
  LOCAL_COMMENT_KEY_PREFIX,
  type LocalComment,
  localCommentAuthor,
  saveLocalComments,
} from '@/lib/localComments';
import { orderCommentSections } from '@/lib/orderCommentSections';
import {
  deriveOldFileContents,
  getPatchContentSource,
} from '@/lib/partialDiffExpansion';
import { type DiffSearchMatch, searchDiffItems } from '@/lib/searchDiffHunks';
import { readSinceSha, writeSinceSha } from '@/lib/sinceParam';
import type { MechanicalMode } from '@/lib/mechanicalChanges';
import type { WhitespaceMode } from '@/lib/whitespaceChanges';
import { getTopVisibleItemId } from '@/lib/topVisibleItemId';
import {
  annotationSideToGitHubSide,
  deleteReviewComment,
  type CommitTimelineEntry,
  getCompareCommits,
  getConfig,
  getComments,
  getMe,
  getPullRequest,
  getPullTimeline,
  githubOAuthSignInPath,
  isAuthRequiredError,
  parseReviewCommentKey,
  parseGitHubPullRef,
  postReviewComment,
  type PullRequestInfo,
  type PullTimelineEntry,
  RedirectingToGitHubSignInError,
  reviewCommentKey,
  type ReviewComment,
  type SessionUser,
} from '@/lib/githubReviewComments';
import {
  clearPendingGitHubReviewComment,
  loadPendingGitHubReviewComment,
  pendingGitHubReviewCommentMatches,
  savePendingGitHubReviewComment,
} from '@/lib/pendingGitHubReviewComment';
import { removeSavedCommentSidebarEntry } from '@/lib/removeSavedCommentSidebarEntry';
import type { DarkThemeName, LightThemeName } from '@/lib/themeNames';
import type {
  CommentMetadata,
  DiffsHubDeletedCommentEvent,
  DiffsHubDraftCommentSaveInput,
  DiffsHubDraftCommentSaveResult,
  DiffsHubSavedCommentEntry,
  DiffsHubSavedCommentEvent,
  DiffsHubSavedCommentItem,
} from '@/lib/types';
import { upsertSavedCommentSidebarEntry } from '@/lib/upsertSavedCommentSidebarEntry';

interface ReviewUIProps {
  domain?: string;
  initialUrl: string;
  path: string;
}

export function ReviewUI({ domain, initialUrl, path }: ReviewUIProps) {
  // Provide the diffshub-scoped theme context, then render the body BELOW it so
  // the diffs hook + selection hook can read the controller context.
  return (
    <ThemeSourceProvider controller={themeController}>
      <ReviewUIInner domain={domain} initialUrl={initialUrl} path={path} />
    </ThemeSourceProvider>
  );
}

function ReviewUIInner({ domain, initialUrl, path }: ReviewUIProps) {
  useEffect(preloadAvatars, []);

  const isWorkerPoolReadyOrDisable = useIsWorkerPoolReadyOrDisabled();
  const [diffStyle, setDiffStyle] = useState<'split' | 'unified'>('split');
  const [collapseMode, setCollapseMode] = useState<'expanded' | 'collapsed'>(
    'expanded'
  );
  const [fileTreeOverlayOpen, setFileTreeOverlayOpen] = useState(false);
  const [overflow, setOverflow] = useState<'wrap' | 'scroll'>('scroll');
  const [showBackgrounds, setShowBackgrounds] = useState(true);
  const [diffIndicators, setDiffIndicators] = useState<DiffIndicators>('bars');
  const [lineNumbers, setLineNumbers] = useState(true);
  // Whitespace-only change handling: auto hides them for
  // whitespace-insensitive languages, show/hide override globally. Feeds the
  // patch loader, so flipping it refetches and re-parses the diff.
  const [whitespaceMode, setWhitespaceMode] = useState<WhitespaceMode>('auto');
  // Mechanical change handling: hide drops renames, path-string swaps,
  // comment edits and markdown, and any file left with nothing else.
  const [mechanicalMode, setMechanicalMode] = useState<MechanicalMode>('show');
  // All theming state — color mode and the light/dark theme-name picks — lives
  // in the single @pierre/theming controller (the same instance the app-wide
  // ThemeProvider is bound to). Reading it here means picking Auto/Light/Dark
  // flips both the CodeView's `themeType` and the app's <html> class, and the
  // theme-name picks persist with no separate local state.
  const themeState = useThemeController(themeController);

  // The controller reads persisted values synchronously when its module loads
  // on the client, so useSyncExternalStore would surface them on the very first
  // client render — but the server rendered the defaults. Gate every
  // theme-derived value (rendered into inline chrome styles + the CodeView
  // themeType) behind a client-mounted flag so the first client render matches
  // the SSR markup, then flips to the user's selection. This also keeps the
  // long-lived WorkerPool and the CodeView from mounting against the default
  // palette before the persisted values apply.
  const [themesHydrated, setThemesHydrated] = useState(false);
  useEffect(() => {
    setThemesHydrated(true);
  }, []);

  const colorMode: ColorMode = themesHydrated ? themeState.mode : 'system';
  const appResolvedTheme = themesHydrated
    ? themeState.resolvedColorScheme
    : undefined;
  const lightThemeName = themesHydrated
    ? themeState.lightThemeName
    : docsThemeCatalog.defaultLightThemeName;
  const darkThemeName = themesHydrated
    ? themeState.darkThemeName
    : docsThemeCatalog.defaultDarkThemeName;
  const setColorMode = useCallback((mode: ColorMode) => {
    themeController.setColorMode(mode);
  }, []);
  const setLightThemeName = useCallback((name: LightThemeName) => {
    themeController.setThemeNameForScheme('light', name);
  }, []);
  const setDarkThemeName = useCallback((name: DarkThemeName) => {
    themeController.setThemeNameForScheme('dark', name);
  }, []);
  // The cycle button in the System Monitor sweeps through every Shiki
  // theme so reviewers can preview the full set without manually picking
  // each one. The hook captures the user's current pick when cycling
  // starts so the visible theme anchors the rotation.
  const themeCycle = useThemeCycle({
    lightThemeName,
    darkThemeName,
    resolvedThemeMode: appResolvedTheme,
    setLightThemeName,
    setDarkThemeName,
    setColorMode,
  });

  const scrollRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<CodeViewHandle<CommentMetadata> | null>(null);
  const pullRef = useMemo(() => parseGitHubPullRef(path), [path]);
  // For /owner/repo/compare/<basehead> routes: the pieces needed to list the
  // compared commits. GitHub's shorthand compare/<branch> means
  // default-branch...branch, which the API accepts as HEAD...branch.
  const compareRef = useMemo(() => {
    if (domain != null && domain !== '') {
      return null;
    }
    const match = /^\/([^/]+)\/([^/]+)\/compare\/(.+?)(?:\.(?:diff|patch))?$/.exec(
      path
    );
    if (match == null) {
      return null;
    }
    const rest = match[3]!;
    return {
      owner: match[1]!,
      repo: match[2]!,
      basehead: rest.includes('..') ? rest : `HEAD...${rest}`,
    };
  }, [domain, path]);
  const [compareCommits, setCompareCommits] = useState<CommitTimelineEntry[]>(
    []
  );
  useEffect(() => {
    setCompareCommits([]);
    if (compareRef == null) {
      return;
    }
    const currentCompareRef = compareRef;
    let canceled = false;
    async function loadCompareCommits() {
      try {
        const response = await getCompareCommits(currentCompareRef);
        if (!canceled) {
          setCompareCommits(response.commits);
          if (response.commits.length === 0 && response.warning) {
            console.warn(response.warning);
          }
        }
      } catch (error) {
        console.warn('Failed to load compare commits', error);
      }
    }
    void loadCompareCommits();
    return () => {
      canceled = true;
    };
  }, [compareRef]);
  // PR metadata (title/body/head sha) and the commit+review timeline behind
  // the "diff since…" picker. `pullInfoSettled` distinguishes "still loading"
  // from "unavailable" so a `?since=` view can wait for the head sha without
  // hanging forever when the PR can't be read.
  const [pullInfo, setPullInfo] = useState<PullRequestInfo | null>(null);
  const [pullInfoSettled, setPullInfoSettled] = useState(false);
  const [pullTimeline, setPullTimeline] = useState<PullTimelineEntry[]>([]);
  useEffect(() => {
    setPullInfo(null);
    setPullInfoSettled(pullRef == null);
    setPullTimeline([]);
    if (pullRef == null) {
      return;
    }

    const currentPullRef = pullRef;
    let canceled = false;
    async function loadPullInfo() {
      try {
        const response = await getPullRequest(currentPullRef);
        if (!canceled) {
          setPullInfo(response.pull);
          if (response.pull == null && response.warning) {
            // This only happens for signed-out visitors (per-IP rate limit,
            // private repo...). The description panel and since-picker just
            // stay hidden; a toast on every page view was too shouty.
            console.warn(response.warning);
          }
        }
      } catch (error) {
        console.warn('Failed to load GitHub pull request info', error);
      } finally {
        if (!canceled) {
          setPullInfoSettled(true);
        }
      }
    }
    async function loadPullTimeline() {
      try {
        const response = await getPullTimeline(currentPullRef);
        if (!canceled) {
          setPullTimeline(response.entries);
          if (response.entries.length === 0 && response.warning) {
            console.warn(response.warning);
          }
        }
      } catch (error) {
        console.warn('Failed to load GitHub pull request timeline', error);
      }
    }

    void loadPullInfo();
    void loadPullTimeline();
    return () => {
      canceled = true;
    };
  }, [pullRef]);

  // "Diff since commit": the selected sha lives in `?since=` and swaps the
  // fetched patch to GitHub's compare/<since>...<head> diff while the route
  // (and everything keyed on it: comments, groups, description) stays on the PR.
  // `undefined` = the URL hasn't been read yet (first render, before the
  // effect below). The loader idles on it so a `?since=` reload fetches only
  // the compare diff, never a throwaway full diff first.
  const [sinceSha, setSinceSha] = useState<string | null | undefined>(
    undefined
  );
  useEffect(() => {
    setSinceSha(readSinceSha(window.location.search));
  }, [path]);
  const handleSinceChange = useCallback((sha: string | null) => {
    setSinceSha(sha);
    writeSinceSha(sha);
  }, []);
  useEffect(() => {
    if (sinceSha != null && pullInfoSettled && pullInfo == null) {
      toast.error(
        'Could not load the pull request head, showing the full diff instead.'
      );
      handleSinceChange(null);
    }
  }, [handleSinceChange, pullInfo, pullInfoSettled, sinceSha]);
  const patchPath = useMemo(() => {
    if (sinceSha === undefined) {
      return null;
    }
    if (sinceSha === null || pullRef == null) {
      return path;
    }
    if (pullInfo == null) {
      return null;
    }
    return `/${pullRef.owner}/${pullRef.repo}/compare/${sinceSha}...${pullInfo.headSha}`;
  }, [path, pullInfo, pullRef, sinceSha]);

  const handlePatchLoadStart = useCallback(() => {
    setFileTreeOverlayOpen(false);
  }, []);
  const {
    applyCollapseModeToLoaded,
    commentFileByItemId,
    commentSections,
    diffStats,
    errorMessage,
    getRawPatchTextForItem,
    initialItems,
    loadState,
    onLineLinkChange,
    onViewerReady,
    retryLoad,
    setCommentSections,
    treeSource,
    viewerKey,
  } = usePatchLoader({
    collapseMode,
    domain,
    mechanicalMode,
    onLoadStart: handlePatchLoadStart,
    patchPath,
    viewerRef,
    whitespaceMode,
  });

  // The repo's linguist-generated matcher (from its root .gitattributes at
  // the diff's head ref), for the "Exclude generated" stat toggle. Null when
  // absent, unfetchable, or still loading.
  const [generatedMatcher, setGeneratedMatcher] = useState<
    ((filePath: string) => boolean) | null
  >(null);
  useEffect(() => {
    setGeneratedMatcher(null);
    if (domain != null && domain !== '') {
      return;
    }
    const source = getPatchContentSource(path);
    if (source == null) {
      return;
    }
    const controller = new AbortController();
    async function loadGitattributes() {
      try {
        const params = new URLSearchParams({
          owner: source!.owner,
          repo: source!.repo,
          ref: source!.ref,
          path: '.gitattributes',
        });
        const response = await fetch(`/api/file?${params}`, {
          signal: controller.signal,
        });
        if (!response.ok) {
          return; // Most repos have none — nothing to exclude.
        }
        const text = await response.text();
        if (!controller.signal.aborted) {
          setGeneratedMatcher(() => parseGitattributesGeneratedMatcher(text));
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          console.warn('Failed to load .gitattributes', error);
        }
      }
    }
    void loadGitattributes();
    return () => {
      controller.abort();
    };
  }, [domain, path]);

  // "Expand unchanged lines": only offered when the diff came straight from
  // github.com and the patch path maps to a fetchable git ref. Passing
  // undefined keeps the expand buttons hidden entirely.
  const partialDiffCacheRef = useRef(
    new Map<string, Promise<FileDiffMetadata | null>>()
  );
  const canExpandPartialDiffs =
    (domain == null || domain === '') &&
    patchPath != null &&
    getPatchContentSource(patchPath) != null;
  const resolvePartialDiff: ResolvePartialDiff = useStableCallback(
    async (item) => {
      const currentPatchPath = patchPath;
      const source =
        currentPatchPath == null
          ? null
          : getPatchContentSource(currentPatchPath);
      if (source == null) {
        return null;
      }
      const cache = partialDiffCacheRef.current;
      const cacheKey = `${currentPatchPath}:${item.id}`;
      const existing = cache.get(cacheKey);
      if (existing != null) {
        return existing;
      }
      const { fileDiff } = item;
      // Prefer the exact head sha once the PR metadata has loaded; the
      // refs/pull/N/head fallback can drift if the branch was pushed to
      // after the diff was fetched (deriveOldFileContents catches that and
      // the expansion quietly stays unavailable).
      const ref =
        source.kind === 'pull' && pullInfo != null
          ? pullInfo.headSha
          : source.ref;
      const promise = (async (): Promise<FileDiffMetadata | null> => {
        const rawPatchText = getRawPatchTextForItem(item.id);
        if (rawPatchText == null) {
          return null;
        }
        const params = new URLSearchParams({
          owner: source.owner,
          repo: source.repo,
          ref,
          path: fileDiff.name,
        });
        const response = await fetch(`/api/file?${params}`);
        if (!response.ok) {
          return null;
        }
        const newContents = await response.text();
        const oldContents = deriveOldFileContents(rawPatchText, newContents);
        if (oldContents == null) {
          return null;
        }
        const upgraded = processFile(rawPatchText, {
          isGitDiff: true,
          cacheKey: `${fileDiff.cacheKey || item.id}:expanded`,
          oldFile: {
            name: fileDiff.prevName || fileDiff.name,
            contents: oldContents,
          },
          newFile: { name: fileDiff.name, contents: newContents },
        });
        if (upgraded == null || upgraded.isPartial) {
          return null;
        }
        return upgraded;
      })().catch((error) => {
        console.warn(
          'Failed to load full file contents for hunk expansion',
          error
        );
        return null;
      });
      cache.set(cacheKey, promise);
      const result = await promise;
      if (result == null) {
        // Leave failures uncached so another click can retry (e.g. after a
        // transient network error or rate limit).
        cache.delete(cacheKey);
      }
      return result;
    }
  );
  // The raw YAML groups config for this repo. Kept in localStorage (loaded
  // after mount — it's a browser-only store) so it survives reloads and
  // applies to every PR in the same repo.
  const [fileGroupsText, setFileGroupsText] = useState<string | null>(null);
  useEffect(() => {
    setFileGroupsText(loadFileGroupsText(window.localStorage, path));
  }, [path]);

  const [fileGroupsDialogOpen, setFileGroupsDialogOpen] = useState(false);
  const handleEditFileGroups = useCallback(() => {
    setFileGroupsDialogOpen(true);
  }, []);
  const handleCancelFileGroups = useCallback(() => {
    setFileGroupsDialogOpen(false);
  }, []);
  const handleSubmitFileGroups = useCallback(
    (input: string) => {
      if (input.trim() === '') {
        saveFileGroupsText(window.localStorage, path, null);
        setFileGroupsText(null);
        setFileGroupsDialogOpen(false);
        return;
      }
      try {
        parseFileGroupsConfig(input);
      } catch (error) {
        // Keep the dialog open so the user can fix their YAML in place.
        toast.error(
          error instanceof Error ? error.message : 'Invalid groups config.'
        );
        return;
      }
      saveFileGroupsText(window.localStorage, path, input);
      setFileGroupsText(input);
      setFileGroupsDialogOpen(false);
    },
    [path]
  );

  const fileGroupsConfig = useMemo(() => {
    if (fileGroupsText == null) {
      return null;
    }
    try {
      return parseFileGroupsConfig(fileGroupsText);
    } catch (error) {
      console.warn('Ignoring invalid file groups config', error);
      return null;
    }
  }, [fileGroupsText]);

  // Grouping applies only once the patch has fully loaded: streamed loads
  // render ungrouped while items arrive, then regroup when the load settles.
  const groupedData = useMemo(() => {
    if (
      fileGroupsConfig == null ||
      loadState !== 'ready' ||
      treeSource == null ||
      commentFileByItemId == null
    ) {
      return null;
    }
    return groupDiffsHubData({
      config: fileGroupsConfig,
      itemIdToFile: commentFileByItemId,
      items: initialItems,
      treeSource,
    });
  }, [
    commentFileByItemId,
    fileGroupsConfig,
    initialItems,
    loadState,
    treeSource,
  ]);

  // The two stat-exclusion preferences live here (not in the stats panel)
  // because the group tabs' +/- counts honor them too. Persisted across
  // diffs, defaulting to on. Reading localStorage in the initializer is safe:
  // everything that renders these values is gated behind client-fetched
  // state, so nothing reaches the SSR output.
  const [excludeCommentStats, setExcludeCommentStats] = useState(
    () =>
      typeof window === 'undefined' ||
      window.localStorage.getItem('diffshub:exclude-comment-stats') !== 'false'
  );
  const handleExcludeCommentStatsChange = useCallback((checked: boolean) => {
    setExcludeCommentStats(checked);
    window.localStorage.setItem(
      'diffshub:exclude-comment-stats',
      String(checked)
    );
  }, []);
  const [excludeGeneratedStats, setExcludeGeneratedStats] = useState(
    () =>
      typeof window === 'undefined' ||
      window.localStorage.getItem('diffshub:exclude-generated-stats') !==
        'false'
  );
  const handleExcludeGeneratedStatsChange = useCallback((checked: boolean) => {
    setExcludeGeneratedStats(checked);
    window.localStorage.setItem(
      'diffshub:exclude-generated-stats',
      String(checked)
    );
  }, []);

  // Generated-file exclusions only settle once the full item list is in
  // state (initialItems trails the viewer during streaming), so the toggle
  // appears when the load finishes rather than showing partial numbers.
  const generatedStats = useMemo(() => {
    if (generatedMatcher == null || loadState !== 'ready') {
      return null;
    }
    return computeGeneratedLineStats(
      initialItems.flatMap((item) => (isDiffItem(item) ? [item.fileDiff] : [])),
      generatedMatcher
    );
  }, [generatedMatcher, initialItems, loadState]);

  const groupStats = useMemo(
    () =>
      groupedData?.groups.map((group) => ({
        addedLines: group.addedLines,
        commentAddedLines: group.commentAddedLines,
        commentDeletedLines: group.commentDeletedLines,
        deletedLines: group.deletedLines,
        fileCount: group.items.length,
        generated:
          generatedMatcher == null
            ? undefined
            : computeGeneratedLineStats(
                group.items.flatMap((item) =>
                  isDiffItem(item) ? [item.fileDiff] : []
                ),
                generatedMatcher
              ),
        name: group.name,
      })),
    [generatedMatcher, groupedData]
  );

  // The tab row above the diffs: a "PR" tab holding the description plus one
  // tab per file group ("Files" when ungrouped, so the PR tab has something to
  // flip back to). The user's pick survives tab-list changes (e.g. streaming
  // ungrouped -> grouped) when the same id still exists, and otherwise falls
  // back to the first diff tab — so the description never starts open.
  // The commits shown in the Commits tab / below the PR body: the PR's
  // timeline commits (which carry full messages) or the compare range's.
  const commitEntries = useMemo<CommitTimelineEntry[]>(
    () =>
      pullRef != null
        ? pullTimeline.filter((entry) => entry.kind === 'commit')
        : compareCommits,
    [compareCommits, pullRef, pullTimeline]
  );

  const viewerTabs = useMemo(() => {
    const tabs: ViewerTab[] = [];
    if (pullInfo != null) {
      tabs.push({ id: 'pr', label: 'PR' });
    }
    if (pullInfo == null && compareCommits.length > 0) {
      tabs.push({ id: 'commits', label: 'Commits' });
    }
    if (groupedData != null) {
      for (const group of groupedData.groups) {
        // Tab counts follow the same exclusions as the Diff Stats panel so
        // the numbers agree everywhere.
        const generated =
          generatedMatcher == null
            ? null
            : computeGeneratedLineStats(
                group.items.flatMap((item) =>
                  isDiffItem(item) ? [item.fileDiff] : []
                ),
                generatedMatcher
              );
        tabs.push({
          id: `group:${group.name}`,
          label: group.name,
          addedLines: excludedLineCount({
            totalLines: group.addedLines,
            commentLines: group.commentAddedLines,
            generated,
            generatedLines: generated?.addedLines ?? 0,
            generatedCommentLines: generated?.commentAddedLines ?? 0,
            excludeComments: excludeCommentStats,
            excludeGenerated: excludeGeneratedStats,
          }),
          deletedLines: excludedLineCount({
            totalLines: group.deletedLines,
            commentLines: group.commentDeletedLines,
            generated,
            generatedLines: generated?.deletedLines ?? 0,
            generatedCommentLines: generated?.commentDeletedLines ?? 0,
            excludeComments: excludeCommentStats,
            excludeGenerated: excludeGeneratedStats,
          }),
        });
      }
    } else if (pullInfo != null || compareCommits.length > 0) {
      tabs.push({ id: 'diff', label: 'Files' });
    }
    return tabs;
  }, [
    compareCommits,
    excludeCommentStats,
    excludeGeneratedStats,
    generatedMatcher,
    groupedData,
    pullInfo,
  ]);
  const [selectedTabId, setSelectedTabId] = useState<string | null>(null);
  const defaultTabId =
    viewerTabs.find((tab) => tab.id !== 'pr')?.id || viewerTabs[0]?.id || null;
  const activeTabId = viewerTabs.some((tab) => tab.id === selectedTabId)
    ? selectedTabId
    : defaultTabId;
  const activeGroupName =
    activeTabId != null && activeTabId.startsWith('group:')
      ? activeTabId.slice('group:'.length)
      : null;
  const prTabActive = activeTabId === 'pr';
  // Tabs that replace the diff viewers with a full-height panel (the PR
  // description, the compare commits list).
  const overlayTabActive = prTabActive || activeTabId === 'commits';
  const handleActivateGroup = useCallback((name: string) => {
    setSelectedTabId(`group:${name}`);
  }, []);
  // Runs a viewer scroll, first switching off the PR tab (which hides every
  // viewer) when needed — a hidden scroll container can't scroll, so the tab
  // switch gets a couple of frames to relayout first. In grouped mode the
  // dispatcher then re-routes to the owning group's tab itself.
  const scrollWithDiffVisible = useCallback(
    (scroll: () => void) => {
      if (!overlayTabActive) {
        scroll();
        return;
      }
      setSelectedTabId(defaultTabId);
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(scroll);
      });
    },
    [defaultTabId, overlayTabActive]
  );

  // Browser-style find over hunk lines. Native Cmd+F only sees rendered
  // (virtualized) rows, so matching runs over the data and navigation goes
  // through the viewer handle (which in grouped mode also opens the section).
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMatchIndex, setSearchMatchIndex] = useState(-1);
  const searchItems = useMemo(
    () =>
      groupedData == null
        ? initialItems
        : groupedData.groups.flatMap((group) => group.items),
    [groupedData, initialItems]
  );
  const searchMatches = useMemo(
    () => searchDiffItems(searchItems, searchQuery),
    [searchItems, searchQuery]
  );
  const searchMatchCountsByGroup = useMemo(() => {
    if (groupedData == null || searchQuery === '') {
      return undefined;
    }
    const groupNameByItemId = new Map<string, string>();
    for (const group of groupedData.groups) {
      for (const item of group.items) {
        groupNameByItemId.set(item.id, group.name);
      }
    }
    const counts = new Map<string, number>(
      groupedData.groups.map((group) => [group.name, 0])
    );
    for (const match of searchMatches) {
      const groupName = groupNameByItemId.get(match.itemId);
      if (groupName != null) {
        counts.set(groupName, (counts.get(groupName) || 0) + 1);
      }
    }
    return counts;
  }, [groupedData, searchMatches, searchQuery]);
  const searchMatchCountsByTabId = useMemo(() => {
    if (searchMatchCountsByGroup == null) {
      return undefined;
    }
    return new Map(
      [...searchMatchCountsByGroup].map(
        ([name, count]) => [`group:${name}`, count] as const
      )
    );
  }, [searchMatchCountsByGroup]);

  const jumpToSearchMatch = useCallback(
    (match: DiffSearchMatch) => {
      scrollWithDiffVisible(() => {
        const viewer = viewerRef.current;
        if (viewer == null) {
          return;
        }
        applyDiffsHubLineHashTarget(viewer, {
          itemId: match.itemId,
          range: {
            start: match.lineNumber,
            end: match.lineNumber,
            side: match.side,
          },
        });
      });
    },
    [scrollWithDiffVisible]
  );

  // The first jump for a new query lands on the first match at or after the
  // file currently at the top of the viewport (the first open section's
  // viewport in grouped mode), like a browser find continuing from where you
  // are. Falls back to the first match when nothing has rendered yet.
  const findSearchStartIndex = useCallback(
    (matches: readonly DiffSearchMatch[]): number => {
      const viewer = viewerRef.current;
      if (viewer == null) {
        return 0;
      }
      const topItemId = isGroupedCodeViewHandle(viewer)
        ? viewer.getTopVisibleItemId()
        : getTopVisibleItemId(viewer);
      if (topItemId == null) {
        return 0;
      }
      const orderByItemId = new Map(
        searchItems.map((item, index) => [item.id, index])
      );
      const topOrder = orderByItemId.get(topItemId);
      if (topOrder == null) {
        return 0;
      }
      const index = matches.findIndex(
        (match) => (orderByItemId.get(match.itemId) || 0) >= topOrder
      );
      return index === -1 ? 0 : index;
    },
    [searchItems]
  );

  useEffect(() => {
    if (searchMatches.length === 0) {
      setSearchMatchIndex(-1);
      if (searchQuery === '') {
        viewerRef.current?.setSelectedLines(null);
      }
      return;
    }
    const index = findSearchStartIndex(searchMatches);
    setSearchMatchIndex(index);
    jumpToSearchMatch(searchMatches[index]);
  }, [findSearchStartIndex, jumpToSearchMatch, searchMatches, searchQuery]);

  const handleSearchNext = useCallback(() => {
    if (searchMatches.length === 0) {
      return;
    }
    const next = (searchMatchIndex + 1) % searchMatches.length;
    setSearchMatchIndex(next);
    jumpToSearchMatch(searchMatches[next]);
  }, [jumpToSearchMatch, searchMatchIndex, searchMatches]);
  const handleSearchPrevious = useCallback(() => {
    if (searchMatches.length === 0) {
      return;
    }
    const previous =
      (searchMatchIndex - 1 + searchMatches.length) % searchMatches.length;
    setSearchMatchIndex(previous);
    jumpToSearchMatch(searchMatches[previous]);
  }, [jumpToSearchMatch, searchMatchIndex, searchMatches]);
  const [githubComments, setGitHubComments] = useState<ReviewComment[]>([]);
  // Where PR comments go: 'github' posts real review comments, 'local' keeps
  // them browser-only exactly like compare views. Persisted; the switch only
  // shows when signed in on a PR, but a stored 'local' pick is honored
  // regardless so comments never silently change destination.
  const [commentsMode, setCommentsMode] = useState<'github' | 'local'>(
    () =>
      (typeof window !== 'undefined' &&
      window.localStorage.getItem('diffshub:comments-mode') === 'local'
        ? 'local'
        : 'github')
  );
  const handleCommentsModeChange = useCallback(
    (mode: 'github' | 'local') => {
      setCommentsMode(mode);
      window.localStorage.setItem('diffshub:comments-mode', mode);
    },
    []
  );
  // Local comments whose file changed since they were written (or left the
  // diff entirely). Shown collapsed at the bottom of the Comments sidebar.
  const [outdatedLocalSections, setOutdatedLocalSections] = useState<
    DiffsHubSavedCommentItem[]
  >([]);
  // Local comments marked resolved, collapsed below the outdated ones.
  const [resolvedLocalSections, setResolvedLocalSections] = useState<
    DiffsHubSavedCommentItem[]
  >([]);
  // undefined until /api/me answers, null once it says nobody is signed in.
  const [sessionUser, setSessionUser] = useState<
    SessionUser | null | undefined
  >(undefined);
  const currentUser = sessionUser || null;
  const [viewerReadyVersion, setViewerReadyVersion] = useState(0);
  const pendingGitHubCommentRestoreRef = useRef(false);

  const handleViewerReady = useCallback(() => {
    onViewerReady();
    setViewerReadyVersion((version) => version + 1);
  }, [onViewerReady]);

  useEffect(() => {
    let canceled = false;
    async function loadCurrentUser() {
      try {
        const response = await getMe();
        if (!canceled) {
          setSessionUser(response.user);
        }
      } catch (error) {
        if (!canceled) {
          setSessionUser(null);
        }
        console.warn('Failed to load GitHub user', error);
      }
    }

    void loadCurrentUser();
    return () => {
      canceled = true;
    };
  }, []);

  useEffect(() => {
    if (pullRef == null) {
      setGitHubComments([]);
      return;
    }

    const currentPullRef = pullRef;
    let canceled = false;
    async function loadComments() {
      try {
        const response = await getComments(currentPullRef);
        if (!canceled) {
          setGitHubComments(response.comments);
        }
      } catch (error) {
        console.warn('Failed to load GitHub review comments', error);
        if (!canceled) {
          setGitHubComments([]);
        }
      }
    }

    void loadComments();
    return () => {
      canceled = true;
    };
  }, [pullRef]);

  // True when comments live in localStorage: every non-PR diff, PRs with the
  // Comments setting on Local, and PRs viewed signed out (a GitHub comment
  // would bounce through sign-in before it could post).
  const useLocalComments =
    pullRef == null || commentsMode === 'local' || sessionUser === null;

  useEffect(() => {
    const viewer = viewerRef.current;
    if (pullRef == null || viewer == null || commentFileByItemId == null) {
      return;
    }

    if (useLocalComments) {
      // Local mode on a PR: strip any previously-applied GitHub annotations
      // (the local effect below owns the sidebar sections).
      applyGitHubReviewComments({
        commentFileByItemId,
        comments: [],
        sides: ['LEFT', 'RIGHT'],
        viewer,
      });
      return;
    }

    setCommentSections(
      applyGitHubReviewComments({
        commentFileByItemId,
        comments: githubComments,
        sides: sinceSha == null ? ['LEFT', 'RIGHT'] : ['RIGHT'],
        viewer,
      })
    );
  }, [
    commentFileByItemId,
    githubComments,
    pullRef,
    setCommentSections,
    sinceSha,
    useLocalComments,
    viewerKey,
    viewerReadyVersion,
  ]);

  // Local comments are scoped to the exact diff path (unlike file groups,
  // which are repo-scoped): line numbers only make sense against one diff.
  const localCommentsScope =
    domain == null || domain === '' ? path : `${domain}${path}`;
  // localStorage is the single source of truth for local comments. This
  // re-renders them all from storage, so it only runs on load-shaped events
  // (viewer mount, files streamed in, signed-in user resolving) and sidebar
  // actions — never as a result of an in-session save, where the viewer's own
  // draft-to-saved swap already renders the comment. Re-applying mid-save
  // raced that swap and duplicated the annotation.
  const applyStoredLocalComments = useStableCallback(() => {
    const viewer = viewerRef.current;
    if (viewer == null || commentFileByItemId == null) {
      return;
    }
    const applied = applyLocalComments({
      author: localCommentAuthor(currentUser),
      avatarUrl: currentUser?.avatarUrl || null,
      commentFileByItemId,
      comments: loadLocalComments(window.localStorage, localCommentsScope),
      viewer,
    });
    setCommentSections(applied.sections);
    setOutdatedLocalSections(applied.outdatedSections);
    setResolvedLocalSections(applied.resolvedSections);
  });
  useEffect(() => {
    const viewer = viewerRef.current;
    if (viewer == null || commentFileByItemId == null) {
      return;
    }
    if (!useLocalComments) {
      // Back on GitHub mode: strip local annotations; the GitHub effect owns
      // the sidebar sections.
      applyLocalComments({
        author: '',
        avatarUrl: null,
        commentFileByItemId,
        comments: [],
        viewer,
      });
      setOutdatedLocalSections([]);
      setResolvedLocalSections([]);
      return;
    }
    applyStoredLocalComments();
  }, [
    applyStoredLocalComments,
    commentFileByItemId,
    currentUser,
    localCommentsScope,
    useLocalComments,
    viewerKey,
    viewerReadyVersion,
  ]);

  useEffect(() => {
    if (
      pullRef == null ||
      commentFileByItemId == null ||
      pendingGitHubCommentRestoreRef.current
    ) {
      return;
    }

    const pendingComment = loadPendingGitHubReviewComment(window.localStorage);
    if (
      pendingComment == null ||
      !pendingGitHubReviewCommentMatches(
        pendingComment,
        pullRef,
        path,
        Date.now()
      ) ||
      !commentFileMapHasPath(commentFileByItemId, pendingComment.filePath)
    ) {
      return;
    }

    const pendingCommentToPost = pendingComment;
    pendingGitHubCommentRestoreRef.current = true;
    async function postPendingGitHubComment() {
      try {
        const me = await getMe();
        if (me.user == null) {
          pendingGitHubCommentRestoreRef.current = false;
          return;
        }
        setSessionUser(me.user);

        const response = await postReviewComment({
          ref: pendingCommentToPost.ref,
          path: pendingCommentToPost.filePath,
          side: pendingCommentToPost.side,
          line: pendingCommentToPost.line,
          body: pendingCommentToPost.body,
        });
        clearPendingGitHubReviewComment(window.localStorage);
        setGitHubComments((comments) => [
          ...comments.filter((comment) => comment.id !== response.comment.id),
          response.comment,
        ]);
      } catch (error) {
        pendingGitHubCommentRestoreRef.current = false;
        if (!isAuthRequiredError(error)) {
          console.warn('Failed to post pending GitHub review comment', error);
        }
      }
    }

    void postPendingGitHubComment();
  }, [commentFileByItemId, path, pullRef]);

  const handleSaveGitHubDraftComment = useCallback(
    async (
      input: DiffsHubDraftCommentSaveInput
    ): Promise<DiffsHubDraftCommentSaveResult> => {
      if (pullRef == null) {
        throw new Error('GitHub review comments are available for pull requests only.');
      }

      const file = commentFileByItemId?.get(input.itemId);
      if (file == null) {
        throw new Error('Could not find the selected file for this comment.');
      }

      const side = annotationSideToGitHubSide(input.side, input.lineType);
      if (side === 'LEFT' && sinceSha != null) {
        // The LEFT side of a compare/<since>...<head> diff is the since
        // commit's tree, not the PR base, so GitHub would anchor this comment
        // to a different line than the one clicked.
        throw new Error('Switch to the full diff to comment on removed lines.');
      }
      let response: { comment: ReviewComment };
      try {
        response = await postReviewComment({
          ref: pullRef,
          path: file.path,
          side,
          line: input.lineNumber,
          body: input.message,
        });
      } catch (error) {
        if (!isAuthRequiredError(error)) {
          throw error;
        }

        const returnTo = getCurrentReturnTo();
        savePendingGitHubReviewComment(window.localStorage, {
          ref: pullRef,
          routePath: path,
          returnTo,
          filePath: file.path,
          side,
          line: input.lineNumber,
          body: input.message,
          createdAt: Date.now(),
        });

        const config = await getConfig();
        if (config.githubSignInConfigured) {
          window.location.assign(githubOAuthSignInPath(returnTo));
          throw new RedirectingToGitHubSignInError();
        }

        throw new Error(
          'GitHub sign-in is not configured. Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET, or enable ALLOW_GH_CLI_AUTH for local development.'
        );
      }
      setGitHubComments((comments) => [
        ...comments.filter((comment) => comment.id !== response.comment.id),
        response.comment,
      ]);

      return {
        author: response.comment.user.login,
        avatarUrl: response.comment.user.avatarUrl,
        createdAt: response.comment.createdAt,
        htmlUrl: response.comment.htmlUrl,
        key: reviewCommentKey(response.comment.id),
        message: response.comment.body,
      };
    },
    [commentFileByItemId, path, pullRef, sinceSha]
  );

  const handleDeleteGitHubSavedComment = useCallback(
    async (comment: DiffsHubDeletedCommentEvent): Promise<void> => {
      if (pullRef == null) {
        throw new Error('GitHub review comments are available for pull requests only.');
      }

      const commentId = parseReviewCommentKey(comment.key);
      if (commentId == null) {
        throw new Error('Could not find the GitHub comment id.');
      }

      await deleteReviewComment({ ref: pullRef, commentId });
      setGitHubComments((comments) =>
        comments.filter((githubComment) => githubComment.id !== commentId)
      );
    },
    [pullRef]
  );

  const handleSaveLocalDraftComment = useStableCallback(
    async (
      input: DiffsHubDraftCommentSaveInput
    ): Promise<DiffsHubDraftCommentSaveResult> => {
      const file = commentFileByItemId?.get(input.itemId);
      if (file == null) {
        throw new Error('Could not find the selected file for this comment.');
      }

      // A draft whose key is already a local-comment key is a saved comment
      // reopened for editing: overwrite it in place. Fresh drafts get a new
      // key and are appended.
      const existing = loadLocalComments(window.localStorage, localCommentsScope);
      const edited = input.key.startsWith(LOCAL_COMMENT_KEY_PREFIX)
        ? existing.find((entry) => entry.key === input.key)
        : undefined;
      const isEdit = edited != null;
      const key = isEdit ? input.key : createLocalCommentKey();
      const item = viewerRef.current?.getItem(input.itemId);
      const fileDiff = item != null && isDiffItem(item) ? item.fileDiff : null;
      // Anchor the comment to the file version it was written against, so a
      // later push that changes this file moves it to the outdated section.
      const anchorOid =
        fileDiff == null
          ? undefined
          : input.side === 'deletions'
            ? fileDiff.prevObjectId
            : fileDiff.newObjectId;
      const lineText =
        fileDiff == null ? undefined : getCommentRangeText(fileDiff, input);
      const comment: LocalComment = {
        key,
        path: file.path,
        side: input.side,
        lineNumber: input.lineNumber,
        message: input.message,
        range: input.range,
        // Edits keep their place in time order.
        createdAt: edited?.createdAt || new Date().toISOString(),
        anchorOid,
        lineText,
      };
      saveLocalComments(
        window.localStorage,
        localCommentsScope,
        isEdit
          ? existing.map((entry) =>
              entry.key === key ? { ...entry, message: input.message } : entry
            )
          : [...existing, comment]
      );
      return {
        author: localCommentAuthor(currentUser),
        avatarUrl: currentUser?.avatarUrl || null,
        createdAt: comment.createdAt,
        htmlUrl: null,
        key,
        message: input.message,
      };
    }
  );

  const handleDeleteLocalComment = useStableCallback(
    async (comment: DiffsHubDeletedCommentEvent): Promise<void> => {
      saveLocalComments(
        window.localStorage,
        localCommentsScope,
        loadLocalComments(window.localStorage, localCommentsScope).filter(
          (entry) => entry.key !== comment.key
        )
      );
    }
  );

  // The sidebar's "..." menu on a local comment.
  const handleDeleteSidebarComment = useStableCallback(
    (comment: DiffsHubSavedCommentEntry) => {
      const scope = localCommentsScope;
      const stored = loadLocalComments(window.localStorage, scope);
      const index = stored.findIndex((entry) => entry.key === comment.key);
      if (index === -1) {
        return;
      }
      const deleted = stored[index];
      saveLocalComments(
        window.localStorage,
        scope,
        stored.filter((entry) => entry !== deleted)
      );
      applyStoredLocalComments();
      // This browser has the only copy, so deleting it can be undone.
      toast('Comment deleted', {
        duration: 10_000,
        action: {
          label: 'Undo',
          onClick: () => {
            const current = loadLocalComments(window.localStorage, scope);
            saveLocalComments(window.localStorage, scope, [
              ...current.slice(0, index),
              deleted,
              ...current.slice(index),
            ]);
            applyStoredLocalComments();
          },
        },
      });
    }
  );

  const handleSetSidebarCommentResolved = useStableCallback(
    (comment: DiffsHubSavedCommentEntry, resolved: boolean) => {
      saveLocalComments(
        window.localStorage,
        localCommentsScope,
        loadLocalComments(window.localStorage, localCommentsScope).map(
          (entry) =>
            entry.key === comment.key
              ? {
                  ...entry,
                  resolvedAt: resolved ? new Date().toISOString() : undefined,
                }
              : entry
        )
      );
      applyStoredLocalComments();
    }
  );

  let localCommentCount = 0;
  if (useLocalComments) {
    for (const section of commentSections) {
      localCommentCount += section.comments.length;
    }
  }
  // The sidebar and Copy as Markdown share one order, so what you copy is
  // what you see.
  const commentOrder = useCommentOrder();
  const orderedCommentSections = useMemo(
    () => orderCommentSections(commentSections, commentOrder),
    [commentOrder, commentSections]
  );
  const orderedOutdatedLocalSections = useMemo(
    () => orderCommentSections(outdatedLocalSections, commentOrder),
    [commentOrder, outdatedLocalSections]
  );
  const orderedResolvedLocalSections = useMemo(
    () => orderCommentSections(resolvedLocalSections, commentOrder),
    [commentOrder, resolvedLocalSections]
  );
  const buildLocalCommentsMarkdown = useStableCallback(() =>
    formatLocalCommentsMarkdown({
      sections: orderedCommentSections,
      getFileDiff: (itemId) => {
        const item = viewerRef.current?.getItem(itemId);
        return item != null && isDiffItem(item) ? item.fileDiff : undefined;
      },
      outdated: false,
    })
  );

  const handleCopyCommentsMarkdown = useStableCallback(async () => {
    try {
      await navigator.clipboard.writeText(buildLocalCommentsMarkdown());
      toast.success(
        `Copied ${localCommentCount} comment${localCommentCount === 1 ? '' : 's'} as Markdown`
      );
    } catch (error) {
      console.warn('Failed to copy comments', error);
      toast.error('Could not copy to the clipboard.');
    }
  });

  const handleCopyOutdatedCommentsMarkdown = useStableCallback(async () => {
    const markdown = formatLocalCommentsMarkdown({
      sections: orderedOutdatedLocalSections,
      // Outdated item ids never resolve to viewer items; the stored
      // lineText carries the quote instead.
      getFileDiff: () => undefined,
      outdated: true,
    });
    let count = 0;
    for (const section of outdatedLocalSections) {
      count += section.comments.length;
    }
    try {
      await navigator.clipboard.writeText(markdown);
      toast.success(
        `Copied ${count} outdated comment${count === 1 ? '' : 's'} as Markdown`
      );
    } catch (error) {
      console.warn('Failed to copy outdated comments', error);
      toast.error('Could not copy to the clipboard.');
    }
  });

  const handleClearOutdatedComments = useStableCallback(() => {
    const outdatedKeys = new Set(
      outdatedLocalSections.flatMap((section) =>
        section.comments.map((comment) => comment.key)
      )
    );
    saveLocalComments(
      window.localStorage,
      localCommentsScope,
      loadLocalComments(window.localStorage, localCommentsScope).filter(
        (entry) => !outdatedKeys.has(entry.key)
      )
    );
    setOutdatedLocalSections([]);
  });

  useEffect(() => {
    const mediaQuery = window.matchMedia('(max-width: 767px)');
    const updateMobileState = (matches: boolean) => {
      setDiffStyle(matches ? 'unified' : 'split');
      if (!matches) setFileTreeOverlayOpen(false);
    };
    const handleChange = (event: MediaQueryListEvent) => {
      updateMobileState(event.matches);
    };

    updateMobileState(mediaQuery.matches);
    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, []);
  const handleSelectTreeItem = useCallback(
    (itemId: string) => {
      setFileTreeOverlayOpen(false);
      scrollWithDiffVisible(() => {
        const viewer = viewerRef.current;
        if (viewer == null) {
          return;
        }
        const item = viewer.getItem(itemId);
        if (item != null && item.collapsed === true) {
          item.collapsed = false;
          item.version =
            typeof item.version === 'number' ? item.version + 1 : 1;
          viewer.updateItem(item);
        }
        viewer.scrollTo({
          type: 'item',
          id: itemId,
          align: 'start',
          behavior: 'smooth',
        });
      });
    },
    [scrollWithDiffVisible]
  );
  const handleToggleCollapseMode = useCallback(() => {
    const next = collapseMode === 'expanded' ? 'collapsed' : 'expanded';
    setCollapseMode(next);
    applyCollapseModeToLoaded(next);
  }, [applyCollapseModeToLoaded, collapseMode]);
  const handleCommentSaved = useCallback(
    (comment: DiffsHubSavedCommentEvent) => {
      setCommentSections((prev) =>
        upsertSavedCommentSidebarEntry(prev, commentFileByItemId, comment)
      );
    },
    [commentFileByItemId, setCommentSections]
  );
  const handleCommentDeleted = useCallback(
    (comment: DiffsHubDeletedCommentEvent) => {
      setCommentSections((prev) =>
        removeSavedCommentSidebarEntry(prev, comment)
      );
    },
    [setCommentSections]
  );
  const handleToggleFileTreeOverlay = useCallback(() => {
    setFileTreeOverlayOpen((open) => !open);
  }, []);
  const handleCloseFileTreeOverlay = useCallback(() => {
    setFileTreeOverlayOpen(false);
  }, []);
  const handleSelectComment = useCallback(
    (comment: DiffsHubSavedCommentEntry) => {
      setFileTreeOverlayOpen(false);
      scrollWithDiffVisible(() => {
        viewerRef.current?.setSelectedLines({
          id: comment.itemId,
          range: comment.range,
        });
        viewerRef.current?.scrollTo({
          type: 'line',
          id: comment.itemId,
          lineNumber: comment.range.end,
          side: comment.range.endSide ?? comment.range.side,
          align: 'center',
          behavior: 'smooth-auto',
        });
      });
    },
    [scrollWithDiffVisible]
  );
  // Withhold the viewer until the persisted themes have been read from
  // localStorage. Otherwise on client-side navigation back into a diff the
  // CodeView would mount during the brief render where lightThemeName/darkThemeName
  // are still at their `DEFAULT_*_THEME` initial values and tokenize the
  // first batch of files against the wrong palette.
  const viewerAvailable =
    isWorkerPoolReadyOrDisable &&
    themesHydrated &&
    (loadState === 'ready' ||
      (loadState === 'streaming' && initialItems.length > 0));

  return (
    <ReviewGrid>
      <DiffsHubHeader
        className="[grid-area:header]"
        collapseMode={collapseMode}
        colorMode={colorMode}
        darkThemeName={darkThemeName}
        diffIndicators={diffIndicators}
        diffStyle={diffStyle}
        initialUrl={initialUrl}
        lightThemeName={lightThemeName}
        lineNumbers={lineNumbers}
        overflow={overflow}
        fileTreeOverlayOpen={fileTreeOverlayOpen}
        fileTreeAvailable={treeSource != null}
        fileGroupsActive={fileGroupsConfig != null}
        searchCurrentMatchIndex={searchMatchIndex}
        searchMatchCount={searchMatches.length}
        searchQueryActive={searchQuery !== ''}
        onEditFileGroups={handleEditFileGroups}
        onSearchNext={handleSearchNext}
        onSearchPrevious={handleSearchPrevious}
        onSearchQueryChange={setSearchQuery}
        onToggleCollapseMode={handleToggleCollapseMode}
        onToggleFileTreeOverlay={handleToggleFileTreeOverlay}
        setColorMode={setColorMode}
        setDarkThemeName={setDarkThemeName}
        commentsMode={commentsMode}
        setCommentsMode={handleCommentsModeChange}
        showCommentsMode={currentUser != null && pullRef != null}
        setDiffIndicators={setDiffIndicators}
        setWhitespaceMode={setWhitespaceMode}
        mechanicalMode={mechanicalMode}
        setMechanicalMode={setMechanicalMode}
        urlDisplayLabel={
          pullInfo == null
            ? undefined
            : `${pullInfo.title} (#${pullInfo.number})`
        }
        urlDisplayBranch={pullInfo?.headRef}
        whitespaceMode={whitespaceMode}
        setDiffStyle={setDiffStyle}
        setLightThemeName={setLightThemeName}
        setLineNumbers={setLineNumbers}
        setOverflow={setOverflow}
        setShowBackgrounds={setShowBackgrounds}
        showBackgrounds={showBackgrounds}
      />
      {viewerAvailable && treeSource != null ? (
        <>
          <DiffsHubSidebar
            className="[grid-area:viewer] md:[grid-area:tree]"
            commentSections={orderedCommentSections}
            diffStats={diffStats}
            excludeCommentStats={excludeCommentStats}
            excludeGeneratedStats={excludeGeneratedStats}
            generatedStats={generatedStats}
            groupStats={groupStats}
            onExcludeCommentStatsChange={handleExcludeCommentStatsChange}
            onExcludeGeneratedStatsChange={handleExcludeGeneratedStatsChange}
            mobileOverlayOpen={fileTreeOverlayOpen}
            onClearOutdatedComments={handleClearOutdatedComments}
            onCopyCommentsMarkdown={
              useLocalComments ? handleCopyCommentsMarkdown : undefined
            }
            onCopyOutdatedCommentsMarkdown={handleCopyOutdatedCommentsMarkdown}
            outdatedCommentSections={
              useLocalComments ? orderedOutdatedLocalSections : undefined
            }
            resolvedCommentSections={
              useLocalComments ? orderedResolvedLocalSections : undefined
            }
            onDeleteComment={
              useLocalComments ? handleDeleteSidebarComment : undefined
            }
            onSetCommentResolved={
              useLocalComments ? handleSetSidebarCommentResolved : undefined
            }
            onMobileClose={handleCloseFileTreeOverlay}
            onSelectComment={handleSelectComment}
            scrollRef={scrollRef}
            source={groupedData == null ? treeSource : groupedData.treeSource}
            streaming={loadState === 'streaming'}
            themeCycle={themeCycle}
            onSelectItem={handleSelectTreeItem}
          />
          <div className="flex min-h-0 min-w-0 flex-col [grid-area:viewer]">
            {viewerTabs.length > 0 && activeTabId != null && (
              <DiffsHubViewerTabs
                activeTabId={activeTabId}
                commits={commitEntries}
                pull={pullInfo}
                searchMatchCountsByTabId={searchMatchCountsByTabId}
                sinceSha={sinceSha || null}
                tabs={viewerTabs}
                timeline={pullTimeline}
                onSelectTab={setSelectedTabId}
                onSinceChange={handleSinceChange}
              />
            )}
            {groupedData == null ? (
              <DiffsHubViewer
                key={viewerKey}
                className={overlayTabActive ? 'hidden' : 'min-h-0 flex-1'}
              diffStyle={diffStyle}
              overflow={overflow}
              showBackgrounds={showBackgrounds}
              diffIndicators={diffIndicators}
              lineNumbers={lineNumbers}
              multiLineComments={useLocalComments}
              scrollRef={scrollRef}
              themeType={colorMode}
              viewerRef={viewerRef}
              initialItems={initialItems}
              currentUser={currentUser}
              onCommentDeleted={handleCommentDeleted}
              onCommentSaved={handleCommentSaved}
              onDeleteSavedComment={
                useLocalComments
                  ? handleDeleteLocalComment
                  : handleDeleteGitHubSavedComment
              }
              onSaveDraftComment={
                useLocalComments
                  ? handleSaveLocalDraftComment
                  : handleSaveGitHubDraftComment
              }
              onLineLinkChange={onLineLinkChange}
              onViewerReady={handleViewerReady}
              resolvePartialDiff={
                canExpandPartialDiffs ? resolvePartialDiff : undefined
              }
            />
          ) : (
            <DiffsHubGroupedViewer
              key={`${viewerKey}:${fileGroupsText}`}
              className={overlayTabActive ? 'hidden' : 'min-h-0 flex-1'}
              activeGroupName={activeGroupName}
              onActivateGroup={handleActivateGroup}
              diffStyle={diffStyle}
              overflow={overflow}
              showBackgrounds={showBackgrounds}
              diffIndicators={diffIndicators}
              lineNumbers={lineNumbers}
              multiLineComments={useLocalComments}
              scrollRef={scrollRef}
              themeType={colorMode}
              viewerRef={viewerRef}
              groups={groupedData.groups}
              currentUser={currentUser}
              onCommentDeleted={handleCommentDeleted}
              onCommentSaved={handleCommentSaved}
              onDeleteSavedComment={
                useLocalComments
                  ? handleDeleteLocalComment
                  : handleDeleteGitHubSavedComment
              }
              onSaveDraftComment={
                useLocalComments
                  ? handleSaveLocalDraftComment
                  : handleSaveGitHubDraftComment
              }
              onLineLinkChange={onLineLinkChange}
              onViewerReady={handleViewerReady}
              resolvePartialDiff={
                canExpandPartialDiffs ? resolvePartialDiff : undefined
              }
            />
            )}
          </div>
        </>
      ) : (
        <DiffsHubStatusPanel
          errorMessage={errorMessage}
          onRetry={retryLoad}
          state={loadState}
        />
      )}
      {fileGroupsDialogOpen && (
        <FileGroupsDialog
          initialValue={fileGroupsText || DEFAULT_SUGGESTED_GROUPINGS}
          onCancel={handleCancelFileGroups}
          onSubmit={handleSubmitFileGroups}
        />
      )}

    </ReviewGrid>
  );
}

function useIsWorkerPoolReadyOrDisabled() {
  const workerPool = useWorkerPool();
  const [isReady, setIsReady] = useState(
    () => workerPool?.isInitialized() ?? true
  );
  const isReadyRef = useRef(isReady);
  useEffect(() => {
    // The callback will always be fired immediately with the new state, so we
    // don't need to check for it in the effect
    return workerPool?.subscribeToStatChanges((stats) => {
      const isReady = stats.managerState === 'initialized';
      if (isReady !== isReadyRef.current) {
        setIsReady(isReady);
        isReadyRef.current = isReady;
      }
    });
  }, [workerPool]);
  return isReady;
}

function getCurrentReturnTo(): string {
  return `${window.location.pathname}${window.location.search}${window.location.hash}`;
}

function commentFileMapHasPath(
  commentFileByItemId: ReadonlyMap<string, { path: string }>,
  filePath: string
): boolean {
  for (const file of commentFileByItemId.values()) {
    if (file.path === filePath) {
      return true;
    }
  }

  return false;
}

interface ReviewGridProps {
  children: ReactNode;
}

function ReviewGrid({ children }: ReviewGridProps) {
  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[auto_minmax(0,1fr)] overflow-hidden overscroll-contain contain-strict [grid-template-areas:'header''viewer'] md:grid-cols-[320px_minmax(0,1fr)] md:[grid-template-areas:'header_header''tree_viewer']">
      {children}
    </div>
  );
}
