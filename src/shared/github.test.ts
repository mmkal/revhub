import { expect, test } from "vitest";
import { parseAppPullPath, parseGithubPullUrl } from "./github";

test("parses a GitHub pull request URL into app routing details", () => {
  expect(parseGithubPullUrl("https://github.com/oven-sh/bun/pull/30412")).toMatchObject({
    owner: "oven-sh",
    repo: "bun",
    pull: 30412,
    githubUrl: "https://github.com/oven-sh/bun/pull/30412",
    appPath: "/oven-sh/bun/pull/30412",
  });
});

test("parses an app pull request path", () => {
  expect(parseAppPullPath("/nodejs/node/pull/59805")).toMatchObject({
    owner: "nodejs",
    repo: "node",
    pull: 59805,
  });
});

test("rejects unsupported GitHub URL shapes", () => {
  expect(() => parseGithubPullUrl("https://github.com/oven-sh/bun/commit/abc123")).toThrow(
    /pull request URL/,
  );
});
