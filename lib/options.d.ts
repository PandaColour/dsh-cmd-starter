/** One appended prompt section, in command-line order: inline text or a file path. */
export type AppendedPrompt = {
    readonly kind: 'text';
    readonly text: string;
} | {
    readonly kind: 'file';
    readonly path: string;
};
/** Extract only the plugin's additions. Official options remain the official parser's job. */
export interface ExtraOptions {
    appendPrompts: AppendedPrompt[];
    continueLatest: boolean;
    fork: boolean;
    atSeq?: number;
    name?: string;
    provider?: string;
    model?: string;
    maxTokens?: number;
    effort?: string;
}
/** A rejected invocation. Fork-mode rejections carry the public `fork/usage` code and exit 2. */
export declare class InvocationError extends Error {
    readonly json: boolean;
    readonly code: string;
    readonly exitCode: number;
    constructor(message: string, json: boolean, code?: string, exitCode?: number);
}
export declare function extractOptions(input: readonly string[]): {
    argv: string[];
    options: ExtraOptions;
    json: boolean;
    help: boolean;
    sessionValueIndexes: number[];
};
