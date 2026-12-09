import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { TideClient } from "../client.js";
import { runTool } from "./helpers.js";

export function registerSettingsTools(server: McpServer, client: TideClient) {
  server.registerTool(
    "tide_get_settings",
    {
      description: "Get Tide user settings (profile, appearance, notes, calendar, extensions, presence).",
      annotations: { readOnlyHint: true },
    },
    async () => runTool(() => client.get("/external/settings"))
  );

  server.registerTool(
    "tide_update_settings",
    {
      description:
        "Partially update Tide user settings. Allowed top-level sections: profile, appearance, notes, calendar, extensions, presence.",
      inputSchema: {
        profile: z.record(z.unknown()).optional().describe("Profile settings"),
        appearance: z.record(z.unknown()).optional().describe("Appearance settings (theme, app_palette, language, navigation_mode)"),
        notes: z.record(z.unknown()).optional().describe("Notes editor settings"),
        calendar: z.record(z.unknown()).optional().describe("Calendar settings"),
        extensions: z.record(z.unknown()).optional().describe("Extensions settings"),
        presence: z.record(z.unknown()).optional().describe("Presence settings (status: online|away|offline)"),
      },
      annotations: { idempotentHint: true },
    },
    async (args) => runTool(() => client.patch("/external/settings", args))
  );
}
