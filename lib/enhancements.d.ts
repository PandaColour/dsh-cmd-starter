import type { Context } from '@deepseek-ai/cordis';
/** What this invocation applies; appended prompts are already resolved text, in CLI order. */
export interface EnhancementRequest {
    readonly appendPrompts: readonly string[];
    readonly name?: string;
    readonly provider?: string;
    readonly model?: string;
    readonly maxTokens?: number;
    readonly effort?: string;
}
/** Runs after official Agent setup and before its first step. Never owns the run loop. */
export declare function installEnhancements(ctx: Context, options: EnhancementRequest, sessionId?: string): void;
