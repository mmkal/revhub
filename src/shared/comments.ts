export type ReviewCommentLocation = {
  path: string;
  side: "LEFT" | "RIGHT";
  line: number;
};

export type ReviewCommentCacheItem = {
  id: number;
};

export type ReviewCommentCache<T extends ReviewCommentCacheItem> = {
  comments: T[];
  warning?: string;
};

export function reviewCommentKey(location: ReviewCommentLocation) {
  return `${location.path}\u0000${location.side}\u0000${location.line}`;
}

export function reviewCommentHash(location: ReviewCommentLocation, panel: "files" | "comments") {
  return lineSelectionHash(location, panel === "comments" ? "#panel=comments" : "");
}

export function lineSelectionHash(location: ReviewCommentLocation, currentHash: string) {
  const params = new URLSearchParams();
  const currentParams = new URLSearchParams(currentHash.replace(/^#/, ""));
  params.set("target", location.path);
  params.set("start", `${location.side === "LEFT" ? "D" : "R"}${location.line}`);
  if (currentParams.get("panel") === "comments") {
    params.set("panel", "comments");
  }

  return `#${params.toString()}`;
}

export function parseLineSelectionHash(hash: string): ReviewCommentLocation | null {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const pathName = params.get("target");
  const start = params.get("start");
  if (!pathName || !start) {
    return null;
  }

  const prefix = start[0];
  const line = Number(start.slice(1));
  if (!Number.isInteger(line) || line < 1) {
    return null;
  }

  if (prefix === "D") {
    return { path: pathName, side: "LEFT", line };
  }
  if (prefix === "R") {
    return { path: pathName, side: "RIGHT", line };
  }

  return null;
}

export function sidebarPanelFromHash(hash: string): "files" | "comments" {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  return params.get("panel") === "comments" ? "comments" : "files";
}

export function mergeCreatedReviewComment<T extends ReviewCommentCacheItem>(
  cache: ReviewCommentCache<T> | undefined,
  comment: T,
): ReviewCommentCache<T> {
  const comments = cache ? cache.comments : [];
  return {
    comments: [...comments.filter((existing) => existing.id !== comment.id), comment],
  };
}
