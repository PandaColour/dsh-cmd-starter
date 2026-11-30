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
  assert.deepEqual(result.options, { appendPrompts: ['one', 'two'], continueLatest: false, name: 'review', provider: 'p', model: 'm', effort: 'high', maxTokens: 8192 })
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
