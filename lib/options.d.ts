/** Extract only the plugin's additions. Official options remain the official parser's job. */
export interface ExtraOptions {
    appendPrompts: string[];
    continueLatest: boolean;
    name?: string;
    provider?: string;
    model?: string;
    maxTokens?: number;
    effort?: string;
}
export declare class InvocationError extends Error {
    readonly json: boolean;
    constructor(message: string, json: boolean);
}
export declare function extractOptions(input: readonly string[]): {
    argv: string[];
    options: ExtraOptions;
    json: boolean;
    help: boolean;
    sessionValueIndexes: number[];
};
