import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { TideClient } from "../client.js";
import { decryptNoteWithWAK, type AIEncryptedPayload, type AIWorkspaceKeyEntry } from "../aiCrypto.js";
import { runTool } from "./helpers.js";

export function registerNotesTools(server: McpServer, client: TideClient) {
  server.registerTool(
    "tide_list_notes",
    {
      description:
        "List Tide notes. Supports filtering by search text, parent folder ('root' for top-level), workspace/safe, or tag ID. Set include_content=true to fetch Markdown content for unencrypted notes.",
      inputSchema: {
        search: z.string().optional().describe("Search query matching note title/content"),
        parent_id: z
          .string()
          .optional()
          .describe("Filter by parent folder ID, or 'root' for top-level notes"),
        workspace: z.string().optional().describe("Filter by workspace (safe) name"),
        tag_id: z.string().optional().describe("Filter by tag ID"),
        include_content: z
          .boolean()
          .optional()
          .describe("Include Markdown content for unencrypted notes (default: false)"),
        include_encrypted: z
          .boolean()
          .optional()
          .describe("Include E2EE encrypted notes in metadata list (default: true)"),
        limit: z.number().int().min(1).max(500).optional().describe("Max results (1-500, default 100)"),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) =>
      runTool(() =>
        client.get("/external/notes", {
          search: args.search,
          parent_id: args.parent_id,
          workspace: args.workspace,
          tag_id: args.tag_id,
          include_content: args.include_content,
          include_encrypted: args.include_encrypted,
          limit: args.limit,
        })
      )
  );

  server.registerTool(
    "tide_get_note",
    {
      description:
        "Get a single Tide note by ID, including its Markdown content (for unencrypted notes or AI-unlocked workspaces).",
      inputSchema: {
        id: z.string().min(1).describe("Note UUID"),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ id }) =>
      runTool(async () => {
        const res = await client.get<Record<string, unknown>>(`/external/notes/${encodeURIComponent(id)}`);
        const aiPayload = res.ai_encrypted_payload as AIEncryptedPayload | undefined;
        if (aiPayload && !res.content) {
          try {
            const keysRes = await client.get<{ keys?: AIWorkspaceKeyEntry[] }>("/external/ai-keys");
            const match = keysRes.keys?.find((k) => k.workspace === aiPayload.workspace);
            if (match) {
              const decrypted = decryptNoteWithWAK(aiPayload, match.wrapped_wak, client.getToken());
              res.content = decrypted;
              res.decrypted_via_ai_key = true;
              if (res.note && typeof res.note === "object") {
                (res.note as Record<string, unknown>).content = decrypted;
              }
            }
          } catch (err) {
            res.ai_decryption_error = err instanceof Error ? err.message : String(err);
          }
        }
        return res;
      })
  );

  server.registerTool(
    "tide_create_note",
    {
      description: "Create a new unencrypted Tide note with Markdown content.",
      inputSchema: {
        title: z.string().min(1).describe("Note title"),
        content: z.string().optional().describe("Markdown body content"),
        parent_id: z.string().optional().describe("Parent folder ID"),
        workspace: z.string().optional().describe("Workspace (safe) name (default: 'main')"),
        linked_safes: z.array(z.string()).optional().describe("Additional linked workspaces"),
        tag_ids: z.array(z.string()).optional().describe("Tag IDs to attach"),
        icon: z.string().optional().describe("Emoji or icon identifier"),
        color: z.string().optional().describe("Hex color code"),
      },
    },
    async (args) => runTool(() => client.post("/external/notes", args))
  );

  server.registerTool(
    "tide_update_note",
    {
      description:
        "Update an existing Tide note. Content updates are only supported for unencrypted notes. Pass parent_id='__none__' to move to root.",
      inputSchema: {
        id: z.string().min(1).describe("Note UUID"),
        title: z.string().optional().describe("New note title"),
        content: z.string().optional().describe("New Markdown content (unencrypted notes only)"),
        parent_id: z
          .string()
          .optional()
          .describe("New parent folder ID, or '__none__' to move to root"),
        workspace: z.string().optional().describe("Target workspace (safe) name"),
        linked_safes: z.array(z.string()).optional().describe("Replace linked workspaces"),
        tag_ids: z.array(z.string()).optional().describe("Replace attached tag IDs"),
        icon: z.string().optional().describe("Emoji or icon identifier"),
        color: z.string().optional().describe("Hex color code"),
      },
      annotations: { idempotentHint: true },
    },
    async ({ id, ...body }) =>
      runTool(() => client.patch(`/external/notes/${encodeURIComponent(id)}`, body))
  );

  server.registerTool(
    "tide_delete_note",
    {
      description: "Soft-delete a Tide note by ID.",
      inputSchema: {
        id: z.string().min(1).describe("Note UUID"),
      },
      annotations: { destructiveHint: true },
    },
    async ({ id }) => runTool(() => client.delete(`/external/notes/${encodeURIComponent(id)}`))
  );
}
