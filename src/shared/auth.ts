export type DeviceLoginContinuation = {
  kind: "replace" | "assign";
  url: string;
};

export function deviceLoginContinuation(returnToFromServer: string, currentUrl: string): DeviceLoginContinuation {
  const returnTo = returnToFromServer || currentUrl;
  if (returnTo === currentUrl) {
    return { kind: "replace", url: returnTo };
  }

  return { kind: "assign", url: returnTo };
}
