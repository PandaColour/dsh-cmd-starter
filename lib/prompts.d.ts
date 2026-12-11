import type { AppendedPrompt } from './options.js';
/** How appended prompts are joined into the single injected system-prompt section. */
export declare const APPEND_PROMPT_SEPARATOR = "\n\n";
/**
 * Resolve a user-supplied prompt path the way the platform's own tools would.
 *
 * - POSIX paths resolve against `cwd` with `/`.
 * - Windows paths accept both `\` and `/`, drive letters, UNC roots, and
 *   drive-relative forms; `win32.resolve` handles them.
 * - A leading `~`, `~/`, or `~\` expands to the user's home directory, because
 *   cmd.exe and PowerShell pass `~` through to the program unexpanded.
 * @param input - the path exactly as typed on the command line.
 * @param cwd - working directory used for relative paths.
 * @param platform - `process.platform`, injectable for tests.
 * @param home - the user's home directory.
 * @returns an absolute path for the current platform.
 */
export declare function resolvePromptPath(input: string, cwd?: string, platform?: NodeJS.Platform, home?: string): string;
/**
 * Make a file's text behave the same on every platform: drop a UTF-8 BOM
 * (Windows editors add one) and normalize CRLF/CR to LF. Inline
 * `--append-prompt` text is never rewritten.
 * @param text - the decoded file contents.
 * @returns the normalized prompt text.
 */
export declare function normalizePromptText(text: string): string;
/**
 * Turn parsed prompt entries into their text, in command-line order.
 * Files are read as UTF-8 relative to the working directory; a missing or
 * unreadable file, or one containing NUL bytes, rejects the invocation before
 * any Agent is created. Error messages quote the path as typed, never the
 * contents.
 * @param entries - parsed `--append-prompt` and `--append-prompt-file` values.
 * @returns one text per entry, in the same order.
 */
export declare function resolveAppendedPrompts(entries: readonly AppendedPrompt[]): Promise<string[]>;
