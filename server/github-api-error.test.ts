import { expect, test } from "vitest";
import { githubErrorMessage, parseGithubResponseBody } from "./github-api-error";

test("parses GitHub JSON response bodies", () => {
  expect(parseGithubResponseBody('{"message":"Validation Failed"}')).toMatchObject({
    message: "Validation Failed",
  });
});

test("keeps non-JSON GitHub response bodies available as an error message", () => {
  expect(parseGithubResponseBody("GitHub edge unavailable")).toBe("GitHub edge unavailable");
  expect(githubErrorMessage("GitHub edge unavailable")).toBe("GitHub edge unavailable");
});

test("formats GitHub validation errors with field-level context", () => {
  expect(
    githubErrorMessage({
      message: "Validation Failed",
      errors: [
        {
          resource: "PullRequestReviewComment",
          field: "line",
          code: "invalid",
        },
        {
          message: "side must be one of LEFT or RIGHT",
        },
      ],
    }),
  ).toBe("Validation Failed: PullRequestReviewComment line invalid; side must be one of LEFT or RIGHT");
});

test("falls back to the top-level GitHub message when there are no error details", () => {
  expect(
    githubErrorMessage({
      message: "Resource not accessible by integration",
    }),
  ).toBe("Resource not accessible by integration");
});
