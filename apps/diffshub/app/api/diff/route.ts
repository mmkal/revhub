import { type NextRequest } from 'next/server';

import { readGitHubSession } from '@/lib/server/session';

const CACHE_CONTROL = 'no-store';
const EMPTY_PATCH_MESSAGE = 'GitHub returned an empty diff.';
const GITHUB_HOST = 'github.com';
const GITHUB_API_HOST = 'api.github.com';
const GITHUB_API_DIFF_ACCEPT = 'application/vnd.github.diff';
// github.com's `.diff` URLs ignore auth, so private repositories 404 there
// even for a signed-in user. The REST API serves the same diff for pulls,
// compares and commits when asked with the diff media type, but refuses
// large ones (300+ files), so it is only a fallback.
const GITHUB_API_DIFF_PATH_PATTERN =
  /^\/([^/]+)\/([^/]+)\/(pull|compare|commit)\/(.+)$/;
const GITHUB_RAW_DIFF_HOST = 'patch-diff.githubusercontent.com';
const NON_DIFF_RESPONSE_MESSAGE = 'GitHub did not return a diff for this URL.';
const NON_WHITESPACE_PATTERN = /\S/;
const RAW_GITHUB_DIFF_PATH_PATTERN =
  /^\/raw\/[^/]+\/[^/]+\/pull\/[^/]+\.(?:diff|patch)$/;
const GITHUB_PULL_TAB_PATH_PATTERN =
  /^\/([^/]+)\/([^/]+)\/pull\/(\d+)\/(?:changes|files)$/;

const CACHED_BLOBS = new Map<string, string>([
  [
    '/iterate/iterate/pull/1542',
    'https://github.com/iterate/iterate/pull/1542.diff',
  ],
  [
    '/iterate/captun/pull/12',
    'https://github.com/iterate/captun/pull/12.diff',
  ],
  [
    '/iterate/sqlfu/pull/139',
    'https://github.com/iterate/sqlfu/pull/139.diff',
  ],
  [
    '/pierrecomputer/pierre/commit/0800fb',
    'https://diffshub.pierrecdn.com/patches/0800fb.diff',
  ],
  [
    '/torvalds/linux/compare/v6.0...v7.0',
    'https://diffshub.pierrecdn.com/patches/v6.0-v7.0.diff',
  ],
]);

const HIDDEN_PATCH_DOMAIN_RULES = [
  { domainRoot: 'tangled.org', defaultExtension: '.patch' },
] as const;

interface ResolvedPatchRequest {
  patchURL: string;
  // The REST API URL serving the same diff, tried with the signed-in user's
  // token when the anonymous github.com fetch 404s (private repository).
  apiPatchURL?: string;
  sourceURL?: string;
}

interface PatchFetchCandidate {
  url: string;
  headers: Record<string, string>;
}

// Validates the accepted path or URL, normalizes it to a raw diff URL, and
// returns a streaming proxy response so the client can render files as they
// arrive instead of waiting for the full patch text.
export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const path = searchParams.get('path');
  const domain = searchParams.get('domain');
  const url = searchParams.get('url');

  if (path == null && url == null) {
    return createTextResponse('Path or URL parameter is required', {
      status: 400,
    });
  }

  try {
    // The client normally sends only the GitHub-relative path, but GitHub also
    // exposes raw PR diffs through patch-diff.githubusercontent.com. Tangled
    // paths use an explicit domain query parameter and are normalized to their
    // patch endpoint.
    const patchRequest = resolvePatchRequest(path, domain, url);
    if (patchRequest == null) {
      return createTextResponse('Invalid GitHub patch URL format', {
        status: 400,
      });
    }

    const candidates: PatchFetchCandidate[] = [
      {
        url: patchRequest.patchURL,
        headers: { 'User-Agent': 'pierre-diffshub' },
      },
    ];
    if (patchRequest.apiPatchURL != null) {
      const session = await readGitHubSession(request);
      if (session != null) {
        candidates.push({
          url: patchRequest.apiPatchURL,
          headers: {
            'User-Agent': 'pierre-diffshub',
            Accept: GITHUB_API_DIFF_ACCEPT,
            Authorization: `Bearer ${session.accessToken}`,
          },
        });
      }
    }

    return await createPatchStreamResponse(candidates, request.signal, {
      sourceURL: patchRequest.sourceURL ?? patchRequest.patchURL,
    });
  } catch (error) {
    return createTextResponse(
      error instanceof Error ? error.message : 'Unknown error',
      { status: 500 }
    );
  }
}

// Resolves the accepted URL shapes to the exact upstream URL to fetch. Most
// callers send a GitHub-relative path, but this also permits GitHub's raw PR
// diff host and Tangled patch URLs without becoming a general URL fetcher.
function resolvePatchRequest(
  path: string | null,
  domain: string | null,
  url: string | null
): ResolvedPatchRequest | undefined {
  if (url != null) {
    return resolvePatchURLInput(url);
  }

  if (path == null) {
    return undefined;
  }

  if (domain != null) {
    const patchURL = resolveDomainPatchURL(domain, path);
    return patchURL == null ? undefined : { patchURL };
  }

  return resolvePatchURLInput(path);
}

function resolvePatchURLInput(input: string): ResolvedPatchRequest | undefined {
  if (input.startsWith('/')) {
    return resolveGitHubPatchRequest(input);
  }

  let parsedURL: URL;
  try {
    parsedURL = new URL(input);
  } catch {
    return undefined;
  }

  if (!isAllowedHTTPSURL(parsedURL)) {
    return undefined;
  }

  if (parsedURL.hostname === GITHUB_HOST) {
    return resolveGitHubPatchRequest(parsedURL.pathname);
  }

  if (
    parsedURL.hostname === GITHUB_RAW_DIFF_HOST &&
    RAW_GITHUB_DIFF_PATH_PATTERN.test(parsedURL.pathname)
  ) {
    return { patchURL: parsedURL.href };
  }

  const domainPatchURL = resolveDomainPatchURL(
    parsedURL.hostname,
    parsedURL.pathname
  );
  return domainPatchURL == null ? undefined : { patchURL: domainPatchURL };
}

function resolveGitHubPatchRequest(
  path: string
): ResolvedPatchRequest | undefined {
  const patchURL = resolveGitHubPath(path);
  if (patchURL == null) {
    return undefined;
  }
  return { patchURL, apiPatchURL: resolveGitHubApiPatchURL(path) };
}

// Maps /owner/repo/{pull,compare,commit}/… to the REST endpoint that serves
// the same diff under the diff media type.
function resolveGitHubApiPatchURL(path: string): string | undefined {
  const match = GITHUB_API_DIFF_PATH_PATTERN.exec(
    removeDiffExtension(normalizeGitHubPath(path))
  );
  if (match == null) {
    return undefined;
  }
  const [, owner, repo, kind, rest] = match;
  const segment =
    kind === 'pull' ? 'pulls' : kind === 'commit' ? 'commits' : 'compare';
  return `https://${GITHUB_API_HOST}/repos/${owner}/${repo}/${segment}/${rest}`;
}

function resolveDomainPatchURL(
  domain: string,
  path: string
): string | undefined {
  const domainRule = getHiddenPatchDomainRule(domain);
  if (domainRule == null) {
    return undefined;
  }

  const pathWithLeadingSlash = path.startsWith('/') ? path : `/${path}`;
  const url = new URL(`https://${domainRule.hostname}`);
  const normalizedPath = pathWithLeadingSlash.replace(/\/+$/, '');
  url.pathname = normalizedPath === '' ? '/' : normalizedPath;
  if (!url.pathname.endsWith(domainRule.defaultExtension)) {
    url.pathname += domainRule.defaultExtension;
  }

  return url.href;
}

function getHiddenPatchDomainRule(
  domain: string
): { defaultExtension: string; hostname: string } | undefined {
  let hostname: string;
  try {
    hostname = new URL(`https://${domain}`).hostname;
  } catch {
    return undefined;
  }

  for (const domainRule of HIDDEN_PATCH_DOMAIN_RULES) {
    if (
      hostname === domainRule.domainRoot ||
      hostname.endsWith(`.${domainRule.domainRoot}`)
    ) {
      return { defaultExtension: domainRule.defaultExtension, hostname };
    }
  }

  return undefined;
}

function resolveGitHubPath(path: string): string | undefined {
  if (path === '/') {
    return undefined;
  }

  let patchPath = normalizeGitHubPath(path);
  if (patchPath === '') {
    return undefined;
  }

  const blobPatchURL = CACHED_BLOBS.get(removeDiffExtension(patchPath));
  if (blobPatchURL != null) {
    return blobPatchURL;
  }

  if (!patchPath.endsWith('.patch') && !patchPath.endsWith('.diff')) {
    patchPath += '.diff';
  }

  return `https://${GITHUB_HOST}${patchPath}`;
}

function removeDiffExtension(path: string): string {
  if (path.endsWith('.patch')) {
    return path.slice(0, -'.patch'.length);
  }

  if (path.endsWith('.diff')) {
    return path.slice(0, -'.diff'.length);
  }

  return path;
}

function normalizeGitHubPath(path: string): string {
  const trimmedPath = path.replace(/\/+$/, '');
  const pullTabMatch = GITHUB_PULL_TAB_PATH_PATTERN.exec(trimmedPath);
  if (pullTabMatch == null) {
    return trimmedPath;
  }

  return `/${pullTabMatch[1]}/${pullTabMatch[2]}/pull/${pullTabMatch[3]}`;
}

function isAllowedHTTPSURL(url: URL): boolean {
  return (
    url.protocol === 'https:' &&
    url.port === '' &&
    url.username === '' &&
    url.password === ''
  );
}

interface TextResponseOptions {
  status?: number;
  sourceURL?: string;
}

// Serves local patch fixtures through the same response path as GitHub data,
// while rejecting empty files so the viewer does not enter a silent no-op
// state.
function createPatchTextResponse(
  patchText: string,
  options: Omit<TextResponseOptions, 'status'>
): Response {
  if (!NON_WHITESPACE_PATTERN.test(patchText)) {
    return createTextResponse(EMPTY_PATCH_MESSAGE, { status: 422 });
  }

  return createTextResponse(patchText, options);
}

// Validates the upstream response before opening the client-facing stream so
// GitHub HTML pages and redirects become small text errors instead of Next.js
// error documents.
async function createPatchStreamResponse(
  candidates: PatchFetchCandidate[],
  requestSignal: AbortSignal,
  options: Omit<TextResponseOptions, 'status'>
): Promise<Response> {
  const upstreamController = new AbortController();
  const abortUpstream = () => upstreamController.abort();
  requestSignal.addEventListener('abort', abortUpstream, { once: true });

  // Candidates are tried in order; a 404 moves on to the next (the API
  // fallback for a private repository), any other outcome is final.
  let response: Response | undefined;
  for (const [index, candidate] of candidates.entries()) {
    try {
      response = await fetch(candidate.url, {
        cache: 'no-store',
        headers: candidate.headers,
        signal: upstreamController.signal,
      });
    } catch {
      requestSignal.removeEventListener('abort', abortUpstream);
      return createTextResponse('Failed to fetch patch.', { status: 502 });
    }
    if (response.status !== 404 || index === candidates.length - 1) {
      break;
    }
  }
  if (response == null) {
    requestSignal.removeEventListener('abort', abortUpstream);
    return createTextResponse('Failed to fetch patch.', { status: 502 });
  }

  if (!response.ok) {
    const status = response.status >= 400 ? response.status : 502;
    requestSignal.removeEventListener('abort', abortUpstream);
    const detail = await describeUpstreamError(response);
    return createTextResponse(
      `Failed to fetch patch: ${response.status} ${response.statusText}${detail}`,
      { status }
    );
  }

  const contentType = response.headers.get('Content-Type');
  if (
    contentType == null ||
    !(
      contentType.startsWith('text/plain') ||
      contentType.startsWith(GITHUB_API_DIFF_ACCEPT)
    )
  ) {
    requestSignal.removeEventListener('abort', abortUpstream);
    return createTextResponse(NON_DIFF_RESPONSE_MESSAGE, { status: 415 });
  }

  if (response.headers.get('Content-Length') === '0') {
    requestSignal.removeEventListener('abort', abortUpstream);
    return createTextResponse(EMPTY_PATCH_MESSAGE, { status: 422 });
  }

  const responseBody = response.body;
  if (responseBody == null) {
    try {
      const patchText = await response.text();
      return createPatchTextResponse(patchText, options);
    } finally {
      requestSignal.removeEventListener('abort', abortUpstream);
    }
  }

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      void pumpPatchBody(responseBody, controller).finally(() => {
        requestSignal.removeEventListener('abort', abortUpstream);
      });
    },
    cancel() {
      abortUpstream();
      requestSignal.removeEventListener('abort', abortUpstream);
    },
  });

  return createTextResponse(stream, options);
}

// The REST API explains refusals ("the diff exceeded the maximum number of
// files (300)") in a JSON body; surface that instead of a bare status.
async function describeUpstreamError(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as { message?: unknown };
    return typeof data.message === 'string' ? ` — ${data.message}` : '';
  } catch {
    return '';
  }
}

// Forwards each validated upstream diff chunk into the client stream.
async function pumpPatchBody(
  body: ReadableStream<Uint8Array>,
  controller: ReadableStreamDefaultController<Uint8Array>
): Promise<void> {
  try {
    const reader = body.getReader();
    let sawContent = false;
    try {
      for (;;) {
        const result = await reader.read();
        if (result.done) {
          break;
        }

        if (result.value.byteLength > 0) {
          sawContent = true;
          controller.enqueue(result.value);
        }
      }
    } finally {
      reader.releaseLock();
    }

    if (!sawContent) {
      throw new Error(EMPTY_PATCH_MESSAGE);
    }

    controller.close();
  } catch (error) {
    controller.error(error);
  }
}

// Centralizes text response headers for both stream and error bodies. Diff
// responses are intentionally not cached in the browser because cached 100MB+
// responses can replay poorly and delay the first useful diff bytes.
function createTextResponse(
  body: string | ReadableStream<Uint8Array>,
  { status = 200, sourceURL }: TextResponseOptions = {}
): Response {
  const headers = new Headers({
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': CACHE_CONTROL,
  });
  if (sourceURL != null) {
    headers.set('X-Patch-Source', sourceURL);
  }
  return new Response(body, {
    status,
    headers,
  });
}
