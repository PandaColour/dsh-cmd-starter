/** Resolve appended prompt sections, reading file-backed ones at invocation time. */
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { posix, win32 } from 'node:path'
import type { AppendedPrompt } from './options.js'

/** How appended prompts are joined into the single injected system-prompt section. */
export const APPEND_PROMPT_SEPARATOR = '\n\n'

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
export function resolvePromptPath(
  input: string,
  cwd: string = process.cwd(),
  platform: NodeJS.Platform = process.platform,
  home: string = homedir(),
): string {
  const path = platform === 'win32' ? win32 : posix
  const expanded = expandHome(input, home, path.sep)
  return path.resolve(cwd, expanded)
}

/** Expand only a leading `~` segment; `~user` stays literal, as in POSIX shells. */
function expandHome(input: string, home: string, separator: string): string {
  if (input !== '~' && !input.startsWith('~/') && !input.startsWith('~\\')) return input
  const base = home.replace(/[\\/]+$/u, '')
  if (input === '~') return base
  // Accept either separator after `~` so a path pasted from another platform
  // still reaches home; only this shortcut is normalized.
  const rest = input.slice(2).split(/[\\/]+/u).filter(segment => segment !== '')
  return [base, ...rest].join(separator)
}

/**
 * Make a file's text behave the same on every platform: drop a UTF-8 BOM
 * (Windows editors add one) and normalize CRLF/CR to LF. Inline
 * `--append-prompt` text is never rewritten.
 * @param text - the decoded file contents.
 * @returns the normalized prompt text.
 */
export function normalizePromptText(text: string): string {
  return text.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n')
}

/**
 * Turn parsed prompt entries into their text, in command-line order.
 * Files are read as UTF-8 relative to the working directory; a missing or
 * unreadable file, or one containing NUL bytes, rejects the invocation before
 * any Agent is created. Error messages quote the path as typed, never the
 * contents.
 * @param entries - parsed `--append-prompt` and `--append-prompt-file` values.
 * @returns one text per entry, in the same order.
 */
export async function resolveAppendedPrompts(entries: readonly AppendedPrompt[]): Promise<string[]> {
  const texts: string[] = []
  for (const entry of entries) {
    if (entry.kind === 'text') {
      texts.push(entry.text)
      continue
    }
    const path = resolvePromptPath(entry.path)
    let text: string
    try {
      text = await readFile(path, 'utf8')
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | null)?.code
      throw new Error(code === 'ENOENT'
        ? `--append-prompt-file ${JSON.stringify(entry.path)} does not exist`
        : `cannot read --append-prompt-file ${JSON.stringify(entry.path)}: ${messageOf(error)}`)
    }
    if (text.includes('\u0000')) {
      throw new Error(`--append-prompt-file ${JSON.stringify(entry.path)} is not a UTF-8 text file`)
    }
    texts.push(normalizePromptText(text))
  }
  return texts
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
