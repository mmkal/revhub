import { expect, test } from "vitest";
import {
  buildCreateReviewCommentPayload,
  normalizeComment,
  normalizeReviewThreads,
  reviewCommentApiPath,
  reviewCommentsApiPath,
  validateReviewCommentDeleteRequest,
  validateReviewCommentBody,
} from "./github-review-comments";

test("validates browser comment input before calling GitHub", () => {
  expect(
    validateReviewCommentBody({
      owner: "octo org",
      repo: "Hello World",
      pull: "12",
      path: "README.md",
      side: "LEFT",
      line: "1",
      body: "  real comment  ",
    }),
  ).toMatchObject({
    owner: "octo org",
    repo: "Hello World",
    pull: 12,
    path: "README.md",
    side: "LEFT",
    line: 1,
    body: "real comment",
  });
});

test("rejects comment input GitHub cannot place on a review line", () => {
  expect(() =>
    validateReviewCommentBody({
      owner: "octocat",
      repo: "Hello-World",
      pull: 1,
      path: "README.md",
      side: "RIGHT",
      line: 2,
      body: " ",
    }),
  ).toThrow(/empty/);
  expect(() =>
    validateReviewCommentBody({
      owner: "octocat",
      repo: "Hello-World",
      pull: 1,
      path: "README.md",
      side: "MIDDLE",
      line: 2,
      body: "comment",
    }),
  ).toThrow(/LEFT or RIGHT/);
});

test("builds the GitHub review comments API path with encoded repository parts", () => {
  expect(reviewCommentsApiPath({ owner: "octo org", repo: "Hello World", pull: 12 })).toBe(
    "/repos/octo%20org/Hello%20World/pulls/12/comments",
  );
  expect(reviewCommentApiPath({ owner: "octo org", repo: "Hello World", commentId: 99 })).toBe(
    "/repos/octo%20org/Hello%20World/pulls/comments/99",
  );
});

test("validates browser comment delete input before calling GitHub", () => {
  expect(
    validateReviewCommentDeleteRequest({
      owner: "octo org",
      repo: "Hello World",
      commentId: "99",
    }),
  ).toMatchObject({
    owner: "octo org",
    repo: "Hello World",
    commentId: 99,
  });

  expect(() =>
    validateReviewCommentDeleteRequest({
      owner: "octocat",
      repo: "Hello-World",
      commentId: "0",
    }),
  ).toThrow(/owner, repo, and commentId/);
});

test("builds the GitHub create review comment payload for the selected line", () => {
  expect(
    buildCreateReviewCommentPayload({
      body: "  real review comment  ",
      commitId: "abc123",
      path: "src/app.ts",
      side: "RIGHT",
      line: 42,
    }),
  ).toMatchObject({
    body: "real review comment",
    commit_id: "abc123",
    path: "src/app.ts",
    side: "RIGHT",
    line: 42,
  });
});

test("normalizes current GitHub review comments for inline rendering", () => {
  expect(
    normalizeComment({
      id: 123,
      body: "looks good",
      path: "README.md",
      line: 2,
      original_line: null,
      side: "RIGHT",
      html_url: "https://github.com/octocat/Hello-World/pull/1#discussion_r123",
      created_at: "2026-06-17T10:00:00Z",
      updated_at: "2026-06-17T10:00:00Z",
      user: {
        login: "octocat",
        avatar_url: "https://github.com/octocat.png",
        html_url: "https://github.com/octocat",
        name: null,
      },
    }),
  ).toMatchObject({
    id: 123,
    body: "looks good",
    path: "README.md",
    line: 2,
    side: "RIGHT",
    user: {
      login: "octocat",
    },
  });
});

test("does not render GitHub review comments that have moved off the current diff", () => {
  expect(
    normalizeComment({
      id: 456,
      body: "old line",
      path: "README.md",
      line: null,
      original_line: 1,
      side: "LEFT",
      html_url: "https://github.com/octocat/Hello-World/pull/1#discussion_r456",
      created_at: "2026-06-17T10:00:00Z",
      updated_at: "2026-06-17T10:00:00Z",
      user: {
        login: "octocat",
        avatar_url: "https://github.com/octocat.png",
        html_url: "https://github.com/octocat",
        name: "Octo Cat",
      },
    }),
  ).toBeNull();
});

test("normalizes only active GitHub review threads for inline rendering", () => {
  expect(
    normalizeReviewThreads([
      reviewThread({
        comments: [
          {
            databaseId: 123,
            body: "still relevant",
            createdAt: "2026-06-17T10:00:00Z",
            updatedAt: "2026-06-17T10:00:00Z",
            url: "https://github.com/octocat/Hello-World/pull/1#discussion_r123",
            author: {
              login: "octocat",
              avatarUrl: "https://github.com/octocat.png",
              url: "https://github.com/octocat",
            },
          },
          {
            databaseId: 124,
            body: "same active thread reply",
            createdAt: "2026-06-17T10:01:00Z",
            updatedAt: "2026-06-17T10:01:00Z",
            url: "https://github.com/octocat/Hello-World/pull/1#discussion_r124",
            author: null,
          },
        ],
      }),
      reviewThread({
        isResolved: true,
        comments: [
          {
            databaseId: 125,
            body: "resolved",
            createdAt: "2026-06-17T10:02:00Z",
            updatedAt: "2026-06-17T10:02:00Z",
            url: "https://github.com/octocat/Hello-World/pull/1#discussion_r125",
            author: null,
          },
        ],
      }),
      reviewThread({
        isOutdated: true,
        comments: [
          {
            databaseId: 126,
            body: "outdated",
            createdAt: "2026-06-17T10:03:00Z",
            updatedAt: "2026-06-17T10:03:00Z",
            url: "https://github.com/octocat/Hello-World/pull/1#discussion_r126",
            author: null,
          },
        ],
      }),
    ]),
  ).toMatchObject([
    {
      id: 123,
      body: "still relevant",
      path: "README.md",
      line: 2,
      side: "RIGHT",
      user: {
        login: "octocat",
      },
    },
    {
      id: 124,
      body: "same active thread reply",
      path: "README.md",
      line: 2,
      side: "RIGHT",
      user: {
        login: "ghost",
      },
    },
  ]);
});

test("normalizes review-comment users when GitHub omits profile names", () => {
  expect(
    normalizeComment({
      id: 654,
      body: "no profile name on review comment payload",
      path: "README.md",
      line: 2,
      original_line: null,
      side: "RIGHT",
      html_url: "https://github.com/octocat/Hello-World/pull/1#discussion_r654",
      created_at: "2026-06-17T10:00:00Z",
      updated_at: "2026-06-17T10:00:00Z",
      user: {
        login: "octocat",
        avatar_url: "https://github.com/octocat.png",
        html_url: "https://github.com/octocat",
      },
    }),
  ).toMatchObject({
    id: 654,
    user: {
      login: "octocat",
      name: null,
    },
  });
});

test("keeps review comments renderable when GitHub omits deleted author data", () => {
  expect(
    normalizeComment({
      id: 789,
      body: "historic comment",
      path: "README.md",
      line: 3,
      original_line: null,
      side: "RIGHT",
      html_url: "https://github.com/octocat/Hello-World/pull/1#discussion_r789",
      created_at: "2026-06-17T10:00:00Z",
      updated_at: "2026-06-17T10:00:00Z",
      user: null,
    }),
  ).toMatchObject({
    id: 789,
    user: {
      login: "ghost",
      avatarUrl: "https://github.com/ghost.png",
      htmlUrl: "https://github.com/ghost",
    },
  });
});

function reviewThread(overrides: any = {}) {
  const { comments = [], ...threadOverrides } = overrides;
  return {
    isResolved: false,
    isOutdated: false,
    path: "README.md",
    line: 2,
    originalLine: 2,
    diffSide: "RIGHT",
    comments: {
      nodes: comments,
    },
    ...threadOverrides,
  };
}
