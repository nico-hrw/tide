import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { TideClient } from "../client.js";
import { runTool } from "./helpers.js";

export function registerFoldersTools(server: McpServer, client: TideClient) {
  server.registerTool(
    "tide_list_folders",
    {
      description:
        "List Tide folders. Filter by search text, parent_id ('root' for top-level), or workspace.",
      inputSchema: {
        search: z.string().optional().describe("Search query"),
        parent_id: z.string().optional().describe("Parent folder ID, or 'root' for top-level"),
        workspace: z.string().optional().describe("Workspace (safe) name"),
        limit: z.number().int().min(1).max(500).optional().describe("Max results (1-500, default 100)"),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) =>
      runTool(() =>
        client.get("/external/folders", {
          search: args.search,
          parent_id: args.parent_id,
          workspace: args.workspace,
          limit: args.limit,
        })
      )
  );

  server.registerTool(
    "tide_get_folder",
    {
      description: "Get a single Tide folder by ID.",
      inputSchema: {
        id: z.string().min(1).describe("Folder UUID"),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ id }) => runTool(() => client.get(`/external/folders/${encodeURIComponent(id)}`))
  );

  server.registerTool(
    "tide_create_folder",
    {
      description: "Create a new Tide folder.",
      inputSchema: {
        title: z.string().min(1).describe("Folder title"),
        parent_id: z.string().optional().describe("Parent folder ID"),
        workspace: z.string().optional().describe("Workspace (safe) name"),
        color: z.string().optional().describe("Hex color code"),
        icon: z.string().optional().describe("Emoji or icon identifier"),
      },
    },
    async (args) => runTool(() => client.post("/external/folders", args))
  );

  server.registerTool(
    "tide_update_folder",
    {
      description: "Update a Tide folder by ID. Pass parent_id='__none__' to move to root.",
      inputSchema: {
        id: z.string().min(1).describe("Folder UUID"),
        title: z.string().optional(),
        parent_id: z.string().optional().describe("New parent folder ID, or '__none__' for root"),
        workspace: z.string().optional(),
        color: z.string().optional(),
        icon: z.string().optional(),
      },
      annotations: { idempotentHint: true },
    },
    async ({ id, ...body }) =>
      runTool(() => client.patch(`/external/folders/${encodeURIComponent(id)}`, body))
  );

  server.registerTool(
    "tide_delete_folder",
    {
      description: "Soft-delete a Tide folder by ID.",
      inputSchema: {
        id: z.string().min(1).describe("Folder UUID"),
      },
      annotations: { destructiveHint: true },
    },
    async ({ id }) => runTool(() => client.delete(`/external/folders/${encodeURIComponent(id)}`))
  );
}
