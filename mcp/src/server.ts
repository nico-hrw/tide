import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { TideClient } from "./client.js";
import { registerMeTools } from "./tools/me.js";
import { registerNotesTools } from "./tools/notes.js";
import { registerEventsTools } from "./tools/events.js";
import { registerTodosTools } from "./tools/todos.js";
import { registerFoldersTools } from "./tools/folders.js";
import { registerTagsTools } from "./tools/tags.js";
import { registerWorkspacesTools } from "./tools/workspaces.js";
import { registerSettingsTools } from "./tools/settings.js";
import { registerAITools } from "./tools/ai.js";

export function createTideMcpServer(client: TideClient): McpServer {
  const server = new McpServer({
    name: "tide-mcp-server",
    version: "1.0.0",
  });

  registerMeTools(server, client);
  registerNotesTools(server, client);
  registerEventsTools(server, client);
  registerTodosTools(server, client);
  registerFoldersTools(server, client);
  registerTagsTools(server, client);
  registerWorkspacesTools(server, client);
  registerSettingsTools(server, client);
  registerAITools(server, client);

  return server;
}
