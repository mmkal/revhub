import "dotenv/config";
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import express, { type NextFunction, type Request, type Response } from "express";
import session from "express-session";
import { promisify } from "node:util";
import { githubErrorMessage, parseGithubResponseBody } from "./github-api-error";
import { createCommentsRouter } from "./comments-router";
import {
  normalizePullRequestInfo,
  normalizePullTimeline,
  normalizeUser,
  type GitHubPullCommit,
  type GitHubPullReview,
  type GitHubUser,
} from "./github-review-comments";
import { errorStatus, HttpError } from "./http-error";
import "./session-types";
import { parseUnifiedDiff, type DiffFile } from "../src/shared/diff";
import { parseGithubPullUrl, type PullRequestRef } from "../src/shared/github";

type GitHubPull = {
  number: number;
  title: string;
  body: string | null;
  state: string;
  html_url: string;
  user: GitHubUser;
  head: {
    sha: string;
    ref: string;
    repo: {
      full_name: string;
    } | null;
  };
  base: {
    sha: string;
    ref: string;
    repo: {
      full_name: string;
    };
  };
};

type GitHubDeviceCode = {
  device_code: string;
  user_code: string;
  verification_uri: string;
  verification_uri_complete?: string;
  expires_in: number;
  interval?: number;
};

type GitHubAccessToken = {
  access_token?: string;
  error?: string;
  error_description?: string;
  interval?: number;
};

const execFileAsync = promisify(execFile);
const app = express();
const apiPort = Number(process.env.API_PORT || process.env.PORT || 8787);
const appBaseUrl = process.env.APP_BASE_URL || "http://127.0.0.1:5173";
const githubScope = process.env.GITHUB_OAUTH_SCOPE || "read:user public_repo";

app.set("trust proxy", 1);
app.use(express.json({ limit: "1mb" }));
app.use(
  session({
    name: "revhub.sid",
    secret: process.env.SESSION_SECRET || "dev-only-change-me",
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: false,
      maxAge: 1000 * 60 * 60 * 24 * 30,
    },
  }),
);

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

app.get("/api/config", (_req, res) => {
  const githubOAuthConfigured = isGitHubOAuthConfigured();
  const githubCliAuthConfigured = isGitHubCliAuthConfigured();
  res.json({
    githubOAuthConfigured,
    githubCliAuthConfigured,
    githubSignInConfigured: githubOAuthConfigured || githubCliAuthConfigured,
    githubDeviceFlowConfigured: Boolean(process.env.GITHUB_CLIENT_ID),
    appBaseUrl,
    requiredCallbackUrl: `${appBaseUrl}/api/auth/github/callback`,
    scope: githubScope,
  });
});

app.get("/api/me", (req, res) => {
  res.json({ user: req.session.user || null });
});

app.post("/api/logout", (req, res, next) => {
  req.session.destroy((error) => {
    if (error) {
      next(error);
      return;
    }
    res.clearCookie("revhub.sid");
    res.json({ ok: true });
  });
});

app.get(
  "/api/auth/github",
  asyncHandler(async (req, res) => {
    if (!isGitHubOAuthConfigured()) {
      if (isGitHubCliAuthConfigured()) {
        const returnTo = normalizeReturnTo(String(req.query.returnTo || "/"));
        const accessToken = await loadGitHubCliAccessToken();
        await establishGitHubSession(req, accessToken);
        res.redirect(returnTo);
        return;
      }

      throw new HttpError(
        501,
        "GitHub sign-in is not configured. Fill GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET, or set ALLOW_GH_CLI_AUTH=true for local development.",
      );
    }

    const clientId = process.env.GITHUB_CLIENT_ID || "";
    const state = crypto.randomBytes(24).toString("hex");
    const returnTo = normalizeReturnTo(String(req.query.returnTo || "/"));
    req.session.oauth = { state, returnTo };

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: `${appBaseUrl}/api/auth/github/callback`,
      scope: githubScope,
      state,
    });

    res.redirect(`https://github.com/login/oauth/authorize?${params.toString()}`);
  }),
);

app.get(
  "/api/auth/github/callback",
  asyncHandler(async (req, res) => {
    const code = String(req.query.code || "");
    const state = String(req.query.state || "");
    if (!code || !state || !req.session.oauth || req.session.oauth.state !== state) {
      throw new HttpError(400, "GitHub OAuth state did not match.");
    }

    const accessToken = await exchangeOAuthCode(code);
    await establishGitHubSession(req, accessToken);

    const returnTo = req.session.oauth.returnTo;
    delete req.session.oauth;

    res.redirect(returnTo);
  }),
);

app.post(
  "/api/auth/device/start",
  asyncHandler(async (req, res) => {
    const clientId = process.env.GITHUB_CLIENT_ID;
    if (!clientId) {
      throw new HttpError(501, "GitHub OAuth is not configured. Fill GITHUB_CLIENT_ID.");
    }

    const response = await fetch("https://github.com/login/device/code", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        client_id: clientId,
        scope: githubScope,
      }),
    });
    const payload = (await response.json()) as GitHubDeviceCode & { error?: string; error_description?: string };
    if (!response.ok || !payload.device_code) {
      throw new HttpError(502, payload.error_description || payload.error || "GitHub device login failed to start.");
    }

    const returnTo = normalizeReturnTo(String(req.body?.returnTo || "/"));
    const interval = payload.interval || 5;
    req.session.deviceAuth = {
      deviceCode: payload.device_code,
      interval,
      expiresAt: Date.now() + payload.expires_in * 1000,
      returnTo,
    };

    res.json({
      userCode: payload.user_code,
      verificationUri: payload.verification_uri,
      verificationUriComplete: payload.verification_uri_complete || null,
      expiresIn: payload.expires_in,
      interval,
    });
  }),
);

app.post(
  "/api/auth/device/poll",
  asyncHandler(async (req, res) => {
    if (!req.session.deviceAuth) {
      throw new HttpError(400, "Start device sign-in before polling.");
    }
    if (Date.now() > req.session.deviceAuth.expiresAt) {
      delete req.session.deviceAuth;
      res.status(410).json({ status: "expired", message: "The GitHub device code expired." });
      return;
    }

    const token = await exchangeDeviceCode(req.session.deviceAuth.deviceCode);
    if (token.error === "authorization_pending") {
      res.json({ status: "pending", interval: req.session.deviceAuth.interval });
      return;
    }
    if (token.error === "slow_down") {
      req.session.deviceAuth.interval += 5;
      res.json({ status: "pending", interval: req.session.deviceAuth.interval });
      return;
    }
    if (token.error === "expired_token") {
      delete req.session.deviceAuth;
      res.status(410).json({ status: "expired", message: "The GitHub device code expired." });
      return;
    }
    if (token.error === "access_denied") {
      delete req.session.deviceAuth;
      res.status(403).json({ status: "denied", message: "GitHub device sign-in was denied." });
      return;
    }
    if (token.error || !token.access_token) {
      throw new HttpError(502, token.error_description || token.error || "GitHub device sign-in failed.");
    }

    const githubUser = await githubJson<GitHubUser>("/user", { token: token.access_token });
    const returnTo = req.session.deviceAuth.returnTo;
    req.session.accessToken = token.access_token;
    req.session.user = normalizeUser(githubUser.data);
    delete req.session.deviceAuth;

    res.json({ status: "complete", user: req.session.user, returnTo });
  }),
);

app.get(
  "/api/pull",
  asyncHandler(async (req, res) => {
    const ref = pullRefFromQuery(req);
    const token = req.session.accessToken;
    const pull = await githubJson<GitHubPull>(pullApiPath(ref), { token }).catch((error) => {
      if (error instanceof HttpError && error.status === 403 && !token) {
        return null;
      }
      throw error;
    });

    if (!pull) {
      res.json({
        pull: null,
        warning: "GitHub API request failed. Sign in with GitHub to load the pull request description.",
      });
      return;
    }

    res.json({ pull: normalizePullRequestInfo(pull.data) });
  }),
);

app.get(
  "/api/pull/timeline",
  asyncHandler(async (req, res) => {
    const ref = pullRefFromQuery(req);
    const token = req.session.accessToken;
    try {
      const [commits, reviews] = await Promise.all([
        githubPages<GitHubPullCommit>(`${pullApiPath(ref)}/commits`, token),
        githubPages<GitHubPullReview>(`${pullApiPath(ref)}/reviews`, token),
      ]);
      res.json({ entries: normalizePullTimeline(commits, reviews) });
    } catch (error) {
      if (error instanceof HttpError && error.status === 403 && !token) {
        res.json({
          entries: [],
          warning: "GitHub API request failed. Sign in with GitHub to load the pull request commits and reviews.",
        });
        return;
      }
      throw error;
    }
  }),
);

app.get(
  "/api/diff",
  asyncHandler(async (req, res) => {
    const ref = pullRefFromQuery(req);
    const token = req.session.accessToken;
    const pull = await githubJson<GitHubPull>(pullApiPath(ref), { token }).catch((error) => {
      if (error instanceof HttpError && error.status === 403 && !token) {
        return null;
      }
      throw error;
    });
    const files: DiffFile[] = await loadDiffFiles(ref, token);

    res.json({
      pull: {
        owner: ref.owner,
        repo: ref.repo,
        number: ref.pull,
        title: pull ? pull.data.title : `${ref.owner}/${ref.repo}#${ref.pull}`,
        state: pull ? pull.data.state : "unknown",
        htmlUrl: pull ? pull.data.html_url : ref.githubUrl,
        author: pull
          ? normalizeUser(pull.data.user)
          : {
              login: ref.owner,
              avatarUrl: `https://github.com/${ref.owner}.png`,
              htmlUrl: `https://github.com/${ref.owner}`,
              name: null,
            },
        headSha: pull ? pull.data.head.sha : "",
        headRef: pull ? pull.data.head.ref : "head",
        headRepo: pull && pull.data.head.repo ? pull.data.head.repo.full_name : null,
        baseSha: pull ? pull.data.base.sha : "",
        baseRef: pull ? pull.data.base.ref : "base",
        baseRepo: pull ? pull.data.base.repo.full_name : `${ref.owner}/${ref.repo}`,
      },
      stats: {
        files: files.length,
        additions: files.reduce((total, file) => total + file.additions, 0),
        deletions: files.reduce((total, file) => total + file.deletions, 0),
        lines: files.reduce((total, file) => total + file.changes, 0),
      },
      files,
    });
  }),
);

app.use(createCommentsRouter({ githubJson, githubGraphql, githubPages, loadDiffFiles }));

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const status = error instanceof HttpError ? error.status : errorStatus(error);
  const message = error instanceof Error ? error.message : "Unexpected server error.";
  res.status(status).json({ error: message });
});

app.listen(apiPort, () => {
  console.log(`RevHub API listening on http://localhost:${apiPort}`);
});

function asyncHandler(handler: (req: Request, res: Response, next: NextFunction) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) => {
    handler(req, res, next).catch(next);
  };
}

function normalizeReturnTo(value: string) {
  if (!value.startsWith("/") || value.startsWith("//")) {
    return "/";
  }

  return value;
}

function isGitHubOAuthConfigured() {
  return Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET);
}

function isGitHubCliAuthConfigured() {
  return process.env.NODE_ENV !== "production" && process.env.ALLOW_GH_CLI_AUTH === "true";
}

async function loadGitHubCliAccessToken() {
  try {
    const result = await execFileAsync("gh", ["auth", "token"], {
      encoding: "utf8",
      timeout: 5000,
    });
    const token = result.stdout.trim();
    if (!token) {
      throw new Error("GitHub CLI returned an empty token.");
    }

    return token;
  } catch {
    throw new HttpError(
      501,
      "GitHub CLI auth is enabled, but `gh auth token` failed. Run `gh auth login`, or set GITHUB_CLIENT_SECRET for normal OAuth.",
    );
  }
}

async function establishGitHubSession(req: Request, accessToken: string) {
  const githubUser = await githubJson<GitHubUser>("/user", { token: accessToken });
  req.session.accessToken = accessToken;
  req.session.user = normalizeUser(githubUser.data);
}

async function exchangeOAuthCode(code: string) {
  const response = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      client_id: process.env.GITHUB_CLIENT_ID || "",
      client_secret: process.env.GITHUB_CLIENT_SECRET || "",
      code,
      redirect_uri: `${appBaseUrl}/api/auth/github/callback`,
    }),
  });

  const payload = (await response.json()) as { access_token?: string; error_description?: string };
  if (!response.ok || !payload.access_token) {
    throw new HttpError(502, payload.error_description || "GitHub OAuth token exchange failed.");
  }

  return payload.access_token;
}

async function exchangeDeviceCode(deviceCode: string): Promise<GitHubAccessToken> {
  const response = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      client_id: process.env.GITHUB_CLIENT_ID || "",
      device_code: deviceCode,
      grant_type: "urn:ietf:params:oauth:grant-type:device_code",
    }),
  });

  const payload = (await response.json()) as GitHubAccessToken;
  if (!response.ok) {
    return {
      error: payload.error || "device_token_error",
      error_description: payload.error_description || "GitHub device token exchange failed.",
    };
  }

  return payload;
}

async function githubJson<T>(
  pathOrUrl: string,
  options: {
    method?: string;
    token?: string;
    body?: string;
  },
) {
  const url = pathOrUrl.startsWith("https://") ? pathOrUrl : `https://api.github.com${pathOrUrl}`;
  const response = await fetch(url, {
    method: options.method || "GET",
    headers: {
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "revhub-local",
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.body,
  });

  const text = await response.text();
  const data = parseGithubResponseBody(text);
  if (!response.ok) {
    throw new HttpError(response.status, githubErrorMessage(data));
  }

  return { data: data as T, response };
}

async function githubGraphql<T>(
  query: string,
  variables: Record<string, unknown>,
  token: string,
) {
  const response = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "User-Agent": "revhub-local",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ query, variables }),
  });

  const text = await response.text();
  const payload = parseGithubResponseBody(text);
  if (!response.ok) {
    throw new HttpError(response.status, githubErrorMessage(payload));
  }
  if (hasGraphqlErrors(payload)) {
    throw new HttpError(502, githubGraphqlErrorMessage(payload));
  }

  return {
    data: (payload as { data: T }).data,
    response,
  };
}

async function githubText(url: string, token: string | undefined) {
  const response = await fetch(url, {
    headers: {
      Accept: "text/plain",
      "User-Agent": "revhub-local",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });

  const text = await response.text();
  if (!response.ok) {
    throw new HttpError(response.status, text || "GitHub diff request failed.");
  }

  return text;
}

async function loadDiffFiles(ref: PullRequestRef, token: string | undefined) {
  const diffText = await githubText(`https://github.com/${ref.owner}/${ref.repo}/pull/${ref.pull}.diff`, token);
  return parseUnifiedDiff(diffText);
}

async function githubPages<T>(pathOrUrl: string, token: string | undefined) {
  const firstUrl = pathOrUrl.startsWith("https://")
    ? pathOrUrl
    : `https://api.github.com${pathOrUrl}${pathOrUrl.includes("?") ? "&" : "?"}per_page=100`;
  const results: T[] = [];
  let nextUrl: string | null = firstUrl;

  while (nextUrl) {
    const page = await githubJson<T[]>(nextUrl, { token });
    results.push(...page.data);
    nextUrl = parseNextLink(page.response.headers.get("link"));
  }

  return results;
}

function hasGraphqlErrors(data: unknown) {
  return (
    Boolean(data) &&
    typeof data === "object" &&
    Array.isArray((data as { errors?: unknown }).errors)
  );
}

function githubGraphqlErrorMessage(data: unknown) {
  if (!data || typeof data !== "object") {
    return "GitHub GraphQL request failed.";
  }

  const errors = (data as { errors?: unknown }).errors;
  if (!Array.isArray(errors)) {
    return "GitHub GraphQL request failed.";
  }

  const messages = errors
    .map((error) => {
      if (error && typeof error === "object") {
        const message = (error as { message?: unknown }).message;
        return typeof message === "string" ? message : "";
      }
      return "";
    })
    .filter((message) => Boolean(message));

  return messages.length > 0 ? messages.join("; ") : "GitHub GraphQL request failed.";
}

function parseNextLink(linkHeader: string | null) {
  if (!linkHeader) {
    return null;
  }

  for (const part of linkHeader.split(",")) {
    const [rawUrl, rawRel] = part.trim().split(";");
    if (rawRel && rawRel.includes('rel="next"')) {
      return rawUrl.trim().replace(/^</, "").replace(/>$/, "");
    }
  }

  return null;
}

function pullRefFromQuery(req: express.Request): PullRequestRef {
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
