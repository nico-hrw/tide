import { runTool } from "./helpers.js";
export function registerMeTools(server, client) {
    server.registerTool("tide_me", {
        description: "Get information about the authenticated Tide API token, user ID, username, and granted scopes.",
        annotations: { readOnlyHint: true },
    }, async () => runTool(() => client.get("/external/me")));
}
