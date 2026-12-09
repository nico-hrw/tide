export interface TideClientConfig {
  baseUrl: string;
  token: string;
  fetchFn?: typeof fetch;
}

export interface TideApiErrorBody {
  error?: string;
  message?: string;
  required_scope?: string;
  required_scopes?: string[];
  token_scopes?: string[];
}

export class TideApiError extends Error {
  readonly status: number;
  readonly body: TideApiErrorBody | string;

  constructor(status: number, body: TideApiErrorBody | string, message: string) {
    super(message);
    this.name = "TideApiError";
    this.status = status;
    this.body = body;
  }
}

export type QueryParams = Record<string, string | number | boolean | undefined | null>;

export class TideClient {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly fetchFn: typeof fetch;

  constructor(config: TideClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, "");
    this.token = config.token;
    this.fetchFn = config.fetchFn ?? fetch;
  }

  async request<T = unknown>(
    method: string,
    path: string,
    options?: { query?: QueryParams; body?: unknown }
  ): Promise<T> {
    const url = new URL(`${this.baseUrl}${path}`);
    if (options?.query) {
      for (const [key, value] of Object.entries(options.query)) {
        if (value !== undefined && value !== null && value !== "") {
          url.searchParams.set(key, String(value));
        }
      }
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.token}`,
      Accept: "application/json",
    };

    let bodyStr: string | undefined;
    if (options?.body !== undefined) {
      headers["Content-Type"] = "application/json";
      bodyStr = JSON.stringify(options.body);
    }

    const response = await this.fetchFn(url.toString(), {
      method,
      headers,
      body: bodyStr,
    });

    const text = await response.text();
    let parsed: unknown = text;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    } else {
      parsed = {};
    }

    if (!response.ok) {
      throw new TideApiError(
        response.status,
        (typeof parsed === "object" && parsed !== null ? parsed : text) as TideApiErrorBody | string,
        formatErrorMessage(response.status, parsed)
      );
    }

    return parsed as T;
  }

  get<T = unknown>(path: string, query?: QueryParams): Promise<T> {
    return this.request<T>("GET", path, { query });
  }

  post<T = unknown>(path: string, body?: unknown): Promise<T> {
    return this.request<T>("POST", path, { body });
  }

  put<T = unknown>(path: string, body?: unknown): Promise<T> {
    return this.request<T>("PUT", path, { body });
  }

  patch<T = unknown>(path: string, body?: unknown): Promise<T> {
    return this.request<T>("PATCH", path, { body });
  }

  delete<T = unknown>(path: string): Promise<T> {
    return this.request<T>("DELETE", path);
  }

  getToken(): string {
    return this.token;
  }
}

function formatErrorMessage(status: number, parsed: unknown): string {
  if (typeof parsed === "object" && parsed !== null) {
    const err = parsed as TideApiErrorBody;
    const parts: string[] = [];
    if (err.error) parts.push(err.error);
    if (err.message) parts.push(err.message);
    let msg = parts.join(": ") || `HTTP ${status}`;

    if (status === 401) {
      msg += " (Check that TIDE_API_TOKEN is a valid, non-expired tide_pat_ token.)";
    } else if (status === 403 && (err.required_scope || err.required_scopes?.length)) {
      const req = err.required_scopes?.join(" or ") ?? err.required_scope;
      const has = err.token_scopes?.length ? err.token_scopes.join(", ") : "none";
      msg += ` (Required scope: ${req}; token has: ${has})`;
    }
    return msg;
  }
  return typeof parsed === "string" && parsed ? `HTTP ${status}: ${parsed}` : `HTTP ${status}`;
}
