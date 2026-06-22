import type { NextRequest } from 'next/server';

import { ApiError } from './errors';
import {
  parseUnifiedDiff,
  type DiffFile,
} from '../../../../src/shared/diff';
import {
  parseGithubPullUrl,
  type PullRequestRef,
} from '../../../../src/shared/github';
import {
  normalizeUser,
  type GitHubUser,
} from '../../../../src/shared/github-review-comments';

export type GitHubPull = {
  number: number;
  title: string;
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

export const githubScope =
  process.env.GITHUB_OAUTH_SCOPE || 'read:user public_repo';

export function isGitHubOAuthConfigured() {
  return Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET);
}

export function getAppBaseUrl(request: NextRequest) {
  const configuredBaseUrl = process.env.APP_BASE_URL || '';
  if (configuredBaseUrl && !isLocalBaseUrl(configuredBaseUrl)) {
    return configuredBaseUrl;
  }

  return request.nextUrl.origin;
}

export function pullRefFromSearchParams(searchParams: URLSearchParams): PullRequestRef {
  const url = searchParams.get('url');
  if (url) {
    return parseGithubPullUrl(url);
  }

  const owner = searchParams.get('owner');
  const repo = searchParams.get('repo');
  const pull = searchParams.get('pull');
  if (!owner || !repo || !pull) {
    throw new ApiError(400, 'Provide owner, repo, and pull.');
  }

  return parseGithubPullUrl(`https://github.com/${owner}/${repo}/pull/${pull}`);
}

export function pullApiPath(ref: PullRequestRef) {
  return `/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}/pulls/${ref.pull}`;
}

export async function loadGitHubUser(accessToken: string) {
  const githubUser = await githubJson<GitHubUser>('/user', {
    token: accessToken,
  });
  return normalizeUser(githubUser.data);
}

export async function exchangeOAuthCode({
  code,
  redirectUri,
}: {
  code: string;
  redirectUri: string;
}) {
  const response = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      client_id: process.env.GITHUB_CLIENT_ID || '',
      client_secret: process.env.GITHUB_CLIENT_SECRET || '',
      code,
      redirect_uri: redirectUri,
    }),
  });

  const payload = (await response.json()) as {
    access_token?: string;
    error_description?: string;
  };
  if (!response.ok || !payload.access_token) {
    throw new ApiError(
      502,
      payload.error_description || 'GitHub OAuth token exchange failed.'
    );
  }

  return payload.access_token;
}

export async function githubJson<T>(
  pathOrUrl: string,
  options: {
    method?: string;
    token?: string;
    body?: string;
  }
) {
  const url = pathOrUrl.startsWith('https://')
    ? pathOrUrl
    : `https://api.github.com${pathOrUrl}`;
  const response = await fetch(url, {
    method: options.method || 'GET',
    headers: {
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'revhub-cloudflare',
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.body,
  });

  const text = await response.text();
  const data = parseGithubResponseBody(text);
  if (!response.ok) {
    throw new ApiError(response.status, githubErrorMessage(data));
  }

  return { data: data as T, response };
}

export async function githubGraphql<T>(
  query: string,
  variables: Record<string, unknown>,
  token: string
) {
  const response = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'User-Agent': 'revhub-cloudflare',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ query, variables }),
  });

  const text = await response.text();
  const payload = parseGithubResponseBody(text);
  if (!response.ok) {
    throw new ApiError(response.status, githubErrorMessage(payload));
  }
  if (hasGraphqlErrors(payload)) {
    throw new ApiError(502, githubGraphqlErrorMessage(payload));
  }

  return {
    data: (payload as { data: T }).data,
    response,
  };
}

export async function githubPages<T>(
  pathOrUrl: string,
  token: string | undefined
) {
  const firstUrl = pathOrUrl.startsWith('https://')
    ? pathOrUrl
    : `https://api.github.com${pathOrUrl}${pathOrUrl.includes('?') ? '&' : '?'}per_page=100`;
  const results: T[] = [];
  let nextUrl: string | null = firstUrl;

  while (nextUrl) {
    const page = await githubJson<T[]>(nextUrl, { token });
    results.push(...page.data);
    nextUrl = parseNextLink(page.response.headers.get('link'));
  }

  return results;
}

export async function loadDiffFiles(
  ref: PullRequestRef,
  token: string | undefined
): Promise<DiffFile[]> {
  const diffText = await githubText(
    `https://github.com/${ref.owner}/${ref.repo}/pull/${ref.pull}.diff`,
    token
  );
  return parseUnifiedDiff(diffText);
}

async function githubText(url: string, token: string | undefined) {
  const response = await fetch(url, {
    headers: {
      Accept: 'text/plain',
      'User-Agent': 'revhub-cloudflare',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });

  const text = await response.text();
  if (!response.ok) {
    throw new ApiError(response.status, text || 'GitHub diff request failed.');
  }

  return text;
}

function parseGithubResponseBody(text: string) {
  if (!text) {
    return null;
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

function githubErrorMessage(data: unknown) {
  const message = baseMessage(data);
  const details = errorDetails(data);
  if (!details.length) {
    return message;
  }

  return `${message}: ${details.join('; ')}`;
}

function baseMessage(data: unknown) {
  if (typeof data === 'string' && data) {
    return data;
  }
  if (!data || typeof data !== 'object') {
    return 'GitHub API request failed.';
  }

  const message = (data as { message?: unknown }).message;
  return typeof message === 'string' && message
    ? message
    : 'GitHub API request failed.';
}

function errorDetails(data: unknown) {
  if (!data || typeof data !== 'object') {
    return [];
  }

  const errors = (data as { errors?: unknown }).errors;
  if (!Array.isArray(errors)) {
    return [];
  }

  return errors
    .map(errorDetail)
    .filter((detail): detail is string => Boolean(detail));
}

function errorDetail(error: unknown) {
  if (typeof error === 'string') {
    return error;
  }
  if (!error || typeof error !== 'object') {
    return '';
  }

  const item = error as {
    code?: unknown;
    field?: unknown;
    message?: unknown;
    resource?: unknown;
  };
  if (typeof item.message === 'string' && item.message) {
    return item.message;
  }

  const parts = [item.resource, item.field, item.code].filter(
    (part): part is string => typeof part === 'string' && Boolean(part)
  );
  return parts.join(' ');
}

function hasGraphqlErrors(data: unknown) {
  return (
    Boolean(data) &&
    typeof data === 'object' &&
    Array.isArray((data as { errors?: unknown }).errors)
  );
}

function githubGraphqlErrorMessage(data: unknown) {
  if (!data || typeof data !== 'object') {
    return 'GitHub GraphQL request failed.';
  }

  const errors = (data as { errors?: unknown }).errors;
  if (!Array.isArray(errors)) {
    return 'GitHub GraphQL request failed.';
  }

  const messages = errors
    .map((error) => {
      if (error && typeof error === 'object') {
        const message = (error as { message?: unknown }).message;
        return typeof message === 'string' ? message : '';
      }
      return '';
    })
    .filter((message) => Boolean(message));

  return messages.length > 0
    ? messages.join('; ')
    : 'GitHub GraphQL request failed.';
}

function parseNextLink(linkHeader: string | null) {
  if (!linkHeader) {
    return null;
  }

  for (const part of linkHeader.split(',')) {
    const [rawUrl, rawRel] = part.trim().split(';');
    if (rawRel && rawRel.includes('rel="next"')) {
      return rawUrl.trim().replace(/^</, '').replace(/>$/, '');
    }
  }

  return null;
}

function isLocalBaseUrl(value: string) {
  try {
    const url = new URL(value);
    return (
      url.hostname === '127.0.0.1' ||
      url.hostname === 'localhost' ||
      url.hostname === '0.0.0.0'
    );
  } catch {
    return true;
  }
}
