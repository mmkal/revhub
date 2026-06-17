export type DiffLineType = "add" | "delete" | "context" | "meta";

export type DiffLine = {
  type: DiffLineType;
  oldNumber: number | null;
  newNumber: number | null;
  content: string;
};

export type DiffHunk = {
  header: string;
  oldStart: number;
  newStart: number;
  lines: DiffLine[];
};

export type DiffFile = {
  filename: string;
  previousFilename: string | null;
  status: string;
  additions: number;
  deletions: number;
  changes: number;
  patch: string | null;
  hunks: DiffHunk[];
};

export type SplitCell = {
  type: DiffLineType | "empty";
  number: number | null;
  content: string;
};

export type SplitRow =
  | {
      kind: "hunk";
      header: string;
    }
  | {
      kind: "line";
      left: SplitCell;
      right: SplitCell;
    };

export type DiffCommentLocation = {
  path: string;
  side: "LEFT" | "RIGHT";
  line: number;
};

export function parsePatch(patch: string): DiffHunk[] {
  const hunks: DiffHunk[] = [];
  let current: DiffHunk | null = null;
  let oldNumber = 0;
  let newNumber = 0;

  for (const rawLine of patch.split("\n")) {
    if (rawLine.startsWith("@@")) {
      const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(rawLine);
      if (!match) {
        throw new Error(`Cannot parse hunk header: ${rawLine}`);
      }

      oldNumber = Number(match[1]);
      newNumber = Number(match[2]);
      current = {
        header: rawLine,
        oldStart: oldNumber,
        newStart: newNumber,
        lines: [],
      };
      hunks.push(current);
      continue;
    }

    if (!current) {
      continue;
    }

    if (rawLine.startsWith("\\ No newline")) {
      current.lines.push({
        type: "meta",
        oldNumber: null,
        newNumber: null,
        content: rawLine,
      });
      continue;
    }

    const prefix = rawLine[0] || " ";
    const content = rawLine.slice(1);

    if (prefix === "+") {
      current.lines.push({
        type: "add",
        oldNumber: null,
        newNumber,
        content,
      });
      newNumber += 1;
      continue;
    }

    if (prefix === "-") {
      current.lines.push({
        type: "delete",
        oldNumber,
        newNumber: null,
        content,
      });
      oldNumber += 1;
      continue;
    }

    current.lines.push({
      type: "context",
      oldNumber,
      newNumber,
      content,
    });
    oldNumber += 1;
    newNumber += 1;
  }

  return hunks;
}

export function parseUnifiedDiff(diff: string): DiffFile[] {
  const files: DiffFile[] = [];
  let current: {
    oldPath: string | null;
    newPath: string | null;
    status: string | null;
    previousFilename: string | null;
    patchLines: string[];
  } | null = null;

  for (const rawLine of diff.split("\n")) {
    if (rawLine.startsWith("diff --git ")) {
      flushCurrentFile();
      const paths = parseDiffGitPaths(rawLine);
      current = {
        oldPath: paths.oldPath,
        newPath: paths.newPath,
        status: null,
        previousFilename: null,
        patchLines: [],
      };
      continue;
    }

    if (!current) {
      continue;
    }

    if (rawLine.startsWith("new file mode")) {
      current.status = "added";
      continue;
    }
    if (rawLine.startsWith("deleted file mode")) {
      current.status = "removed";
      continue;
    }
    if (rawLine.startsWith("rename from ")) {
      current.previousFilename = cleanRenamePath(rawLine.slice("rename from ".length));
      current.oldPath = current.previousFilename;
      current.status = "renamed";
      continue;
    }
    if (rawLine.startsWith("rename to ")) {
      current.newPath = cleanRenamePath(rawLine.slice("rename to ".length));
      current.status = "renamed";
      continue;
    }
    if (rawLine.startsWith("--- ")) {
      current.oldPath = cleanDiffPath(rawLine.slice(4));
      continue;
    }
    if (rawLine.startsWith("+++ ")) {
      current.newPath = cleanDiffPath(rawLine.slice(4));
      continue;
    }
    if (rawLine.startsWith("@@") || current.patchLines.length > 0) {
      current.patchLines.push(rawLine);
    }
  }

  flushCurrentFile();
  return files;

  function flushCurrentFile() {
    if (!current) {
      return;
    }

    const filename = current.newPath && current.newPath !== "/dev/null" ? current.newPath : current.oldPath || "";
    if (!filename) {
      current = null;
      return;
    }

    const patch = current.patchLines.join("\n").replace(/\n$/, "");
    const hunks = patch ? parsePatch(patch) : [];
    const additions = hunks.reduce(
      (total, hunk) => total + hunk.lines.filter((line) => line.type === "add").length,
      0,
    );
    const deletions = hunks.reduce(
      (total, hunk) => total + hunk.lines.filter((line) => line.type === "delete").length,
      0,
    );
    const previousFilename = current.previousFilename || inferPreviousFilename(current.oldPath, current.newPath);

    files.push({
      filename,
      previousFilename,
      status: current.status || inferStatus(current.oldPath, current.newPath, previousFilename),
      additions,
      deletions,
      changes: additions + deletions,
      patch: patch || null,
      hunks,
    });
    current = null;
  }
}

export function buildSplitRows(hunks: DiffHunk[]): SplitRow[] {
  const rows: SplitRow[] = [];

  for (const hunk of hunks) {
    rows.push({ kind: "hunk", header: hunk.header });

    let index = 0;
    while (index < hunk.lines.length) {
      const line = hunk.lines[index];

      if (line.type === "context") {
        rows.push({
          kind: "line",
          left: {
            type: "context",
            number: line.oldNumber,
            content: line.content,
          },
          right: {
            type: "context",
            number: line.newNumber,
            content: line.content,
          },
        });
        index += 1;
        continue;
      }

      if (line.type === "meta") {
        rows.push({
          kind: "line",
          left: {
            type: "meta",
            number: null,
            content: line.content,
          },
          right: {
            type: "meta",
            number: null,
            content: "",
          },
        });
        index += 1;
        continue;
      }

      const deletes: DiffLine[] = [];
      const adds: DiffLine[] = [];
      while (index < hunk.lines.length) {
        const changedLine = hunk.lines[index];
        if (changedLine.type === "delete") {
          deletes.push(changedLine);
          index += 1;
          continue;
        }
        if (changedLine.type === "add") {
          adds.push(changedLine);
          index += 1;
          continue;
        }
        break;
      }

      const length = Math.max(deletes.length, adds.length);
      for (let offset = 0; offset < length; offset += 1) {
        const deleted = deletes[offset];
        const added = adds[offset];
        rows.push({
          kind: "line",
          left: deleted
            ? {
                type: "delete",
                number: deleted.oldNumber,
                content: deleted.content,
              }
            : {
                type: "empty",
                number: null,
                content: "",
              },
          right: added
            ? {
                type: "add",
                number: added.newNumber,
                content: added.content,
              }
            : {
                type: "empty",
                number: null,
                content: "",
              },
        });
      }
    }
  }

  return rows;
}

export function diffContainsCommentLocation(files: DiffFile[], location: DiffCommentLocation) {
  const file = files.find((candidate) => candidate.filename === location.path);
  if (!file) {
    return false;
  }

  return file.hunks.some((hunk) =>
    hunk.lines.some((line) =>
      location.side === "LEFT"
        ? line.type === "delete" && line.oldNumber === location.line
        : line.type !== "meta" && line.newNumber === location.line,
    ),
  );
}

function parseDiffGitPaths(line: string) {
  const unquotedMatch = /^diff --git a\/(.+) b\/(.+)$/.exec(line);
  if (unquotedMatch) {
    return {
      oldPath: unquotedMatch[1],
      newPath: unquotedMatch[2],
    };
  }

  const tokens = parseDiffGitTokens(line.slice("diff --git ".length));
  if (tokens.length < 2) {
    return { oldPath: null, newPath: null };
  }

  return {
    oldPath: cleanDiffPath(tokens[0]),
    newPath: cleanDiffPath(tokens[1]),
  };
}

function cleanDiffPath(rawPath: string) {
  const path = unquoteDiffPath(rawPath.split("\t")[0].trim());
  if (path === "/dev/null") {
    return path;
  }

  return path.replace(/^[ab]\//, "");
}

function cleanRenamePath(rawPath: string) {
  return unquoteDiffPath(rawPath.split("\t")[0].trim());
}

function parseDiffGitTokens(value: string) {
  const tokens: string[] = [];
  let token = "";
  let quoted = false;
  let escaping = false;

  for (const char of value) {
    if (escaping) {
      token += `\\${char}`;
      escaping = false;
      continue;
    }
    if (quoted && char === "\\") {
      escaping = true;
      continue;
    }
    if (char === '"') {
      quoted = !quoted;
      token += char;
      continue;
    }
    if (!quoted && char === " ") {
      if (token) {
        tokens.push(token);
        token = "";
      }
      continue;
    }

    token += char;
  }

  if (token) {
    tokens.push(token);
  }

  return tokens;
}

function unquoteDiffPath(path: string) {
  if (!path.startsWith('"') || !path.endsWith('"')) {
    return path;
  }

  const decoder = new TextDecoder();
  const output: string[] = [];
  let bytes: number[] = [];
  const input = path.slice(1, -1);

  function flushBytes() {
    if (!bytes.length) {
      return;
    }

    output.push(decoder.decode(new Uint8Array(bytes)));
    bytes = [];
  }

  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    if (char !== "\\") {
      flushBytes();
      output.push(char);
      continue;
    }

    const next = input[index + 1];
    if (!next) {
      flushBytes();
      output.push("\\");
      continue;
    }

    if (/[0-7]/.test(next)) {
      const match = /^[0-7]{1,3}/.exec(input.slice(index + 1));
      if (match) {
        bytes.push(Number.parseInt(match[0], 8));
        index += match[0].length;
        continue;
      }
    }

    flushBytes();
    if (next === "t") {
      output.push("\t");
    } else if (next === "n") {
      output.push("\n");
    } else if (next === "r") {
      output.push("\r");
    } else if (next === '"') {
      output.push('"');
    } else if (next === "\\") {
      output.push("\\");
    } else {
      output.push(next);
    }
    index += 1;
  }

  flushBytes();
  return output.join("");
}

function inferPreviousFilename(oldPath: string | null, newPath: string | null) {
  if (!oldPath || oldPath === "/dev/null" || !newPath || newPath === "/dev/null" || oldPath === newPath) {
    return null;
  }

  return oldPath;
}

function inferStatus(oldPath: string | null, newPath: string | null, previousFilename: string | null) {
  if (oldPath === "/dev/null") {
    return "added";
  }
  if (newPath === "/dev/null") {
    return "removed";
  }
  if (previousFilename) {
    return "renamed";
  }

  return "modified";
}
