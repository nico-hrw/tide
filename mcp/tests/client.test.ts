import { describe, expect, it, vi } from "vitest";
import { TideApiError, TideClient } from "../src/client.js";

describe("TideClient", () => {
  it("sends Bearer token, strips trailing slash, and serializes defined query params", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ count: 0, notes: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    ) as unknown as typeof fetch;

    const client = new TideClient({
      baseUrl: "https://hrw.rocks/api/v1/",
      token: "tide_pat_test123",
      fetchFn: fetchMock,
    });

    const res = await client.get("/external/notes", {
      search: "meeting",
      include_content: true,
      limit: undefined,
      workspace: "",
    });

    expect(res).toEqual({ count: 0, notes: [] });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = (fetchMock as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(url).toBe("https://hrw.rocks/api/v1/external/notes?search=meeting&include_content=true");
    expect(init.method).toBe("GET");
    expect(init.headers).toMatchObject({
      Authorization: "Bearer tide_pat_test123",
      Accept: "application/json",
    });
  });

  it("formats 403 missing scope errors clearly", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          error: "Forbidden",
          message: "Token lacks required scope 'notes:write'",
          required_scope: "notes:write",
          token_scopes: ["notes:read"],
        }),
        { status: 403 }
      )
    ) as unknown as typeof fetch;

    const client = new TideClient({
      baseUrl: "https://hrw.rocks/api/v1",
      token: "tide_pat_test123",
      fetchFn: fetchMock,
    });

    await expect(client.post("/external/notes", { title: "Test" })).rejects.toThrowError(TideApiError);
    await expect(client.post("/external/notes", { title: "Test" })).rejects.toThrow(
      /Required scope: notes:write; token has: notes:read/
    );
  });

  it("formats 401 unauthorized errors with token hint", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ error: "Unauthorized", message: "Invalid token" }), { status: 401 })
    ) as unknown as typeof fetch;

    const client = new TideClient({
      baseUrl: "https://hrw.rocks/api/v1",
      token: "bad_token",
      fetchFn: fetchMock,
    });

    await expect(client.get("/external/me")).rejects.toThrow(/TIDE_API_TOKEN/);
  });
});
