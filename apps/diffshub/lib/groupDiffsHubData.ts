import type { CodeViewItem } from '@pierre/diffs';
import type { GitStatusEntry } from '@pierre/trees';

import { getCommentLineStats } from './commentLineStats';
import { type FileGroupsConfig, UNGROUPED_GROUP_NAME } from './fileGroups';
import { isDiffItem } from './isDiffItem';
import type {
  CommentMetadata,
  DiffsHubCommentFileByItemId,
  DiffsHubFileTreeSource,
} from './types';

export interface DiffsHubFileGroup {
  addedLines: number;
  commentAddedLines: number;
  commentDeletedLines: number;
  deletedLines: number;
  items: CodeViewItem<CommentMetadata>[];
  name: string;
}

export interface GroupedDiffsHubData {
  groups: DiffsHubFileGroup[];
  treeSource: DiffsHubFileTreeSource;
}

interface GroupDiffsHubDataInput {
  config: FileGroupsConfig;
  itemIdToFile: DiffsHubCommentFileByItemId;
  items: readonly CodeViewItem<CommentMetadata>[];
  treeSource: DiffsHubFileTreeSource;
}

// Splits the fully-loaded viewer items into the user's configured groups and
// derives a matching tree source whose paths are prefixed with the group name,
// so the sidebar tree grows a natively-collapsible top-level folder per group.
// Grouping runs against the file's real diff path (not the tree path, which
// may carry a multi-patch prefix), matching what the user's globs describe.
export function groupDiffsHubData({
  config,
  itemIdToFile,
  items,
  treeSource,
}: GroupDiffsHubDataInput): GroupedDiffsHubData {
  const groupByName = new Map<string, DiffsHubFileGroup>();
  const groupNameByItemId = new Map<string, string>();

  for (const item of items) {
    const path =
      itemIdToFile.get(item.id)?.path ||
      (isDiffItem(item) ? item.fileDiff.name : '');
    const groupName = config.assignGroup(path);
    groupNameByItemId.set(item.id, groupName);

    let group = groupByName.get(groupName);
    if (group == null) {
      group = {
        addedLines: 0,
        commentAddedLines: 0,
        commentDeletedLines: 0,
        deletedLines: 0,
        items: [],
        name: groupName,
      };
      groupByName.set(groupName, group);
    }
    group.items.push(item);
    if (isDiffItem(item)) {
      for (const hunk of item.fileDiff.hunks) {
        group.addedLines += hunk.additionLines;
        group.deletedLines += hunk.deletionLines;
      }
      const commentStats = getCommentLineStats(item.fileDiff);
      group.commentAddedLines += commentStats.commentAddedLines;
      group.commentDeletedLines += commentStats.commentDeletedLines;
    }
  }

  // Config order, with the implicit "Other" group last. Empty groups are
  // dropped entirely — a section with no files is just noise.
  const orderedNames = [...config.groupNames];
  if (!orderedNames.includes(UNGROUPED_GROUP_NAME)) {
    orderedNames.push(UNGROUPED_GROUP_NAME);
  }
  const groups = orderedNames
    .map((name) => groupByName.get(name))
    .filter((group) => group != null);

  return {
    groups,
    treeSource: groupTreeSource(treeSource, groupNameByItemId, orderedNames),
  };
}

function groupTreeSource(
  source: DiffsHubFileTreeSource,
  groupNameByItemId: ReadonlyMap<string, string>,
  orderedNames: readonly string[]
): DiffsHubFileTreeSource {
  const groupNameForTreePath = (treePath: string): string => {
    const itemId = source.pathToItemId.get(treePath);
    return (
      (itemId == null ? undefined : groupNameByItemId.get(itemId)) ||
      UNGROUPED_GROUP_NAME
    );
  };

  // Bucket paths per group first so each group folder appears in config order
  // rather than in order of first occurrence within the patch.
  const treePathsByGroup = new Map<string, string[]>();
  for (let index = 0; index < source.pathCount; index++) {
    const treePath = source.paths[index];
    const groupName = groupNameForTreePath(treePath);
    const bucket = treePathsByGroup.get(groupName) || [];
    bucket.push(treePath);
    treePathsByGroup.set(groupName, bucket);
  }

  const paths: string[] = [];
  const pathToItemId = new Map<string, string>();
  for (const groupName of orderedNames) {
    const treePaths = treePathsByGroup.get(groupName) || [];
    for (const treePath of treePaths) {
      const groupedPath = `${groupName}/${treePath}`;
      paths.push(groupedPath);
      const itemId = source.pathToItemId.get(treePath);
      if (itemId != null) {
        pathToItemId.set(groupedPath, itemId);
      }
    }
    // When every path in the group sits under one top-level folder, the tree
    // would path-compress the group folder into "Group/folder". Append a
    // placeholder leaf (no item id, so clicking it is a no-op) to keep the
    // group folder holding two children and therefore uncompressed. "~" so it
    // sorts last if a sort other than input order is ever applied.
    if (groupHasSingleTopLevelFolder(treePaths)) {
      paths.push(`${groupName}/~group`);
    }
  }

  const gitStatus: GitStatusEntry[] = source.gitStatus.map((entry) => ({
    ...entry,
    path: `${groupNameForTreePath(entry.path)}/${entry.path}`,
  }));

  return { gitStatus, pathCount: paths.length, paths, pathToItemId };
}

function groupHasSingleTopLevelFolder(treePaths: readonly string[]): boolean {
  if (treePaths.length === 0) {
    return false;
  }
  const [first] = treePaths;
  const slashIndex = first.indexOf('/');
  if (slashIndex === -1) {
    return false;
  }
  const topLevelFolder = first.slice(0, slashIndex + 1);
  return treePaths.every((treePath) => treePath.startsWith(topLevelFolder));
}
