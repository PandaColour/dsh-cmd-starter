import assert from 'node:assert/strict'
import { test } from 'node:test'

const { runFork, latestCompletedPrefixBoundary, ForkError } = await import('../lib/fork.js')
const { SessionQueryError } = await import('@deepseek-ai/dsh-session-query')

/** A small closed-turn log: user prompt, turn, answer, turn end. */
function closedTurnLog() {
  return [
    { type: 'session/init', seq: 0, time: 1, data: {} },
    { type: 'user/message', seq: 1, time: 2, data: { message: { content: [{ type: 'text', text: 'hello' }] } } },
    { type: 'turn/start', seq: 2, time: 3, data: {} },
    { type: 'assistant/message', seq: 3, time: 4, data: { message: { content: [{ type: 'text', text: 'hi' }] } } },
    { type: 'turn/end', seq: 4, time: 5, data: { reason: 'stop' } },
  ]
}

function context(events, overrides = {}) {
  const writes = { events: [], inherited: undefined, closed: 0, created: 0 }
  const persistence = {
    stat: async () => ({ formatStatus: 'current' }),
    create: async (header, options) => {
      writes.created++
      writes.header = header
      writes.inherited = options?.inheritedEventCount
      return {
        append: async batch => { writes.events.push(...batch) },
        flush: async () => {},
        close: async () => { writes.closed++ },
      }
    },
  }
  const ctx = {
    sessions: {
      get: () => undefined,
      prepare: (id, options) => {
        writes.prepared = options
        return { header: { id, isSeeded: true, cwd: '/tmp/work' } }
      },
    },
    sessionQuery: {
      observeSession: async () => ({
        header: { cwd: '/tmp/work' },
        events,
        [Symbol.dispose]() {},
      }),
    },
    get: name => (name === 'sessionPersistence' ? persistence : undefined),
    ...overrides,
  }
  return { ctx, writes, persistence }
}

test('fork copies the latest completed turn and writes a standalone child', async () => {
  const { ctx, writes } = context(closedTurnLog())
  const result = await runFork(ctx, { sessionId: 'source' })
  assert.equal(result.sourceSessionId, 'source')
  assert.match(result.sessionId, /^session-[0-9a-f-]{36}$/)
  assert.equal(result.atSeq, undefined)
  // Prefix through turn/end, then the inherited marker.
  assert.deepEqual(writes.events.map(event => event.type), [
    'session/init', 'user/message', 'turn/start', 'assistant/message', 'turn/end', 'session/end-seed',
  ])
  assert.deepEqual(writes.events.at(-1).data, { inherited: true })
  assert.equal(writes.inherited, 5)
  assert.equal(writes.prepared.inheritedEventCount, 5)
  assert.equal(writes.prepared.meta.isSeeded, true)
  assert.equal(writes.prepared.meta.cwd, '/tmp/work')
  assert.equal(writes.prepared.meta.parentSession, undefined)
  assert.equal(writes.closed, 1)
})

test('explicit at-seq truncates inclusively and is echoed', async () => {
  const { ctx, writes } = context(closedTurnLog())
  const result = await runFork(ctx, { sessionId: 'source', atSeq: 3 })
  assert.equal(result.atSeq, 3)
  // The cut opens a turn, so the seed closes it after the inherited marker.
  assert.deepEqual(writes.events.map(event => event.seq), [0, 1, 2, 3, 4, 5])
  assert.equal(writes.events[4].type, 'session/end-seed')
  assert.equal(writes.inherited, 4)
  assert.ok(writes.events.slice(0, 4).every(event => event.seq === writes.events.indexOf(event)))
})

test('an out-of-range at-seq fails without creating a child', async () => {
  const { ctx, writes } = context(closedTurnLog())
  await assert.rejects(runFork(ctx, { sessionId: 'source', atSeq: 9 }), error => {
    assert.ok(error instanceof ForkError)
    assert.equal(error.code, 'fork/at-seq-invalid')
    assert.equal(error.exitCode, 5)
    return true
  })
  assert.equal(writes.created, 0)
})

test('a source without a completed turn is unavailable', async () => {
  const events = closedTurnLog().slice(0, 4)
  const { ctx, writes } = context(events)
  await assert.rejects(runFork(ctx, { sessionId: 'source' }), error => {
    assert.equal(error.code, 'fork/unavailable')
    assert.equal(error.exitCode, 4)
    return true
  })
  assert.equal(writes.created, 0)
})

test('a missing source reports source-not-found', async () => {
  const { ctx } = context([])
  ctx.sessionQuery.observeSession = async () => {
    throw new SessionQueryError('missing', 'SESSION_QUERY_SESSION_NOT_FOUND')
  }
  await assert.rejects(runFork(ctx, { sessionId: 'nope' }), error => {
    assert.equal(error.code, 'fork/source-not-found')
    assert.equal(error.exitCode, 3)
    return true
  })
})

test('a source needing migration is refused before opening it', async () => {
  const { ctx, writes, persistence } = context(closedTurnLog())
  persistence.stat = async () => ({ formatStatus: 'migration-required' })
  await assert.rejects(runFork(ctx, { sessionId: 'source' }), error => {
    assert.equal(error.code, 'fork/migration-required')
    assert.equal(error.exitCode, 7)
    return true
  })
  assert.equal(writes.created, 0)
})

test('the default boundary stops before the next turn and keeps standalone tails', () => {
  const events = [
    ...closedTurnLog(),
    { type: 'session/title', seq: 5, time: 6, data: {} },
    { type: 'user/message', seq: 6, time: 7, data: {}, surfaceOp: 'append' },
    { type: 'turn/start', seq: 7, time: 8, data: {} },
  ]
  assert.equal(Number(latestCompletedPrefixBoundary(events)), 5)
})

test('an eventless source never yields a child', async () => {
  const first = context([])
  await assert.rejects(runFork(first.ctx, { sessionId: 'empty' }), error => {
    assert.equal(error.code, 'fork/unavailable')
    assert.equal(error.exitCode, 4)
    return true
  })
  assert.equal(first.writes.created, 0)

  const second = context([])
  await assert.rejects(runFork(second.ctx, { sessionId: 'empty', atSeq: 0 }), error => {
    assert.equal(error.code, 'fork/at-seq-invalid')
    assert.equal(error.exitCode, 5)
    return true
  })
  assert.equal(second.writes.created, 0)
})
