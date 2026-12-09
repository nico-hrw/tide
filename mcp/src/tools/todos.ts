import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { TideClient } from "../client.js";
import { runTool } from "./helpers.js";

export function registerTodosTools(server: McpServer, client: TideClient) {
  server.registerTool(
    "tide_list_todos",
    {
      description:
        "List Tide todos (tasks). Supports rich filtering by status, priority, due/scheduled dates, tags, folder, linked note, completion, and archive state.",
      inputSchema: {
        search: z.string().optional().describe("Search query"),
        status: z.string().optional().describe("Filter by status"),
        priority: z.string().optional().describe("Filter by priority"),
        due_before: z.string().optional().describe("Filter todos due before date (YYYY-MM-DD)"),
        due_after: z.string().optional().describe("Filter todos due after date (YYYY-MM-DD)"),
        due_date: z.string().optional().describe("Filter by exact due date (YYYY-MM-DD)"),
        scheduled_date: z.string().optional().describe("Filter by scheduled date (YYYY-MM-DD)"),
        tag: z.string().optional().describe("Filter by tag"),
        folder: z.string().optional().describe("Filter by folder"),
        linked_note_id: z.string().optional().describe("Filter by linked note UUID"),
        parent_id: z.string().optional().describe("Filter by parent todo ID"),
        completed: z.boolean().optional().describe("Filter by completion state"),
        archived: z.boolean().optional().describe("Filter by archived state (default: false)"),
        show_in_calendar: z.boolean().optional().describe("Filter by calendar visibility"),
        limit: z.number().int().min(1).optional().describe("Max results"),
        offset: z.number().int().min(0).optional().describe("Pagination offset"),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) =>
      runTool(() =>
        client.get("/todos", {
          search: args.search,
          status: args.status,
          priority: args.priority,
          due_before: args.due_before,
          due_after: args.due_after,
          due_date: args.due_date,
          scheduled_date: args.scheduled_date,
          tag: args.tag,
          folder: args.folder,
          linked_note_id: args.linked_note_id,
          parent_id: args.parent_id,
          completed: args.completed,
          archived: args.archived,
          show_in_calendar: args.show_in_calendar,
          limit: args.limit,
          offset: args.offset,
        })
      )
  );

  server.registerTool(
    "tide_get_todo",
    {
      description: "Get a single Tide todo by ID.",
      inputSchema: {
        id: z.string().min(1).describe("Todo UUID"),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ id }) => runTool(() => client.get(`/todos/${encodeURIComponent(id)}`))
  );

  server.registerTool(
    "tide_create_todo",
    {
      description: "Create a new Tide todo (task).",
      inputSchema: {
        title: z.string().min(1).describe("Todo title"),
        description: z.string().optional().describe("Detailed description"),
        status: z.string().optional().describe("Status (e.g., todo, in_progress, done)"),
        priority: z.string().optional().describe("Priority (e.g., low, medium, high)"),
        due_date: z.string().optional().describe("Due date (YYYY-MM-DD or ISO 8601)"),
        scheduled_date: z.string().optional().describe("Scheduled date"),
        tags: z.array(z.string()).optional().describe("Tag names/IDs"),
        color: z.string().optional().describe("Hex color code"),
        is_completed: z.boolean().optional().describe("Completion flag"),
        folder: z.string().optional().describe("Folder name or ID"),
        linked_note_id: z.string().optional().describe("Linked note UUID"),
        recurrence: z.string().optional(),
        recurrence_rule: z.string().optional(),
        recurrence_end: z.string().optional(),
        completed_dates: z.array(z.string()).optional(),
        show_in_calendar: z.boolean().optional(),
        is_archived: z.boolean().optional(),
        parent_id: z.string().optional().describe("Parent todo ID for subtasks"),
        sort_order: z.number().int().optional(),
      },
    },
    async (args) => runTool(() => client.post("/todos", args))
  );

  server.registerTool(
    "tide_update_todo",
    {
      description: "Update a Tide todo by ID (including marking it completed or archived).",
      inputSchema: {
        id: z.string().min(1).describe("Todo UUID"),
        title: z.string().optional(),
        description: z.string().optional(),
        status: z.string().optional(),
        priority: z.string().optional(),
        due_date: z.string().optional(),
        scheduled_date: z.string().optional(),
        tags: z.array(z.string()).optional(),
        color: z.string().optional(),
        is_completed: z.boolean().optional(),
        folder: z.string().optional(),
        linked_note_id: z.string().optional(),
        recurrence: z.string().optional(),
        recurrence_rule: z.string().optional(),
        recurrence_end: z.string().optional(),
        completed_dates: z.array(z.string()).optional(),
        show_in_calendar: z.boolean().optional(),
        is_archived: z.boolean().optional(),
        parent_id: z.string().optional(),
        sort_order: z.number().int().optional(),
      },
      annotations: { idempotentHint: true },
    },
    async ({ id, ...body }) =>
      runTool(() => client.patch(`/todos/${encodeURIComponent(id)}`, body))
  );

  server.registerTool(
    "tide_delete_todo",
    {
      description: "Delete a Tide todo by ID.",
      inputSchema: {
        id: z.string().min(1).describe("Todo UUID"),
      },
      annotations: { destructiveHint: true },
    },
    async ({ id }) => runTool(() => client.delete(`/todos/${encodeURIComponent(id)}`))
  );
}
