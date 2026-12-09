import { describe, expect, it, vi } from "vitest";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { TideClient } from "../src/client.js";
import { createTideMcpServer } from "../src/server.js";

describe("createTideMcpServer", () => {
  it("registers all 33 Tide tools and executes tool calls against TideClient", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/external/me")) {
        return new Response(JSON.stringify({ user_id: "u1", username: "nico", scopes: ["*"] }), { status: 200 });
      }
      if (url.endsWith("/todos") && init?.method === "POST") {
        return new Response(JSON.stringify({ todo: { id: "t1", title: "Buy milk" } }), { status: 201 });
      }
      return new Response(JSON.stringify({ error: "Not Found" }), { status: 404 });
    }) as unknown as typeof fetch;

    const tideClient = new TideClient({
      baseUrl: "https://hrw.rocks/api/v1",
      token: "tide_pat_test",
      fetchFn: fetchMock,
    });

    const server = createTideMcpServer(tideClient);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const mcpClient = new Client({ name: "test-client", version: "1.0.0" });

    await Promise.all([server.connect(serverTransport), mcpClient.connect(clientTransport)]);

    const { tools } = await mcpClient.listTools();
    expect(tools).toHaveLength(35);
    expect(tools.map((t) => t.name)).toContain("tide_me");
    expect(tools.map((t) => t.name)).toContain("tide_list_notes");
    expect(tools.map((t) => t.name)).toContain("tide_create_todo");
    expect(tools.map((t) => t.name)).toContain("tide_update_settings");
    expect(tools.map((t) => t.name)).toContain("tide_list_proposals");
    expect(tools.map((t) => t.name)).toContain("tide_create_report");

    const meResult = await mcpClient.callTool({ name: "tide_me", arguments: {} });
    expect(meResult.isError).toBeFalsy();
    expect(JSON.parse((meResult.content as Array<{ text: string }>)[0].text)).toEqual({
      user_id: "u1",
      username: "nico",
      scopes: ["*"],
    });

    const createTodoResult = await mcpClient.callTool({
      name: "tide_create_todo",
      arguments: { title: "Buy milk" },
    });
    expect(createTodoResult.isError).toBeFalsy();
    expect(JSON.parse((createTodoResult.content as Array<{ text: string }>)[0].text)).toEqual({
      todo: { id: "t1", title: "Buy milk" },
    });

    await mcpClient.close();
    await server.close();
  });
});
