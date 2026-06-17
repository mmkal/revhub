export type PullRequestRef = {
  owner: string;
  repo: string;
  pull: number;
  githubUrl: string;
  appPath: string;
};

export function parseGithubPullUrl(value: string): PullRequestRef {
  const trimmed = value.trim();
  const url = trimmed.startsWith("http://") || trimmed.startsWith("https://")
    ? new URL(trimmed)
    : new URL(`https://github.com/${trimmed.replace(/^\/+/, "")}`);

  if (url.hostname !== "github.com" && url.hostname !== "www.github.com") {
    throw new Error("Only github.com pull request URLs are supported.");
  }

  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length < 4 || parts[2] !== "pull") {
    throw new Error("Use a GitHub pull request URL like https://github.com/owner/repo/pull/123.");
  }

  const pull = Number(parts[3]);
  if (!Number.isInteger(pull) || pull < 1) {
    throw new Error("The pull request number must be a positive integer.");
  }

  const owner = parts[0];
  const repo = parts[1];
  return {
    owner,
    repo,
    pull,
    githubUrl: `https://github.com/${owner}/${repo}/pull/${pull}`,
    appPath: `/${owner}/${repo}/pull/${pull}`,
  };
}

export function parseAppPullPath(pathname: string): PullRequestRef | null {
  const parts = pathname.split("/").filter(Boolean);
  if (parts.length !== 4 || parts[2] !== "pull") {
    return null;
  }

  return parseGithubPullUrl(`https://github.com/${parts[0]}/${parts[1]}/pull/${parts[3]}`);
}
