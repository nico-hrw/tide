import { TideApiError } from "../client.js";
export function jsonResult(data) {
    return {
        content: [
            {
                type: "text",
                text: JSON.stringify(data, null, 2),
            },
        ],
    };
}
export function errorResult(error) {
    const message = error instanceof TideApiError
        ? error.message
        : error instanceof Error
            ? error.message
            : String(error);
    return {
        isError: true,
        content: [
            {
                type: "text",
                text: message,
            },
        ],
    };
}
export async function runTool(fn) {
    try {
        const data = await fn();
        return jsonResult(data);
    }
    catch (error) {
        return errorResult(error);
    }
}
