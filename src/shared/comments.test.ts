import { expect, test } from "vitest";
import {
  lineSelectionHash,
  mergeCreatedReviewComment,
  parseLineSelectionHash,
  reviewCommentHash,
  reviewCommentKey,
  sidebarPanelFromHash,
} from "./comments";

test("builds stable comment keys for path side and line", () => {
  expect(reviewCommentKey({ path: "src/app.ts", side: "RIGHT", line: 42 })).toBe("src/app.ts\u0000RIGHT\u000042");
});

test("builds DiffsHub-style hashes for old and new side comments", () => {
  expect(reviewCommentHash({ path: "README.md", side: "RIGHT", line: 2 }, "files")).toBe(
    "#target=README.md&start=R2",
  );
  expect(reviewCommentHash({ path: "README.md", side: "LEFT", line: 1 }, "comments")).toBe(
    "#target=README.md&start=D1&panel=comments",
  );
});

test("keeps the comments panel open when selecting another diff line", () => {
  expect(lineSelectionHash({ path: "README.md", side: "RIGHT", line: 3 }, "#panel=comments")).toBe(
    "#target=README.md&start=R3&panel=comments",
  );
  expect(lineSelectionHash({ path: "README.md", side: "RIGHT", line: 3 }, "#target=old.ts&start=D1")).toBe(
    "#target=README.md&start=R3",
  );
});

test("reads selected right and left diff lines from DiffsHub-style hashes", () => {
  expect(parseLineSelectionHash("#target=README.md&start=R2&panel=comments")).toMatchObject({
    path: "README.md",
    side: "RIGHT",
    line: 2,
  });
  expect(parseLineSelectionHash("#target=README.md&start=D1")).toMatchObject({
    path: "README.md",
    side: "LEFT",
    line: 1,
  });
});

test("reads encoded selected paths from line hashes", () => {
  expect(parseLineSelectionHash("#target=docs%2Fhello+world.md&start=R12")).toMatchObject({
    path: "docs/hello world.md",
    side: "RIGHT",
    line: 12,
  });
});

test("ignores invalid selected line hashes", () => {
  expect(parseLineSelectionHash("#target=README.md")).toBeNull();
  expect(parseLineSelectionHash("#target=README.md&start=X2")).toBeNull();
  expect(parseLineSelectionHash("#target=README.md&start=R0")).toBeNull();
  expect(parseLineSelectionHash("#target=README.md&start=Rtwo")).toBeNull();
});

test("reads the active sidebar panel from the hash", () => {
  expect(sidebarPanelFromHash("#target=README.md&start=R2")).toBe("files");
  expect(sidebarPanelFromHash("#target=README.md&start=R2&panel=comments")).toBe("comments");
});

test("merges a created review comment into the comments cache immediately", () => {
  const result = mergeCreatedReviewComment(
    {
      comments: [{ id: 1, body: "old" }],
      warning: "Sign in with GitHub to load comments with an authenticated rate limit.",
    },
    { id: 2, body: "new" },
  );

  expect(result).toMatchObject({
    comments: [
      { id: 1, body: "old" },
      { id: 2, body: "new" },
    ],
  });
  expect(result).not.toHaveProperty("warning");
});

test("replaces a created review comment already present in the comments cache", () => {
  expect(
    mergeCreatedReviewComment(
      {
        comments: [
          { id: 1, body: "old" },
          { id: 2, body: "stale" },
        ],
      },
      { id: 2, body: "fresh" },
    ),
  ).toMatchObject({
    comments: [
      { id: 1, body: "old" },
      { id: 2, body: "fresh" },
    ],
  });
});
