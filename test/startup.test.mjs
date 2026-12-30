import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import { SystemPrompt } from '@deepseek-ai/dsh-system-prompt'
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
  const resumed = fakeAgent('other')
  ctx.emit('agent/created', { agent: resumed })
  assert.equal(resumed.sections.find(s => s.name === 'cmd-starter-append')?.text, '')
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
  assert.deepEqual(unrelated.sections, [])
  const target = fakeAgent('target')
  listener({ agent: target })
  assert.equal(target.options.maxTokens, 500)
})

// Give DSH the committed sections of an earlier invocation. Its real prompt
// service decides whether the next model request needs a change notice.
async function resumePrompt(previous, appendPrompts) {
  const ctx = new Context()
  const sections = previous === undefined ? [] : [{ name: 'cmd-starter-append', order: 900, text: previous }]
  const state = { sections, complete: false, needsRebuild: false }
  ctx.provide('sessionProjections', { register: () => ({ stateOf: () => state }) })
  await ctx.plugin(SystemPrompt, { includeHarnessIdentity: false })
  const session = { id: 'target', surface: { nodes: [{}] } }
  installEnhancements(ctx, { appendPrompts }, session.id)
  ctx.emit('agent/created', { agent: { ctx, session, model: { current: () => undefined } } })
  const assembly = await ctx.get('systemPrompt').assemble({ session })
  return assembly.systemUpdates(false)
}

test('resuming without prompt flags retracts the previous inline and file instructions', async () => {
  const updates = await resumePrompt('inline\n\nfrom file', [])
  assert.equal(updates.length, 1)
  const { message } = updates[0]
  assert.equal(message.source.sections[0].name, 'cmd-starter-append')
  assert.match(message.content[0].text, /cmd-starter-append no longer apply/)
  assert.equal(message.content[1].text, '')
})

test('resuming without an active extra prompt adds no retraction', async () => {
  assert.deepEqual(await resumePrompt(undefined, []), [])
  assert.deepEqual(await resumePrompt('', []), [])
})

test('resuming with new instructions replaces the previous prompt in one update', async () => {
  const updates = await resumePrompt('previous', ['new {{literal}}', 'from file'])
  assert.equal(updates.length, 1)
  const { message } = updates[0]
  assert.match(message.content[0].text, /replaces .*cmd-starter-append/)
  assert.equal(message.content[1].text, 'new {{literal}}\n\nfrom file')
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
