export declare function jsonResult(data: unknown): {
    content: {
        type: "text";
        text: string;
    }[];
};
export declare function errorResult(error: unknown): {
    isError: boolean;
    content: {
        type: "text";
        text: string;
    }[];
};
export declare function runTool(fn: () => Promise<unknown>): Promise<{
    content: {
        type: "text";
        text: string;
    }[];
}>;
