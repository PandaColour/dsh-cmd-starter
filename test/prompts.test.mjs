import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const { resolveAppendedPrompts } = await import('../lib/prompts.js')

test('resolves file entries in command-line order and keeps inline text verbatim', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cmd-starter-prompts-'))
  try {
    await writeFile(join(dir, 'a.md'), 'alpha\n')
    await writeFile(join(dir, 'b.md'), 'beta {{literal}}')
    const texts = await resolveAppendedPrompts([
      { kind: 'text', text: 'inline' },
      { kind: 'file', path: join(dir, 'a.md') },
      { kind: 'file', path: join(dir, 'b.md') },
    ])
    assert.deepEqual(texts, ['inline', 'alpha\n', 'beta {{literal}}'])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('a missing file rejects with its path and no contents', async () => {
  await assert.rejects(
    resolveAppendedPrompts([{ kind: 'file', path: '/definitely/missing/prompt.md' }]),
    error => {
      assert.match(error.message, /does not exist/)
      assert.match(error.message, /\/definitely\/missing\/prompt\.md/)
      return true
    },
  )
})

test('a file containing NUL bytes is refused as non-text', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cmd-starter-prompts-'))
  try {
    await writeFile(join(dir, 'binary'), 'a\u0000b')
    await assert.rejects(resolveAppendedPrompts([{ kind: 'file', path: join(dir, 'binary') }]), /not a UTF-8 text file/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
