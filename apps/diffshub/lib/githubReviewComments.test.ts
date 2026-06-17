import { expect, test } from 'vitest';

import {
  annotationSideToGitHubSide,
  apiErrorMessage,
  GitHubApiError,
  githubOAuthSignInPath,
  githubSideToAnnotationSide,
  isAuthRequiredError,
  parseGitHubPullRef,
  parseReviewCommentKey,
  reviewCommentKey,
} from './githubReviewComments';

test('parses DiffsHub pull request routes into GitHub comment references', () => {
  expect(parseGitHubPullRef('/mmkal/hodor/pull/24')).toMatchObject({
    owner: 'mmkal',
    repo: 'hodor',
    pull: 24,
  });
  expect(parseGitHubPullRef('mmkal/hodor/pull/24/changes')).toMatchObject({
    owner: 'mmkal',
    repo: 'hodor',
    pull: 24,
  });
  expect(parseGitHubPullRef('/mmkal/hodor/commit/24')).toBeNull();
  expect(parseGitHubPullRef('/mmkal/hodor/pull/0')).toBeNull();
});

test('maps GitHub review comment sides to Pierre annotation sides', () => {
  expect(githubSideToAnnotationSide('LEFT')).toBe('deletions');
  expect(githubSideToAnnotationSide('RIGHT')).toBe('additions');
  expect(annotationSideToGitHubSide('deletions', 'deletion')).toBe('LEFT');
  expect(annotationSideToGitHubSide('additions', 'addition')).toBe('RIGHT');
  expect(annotationSideToGitHubSide('deletions', 'context')).toBe('RIGHT');
});

test('uses stable annotation keys for GitHub comments', () => {
  expect(reviewCommentKey(3427942471)).toBe('github-3427942471');
  expect(parseReviewCommentKey('github-3427942471')).toBe(3427942471);
  expect(parseReviewCommentKey('draft-0')).toBeNull();
  expect(parseReviewCommentKey('github-0')).toBeNull();
});

test('builds GitHub OAuth sign-in paths with the current return target', () => {
  expect(
    githubOAuthSignInPath('/mmkal/hodor/pull/24#target=readme.md&start=A70')
  ).toBe(
    '/api/auth/github?returnTo=%2Fmmkal%2Fhodor%2Fpull%2F24%23target%3Dreadme.md%26start%3DA70'
  );
});

test('classifies 401 API responses as sign-in required', () => {
  expect(isAuthRequiredError(new GitHubApiError('Sign in first', 401))).toBe(
    true
  );
  expect(isAuthRequiredError(new GitHubApiError('Forbidden', 403))).toBe(
    false
  );
  expect(isAuthRequiredError(new Error('Sign in first'))).toBe(false);
});

test('surfaces API error payloads before HTTP status text', () => {
  expect(apiErrorMessage({ error: 'Sign in first' }, 'Unauthorized')).toBe(
    'Sign in first'
  );
  expect(apiErrorMessage({ message: 'Device code expired' }, 'Gone')).toBe(
    'Device code expired'
  );
  expect(apiErrorMessage('proxy unavailable', 'Bad Gateway')).toBe(
    'proxy unavailable'
  );
  expect(apiErrorMessage(null, 'Internal Server Error')).toBe(
    'Internal Server Error'
  );
});
