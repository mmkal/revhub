import express, { type NextFunction, type Request, type Response } from "express";
import {
  buildCreateReviewCommentPayload,
  normalizeComment,
  normalizeReviewThreads,
  REVIEW_THREADS_QUERY,
  reviewCommentApiPath,
  reviewCommentsApiPath,
  validateReviewCommentDeleteRequest,
  validateReviewCommentBody,
  type GitHubReviewComment,
  type GitHubReviewThread,
  type GitHubReviewThreadsQueryData,
  type ReviewComment,
} from "./github-review-comments";
import { HttpError } from "./http-error";
import "./session-types";
import { diffContainsCommentLocation, type DiffFile } from "../src/shared/diff";
import { parseGithubPullUrl, type PullRequestRef } from "../src/shared/github";

type GitHubPull = {
  head: {
    sha: string;
  };
};

type GitHubJson = <T>(
  pathOrUrl: string,
  options: {
    method?: string;
    token?: string;
    body?: string;
  },
) => Promise<{ data: T }>;

type GitHubPages = <T>(pathOrUrl: string, token: string | undefined) => Promise<T[]>;

type GitHubGraphql = <T>(
  query: string,
  variables: Record<string, unknown>,
  token: string,
) => Promise<{ data: T }>;

type LoadDiffFiles = (ref: PullRequestRef, token: string | undefined) => Promise<DiffFile[]>;

export function createCommentsRouter({
  githubJson,
  githubGraphql,
  githubPages,
  loadDiffFiles,
}: {
  githubJson: GitHubJson;
  githubGraphql: GitHubGraphql;
  githubPages: GitHubPages;
  loadDiffFiles: LoadDiffFiles;
}) {
  const router = express.Router();

  router.get(
    "/api/comments",
    asyncHandler(async (req, res) => {
      const ref = pullRefFromQuery(req);
      if (req.session.accessToken) {
        res.json({
          comments: await loadVisibleReviewComments(ref, req.session.accessToken, githubGraphql),
        });
        return;
      }

      const comments = await githubPages<GitHubReviewComment>(
        `${pullApiPath(ref)}/comments`,
        undefined,
      ).catch((error) => {
        if (error instanceof HttpError && error.status === 403) {
          res.json({
            comments: [],
            warning: `${error.message} Sign in with GitHub to load comments with an authenticated rate limit.`,
          });
          return null;
        }
        throw error;
      });

      if (!comments) {
        return;
      }

      res.json({
        comments: comments.map(normalizeComment).filter((comment): comment is ReviewComment => Boolean(comment)),
      });
    }),
  );

  router.post(
    "/api/comments",
    requireAuth,
    asyncHandler(async (req, res) => {
      const commentInput = validateReviewCommentBody(req.body);
      const ref = parseGithubPullUrl(
        `https://github.com/${commentInput.owner}/${commentInput.repo}/pull/${commentInput.pull}`,
      );
      const files = await loadDiffFiles(ref, req.session.accessToken);
      if (!diffContainsCommentLocation(files, commentInput)) {
        throw new HttpError(422, "Selected line is not present in the current pull request diff.");
      }

      const pull = await githubJson<GitHubPull>(pullApiPath(ref), { token: req.session.accessToken });
      const response = await githubJson<GitHubReviewComment>(reviewCommentsApiPath(commentInput), {
        method: "POST",
        token: req.session.accessToken,
        body: JSON.stringify(
          buildCreateReviewCommentPayload({
            body: commentInput.body,
            commitId: pull.data.head.sha,
            path: commentInput.path,
            side: commentInput.side,
            line: commentInput.line,
          }),
        ),
      });

      const comment = normalizeComment(response.data);
      if (!comment) {
        throw new HttpError(502, "GitHub created a review comment without an inline line location.");
      }

      res.status(201).json({ comment });
    }),
  );

  router.delete(
    "/api/comments/:commentId",
    requireAuth,
    asyncHandler(async (req, res) => {
      const deleteInput = validateReviewCommentDeleteRequest({
        owner: req.query.owner,
        repo: req.query.repo,
        commentId: req.params.commentId,
      });
      await githubJson<unknown>(reviewCommentApiPath(deleteInput), {
        method: "DELETE",
        token: req.session.accessToken,
      });
      res.status(204).send();
    }),
  );

  return router;
}

async function loadVisibleReviewComments(
  ref: PullRequestRef,
  token: string,
  githubGraphql: GitHubGraphql,
): Promise<ReviewComment[]> {
  const threads: GitHubReviewThread[] = [];
  let after: string | null = null;

  while (true) {
    const response: { data: GitHubReviewThreadsQueryData } =
      await githubGraphql<GitHubReviewThreadsQueryData>(
      REVIEW_THREADS_QUERY,
      {
        owner: ref.owner,
        repo: ref.repo,
        pull: ref.pull,
        after,
      },
      token,
    );
    const reviewThreads = response.data.repository?.pullRequest?.reviewThreads;
    if (reviewThreads == null) {
      throw new HttpError(404, "GitHub pull request was not found.");
    }

    threads.push(...reviewThreads.nodes);
    if (!reviewThreads.pageInfo.hasNextPage) {
      return normalizeReviewThreads(threads);
    }
    after = reviewThreads.pageInfo.endCursor;
  }
}

function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.session.accessToken || !req.session.user) {
    next(new HttpError(401, "Sign in with GitHub before managing comments."));
    return;
  }

  next();
}

function asyncHandler(handler: (req: Request, res: Response, next: NextFunction) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) => {
    handler(req, res, next).catch(next);
  };
}

function pullRefFromQuery(req: Request): PullRequestRef {
  const url = req.query.url;
  if (typeof url === "string" && url) {
    return parseGithubPullUrl(url);
  }

  const owner = req.query.owner;
  const repo = req.query.repo;
  const pull = req.query.pull;
  if (typeof owner !== "string" || typeof repo !== "string" || typeof pull !== "string") {
    throw new HttpError(400, "Provide owner, repo, and pull.");
  }

  return parseGithubPullUrl(`https://github.com/${owner}/${repo}/pull/${pull}`);
}

function pullApiPath(ref: PullRequestRef) {
  return `/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}/pulls/${ref.pull}`;
}
