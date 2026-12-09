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
export declare class TideApiError extends Error {
    readonly status: number;
    readonly body: TideApiErrorBody | string;
    constructor(status: number, body: TideApiErrorBody | string, message: string);
}
export type QueryParams = Record<string, string | number | boolean | undefined | null>;
export declare class TideClient {
    private readonly baseUrl;
    private readonly token;
    private readonly fetchFn;
    constructor(config: TideClientConfig);
    request<T = unknown>(method: string, path: string, options?: {
        query?: QueryParams;
        body?: unknown;
    }): Promise<T>;
    get<T = unknown>(path: string, query?: QueryParams): Promise<T>;
    post<T = unknown>(path: string, body?: unknown): Promise<T>;
    put<T = unknown>(path: string, body?: unknown): Promise<T>;
    patch<T = unknown>(path: string, body?: unknown): Promise<T>;
    delete<T = unknown>(path: string): Promise<T>;
    getToken(): string;
}
