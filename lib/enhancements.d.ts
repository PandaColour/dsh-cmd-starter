import type { Context } from '@deepseek-ai/cordis';
import type { ExtraOptions } from './options.js';
/** Runs after official Agent setup and before its first step. Never owns the run loop. */
export declare function installEnhancements(ctx: Context, options: ExtraOptions, sessionId?: string): void;
