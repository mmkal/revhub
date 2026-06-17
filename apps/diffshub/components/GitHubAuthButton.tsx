'use client';

import { IconBrandGithub } from '@pierre/icons';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { CHROME_ICON_BUTTON_CLASS } from './chromeButtonStyles';
import { Button } from '@/components/Button';
import {
  getConfig,
  getMe,
  githubOAuthSignInPath,
  logout,
  type AppConfig,
  type SessionUser,
} from '@/lib/githubReviewComments';

interface GitHubAuthButtonProps {
  className?: string;
}

export function GitHubAuthButton({ className }: GitHubAuthButtonProps) {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let canceled = false;
    async function loadAuthState() {
      try {
        const [nextConfig, nextMe] = await Promise.all([getConfig(), getMe()]);
        if (canceled) {
          return;
        }
        setConfig(nextConfig);
        setUser(nextMe.user);
      } catch (caught) {
        if (!canceled) {
          setError(caught instanceof Error ? caught.message : 'GitHub auth failed.');
        }
      }
    }
    void loadAuthState();
    return () => {
      canceled = true;
    };
  }, []);

  const signInHref = useMemo(() => {
    const returnTo =
      typeof window === 'undefined'
        ? '/'
        : `${window.location.pathname}${window.location.search}${window.location.hash}`;
    return githubOAuthSignInPath(returnTo);
  }, []);

  const signOut = useCallback(async () => {
    setError(null);
    try {
      await logout();
      setUser(null);
      window.location.reload();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'GitHub sign-out failed.');
    }
  }, []);

  if (user != null) {
    return (
      <Button
        type="button"
        variant="ghost"
        size="icon-md"
        title={`Signed in as ${user.login}. Click to sign out.`}
        aria-label={`Signed in as ${user.login}. Click to sign out.`}
        className={className || CHROME_ICON_BUTTON_CLASS}
        onClick={signOut}
      >
        <img
          src={user.avatarUrl}
          alt=""
          className="size-4 rounded-full md:size-3"
        />
      </Button>
    );
  }

  if (config?.githubSignInConfigured) {
    return (
      <Button
        asChild
        variant="ghost"
        size="icon-md"
        title={error || 'Sign in with GitHub'}
        aria-label={error || 'Sign in with GitHub'}
        className={className || CHROME_ICON_BUTTON_CLASS}
      >
        <a href={signInHref}>
          <IconBrandGithub className="size-4 md:size-3" />
        </a>
      </Button>
    );
  }

  const disabledMessage =
    error ||
    (config == null
      ? 'Checking GitHub sign-in configuration.'
      : 'GitHub sign-in is not configured. Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET, or enable ALLOW_GH_CLI_AUTH for local development.');

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-md"
      title={disabledMessage}
      aria-label={disabledMessage}
      disabled
      className={className || CHROME_ICON_BUTTON_CLASS}
    >
      <IconBrandGithub className="size-4 md:size-3" />
    </Button>
  );
}
