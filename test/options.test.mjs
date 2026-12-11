import assert from 'node:assert/strict'
import { test } from 'node:test'

const implementation = await import('../lib/options.js').catch(() => ({}))
const extract = (...args) => {
  assert.equal(typeof implementation.extractOptions, 'function', 'plugin must delegate official flags through an options adapter')
  return implementation.extractOptions(...args)
}

test('passes official JSON, permissions, stdin and session flags through unchanged', () => {
  const argv = ['--json', '--session-id', 'session-1', '--permission-mode', 'workspace-write', '--approval-policy', 'never', '--add-dir', '/tmp', '-']
  assert.deepEqual(extract(argv).argv, argv)
})
test('extracts only plugin additions, including repeatable prompts and equals syntax', () => {
  const result = extract(['--json', '--name=review', '--append-prompt', 'one', '--append-prompt=two', '--provider', 'p', '--model=m', '--effort', 'high', '--max-tokens=8192', 'task'])
  assert.deepEqual(result.argv, ['--json', 'task'])
  assert.deepEqual(result.options, {
    appendPrompts: [{ kind: 'text', text: 'one' }, { kind: 'text', text: 'two' }],
    continueLatest: false, fork: false, name: 'review', provider: 'p', model: 'm', effort: 'high', maxTokens: 8192,
  })
})
test('does not consume option-looking official operands or literals after --', () => {
  const argv = ['--session-id', '--name', '--add-dir', '/tmp', '--', '--model', 'literal', '--json']
  assert.deepEqual(extract(argv).argv, argv)
  assert.equal(extract(argv).json, false)
})
test('an appended prompt that says --json does not request JSON errors', () => {
  assert.equal(extract(['--append-prompt', '--json', 'task']).json, false)
})
test('removed resume is forwarded for official unknown-option rejection', () => {
  assert.deepEqual(extract(['--resume', 'old', 'task']).argv, ['--resume', 'old', 'task'])
})
test('supports continue shorthand', () => {
  assert.equal(extract(['-c', 'task']).options.continueLatest, true)
})
test('rejects unsafe or invalid output token caps', () => {
  for (const value of ['0', '-1', '1.5', 'NaN', 'Infinity', '9007199254740992']) {
    assert.throws(() => extract(['--max-tokens', value, 'task']), /positive safe integer/)
  }
})
test('rejects empty names and missing option operands', () => {
  assert.throws(() => extract(['--name= ']), /non-empty/)
  assert.throws(() => extract(['--model']), /requires a value/)
  assert.throws(() => extract(['--name', '--json']), /requires a value/)
})
test('rejects continue and explicit session-id together', () => {
  assert.throws(() => extract(['-c', '--session-id=s', 'task']), /mutually exclusive/)
})

const { InvocationError } = await import('../lib/options.js')

const rejection = (args, code = 'fork/usage', exitCode = 2) => error => {
  assert.ok(error instanceof InvocationError, `expected InvocationError, got ${String(error)}`)
  assert.equal(error.code, code)
  assert.equal(error.exitCode, exitCode)
  return true
}

test('fork-only mode keeps the session pair and the event cut', () => {
  const result = extract(['--json', '--fork', '--session-id', 'source', '--at-seq', '12'])
  assert.deepEqual(result.argv, ['--json', '--session-id', 'source'])
  assert.equal(result.json, true)
  assert.equal(result.options.fork, true)
  assert.equal(result.options.atSeq, 12)
  assert.equal(extract(['--fork', '--session-id=source', '--at-seq=0']).options.atSeq, 0)
})

test('fork-only mode rejects a task body and unrelated flags', () => {
  assert.throws(() => extract(['--fork', '--session-id', 'source', 'do work']), rejection([]))
  assert.throws(() => extract(['--fork', '--session-id', 'source', '--permission-mode', 'never']), rejection([]))
  assert.throws(() => extract(['--fork', '--session-id', 'source', '--append-prompt', 'x']), rejection([]))
  assert.throws(() => extract(['--fork', '--session-id', 'source', '--name', 'alias']), rejection([]))
  assert.throws(() => extract(['--fork', '--session-id', 'source', '-c']), rejection([]))
  assert.throws(() => extract(['--fork']), rejection([]))
  assert.throws(() => extract(['--fork', '--session-id', 'a', '--session-id', 'b']), rejection([]))
  assert.throws(() => extract(['--fork=true', '--session-id', 'a']), rejection([]))
})

test('at-seq is fork-only and must be a non-negative integer', () => {
  assert.throws(() => extract(['--at-seq', '3', '--session-id', 'a', 'task']), rejection([]))
  assert.throws(() => extract(['--fork', '--session-id', 'a', '--at-seq', '-1']), rejection([]))
  assert.throws(() => extract(['--fork', '--session-id', 'a', '--at-seq', '1.5']), rejection([]))
  assert.throws(() => extract(['--fork', '--session-id', 'a', '--at-seq']), rejection([]))
})

test('at-seq rejects empty, signed, fractional and exponent forms', () => {
  for (const bad of ['', ' ', '+5', '-0.5', '1e3', '0x10', 'abc', '1.0', '99999999999999999999']) {
    assert.throws(() => extract([`--at-seq=${bad}`, '--fork', '--session-id', 'a']), rejection([]), JSON.stringify(bad))
  }
  assert.equal(extract(['--at-seq=0', '--fork', '--session-id', 'a']).options.atSeq, 0)
  assert.equal(extract(['--at-seq', '7', '--fork', '--session-id', 'a']).options.atSeq, 7)
})

test('fork with a missing at-seq value reports the value and never reaches a session', () => {
  assert.throws(() => extract(['--fork', '--at-seq']), error => {
    assert.equal(error.code, 'fork/usage')
    assert.equal(error.exitCode, 2)
    assert.match(error.message, /--at-seq requires a value/)
    return true
  })
  assert.throws(() => extract(['--fork', '--at-seq', '--json']), rejection([]))
})

test('append-prompt-file keeps command-line order with inline prompts', () => {
  const result = extract(['--append-prompt', 'first', '--append-prompt-file', 'notes.md', '--append-prompt=last'])
  assert.deepEqual(result.options.appendPrompts, [
    { kind: 'text', text: 'first' },
    { kind: 'file', path: 'notes.md' },
    { kind: 'text', text: 'last' },
  ])
  assert.deepEqual(result.argv, [])
  assert.throws(() => extract(['--append-prompt-file=', 'task']), error => {
    assert.equal(error.code, 'usage')
    assert.equal(error.exitCode, 1)
    assert.match(error.message, /non-empty path/)
    return true
  })
})

test('fork-only mode rejects file-backed prompts too', () => {
  assert.throws(() => extract(['--fork', '--session-id', 'a', '--append-prompt-file', 'x']), rejection([]))
})
