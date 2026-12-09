export class TideApiError extends Error {
    status;
    body;
    constructor(status, body, message) {
        super(message);
        this.name = "TideApiError";
        this.status = status;
        this.body = body;
    }
}
export class TideClient {
    baseUrl;
    token;
    fetchFn;
    constructor(config) {
        this.baseUrl = config.baseUrl.replace(/\/+$/, "");
        this.token = config.token;
        this.fetchFn = config.fetchFn ?? fetch;
    }
    async request(method, path, options) {
        const url = new URL(`${this.baseUrl}${path}`);
        if (options?.query) {
            for (const [key, value] of Object.entries(options.query)) {
                if (value !== undefined && value !== null && value !== "") {
                    url.searchParams.set(key, String(value));
                }
            }
        }
        const headers = {
            Authorization: `Bearer ${this.token}`,
            Accept: "application/json",
        };
        let bodyStr;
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
        let parsed = text;
        if (text) {
            try {
                parsed = JSON.parse(text);
            }
            catch {
                parsed = text;
            }
        }
        else {
            parsed = {};
        }
        if (!response.ok) {
            throw new TideApiError(response.status, (typeof parsed === "object" && parsed !== null ? parsed : text), formatErrorMessage(response.status, parsed));
        }
        return parsed;
    }
    get(path, query) {
        return this.request("GET", path, { query });
    }
    post(path, body) {
        return this.request("POST", path, { body });
    }
    put(path, body) {
        return this.request("PUT", path, { body });
    }
    patch(path, body) {
        return this.request("PATCH", path, { body });
    }
    delete(path) {
        return this.request("DELETE", path);
    }
    getToken() {
        return this.token;
    }
}
function formatErrorMessage(status, parsed) {
    if (typeof parsed === "object" && parsed !== null) {
        const err = parsed;
        const parts = [];
        if (err.error)
            parts.push(err.error);
        if (err.message)
            parts.push(err.message);
        let msg = parts.join(": ") || `HTTP ${status}`;
        if (status === 401) {
            msg += " (Check that TIDE_API_TOKEN is a valid, non-expired tide_pat_ token.)";
        }
        else if (status === 403 && (err.required_scope || err.required_scopes?.length)) {
            const req = err.required_scopes?.join(" or ") ?? err.required_scope;
            const has = err.token_scopes?.length ? err.token_scopes.join(", ") : "none";
            msg += ` (Required scope: ${req}; token has: ${has})`;
        }
        return msg;
    }
    return typeof parsed === "string" && parsed ? `HTTP ${status}: ${parsed}` : `HTTP ${status}`;
}
