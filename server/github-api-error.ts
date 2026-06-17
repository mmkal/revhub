export function parseGithubResponseBody(text: string) {
  if (!text) {
    return null;
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

export function githubErrorMessage(data: unknown) {
  const message = baseMessage(data);
  const details = errorDetails(data);
  if (!details.length) {
    return message;
  }

  return `${message}: ${details.join("; ")}`;
}

function baseMessage(data: unknown) {
  if (typeof data === "string" && data) {
    return data;
  }
  if (!data || typeof data !== "object") {
    return "GitHub API request failed.";
  }

  const message = (data as { message?: unknown }).message;
  return typeof message === "string" && message ? message : "GitHub API request failed.";
}

function errorDetails(data: unknown) {
  if (!data || typeof data !== "object") {
    return [];
  }

  const errors = (data as { errors?: unknown }).errors;
  if (!Array.isArray(errors)) {
    return [];
  }

  return errors.map(errorDetail).filter((detail): detail is string => Boolean(detail));
}

function errorDetail(error: unknown) {
  if (typeof error === "string") {
    return error;
  }
  if (!error || typeof error !== "object") {
    return "";
  }

  const item = error as {
    code?: unknown;
    field?: unknown;
    message?: unknown;
    resource?: unknown;
  };
  if (typeof item.message === "string" && item.message) {
    return item.message;
  }

  const parts = [item.resource, item.field, item.code].filter(
    (part): part is string => typeof part === "string" && Boolean(part),
  );
  return parts.join(" ");
}
