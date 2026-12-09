import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { TideClient } from "../client.js";
import { runTool } from "./helpers.js";

const tagEffectEnum = z.enum([
  "none",
  "stripes",
  "waves",
  "dots",
  "chess",
  "diamonds",
  "gradient",
  "bars",
  "dimmed",
]);

export function registerTagsTools(server: McpServer, client: TideClient) {
  server.registerTool(
    "tide_list_tags",
    {
      description: "List Tide tags (groups).",
      inputSchema: {
        search: z.string().optional().describe("Search query"),
        limit: z.number().int().min(1).max(500).optional().describe("Max results (1-500, default 100)"),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) =>
      runTool(() =>
        client.get("/external/tags", {
          search: args.search,
          limit: args.limit,
        })
      )
  );

  server.registerTool(
    "tide_get_tag",
    {
      description: "Get a single Tide tag by ID.",
      inputSchema: {
        id: z.string().min(1).describe("Tag UUID"),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ id }) => runTool(() => client.get(`/external/tags/${encodeURIComponent(id)}`))
  );

  server.registerTool(
    "tide_create_tag",
    {
      description: "Create a new Tide tag.",
      inputSchema: {
        title: z.string().min(1).describe("Tag title"),
        color: z.string().optional().describe("Hex color code (default: #3b82f6)"),
        effect: tagEffectEnum.optional().describe("Visual effect (default: none)"),
      },
    },
    async (args) => runTool(() => client.post("/external/tags", args))
  );

  server.registerTool(
    "tide_update_tag",
    {
      description: "Update a Tide tag by ID.",
      inputSchema: {
        id: z.string().min(1).describe("Tag UUID"),
        title: z.string().optional(),
        color: z.string().optional(),
        effect: tagEffectEnum.optional(),
      },
      annotations: { idempotentHint: true },
    },
    async ({ id, ...body }) =>
      runTool(() => client.patch(`/external/tags/${encodeURIComponent(id)}`, body))
  );

  server.registerTool(
    "tide_delete_tag",
    {
      description: "Delete a Tide tag by ID.",
      inputSchema: {
        id: z.string().min(1).describe("Tag UUID"),
      },
      annotations: { destructiveHint: true },
    },
    async ({ id }) => runTool(() => client.delete(`/external/tags/${encodeURIComponent(id)}`))
  );
}
