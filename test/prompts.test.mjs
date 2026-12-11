import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const { resolveAppendedPrompts, resolvePromptPath, normalizePromptText } = await import('../lib/prompts.js')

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

test("resolves paths with each platform's separators, drives and roots", () => {
  const win = (input, cwd = 'C:\\work') => resolvePromptPath(input, cwd, 'win32', 'C:\\Users\\me')
  const nix = (input, cwd = '/work') => resolvePromptPath(input, cwd, 'linux', '/home/me')

  assert.equal(win('docs\\a.md'), 'C:\\work\\docs\\a.md')
  assert.equal(win('docs/a.md'), 'C:\\work\\docs\\a.md')
  assert.equal(win('C:/Users/me/a.md'), 'C:\\Users\\me\\a.md')
  assert.equal(win('\\\\server\\share\\a.md'), '\\\\server\\share\\a.md')
  assert.equal(win('~\\notes.md'), 'C:\\Users\\me\\notes.md')
  assert.equal(win('~/notes.md'), 'C:\\Users\\me\\notes.md')
  assert.equal(win('~'), 'C:\\Users\\me')

  assert.equal(nix('docs/a.md'), '/work/docs/a.md')
  assert.equal(nix('/tmp/a.md'), '/tmp/a.md')
  assert.equal(nix('~/notes.md'), '/home/me/notes.md')
  // `~user` is not expanded, matching POSIX shells.
  assert.equal(nix('~user/a.md'), '/work/~user/a.md')
  // A Windows path is an ordinary relative POSIX name, not a drive path.
  assert.equal(nix('C:\\tmp\\a.md'), '/work/C:\\tmp\\a.md')
})

test('normalizes BOM and line endings only for file-backed prompts', async () => {
  assert.equal(normalizePromptText('\uFEFFalpha\r\nbeta\rgamma\n'), 'alpha\nbeta\ngamma\n')
  const dir = await mkdtemp(join(tmpdir(), 'cmd-starter-prompts-'))
  try {
    await writeFile(join(dir, 'crlf.md'), '\uFEFFone\r\ntwo\r\n')
    const texts = await resolveAppendedPrompts([
      { kind: 'text', text: 'inline\r\nkept' },
      { kind: 'file', path: join(dir, 'crlf.md') },
    ])
    assert.deepEqual(texts, ['inline\r\nkept', 'one\ntwo\n'])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
