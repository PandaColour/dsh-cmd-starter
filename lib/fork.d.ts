import type { Context } from '@deepseek-ai/cordis';
import type { SessionEvent, SessionSeq as SessionSeqType } from '@deepseek-ai/dsh-session';
/** Exit codes and stable codes of a fork-only invocation. */
export declare const FORK_EXIT_CODES: {
    readonly 'fork/usage': 2;
    readonly 'fork/source-not-found': 3;
    readonly 'fork/unavailable': 4;
    readonly 'fork/at-seq-invalid': 5;
    readonly 'fork/source-busy': 6;
    readonly 'fork/migration-required': 7;
    readonly 'fork/workspace-failed': 8;
    readonly 'fork/failed': 9;
};
export type ForkCode = keyof typeof FORK_EXIT_CODES;
/** A rejected fork. `message` never carries prompt text, chat content, or credentials. */
export declare class ForkError extends Error {
    readonly code: ForkCode;
    readonly exitCode: number;
    constructor(code: ForkCode, message: string);
}
/** What a successful fork created. */
export interface ForkResult {
    readonly sourceSessionId: string;
    readonly sessionId: string;
    readonly atSeq?: number;
}
/**
 * Resolve the omitted-`atSeq` default to the latest completed-turn prefix,
 * including standalone events before the next turn begins. Mirrors the official
 * session controller so both front ends cut at the same boundary.
 */
export declare function latestCompletedPrefixBoundary(events: readonly SessionEvent[]): SessionSeqType | undefined;
/**
 * Create a child Session from the source's persisted prefix.
 * @param ctx - plugin context carrying sessionQuery, sessions and sessionPersistence.
 * @param request - resolved source identity and optional inclusive event cut.
 * @returns the new child identity.
 * @throws {ForkError} with the public fork code and exit status.
 */
export declare function runFork(ctx: Context, request: {
    readonly sessionId: string;
    readonly atSeq?: number;
}): Promise<ForkResult>;
