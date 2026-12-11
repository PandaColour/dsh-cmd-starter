/** Resolve appended prompt sections, reading file-backed ones at invocation time. */
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { AppendedPrompt } from './options.js'

/** How appended prompts are joined into the single injected system-prompt section. */
export const APPEND_PROMPT_SEPARATOR = '\n\n'

/**
 * Turn parsed prompt entries into their text, in command-line order.
 * Files are read as UTF-8 relative to the working directory; a missing or
 * unreadable file, or one containing NUL bytes, rejects the invocation before
 * any Agent is created. Error messages name the path, never the contents.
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
    const path = resolve(entry.path)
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
    texts.push(text)
  }
  return texts
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
