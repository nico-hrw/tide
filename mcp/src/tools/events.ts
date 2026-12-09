import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { TideClient } from "../client.js";
import { runTool } from "./helpers.js";

export function registerEventsTools(server: McpServer, client: TideClient) {
  server.registerTool(
    "tide_list_events",
    {
      description:
        "List Tide calendar events. Filter by ISO 8601 / RFC 3339 start/end range, search text, group/tag ID, or parent ID.",
      inputSchema: {
        start: z.string().optional().describe("Range start (ISO 8601 / RFC 3339)"),
        end: z.string().optional().describe("Range end (ISO 8601 / RFC 3339)"),
        search: z.string().optional().describe("Search query"),
        group_id: z.string().optional().describe("Filter by group/tag ID"),
        parent_id: z.string().optional().describe("Filter by parent ID"),
        workspace: z.string().optional().describe("Filter by workspace (safe) name"),
        limit: z.number().int().min(1).max(500).optional().describe("Max results (1-500, default 100)"),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) =>
      runTool(() =>
        client.get("/external/events", {
          start: args.start,
          end: args.end,
          search: args.search,
          group_id: args.group_id,
          parent_id: args.parent_id,
          workspace: args.workspace,
          limit: args.limit,
        })
      )
  );

  server.registerTool(
    "tide_get_event",
    {
      description: "Get a single Tide calendar event by ID.",
      inputSchema: {
        id: z.string().min(1).describe("Event UUID"),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ id }) => runTool(() => client.get(`/external/events/${encodeURIComponent(id)}`))
  );

  server.registerTool(
    "tide_create_event",
    {
      description: "Create a new Tide calendar event.",
      inputSchema: {
        title: z.string().min(1).describe("Event title"),
        start: z.string().min(1).describe("Start date/time (ISO 8601 / RFC 3339 or YYYY-MM-DD)"),
        end: z.string().optional().describe("End date/time (defaults to start + 1h or end of day)"),
        all_day: z.boolean().optional().describe("Whether this is an all-day event"),
        color: z.string().optional().describe("Hex color code"),
        description: z.string().optional().describe("Event description"),
        location: z.string().optional().describe("Event location"),
        parent_id: z.string().optional().describe("Parent tag/group ID"),
        group_ids: z.array(z.string()).optional().describe("Group/tag IDs"),
        tag_ids: z.array(z.string()).optional().describe("Alias for group_ids"),
        recurrence_rule: z.string().optional().describe("RRULE recurrence string"),
        recurrence_end: z.string().optional().describe("Recurrence end date"),
        exdates: z.array(z.string()).optional().describe("Excluded occurrence dates"),
        completed_dates: z.array(z.string()).optional().describe("Completed occurrence dates"),
        is_task: z.boolean().optional().describe("Treat event as a task"),
        is_completed: z.boolean().optional().describe("Task completion flag"),
        is_cancelled: z.boolean().optional().describe("Cancelled flag"),
        is_important: z.boolean().optional().describe("Important flag"),
        effect: z.string().optional().describe("Visual effect"),
        safe: z.string().optional().describe("Workspace (safe) the event is created in; default 'main'"),
        workspace: z.string().optional().describe("Alias for safe"),
      },
    },
    async (args) => runTool(() => client.post("/external/events", args))
  );

  server.registerTool(
    "tide_update_event",
    {
      description: "Update an existing Tide calendar event by ID.",
      inputSchema: {
        id: z.string().min(1).describe("Event UUID"),
        title: z.string().optional(),
        start: z.string().optional().describe("Start date/time (ISO 8601 / RFC 3339)"),
        end: z.string().optional().describe("End date/time (ISO 8601 / RFC 3339)"),
        all_day: z.boolean().optional(),
        color: z.string().optional(),
        description: z.string().optional(),
        location: z.string().optional(),
        parent_id: z.string().optional(),
        group_ids: z.array(z.string()).optional(),
        tag_ids: z.array(z.string()).optional(),
        recurrence_rule: z.string().optional(),
        recurrence_end: z.string().optional(),
        exdates: z.array(z.string()).optional(),
        completed_dates: z.array(z.string()).optional(),
        is_task: z.boolean().optional(),
        is_completed: z.boolean().optional(),
        is_cancelled: z.boolean().optional(),
        is_important: z.boolean().optional(),
        effect: z.string().optional(),
        safe: z.string().optional().describe("Move the event to this workspace (safe)"),
        workspace: z.string().optional().describe("Alias for safe"),
      },
      annotations: { idempotentHint: true },
    },
    async ({ id, ...body }) =>
      runTool(() => client.patch(`/external/events/${encodeURIComponent(id)}`, body))
  );

  server.registerTool(
    "tide_delete_event",
    {
      description: "Delete a Tide calendar event by ID.",
      inputSchema: {
        id: z.string().min(1).describe("Event UUID"),
      },
      annotations: { destructiveHint: true },
    },
    async ({ id }) => runTool(() => client.delete(`/external/events/${encodeURIComponent(id)}`))
  );
}
