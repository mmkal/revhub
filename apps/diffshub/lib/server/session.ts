import type { NextRequest, NextResponse } from 'next/server';

import { ApiError } from './errors';
import type { SessionUser } from '../../../../src/shared/github-review-comments';

export type GitHubSession = {
  accessToken: string;
  user: SessionUser;
};

export type GitHubOAuthState = {
  state: string;
  returnTo: string;
};

const SESSION_COOKIE = 'revhub.sid';
const OAUTH_COOKIE = 'revhub.oauth';
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;
const OAUTH_MAX_AGE_SECONDS = 60 * 10;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export async function readGitHubSession(
  request: NextRequest
): Promise<GitHubSession | null> {
  const sealed = request.cookies.get(SESSION_COOKIE)?.value;
  const payload = await unsealCookie<GitHubSession>(sealed);
  return isGitHubSession(payload) ? payload : null;
}

export async function setGitHubSession({
  request,
  response,
  session,
}: {
  request: NextRequest;
  response: NextResponse;
  session: GitHubSession;
}) {
  response.cookies.set(SESSION_COOKIE, await sealCookie(session), {
    httpOnly: true,
    maxAge: SESSION_MAX_AGE_SECONDS,
    path: '/',
    sameSite: 'lax',
    secure: isSecureRequest(request),
  });
}

export function clearGitHubSession(response: NextResponse) {
  response.cookies.set(SESSION_COOKIE, '', {
    httpOnly: true,
    maxAge: 0,
    path: '/',
    sameSite: 'lax',
  });
}

export async function readGitHubOAuthState(
  request: NextRequest
): Promise<GitHubOAuthState | null> {
  const sealed = request.cookies.get(OAUTH_COOKIE)?.value;
  const payload = await unsealCookie<GitHubOAuthState>(sealed);
  return isGitHubOAuthState(payload) ? payload : null;
}

export async function setGitHubOAuthState({
  request,
  response,
  oauth,
}: {
  request: NextRequest;
  response: NextResponse;
  oauth: GitHubOAuthState;
}) {
  response.cookies.set(OAUTH_COOKIE, await sealCookie(oauth), {
    httpOnly: true,
    maxAge: OAUTH_MAX_AGE_SECONDS,
    path: '/',
    sameSite: 'lax',
    secure: isSecureRequest(request),
  });
}

export function clearGitHubOAuthState(response: NextResponse) {
  response.cookies.set(OAUTH_COOKIE, '', {
    httpOnly: true,
    maxAge: 0,
    path: '/',
    sameSite: 'lax',
  });
}

export function normalizeReturnTo(value: string) {
  if (!value.startsWith('/') || value.startsWith('//')) {
    return '/';
  }

  return value;
}

export function randomState() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

async function sealCookie(payload: unknown) {
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      await cookieKey(),
      encoder.encode(JSON.stringify(payload))
    )
  );

  return `${bytesToBase64Url(iv)}.${bytesToBase64Url(ciphertext)}`;
}

async function unsealCookie<T>(sealed: string | undefined): Promise<T | null> {
  if (!sealed) {
    return null;
  }

  const [ivPart, ciphertextPart] = sealed.split('.');
  if (!ivPart || !ciphertextPart) {
    return null;
  }

  try {
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64UrlToBytes(ivPart) },
      await cookieKey(),
      base64UrlToBytes(ciphertextPart)
    );
    return JSON.parse(decoder.decode(plaintext)) as T;
  } catch {
    return null;
  }
}

async function cookieKey() {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    encoder.encode(sessionSecret())
  );
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, [
    'encrypt',
    'decrypt',
  ]);
}

function sessionSecret() {
  const secret = process.env.SESSION_SECRET;
  if (secret) {
    return secret;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new ApiError(500, 'SESSION_SECRET is not configured.');
  }

  return 'dev-only-change-me';
}

function isSecureRequest(request: NextRequest) {
  return (
    request.nextUrl.protocol === 'https:' ||
    request.headers.get('x-forwarded-proto') === 'https'
  );
}

function bytesToBase64Url(bytes: Uint8Array) {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function base64UrlToBytes(value: string) {
  const base64 = value
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(value.length / 4) * 4, '=');
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return bytes;
}

function isGitHubSession(value: unknown): value is GitHubSession {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const session = value as GitHubSession;
  return (
    typeof session.accessToken === 'string' &&
    Boolean(session.accessToken) &&
    isSessionUser(session.user)
  );
}

function isGitHubOAuthState(value: unknown): value is GitHubOAuthState {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const oauth = value as GitHubOAuthState;
  return (
    typeof oauth.state === 'string' &&
    Boolean(oauth.state) &&
    typeof oauth.returnTo === 'string' &&
    Boolean(oauth.returnTo)
  );
}

function isSessionUser(value: unknown): value is SessionUser {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const user = value as SessionUser;
  return (
    typeof user.login === 'string' &&
    typeof user.avatarUrl === 'string' &&
    typeof user.htmlUrl === 'string' &&
    (typeof user.name === 'string' || user.name === null)
  );
}
