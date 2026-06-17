import type { SessionUser } from "./github-review-comments";

export type OAuthSession = {
  state: string;
  returnTo: string;
};

export type DeviceAuthSession = {
  deviceCode: string;
  interval: number;
  expiresAt: number;
  returnTo: string;
};

declare module "express-session" {
  interface SessionData {
    accessToken?: string;
    user?: SessionUser;
    oauth?: OAuthSession;
    deviceAuth?: DeviceAuthSession;
  }
}
