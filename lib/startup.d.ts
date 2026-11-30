/** Thin argument adapter. The official headless parser, runner and JSON stream stay in charge. */
import type { Context } from '@deepseek-ai/cordis';
export declare const name = "cmd-startup";
export declare const inject: string[];
export declare function apply(ctx: Context): Promise<void>;
