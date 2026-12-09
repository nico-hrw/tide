import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { TideClient } from "../client.js";
import { runTool } from "./helpers.js";

export function registerWorkspacesTools(server: McpServer, client: TideClient) {
  server.registerTool(
    "tide_list_workspaces",
    {
      description: "List all Tide workspaces (safes), including active selection and file counts.",
      annotations: { readOnlyHint: true },
    },
    async () => runTool(() => client.get("/external/workspaces"))
  );

  server.registerTool(
    "tide_create_workspace",
    {
      description: "Create a new Tide workspace (safe).",
      inputSchema: {
        name: z.string().min(1).describe("Workspace name"),
        active: z.boolean().optional().describe("Immediately mark workspace as active"),
      },
    },
    async (args) => runTool(() => client.post("/external/workspaces", args))
  );

  server.registerTool(
    "tide_update_workspace",
    {
      description:
        "Rename a Tide workspace (migrating all associated files/folders) or toggle its active state.",
      inputSchema: {
        name: z.string().min(1).describe("Current workspace name"),
        new_name: z.string().optional().describe("New workspace name"),
        active: z.boolean().optional().describe("Set active status"),
      },
      annotations: { idempotentHint: true },
    },
    async ({ name, ...body }) =>
      runTool(() => client.patch(`/external/workspaces/${encodeURIComponent(name)}`, body))
  );

  server.registerTool(
    "tide_set_active_workspaces",
    {
      description: "Replace the list of active Tide workspaces.",
      inputSchema: {
        active_workspaces: z.array(z.string()).describe("List of workspace names to set active"),
      },
      annotations: { idempotentHint: true },
    },
    async ({ active_workspaces }) =>
      runTool(() => client.put("/external/workspaces/active", { active_workspaces }))
  );

  server.registerTool(
    "tide_delete_workspace",
    {
      description: "Delete a Tide workspace by name (cannot delete default 'main' workspace).",
      inputSchema: {
        name: z.string().min(1).describe("Workspace name"),
      },
      annotations: { destructiveHint: true },
    },
    async ({ name }) =>
      runTool(() => client.delete(`/external/workspaces/${encodeURIComponent(name)}`))
  );
}
