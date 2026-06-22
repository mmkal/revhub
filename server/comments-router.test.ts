import express from "express";
import request from "supertest";
import { expect, test } from "vitest";
import { createCommentsRouter } from "./comments-router";
import type { SessionUser } from "./github-review-comments";
import { HttpError } from "./http-error";
import type { DiffFile } from "../src/shared/diff";

test("authenticated comment loads fetch active GitHub review threads with the session token", async () => {
  const graphqlCalls: Array<{
    query: string;
    variables: Record<string, unknown>;
    token: string;
  }> = [];
  const app = createTestApp({
    accessToken: "test-token",
    user: testUser(),
    githubJson: async () => {
      throw new Error("GitHub JSON should not be called while loading comments");
    },
    githubGraphql: async (query, variables, token) => {
      graphqlCalls.push({ query, variables, token });

      return {
        data: {
          repository: {
            pullRequest: {
              reviewThreads: {
                pageInfo: {
                  hasNextPage: false,
                  endCursor: null,
                },
                nodes: [
                  {
                    isResolved: false,
                    isOutdated: false,
                    path: "readme.md",
                    line: 68,
                    originalLine: 68,
                    diffSide: "RIGHT",
                    comments: {
                      nodes: [
                        {
                          databaseId: 123,
                          body: "loaded from GitHub",
                          url: "https://github.com/mmkal/hodor/pull/24#discussion_r123",
                          createdAt: "2026-06-17T11:30:00Z",
                          updatedAt: "2026-06-17T11:30:00Z",
                          author: {
                            login: "mmkal",
                            avatarUrl: "https://github.com/mmkal.png",
                            url: "https://github.com/mmkal",
                          },
                        },
                      ],
                    },
                  },
                  {
                    isResolved: true,
                    isOutdated: false,
                    path: "readme.md",
                    line: 69,
                    originalLine: 69,
                    diffSide: "RIGHT",
                    comments: {
                      nodes: [
                        {
                          databaseId: 124,
                          body: "resolved thread",
                          url: "https://github.com/mmkal/hodor/pull/24#discussion_r124",
                          createdAt: "2026-06-17T11:31:00Z",
                          updatedAt: "2026-06-17T11:31:00Z",
                          author: null,
                        },
                      ],
                    },
                  },
                ],
              },
            },
          },
        } as any,
      };
    },
    githubPages: async () => {
      throw new Error("GitHub REST pages should not be called while loading authenticated comments");
    },
  });

  const response = await request(app)
    .get("/api/comments?owner=mmkal&repo=hodor&pull=24")
    .expect(200);

  expect(response.body).toMatchObject({
    comments: [
      {
        id: 123,
        body: "loaded from GitHub",
        path: "readme.md",
        line: 68,
        side: "RIGHT",
        user: {
          login: "mmkal",
        },
      },
    ],
  });
  expect(graphqlCalls).toMatchObject([
    {
      variables: {
        owner: "mmkal",
        repo: "hodor",
        pull: 24,
        after: null,
      },
      token: "test-token",
    },
  ]);
  expect(graphqlCalls[0]?.query).toContain("reviewThreads");
});

test("unauthenticated comment loads return a warning when GitHub rate-limits public API calls", async () => {
  const app = createTestApp({
    githubJson: async () => {
      throw new Error("GitHub JSON should not be called while loading comments");
    },
    githubPages: async () => {
      throw new HttpError(403, "API rate limit exceeded");
    },
  });

  const response = await request(app)
    .get("/api/comments?owner=mmkal&repo=hodor&pull=24")
    .expect(200);

  expect(response.body).toMatchObject({
    comments: [],
    warning: "API rate limit exceeded Sign in with GitHub to load comments with an authenticated rate limit.",
  });
});

test("authenticated comment load failures stay visible instead of becoming rate-limit warnings", async () => {
  const app = createTestApp({
    accessToken: "test-token",
    user: testUser(),
    githubJson: async () => {
      throw new Error("GitHub JSON should not be called while loading comments");
    },
    githubGraphql: async () => {
      throw new HttpError(403, "Resource not accessible by integration");
    },
    githubPages: async () => {
      throw new Error("GitHub REST pages should not be called while loading authenticated comments");
    },
  });

  const response = await request(app)
    .get("/api/comments?owner=mmkal&repo=hodor&pull=24")
    .expect(403);

  expect(response.body).toMatchObject({
    error: "Resource not accessible by integration",
  });
});

test("authenticated comment posts create a GitHub review comment on the selected line", async () => {
  const calls: Array<{ path: string; options: any }> = [];
  const diffCalls: Array<{ owner: string; repo: string; pull: number; token: string | undefined }> = [];
  const app = createTestApp({
    accessToken: "test-token",
    user: testUser(),
    githubJson: async (path, options) => {
      calls.push({ path, options });

      if (path === "/repos/mmkal/revhub-test/pulls/7") {
        return {
          data: {
            head: {
              sha: "head-sha-123",
            },
          } as any,
        };
      }

      if (path === "/repos/mmkal/revhub-test/pulls/7/comments") {
        return {
          data: {
            id: 99,
            body: "real review comment",
            path: "src/app.ts",
            line: 42,
            original_line: null,
            side: "RIGHT",
            html_url: "https://github.com/mmkal/revhub-test/pull/7#discussion_r99",
            created_at: "2026-06-17T11:00:00Z",
            updated_at: "2026-06-17T11:00:00Z",
            user: {
              login: "mmkal",
              avatar_url: "https://github.com/mmkal.png",
              html_url: "https://github.com/mmkal",
              name: "Misha Kaletsky",
            },
          } as any,
        };
      }

      throw new Error(`Unexpected GitHub path ${path}`);
    },
    loadDiffFiles: async (ref, token) => {
      diffCalls.push({ owner: ref.owner, repo: ref.repo, pull: ref.pull, token });
      return defaultDiffFiles();
    },
  });

  const response = await request(app)
    .post("/api/comments")
    .send({
      owner: "mmkal",
      repo: "revhub-test",
      pull: 7,
      path: "src/app.ts",
      side: "RIGHT",
      line: 42,
      body: "  real review comment  ",
    })
    .expect(201);

  expect(response.body).toMatchObject({
    comment: {
      id: 99,
      body: "real review comment",
      path: "src/app.ts",
      line: 42,
      side: "RIGHT",
      user: {
        login: "mmkal",
      },
    },
  });
  expect(diffCalls).toMatchObject([
    {
      owner: "mmkal",
      repo: "revhub-test",
      pull: 7,
      token: "test-token",
    },
  ]);
  expect(calls).toMatchObject([
    {
      path: "/repos/mmkal/revhub-test/pulls/7",
      options: {
        token: "test-token",
      },
    },
    {
      path: "/repos/mmkal/revhub-test/pulls/7/comments",
      options: {
        method: "POST",
        token: "test-token",
      },
    },
  ]);
  expect(JSON.parse(calls[1].options.body)).toMatchObject({
    body: "real review comment",
    commit_id: "head-sha-123",
    path: "src/app.ts",
    side: "RIGHT",
    line: 42,
  });
});

test("authenticated comment posts preserve deleted-side line selections", async () => {
  const calls: Array<{ path: string; options: any }> = [];
  const app = createTestApp({
    accessToken: "test-token",
    user: testUser(),
    githubJson: async (path, options) => {
      calls.push({ path, options });

      if (path === "/repos/mmkal/revhub-test/pulls/7") {
        return {
          data: {
            head: {
              sha: "head-sha-123",
            },
          } as any,
        };
      }

      if (path === "/repos/mmkal/revhub-test/pulls/7/comments") {
        return {
          data: {
            id: 101,
            body: "deleted line comment",
            path: "src/app.ts",
            line: 21,
            original_line: null,
            side: "LEFT",
            html_url: "https://github.com/mmkal/revhub-test/pull/7#discussion_r101",
            created_at: "2026-06-17T11:00:00Z",
            updated_at: "2026-06-17T11:00:00Z",
            user: {
              login: "mmkal",
              avatar_url: "https://github.com/mmkal.png",
              html_url: "https://github.com/mmkal",
              name: "Misha Kaletsky",
            },
          } as any,
        };
      }

      throw new Error(`Unexpected GitHub path ${path}`);
    },
  });

  const response = await request(app)
    .post("/api/comments")
    .send({
      owner: "mmkal",
      repo: "revhub-test",
      pull: 7,
      path: "src/app.ts",
      side: "LEFT",
      line: 21,
      body: "deleted line comment",
    })
    .expect(201);

  expect(response.body).toMatchObject({
    comment: {
      id: 101,
      path: "src/app.ts",
      line: 21,
      side: "LEFT",
    },
  });
  expect(JSON.parse(calls[1].options.body)).toMatchObject({
    body: "deleted line comment",
    commit_id: "head-sha-123",
    path: "src/app.ts",
    side: "LEFT",
    line: 21,
  });
});

test("authenticated comment deletes remove the GitHub review comment", async () => {
  const calls: Array<{ path: string; options: any }> = [];
  const app = createTestApp({
    accessToken: "test-token",
    user: testUser(),
    githubJson: async (path, options) => {
      calls.push({ path, options });
      return { data: null as any };
    },
  });

  await request(app)
    .delete("/api/comments/99?owner=mmkal&repo=revhub-test")
    .expect(204);

  expect(calls).toMatchObject([
    {
      path: "/repos/mmkal/revhub-test/pulls/comments/99",
      options: {
        method: "DELETE",
        token: "test-token",
      },
    },
  ]);
});

test("comment deletes require an authenticated GitHub session", async () => {
  const app = createTestApp({
    githubJson: async () => {
      throw new Error("GitHub should not be called without auth");
    },
  });

  const response = await request(app)
    .delete("/api/comments/99?owner=mmkal&repo=revhub-test")
    .expect(401);

  expect(response.body).toMatchObject({
    error: "Sign in with GitHub before managing comments.",
  });
});

test("comment posts fail visibly if GitHub creates a response without an inline line", async () => {
  const app = createTestApp({
    accessToken: "test-token",
    user: testUser(),
    githubJson: async (path) => {
      if (path === "/repos/mmkal/revhub-test/pulls/7") {
        return {
          data: {
            head: {
              sha: "head-sha-123",
            },
          } as any,
        };
      }

      if (path === "/repos/mmkal/revhub-test/pulls/7/comments") {
        return {
          data: {
            id: 100,
            body: "created somewhere unexpected",
            path: "src/app.ts",
            line: null,
            original_line: null,
            side: null,
            html_url: "https://github.com/mmkal/revhub-test/pull/7#discussion_r100",
            created_at: "2026-06-17T11:00:00Z",
            updated_at: "2026-06-17T11:00:00Z",
            user: {
              login: "mmkal",
              avatar_url: "https://github.com/mmkal.png",
              html_url: "https://github.com/mmkal",
              name: "Misha Kaletsky",
            },
          } as any,
        };
      }

      throw new Error(`Unexpected GitHub path ${path}`);
    },
  });

  const response = await request(app)
    .post("/api/comments")
    .send({
      owner: "mmkal",
      repo: "revhub-test",
      pull: 7,
      path: "src/app.ts",
      side: "RIGHT",
      line: 42,
      body: "real review comment",
    })
    .expect(502);

  expect(response.body).toMatchObject({
    error: "GitHub created a review comment without an inline line location.",
  });
});

test("comment posts reject stale line selections before calling GitHub create comment", async () => {
  const calls: Array<{ path: string; options: any }> = [];
  const app = createTestApp({
    accessToken: "test-token",
    user: testUser(),
    githubJson: async (path, options) => {
      calls.push({ path, options });
      throw new Error("GitHub JSON should not be called for a stale line selection");
    },
    loadDiffFiles: async () => defaultDiffFiles(),
  });

  const response = await request(app)
    .post("/api/comments")
    .send({
      owner: "mmkal",
      repo: "revhub-test",
      pull: 7,
      path: "src/app.ts",
      side: "RIGHT",
      line: 404,
      body: "stale line comment",
    })
    .expect(422);

  expect(response.body).toMatchObject({
    error: "Selected line is not present in the current pull request diff.",
  });
  expect(calls).toHaveLength(0);
});

test("comment posts require an authenticated GitHub session", async () => {
  const app = createTestApp({
    githubJson: async () => {
      throw new Error("GitHub should not be called without auth");
    },
  });

  const response = await request(app)
    .post("/api/comments")
    .send({
      owner: "mmkal",
      repo: "revhub-test",
      pull: 7,
      path: "src/app.ts",
      side: "RIGHT",
      line: 42,
      body: "real review comment",
    })
    .expect(401);

  expect(response.body).toMatchObject({
    error: "Sign in with GitHub before managing comments.",
  });
});

function createTestApp({
  accessToken,
  user,
  githubJson,
  githubGraphql,
  githubPages,
  loadDiffFiles,
}: {
  accessToken?: string;
  user?: SessionUser;
  githubJson: Parameters<typeof createCommentsRouter>[0]["githubJson"];
  githubGraphql?: Parameters<typeof createCommentsRouter>[0]["githubGraphql"];
  githubPages?: Parameters<typeof createCommentsRouter>[0]["githubPages"];
  loadDiffFiles?: Parameters<typeof createCommentsRouter>[0]["loadDiffFiles"];
}) {
  const app = express();
  app.use(express.json());
  app.use((req: any, _res, next) => {
    req.session = {
      accessToken,
      user,
    };
    next();
  });
  app.use(
    createCommentsRouter({
      githubJson,
      githubGraphql:
        githubGraphql ||
        (async () => {
          throw new Error("GitHub GraphQL should not be called by this test");
        }),
      githubPages: githubPages || (async () => []),
      loadDiffFiles: loadDiffFiles || (async () => defaultDiffFiles()),
    }),
  );
  app.use((error: any, _req: any, res: any, _next: any) => {
    res.status(error.status || 500).json({ error: error.message });
  });
  return app;
}

function defaultDiffFiles(): DiffFile[] {
  return [
    {
      filename: "src/app.ts",
      previousFilename: null,
      status: "modified",
      additions: 1,
      deletions: 1,
      changes: 2,
      patch: "@@ -21 +42 @@\n-old\n+new",
      hunks: [
        {
          header: "@@ -21 +42 @@",
          oldStart: 21,
          newStart: 42,
          lines: [
            {
              type: "delete",
              oldNumber: 21,
              newNumber: null,
              content: "old",
            },
            {
              type: "add",
              oldNumber: null,
              newNumber: 42,
              content: "new",
            },
          ],
        },
      ],
    },
  ];
}

function testUser(): SessionUser {
  return {
    login: "mmkal",
    avatarUrl: "https://github.com/mmkal.png",
    htmlUrl: "https://github.com/mmkal",
    name: "Misha Kaletsky",
  };
}
