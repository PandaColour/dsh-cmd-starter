import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import { apply, inject } from '../lib/startup.js'
import { installEnhancements } from '../lib/enhancements.js'

test('publishes official startup service without altering the parent argv', async () => {
  const ctx = new Context()
  const args = ['--json', '--append-prompt', 'brief', '--max-tokens', '4096', '--permission-mode', 'workspace-write', '--approval-policy', 'never', '--add-dir', '/tmp', 'task']
  ctx.provide('cmdlineArgs', { get: () => args })
  const exits = []
  ctx.provide('appExit', code => exits.push(code))
  if (!ctx.get('sessionQuery')) ctx.provide('sessionQuery', { listSessions: async () => [] })
  if (!ctx.get('sessionPersistence')) ctx.provide('sessionPersistence', { stat: async () => undefined })
  if (!ctx.get('sessions')) ctx.provide('sessions', { get: () => undefined })
  await ctx.plugin({ inject, apply })
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(exits, [])
  assert.deepEqual(ctx.get('cmdlineArgs').get(), args)
  assert.deepEqual(ctx.get('headlessStartup'), {
    task: 'task', sessionId: undefined, json: true,
    permissionMode: 'workspace-write', approvalPolicy: 'never', additionalWritableRoots: ['/tmp'],
  })
})

test('continue chooses the newest root session and leaves cwd validation to official headless', async () => {
  const ctx = new Context()
  ctx.provide('cmdlineArgs', { get: () => ['-c', 'task'] })
  ctx.provide('sessionQuery', { listSessions: async () => [
    { header: { id: 'child', origin: 'subagent', cwd: process.cwd() } },
    { header: { id: 'other', cwd: '/elsewhere' } },
    { header: { id: 'wanted', cwd: process.cwd() } },
  ] })
  const exits = []
  ctx.provide('appExit', code => exits.push(code))
  if (!ctx.get('sessionQuery')) ctx.provide('sessionQuery', { listSessions: async () => [] })
  if (!ctx.get('sessionPersistence')) ctx.provide('sessionPersistence', { stat: async () => undefined })
  if (!ctx.get('sessions')) ctx.provide('sessions', { get: () => undefined })
  await ctx.plugin({ inject, apply })
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(exits, [])
  assert.equal(ctx.get('headlessStartup').sessionId, 'other')
})

function fakeAgent(id, origin) {
  const sections = []
  let selected = { provider: 'default', model: 'old' }
  return {
    session: { id, header: { origin } }, options: {}, sections,
    model: { current: () => selected, select: value => { selected = value } },
    ctx: { get: () => ({ section: value => sections.push(value) }) },
  }
}

test('enhancements change only the run root before its first request', () => {
  let listener
  const ctx = { get: () => undefined, on: (event, callback) => { assert.equal(event, 'agent/created'); listener = callback } }
  installEnhancements(ctx, { appendPrompts: ['one', 'two'], continueLatest: false, provider: 'p', model: 'm', effort: 'high', maxTokens: 1234 })
  const child = fakeAgent('child', 'subagent')
  listener({ agent: child })
  assert.deepEqual(child.options, {})
  const root = fakeAgent('root')
  listener({ agent: root })
  assert.equal(root.options.maxTokens, 1234)
  assert.deepEqual(root.model.current(), { provider: 'p', model: 'm', reasoningEffort: 'high' })
  assert.equal(root.sections[0].text, 'one\n\ntwo')
  const later = fakeAgent('later')
  listener({ agent: later })
  assert.deepEqual(later.options, {})
})

test('explicit resume enhances only the matching session', () => {
  let listener
  installEnhancements({ get: () => undefined, on: (_event, callback) => { listener = callback } }, { appendPrompts: [], continueLatest: false, maxTokens: 500 }, 'target')
  const unrelated = fakeAgent('other')
  listener({ agent: unrelated })
  assert.deepEqual(unrelated.options, {})
  const target = fakeAgent('target')
  listener({ agent: target })
  assert.equal(target.options.maxTokens, 500)
})

test('literal template text survives the official prompt renderer', async () => {
  const { renderPrompt } = await import('@deepseek-ai/dsh-system-prompt')
  let listener
  installEnhancements({ get: () => undefined, on: (_e, cb) => { listener = cb } }, { appendPrompts: ['Generate a Jinja template using {{user_name}}.'], continueLatest: false })
  const root = fakeAgent('literal')
  listener({ agent: root })
  assert.equal(root.sections[0].interpolate, false)
  assert.equal(renderPrompt({ sections: root.sections, contexts: [], variables: {} }), 'Generate a Jinja template using {{user_name}}.')
})

test('restores configured effort when a later invocation omits its override', () => {
  for (const configuredEffort of [undefined, 'max']) {
    let listener
    const ctx = {
      on: (_e, cb) => { listener = cb },
      get: () => ({ currentSelection: () => ({ provider: 'default', model: 'old', reasoningEffort: configuredEffort }) }),
    }
    installEnhancements(ctx, { appendPrompts: [], continueLatest: false })
    const root = fakeAgent('resumed')
    root.model.select({ provider: 'default', model: 'old', reasoningEffort: 'high' })
    listener({ agent: root })
    assert.equal(root.model.current().reasoningEffort, configuredEffort)
  }
})
