# RevHub

A local build of Pierre's DiffsHub viewer that uses GitHub as the backend for authentication and review comments.

## Setup

1. Create a GitHub OAuth app:
   - Homepage URL: `http://127.0.0.1:5173`
   - Authorization callback URL: `http://127.0.0.1:5173/api/auth/github/callback`
2. Copy `.env.example` to `.env` and fill in `GITHUB_CLIENT_ID` and `SESSION_SECRET`.
   - Preferred: fill in `GITHUB_CLIENT_SECRET` for normal redirect OAuth.
   - Local fallback: if `GITHUB_CLIENT_SECRET` is blank, run `gh auth login` and set `ALLOW_GH_CLI_AUTH=true`.
3. Install and run:

```sh
pnpm install
pnpm dev
```

Open `http://127.0.0.1:5173`.

## Verification target

For a small public PR that can safely exercise the real-comment flow after GitHub authorization, use:

```text
http://127.0.0.1:5173/mmkal/hodor/pull/24#target=readme.md&start=R70
```

The app should render a six-file diff. Before posting, start sign-in from that page so the auth return path points back to the same PR. Posting from the inline composer will create a public GitHub review comment on the selected line.

## Notes

- The web app is copied from Pierre's open-source `apps/diffshub`.
- Pierre packages used by the viewer are vendored from the same upstream source under `packages/` and resolved through the local pnpm workspace.
- Reading public pull request diffs and comments works without signing in, subject to GitHub's unauthenticated API rate limits.
- Posting comments requires signing in with GitHub and granting the OAuth app `public_repo`.
- The app currently supports GitHub pull request URLs in the form `https://github.com/:owner/:repo/pull/:number`.
- The local OAuth app created during setup is `RevHub local`. Normal OAuth requires a client secret; the explicit local fallback uses the server-side `gh auth token` instead of a browser device-code flow.
