export type GitHubUser = {
  login: string;
  avatar_url: string;
  html_url: string;
  name?: string | null;
};

export type SessionUser = {
  login: string;
  avatarUrl: string;
  htmlUrl: string;
  name: string | null;
};

export type GitHubReviewComment = {
  id: number;
  body: string;
  path: string;
  line: number | null;
  original_line: number | null;
  side: "LEFT" | "RIGHT" | null;
  html_url: string;
  created_at: string;
  updated_at: string;
  user: GitHubUser | null;
};

export type GitHubReviewThreadActor = {
  login: string;
  avatarUrl: string;
  url: string;
};

export type GitHubReviewThreadComment = {
  databaseId: number | null;
  body: string;
  url: string;
  createdAt: string;
  updatedAt: string;
  author: GitHubReviewThreadActor | null;
};

export type GitHubReviewThread = {
  isResolved: boolean;
  isOutdated: boolean;
  path: string;
  line: number | null;
  originalLine: number | null;
  diffSide: "LEFT" | "RIGHT";
  comments: {
    nodes: GitHubReviewThreadComment[];
  };
};

export type GitHubReviewThreadsQueryData = {
  repository: {
    pullRequest: {
      reviewThreads: {
        pageInfo: {
          hasNextPage: boolean;
          endCursor: string | null;
        };
        nodes: GitHubReviewThread[];
      };
    } | null;
  } | null;
};

export const REVIEW_THREADS_QUERY = `
  query RevHubReviewThreads(
    $owner: String!
    $repo: String!
    $pull: Int!
    $after: String
  ) {
    repository(owner: $owner, name: $repo) {
      pullRequest(number: $pull) {
        reviewThreads(first: 100, after: $after) {
          pageInfo {
            hasNextPage
            endCursor
          }
          nodes {
            isResolved
            isOutdated
            path
            line
            originalLine
            diffSide
            comments(first: 100) {
              nodes {
                databaseId
                body
                url
                createdAt
                updatedAt
                author {
                  login
                  avatarUrl
                  url
                }
              }
            }
          }
        }
      }
    }
  }
`;

export type ReviewComment = {
  id: number;
  body: string;
  path: string;
  line: number;
  side: "LEFT" | "RIGHT";
  htmlUrl: string;
  createdAt: string;
  updatedAt: string;
  user: SessionUser;
};

export type ReviewCommentInput = {
  body: string;
  commitId: string;
  path: string;
  side: "LEFT" | "RIGHT";
  line: number;
};

export type ValidReviewCommentBody = {
  owner: string;
  repo: string;
  pull: number;
  path: string;
  side: "LEFT" | "RIGHT";
  line: number;
  body: string;
};

export type ValidReviewCommentDeleteRequest = {
  owner: string;
  repo: string;
  commentId: number;
};

export class ReviewCommentInputError extends Error {
  status = 400;
}

export function validateReviewCommentBody(body: any): ValidReviewCommentBody {
  const owner = String(body?.owner || "");
  const repo = String(body?.repo || "");
  const pull = Number(body?.pull);
  const path = String(body?.path || "");
  const commentBody = String(body?.body || "").trim();
  const side = body?.side;
  const line = Number(body?.line);

  if (!owner || !repo || !Number.isInteger(pull) || pull < 1 || !path) {
    throw new ReviewCommentInputError("Provide owner, repo, pull, and path.");
  }
  if (side !== "LEFT" && side !== "RIGHT") {
    throw new ReviewCommentInputError("Comment side must be LEFT or RIGHT.");
  }
  if (!Number.isInteger(line) || line < 1) {
    throw new ReviewCommentInputError("Comment line must be a positive integer.");
  }
  if (!commentBody) {
    throw new ReviewCommentInputError("Comment body cannot be empty.");
  }

  return {
    owner,
    repo,
    pull,
    path,
    side,
    line,
    body: commentBody,
  };
}

export function reviewCommentsApiPath(input: { owner: string; repo: string; pull: number }) {
  return `/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}/pulls/${input.pull}/comments`;
}

export function reviewCommentApiPath(input: { owner: string; repo: string; commentId: number }) {
  return `/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}/pulls/comments/${input.commentId}`;
}

export function validateReviewCommentDeleteRequest(input: any): ValidReviewCommentDeleteRequest {
  const owner = String(input?.owner || "");
  const repo = String(input?.repo || "");
  const commentId = Number(input?.commentId);

  if (!owner || !repo || !Number.isInteger(commentId) || commentId < 1) {
    throw new ReviewCommentInputError("Provide owner, repo, and commentId.");
  }

  return { owner, repo, commentId };
}

export function buildCreateReviewCommentPayload(input: ReviewCommentInput) {
  return {
    body: input.body.trim(),
    commit_id: input.commitId,
    path: input.path,
    side: input.side,
    line: input.line,
  };
}

export function normalizeUser(user: GitHubUser | null | undefined): SessionUser {
  if (!user) {
    return {
      login: "ghost",
      avatarUrl: "https://github.com/ghost.png",
      htmlUrl: "https://github.com/ghost",
      name: null,
    };
  }

  return {
    login: user.login,
    avatarUrl: user.avatar_url,
    htmlUrl: user.html_url,
    name: typeof user.name === "string" ? user.name : null,
  };
}

export function normalizeReviewThreadActor(
  actor: GitHubReviewThreadActor | null | undefined,
): SessionUser {
  if (!actor) {
    return normalizeUser(null);
  }

  return {
    login: actor.login,
    avatarUrl: actor.avatarUrl,
    htmlUrl: actor.url,
    name: null,
  };
}

export function normalizeComment(comment: GitHubReviewComment): ReviewComment | null {
  const line = comment.line;
  const side = comment.side || "RIGHT";
  if (!line) {
    return null;
  }

  return {
    id: comment.id,
    body: comment.body,
    path: comment.path,
    line,
    side,
    htmlUrl: comment.html_url,
    createdAt: comment.created_at,
    updatedAt: comment.updated_at,
    user: normalizeUser(comment.user),
  };
}

export function normalizeReviewThreads(threads: GitHubReviewThread[]): ReviewComment[] {
  const comments: ReviewComment[] = [];

  for (const thread of threads) {
    if (thread.isResolved || thread.isOutdated || !thread.line) {
      continue;
    }

    for (const comment of thread.comments.nodes) {
      if (!comment.databaseId) {
        continue;
      }

      comments.push({
        id: comment.databaseId,
        body: comment.body,
        path: thread.path,
        line: thread.line,
        side: thread.diffSide,
        htmlUrl: comment.url,
        createdAt: comment.createdAt,
        updatedAt: comment.updatedAt,
        user: normalizeReviewThreadActor(comment.author),
      });
    }
  }

  return comments;
}

// Subset of GitHub's pull request payload needed for the PR description
// panel, plus its normalized client-facing shape.
export type GitHubPullSummary = {
  number: number;
  title: string;
  body: string | null;
  state: string;
  html_url: string;
  user: GitHubUser | null;
  head: { sha: string; ref: string };
};

export type PullRequestInfo = {
  number: number;
  title: string;
  body: string;
  state: string;
  htmlUrl: string;
  author: SessionUser;
  headSha: string;
  headRef: string;
};

export function normalizePullRequestInfo(pull: GitHubPullSummary): PullRequestInfo {
  return {
    number: pull.number,
    title: pull.title,
    body: pull.body || "",
    state: pull.state,
    htmlUrl: pull.html_url,
    author: normalizeUser(pull.user),
    headSha: pull.head.sha,
    headRef: pull.head.ref,
  };
}

// Subsets of GitHub's pull commits / reviews payloads used to build the
// "diff since…" picker. Both kinds resolve to a SHA: a commit to itself, a
// review to the PR head it was submitted against.
export type GitHubPullCommit = {
  sha: string;
  commit: {
    message: string;
    author: { date: string } | null;
    committer: { date: string } | null;
  };
  author: GitHubUser | null;
  parents: { sha: string }[];
};

export type GitHubPullReview = {
  id: number;
  commit_id: string | null;
  state: string;
  submitted_at?: string | null;
  user: GitHubUser | null;
};

export type CommitTimelineEntry = {
  kind: "commit";
  sha: string;
  subject: string;
  // Full commit message (subject included), for the expandable commits list.
  message: string;
  author: SessionUser;
  date: string;
  isMerge: boolean;
};

export type PullTimelineEntry =
  | CommitTimelineEntry
  | {
      kind: "review";
      id: number;
      sha: string;
      reviewer: SessionUser;
      state: string;
      date: string;
    };

// Newest first, commits and reviews interleaved by time. Pending reviews and
// reviews without a commit id can't anchor a diff range and are dropped.
export function normalizePullTimeline(
  commits: GitHubPullCommit[],
  reviews: GitHubPullReview[],
): PullTimelineEntry[] {
  const entries: PullTimelineEntry[] = [];
  for (const commit of commits) {
    entries.push(normalizeCommitEntry(commit));
  }
  for (const review of reviews) {
    if (review.state === "PENDING" || !review.commit_id || !review.submitted_at) {
      continue;
    }
    entries.push({
      kind: "review",
      id: review.id,
      sha: review.commit_id,
      reviewer: normalizeUser(review.user),
      state: review.state,
      date: review.submitted_at,
    });
  }
  return entries.sort((left, right) => right.date.localeCompare(left.date));
}

export function normalizeCommitEntry(
  commit: GitHubPullCommit,
): CommitTimelineEntry {
  return {
    kind: "commit",
    sha: commit.sha,
    subject: commit.commit.message.split("\n")[0] || "",
    message: commit.commit.message,
    author: normalizeUser(commit.author),
    date: commit.commit.committer?.date || commit.commit.author?.date || "",
    isMerge: commit.parents.length > 1,
  };
}

// The compare API returns commits oldest-first; the commits list shows
// newest-first like the PR timeline.
export function normalizeCompareCommits(
  commits: GitHubPullCommit[],
): CommitTimelineEntry[] {
  return commits.map(normalizeCommitEntry).reverse();
}
