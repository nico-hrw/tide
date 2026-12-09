import { TideApiError } from "../client.js";

export function jsonResult(data: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

export function errorResult(error: unknown) {
  const message =
    error instanceof TideApiError
      ? error.message
      : error instanceof Error
        ? error.message
        : String(error);

  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: message,
      },
    ],
  };
}

export async function runTool(fn: () => Promise<unknown>) {
  try {
    const data = await fn();
    return jsonResult(data);
  } catch (error) {
    return errorResult(error);
  }
}
