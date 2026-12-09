import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { TideClient } from "../client.js";
import { runTool } from "./helpers.js";

export function registerMeTools(server: McpServer, client: TideClient) {
  server.registerTool(
    "tide_me",
    {
      description:
        "Get information about the authenticated Tide API token, user ID, username, and granted scopes.",
      annotations: { readOnlyHint: true },
    },
    async () => runTool(() => client.get("/external/me"))
  );
}
