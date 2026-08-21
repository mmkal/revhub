import { expect, test } from "vitest";
import { normalizePullTimeline } from "./github-review-comments";

const user = (login: string) => ({ login, avatar_url: `https://github.com/${login}.png`, html_url: `https://github.com/${login}` });

test("interleaves commits and reviews newest first, flags merges, drops pending reviews", () => {
  const entries = normalizePullTimeline(
    [
      {
        sha: "a1",
        commit: { message: "first\n\nbody", author: { date: "2026-01-01T10:00:00Z" }, committer: { date: "2026-01-01T10:00:00Z" } },
        author: user("alice"),
        parents: [{ sha: "base" }],
      },
      {
        sha: "m2",
        commit: { message: "Merge main into branch", author: null, committer: { date: "2026-01-03T10:00:00Z" } },
        author: user("alice"),
        parents: [{ sha: "a1" }, { sha: "main" }],
      },
    ],
    [
      { id: 7, commit_id: "a1", state: "CHANGES_REQUESTED", submitted_at: "2026-01-02T10:00:00Z", user: user("bob") },
      { id: 8, commit_id: "m2", state: "PENDING", submitted_at: null, user: user("bob") },
      { id: 9, commit_id: null, state: "COMMENTED", submitted_at: "2026-01-04T10:00:00Z", user: user("bob") },
    ],
  );

  expect(entries).toMatchObject([
    { kind: "commit", sha: "m2", subject: "Merge main into branch", isMerge: true },
    { kind: "review", id: 7, sha: "a1", state: "CHANGES_REQUESTED", reviewer: { login: "bob" } },
    { kind: "commit", sha: "a1", subject: "first", isMerge: false, author: { login: "alice" } },
  ]);
});
