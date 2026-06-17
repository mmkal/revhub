import { expect, test } from "vitest";
import { deviceLoginContinuation } from "./auth";

test("continues device login in place when GitHub returns to the selected PR route", () => {
  expect(
    deviceLoginContinuation(
      "/mmkal/hodor/pull/24#target=readme.md&start=R70&panel=comments",
      "/mmkal/hodor/pull/24#target=readme.md&start=R70&panel=comments",
    ),
  ).toMatchObject({
    kind: "replace",
    url: "/mmkal/hodor/pull/24#target=readme.md&start=R70&panel=comments",
  });
});

test("navigates when device login returns to a different path", () => {
  expect(deviceLoginContinuation("/octocat/Hello-World/pull/1#panel=comments", "/")).toMatchObject({
    kind: "assign",
    url: "/octocat/Hello-World/pull/1#panel=comments",
  });
});

test("falls back to the current route when an older device-login response omits returnTo", () => {
  expect(deviceLoginContinuation("", "/mmkal/hodor/pull/24#target=readme.md&start=R70")).toMatchObject({
    kind: "replace",
    url: "/mmkal/hodor/pull/24#target=readme.md&start=R70",
  });
});
