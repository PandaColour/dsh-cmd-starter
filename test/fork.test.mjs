import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildForkCreation } from '@deepseek-ai/dsh-session-data'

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

function context(events, { persistedEventCount, fail } = {}) {
  const writes = { events: [], closed: 0, flushed: 0, created: 0, disposed: 0 }
  const persistence = { stat: async () => ({ formatStatus: 'current' }) }
  const data = {
    header: { id: 'source', cwd: '/tmp/work' },
    persistedEventCount,
    snapshotEvents: () => events,
    readEvents: async (from, to) => events.slice(from, to),
    async fork(id, options) {
      writes.created++
      if (fail === 'fork') throw new Error('fork failed')
      const creation = buildForkCreation(this, id, options)
      writes.header = creation.header
      writes.inherited = creation.options.inheritedEventCount
      writes.parentSource = creation.options.parentSource
      writes.events = creation.options.seed
      return {
        async flush() {
          writes.flushed++
          if (fail === 'flush') throw new Error('flush failed')
        },
        async close() {
          writes.closed++
          if (fail === 'close') throw new Error('close failed')
        },
      }
    },
  }
  const ctx = {
    sessions: { get: () => undefined },
    sessionQuery: {
      observeSession: async () => ({
        header: data.header, events, data, persistedEventCount, cursor: events.length - 1,
        [Symbol.dispose]() { writes.disposed++ },
      }),
    },
    get: name => (name === 'sessionPersistence' ? persistence : undefined),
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
  assert.equal(writes.header.isSeeded, true)
  assert.equal(writes.header.cwd, '/tmp/work')
  assert.equal(writes.header.parentSession, undefined)
  assert.equal(writes.parentSource.endSeq, 5)
  assert.equal(writes.parentSource.sessionId, 'source')
  assert.equal(writes.header.id, result.sessionId)
  assert.equal(writes.flushed, 1)
  assert.equal(writes.closed, 1)
  assert.equal(writes.disposed, 1)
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

test('the default boundary ignores the synthetic end of an interrupted turn', async () => {
  const events = [...closedTurnLog(),
    { type: 'turn/start', seq: 5, time: 6, data: {} },
    { type: 'turn/end', seq: 6, time: 7, data: { reason: 'interrupted' } },
  ]
  const { ctx, writes } = context(events, { persistedEventCount: 6 })
  await runFork(ctx, { sessionId: 'source' })
  assert.equal(writes.inherited, 5)
  assert.equal(writes.disposed, 1)
})

test('a synthetic end is neither a completed first turn nor a valid explicit cut', async () => {
  const { ctx, writes } = context(closedTurnLog(), { persistedEventCount: 4 })
  await assert.rejects(runFork(ctx, { sessionId: 'source' }), { code: 'fork/unavailable' })
  await assert.rejects(runFork(ctx, { sessionId: 'source', atSeq: 4 }), { code: 'fork/at-seq-invalid' })
  assert.equal(writes.created, 0)
  assert.equal(writes.disposed, 2)
})

for (const fail of ['fork', 'flush', 'close']) {
  test(`a ${fail} failure releases the source and any child without retrying`, async () => {
    const { ctx, writes } = context(closedTurnLog(), { fail })
    await assert.rejects(runFork(ctx, { sessionId: 'source' }), {
      code: 'fork/failed', exitCode: 9, message: new RegExp(`${fail} failed`),
    })
    assert.equal(writes.created, 1)
    assert.equal(writes.closed, fail === 'fork' ? 0 : 1)
    assert.equal(writes.disposed, 1)
  })
}
