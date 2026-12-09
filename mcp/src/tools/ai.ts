import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { TideClient } from "../client.js";
import { runTool } from "./helpers.js";

export function registerAITools(server: McpServer, client: TideClient) {
  server.registerTool(
    "tide_list_proposals",
    {
      description: "List pending or resolved AI change proposals in Tide.",
      inputSchema: {
        status: z.enum(["pending", "accepted", "rejected"]).optional().describe("Filter by proposal status (default: pending)"),
        resource_type: z.enum(["note", "event", "todo"]).optional().describe("Filter by resource type"),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) =>
      runTool(() =>
        client.get("/external/proposals", {
          status: args.status,
          resource_type: args.resource_type,
        })
      )
  );

  server.registerTool(
    "tide_create_report",
    {
      description:
        "Publish a concise, editorial morning or status briefing to the Tide Home page (requires reports:write scope). Keep copy scannable: 1-2 short sentences for summary, and 1-2 short sentences per block in metadata.blocks (with label + tags) instead of long prose walls; optionally include tasks_note, important_todos, and gradient colors.",
      inputSchema: {
        title: z.string().min(1).describe("Report title, e.g. 'Morgen-Bericht'"),
        summary: z
          .string()
          .optional()
          .describe("Concise editorial summary: 1-2 short sentences max (avoid prose walls)."),
        report_date: z.string().optional().describe("YYYY-MM-DD (defaults to today)"),
        sections: z
          .array(
            z.object({
              title: z.string(),
              layout: z.enum(["blobs", "triage", "reviews", "list"]).optional(),
              content: z.string().optional(),
              items: z
                .array(
                  z.union([
                    z.string(),
                    z.object({
                      label: z.string(),
                      kind: z.enum(["event", "todo", "note", "warn", "text"]).optional(),
                      id: z.string().optional(),
                      time: z.string().optional(),
                      color: z.string().optional(),
                      meta: z.string().optional(),
                      tooltip: z.string().optional(),
                    }),
                  ])
                )
                .optional(),
              severity: z.enum(["info", "warn", "alert"]).optional(),
            })
          )
          .optional()
          .describe("Structured report sections"),
        metadata: z
          .object({
            subtitle: z.string().optional(),
            paragraphs: z
              .array(z.string())
              .optional()
              .describe("Concise editorial paragraphs (1-2 short sentences each); prefer metadata.blocks with label + tags instead of long prose walls."),
            bubbles: z
              .array(
                z.object({
                  kicker: z.string(),
                  title: z.string(),
                  subtitle: z.string().optional(),
                  tone: z.enum(["hero", "indigo", "amber", "emerald", "rose", "neutral"]).optional(),
                  kind: z.enum(["event", "todo", "note"]).optional(),
                  id: z.string().optional(),
                })
              )
              .optional(),
            sources: z
              .array(
                z.object({
                  label: z.string(),
                  detail: z.string().optional(),
                  count: z.number().optional(),
                })
              )
              .optional(),
            blocks: z
              .array(
                z.object({
                  label: z.string().optional(),
                  text: z.string(),
                  divider: z.boolean().optional(),
                  tags: z
                    .array(
                      z.object({
                        label: z.string(),
                        tone: z.enum(["neutral", "todo", "event", "warn", "accent"]).optional(),
                      })
                    )
                    .optional(),
                })
              )
              .optional()
              .describe("Preferred concise editorial blocks: 1-2 short sentences per block in 'text', paired with 'label' and scannable 'tags' instead of long prose walls."),
            tasks_note: z
              .string()
              .optional()
              .describe("Optional short editorial note summarizing today's task load or priorities."),
            suggestions: z
              .array(
                z.object({
                  label: z.string(),
                  count: z.union([z.number(), z.string()]).optional(),
                  kind: z.enum(["event", "todo", "note"]).optional(),
                  id: z.string().optional(),
                })
              )
              .optional(),
            important_todos: z
              .array(
                z.union([
                  z.string(),
                  z.object({
                    title: z.string(),
                    meta: z.string().optional(),
                    due: z.string().optional(),
                    overdue: z.boolean().optional(),
                    id: z.string().optional(),
                  }),
                ])
              )
              .optional()
              .describe("Optional curated list of key/overdue todos to highlight."),
            gradient: z
              .union([
                z.array(z.string()),
                z.object({
                  from: z.string().optional(),
                  via: z.string().optional(),
                  to: z.string().optional(),
                  angle: z.number().optional(),
                  opacity: z.number().optional(),
                }),
              ])
              .optional()
              .describe("Optional diagonal background gradient colors (hex/CSS strings or {from, via, to, angle, opacity})."),
          })
          .passthrough()
          .optional()
          .describe("Optional metadata: subtitle, concise paragraphs, colored focus bubbles, sources dropdown, optional layout building blocks (blocks, tasks_note, suggestions, important_todos), and gradient (AI-chosen diagonal background colors)"),
      },
    },
    async (args) => runTool(() => client.post("/external/reports", args))
  );
}
