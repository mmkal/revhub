// The "diff since commit" selection lives in the URL (`?since=<sha>`) so a
// partial view is shareable and survives reloads. Written with replaceState,
// mirroring the `#target=` line-hash handling: it's a view filter, not
// navigation.
const SINCE_PARAM = 'since';
const SHA_PATTERN = /^[0-9a-f]{7,40}$/i;

export function readSinceSha(search: string): string | null {
  const value = new URLSearchParams(search).get(SINCE_PARAM);
  return value != null && SHA_PATTERN.test(value) ? value.toLowerCase() : null;
}

export function writeSinceSha(sha: string | null): void {
  const url = new URL(window.location.href);
  if (sha == null) {
    url.searchParams.delete(SINCE_PARAM);
  } else {
    url.searchParams.set(SINCE_PARAM, sha);
  }
  if (url.href === window.location.href) {
    return;
  }
  window.history.replaceState(window.history.state, '', url.href);
}
