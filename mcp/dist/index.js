#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { TideClient } from "./client.js";
import { createTideMcpServer } from "./server.js";
const DEFAULT_API_URL = "https://hrw.rocks/api/v1";
async function main() {
    const token = process.env.TIDE_API_TOKEN?.trim();
    if (!token) {
        console.error("Error: TIDE_API_TOKEN environment variable is required (e.g. tide_pat_...).");
        process.exit(1);
    }
    const baseUrl = process.env.TIDE_API_URL?.trim() || DEFAULT_API_URL;
    const client = new TideClient({ baseUrl, token });
    const server = createTideMcpServer(client);
    const transport = new StdioServerTransport();
    await server.connect(transport);
}
main().catch((error) => {
    console.error("Fatal error in tide-mcp-server:", error);
    process.exit(1);
});
