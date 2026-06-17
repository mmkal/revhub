import { expect, test } from "vitest";
import { buildSplitRows, diffContainsCommentLocation, parsePatch, parseUnifiedDiff } from "./diff";

test("parses unified diff hunks with old and new line numbers", () => {
  const hunks = parsePatch(samplePatch());

  expect(hunks).toMatchObject([
    {
      oldStart: 10,
      newStart: 10,
      lines: [
        { type: "context", oldNumber: 10, newNumber: 10, content: "const unchanged = true;" },
        { type: "delete", oldNumber: 11, newNumber: null, content: "const name = \"old\";" },
        { type: "add", oldNumber: null, newNumber: 11, content: "const name = \"new\";" },
        { type: "add", oldNumber: null, newNumber: 12, content: "const extra = true;" },
      ],
    },
  ]);
});

test("builds split rows by pairing adjacent deletions and additions", () => {
  const rows = buildSplitRows(parsePatch(samplePatch()));

  expect(rows).toMatchObject([
    { kind: "hunk", header: "@@ -10,3 +10,4 @@" },
    {
      kind: "line",
      left: { type: "context", number: 10, content: "const unchanged = true;" },
      right: { type: "context", number: 10, content: "const unchanged = true;" },
    },
    {
      kind: "line",
      left: { type: "delete", number: 11, content: "const name = \"old\";" },
      right: { type: "add", number: 11, content: "const name = \"new\";" },
    },
    {
      kind: "line",
      left: { type: "empty", number: null, content: "" },
      right: { type: "add", number: 12, content: "const extra = true;" },
    },
  ]);
});

test("checks whether a review comment location exists in the parsed diff", () => {
  const files = [
    {
      filename: "src/app.ts",
      previousFilename: null,
      status: "modified",
      additions: 2,
      deletions: 1,
      changes: 3,
      patch: samplePatch(),
      hunks: parsePatch(samplePatch()),
    },
  ];

  expect(diffContainsCommentLocation(files, { path: "src/app.ts", side: "RIGHT", line: 12 })).toBe(true);
  expect(diffContainsCommentLocation(files, { path: "src/app.ts", side: "LEFT", line: 11 })).toBe(true);
  expect(diffContainsCommentLocation(files, { path: "src/app.ts", side: "RIGHT", line: 10 })).toBe(true);
  expect(diffContainsCommentLocation(files, { path: "src/app.ts", side: "LEFT", line: 10 })).toBe(false);
  expect(diffContainsCommentLocation(files, { path: "other.ts", side: "RIGHT", line: 12 })).toBe(false);
  expect(diffContainsCommentLocation(files, { path: "src/app.ts", side: "RIGHT", line: 99 })).toBe(false);
});

test("parses full GitHub diff text into file patches", () => {
  const files = parseUnifiedDiff([
    "diff --git a/src/app.ts b/src/app.ts",
    "index 1111111..2222222 100644",
    "--- a/src/app.ts",
    "+++ b/src/app.ts",
    "@@ -10,3 +10,4 @@",
    " const unchanged = true;",
    "-const name = \"old\";",
    "+const name = \"new\";",
    "+const extra = true;",
    "diff --git a/old-name.ts b/new-name.ts",
    "similarity index 100%",
    "rename from old-name.ts",
    "rename to new-name.ts",
  ].join("\n"));

  expect(files).toMatchObject([
    {
      filename: "src/app.ts",
      status: "modified",
      additions: 2,
      deletions: 1,
      hunks: [{ oldStart: 10, newStart: 10 }],
    },
    {
      filename: "new-name.ts",
      previousFilename: "old-name.ts",
      status: "renamed",
      additions: 0,
      deletions: 0,
    },
  ]);
});

test("parses quoted diff paths into exact comment paths", () => {
  const files = parseUnifiedDiff([
    'diff --git "a/docs/hello world.md" "b/docs/hello world.md"',
    "index 1111111..2222222 100644",
    '--- "a/docs/hello world.md"',
    '+++ "b/docs/hello world.md"',
    "@@ -1 +1 @@",
    "-old",
    "+new",
  ].join("\n"));

  expect(files).toMatchObject([
    {
      filename: "docs/hello world.md",
      status: "modified",
      additions: 1,
      deletions: 1,
      hunks: [{ oldStart: 1, newStart: 1 }],
    },
  ]);
});

test("parses quoted rename paths into exact filenames", () => {
  const files = parseUnifiedDiff([
    'diff --git "a/docs/old name.md" "b/docs/new name.md"',
    "similarity index 100%",
    'rename from "docs/old name.md"',
    'rename to "docs/new name.md"',
  ].join("\n"));

  expect(files).toMatchObject([
    {
      filename: "docs/new name.md",
      previousFilename: "docs/old name.md",
      status: "renamed",
      additions: 0,
      deletions: 0,
    },
  ]);
});

test("parses escaped quoted diff paths into exact comment paths", () => {
  const files = parseUnifiedDiff([
    'diff --git "a/docs/caf\\303\\251\\040notes.md" "b/docs/caf\\303\\251\\040notes.md"',
    "index 1111111..2222222 100644",
    '--- "a/docs/caf\\303\\251\\040notes.md"',
    '+++ "b/docs/caf\\303\\251\\040notes.md"',
    "@@ -1 +1 @@",
    "-old",
    "+new",
  ].join("\n"));

  expect(files).toMatchObject([
    {
      filename: "docs/café notes.md",
      status: "modified",
      additions: 1,
      deletions: 1,
    },
  ]);
});

function samplePatch() {
  return [
    "@@ -10,3 +10,4 @@",
    " const unchanged = true;",
    "-const name = \"old\";",
    "+const name = \"new\";",
    "+const extra = true;",
  ].join("\n");
}
