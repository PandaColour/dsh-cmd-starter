import type { AppendedPrompt } from './options.js';
/** How appended prompts are joined into the single injected system-prompt section. */
export declare const APPEND_PROMPT_SEPARATOR = "\n\n";
/**
 * Turn parsed prompt entries into their text, in command-line order.
 * Files are read as UTF-8 relative to the working directory; a missing or
 * unreadable file, or one containing NUL bytes, rejects the invocation before
 * any Agent is created. Error messages name the path, never the contents.
 * @param entries - parsed `--append-prompt` and `--append-prompt-file` values.
 * @returns one text per entry, in the same order.
 */
export declare function resolveAppendedPrompts(entries: readonly AppendedPrompt[]): Promise<string[]>;
