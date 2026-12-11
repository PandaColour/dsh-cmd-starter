/**
 * Fork-only command: copy an exact inclusive event prefix of a stored Session
 * into a new standalone Session without resuming the source, driving an Agent,
 * or appending anything to the source log.
 *
 * The source is read through `sessionQuery.observeSession`, whose cold path is a
 * read-only persistence read. Persistence readers never take the writer's
 * lease, so this works while another process is still running the source turn.
 */
import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import { SessionLogOffset, SessionSeq } from '@deepseek-ai/dsh-session'
import type { SessionEvent, SessionId, SessionSeq as SessionSeqType } from '@deepseek-ai/dsh-session'
import { buildForkSeed } from '@deepseek-ai/dsh-session/fork'
import { SessionQueryError } from '@deepseek-ai/dsh-session-query'
import type {} from '@deepseek-ai/dsh-session-query'
import type {} from '@deepseek-ai/dsh-session-persistence'

/** Exit codes and stable codes of a fork-only invocation. */
export const FORK_EXIT_CODES = {
  'fork/usage': 2,
  'fork/source-not-found': 3,
  'fork/unavailable': 4,
  'fork/at-seq-invalid': 5,
  'fork/source-busy': 6,
  'fork/migration-required': 7,
  'fork/workspace-failed': 8,
  'fork/failed': 9,
} as const

export type ForkCode = keyof typeof FORK_EXIT_CODES

/** A rejected fork. `message` never carries prompt text, chat content, or credentials. */
export class ForkError extends Error {
  readonly exitCode: number

  constructor(readonly code: ForkCode, message: string) {
    super(message)
    this.name = 'ForkError'
    this.exitCode = FORK_EXIT_CODES[code]
  }
}

/** What a successful fork created. */
export interface ForkResult {
  readonly sourceSessionId: string
  readonly sessionId: string
  readonly atSeq?: number
}

/**
 * Resolve the omitted-`atSeq` default to the latest completed-turn prefix,
 * including standalone events before the next turn begins. Mirrors the official
 * session controller so both front ends cut at the same boundary.
 */
export function latestCompletedPrefixBoundary(events: readonly SessionEvent[]): SessionSeqType | undefined {
  let lastTurnEnd: SessionEvent | undefined
  for (let index = events.length - 1; index >= 0; index--) {
    if (events[index]?.type === 'turn/end') { lastTurnEnd = events[index]; break }
  }
  if (lastTurnEnd === undefined) return undefined
  let boundary = lastTurnEnd.seq
  for (let index = boundary + 1; index < events.length; index++) {
    const next = events[index]
    if (next.type === 'turn/start' || (next.type === 'user/message' && next.surfaceOp === 'append')
      || next.type === 'agent/inbox/spliced') break
    boundary = next.seq
  }
  return boundary
}

/**
 * Create a child Session from the source's persisted prefix.
 * @param ctx - plugin context carrying sessionQuery, sessions and sessionPersistence.
 * @param request - resolved source identity and optional inclusive event cut.
 * @returns the new child identity.
 * @throws {ForkError} with the public fork code and exit status.
 */
export async function runFork(
  ctx: Context,
  request: { readonly sessionId: string; readonly atSeq?: number },
): Promise<ForkResult> {
  const persistence = ctx.get('sessionPersistence')
  if (persistence === undefined) {
    throw new ForkError('fork/failed', 'session persistence is not mounted in this profile')
  }
  const sourceId = request.sessionId as SessionId

  // A migration would need write access to the source; refuse instead of opening it.
  if (ctx.sessions.get(sourceId) === undefined) {
    let stored
    try {
      stored = await persistence.stat(sourceId)
    } catch (error) {
      throw new ForkError('fork/failed', `cannot inspect session "${request.sessionId}": ${messageOf(error)}`)
    }
    if (stored?.formatStatus === 'migration-required') {
      throw new ForkError(
        'fork/migration-required',
        `session "${request.sessionId}" needs a format migration before it can be forked`,
      )
    }
  }

  let observation
  try {
    observation = await ctx.sessionQuery.observeSession(sourceId, { projectionMode: 'none' })
  } catch (error) {
    if (error instanceof SessionQueryError && error.code === 'SESSION_QUERY_SESSION_NOT_FOUND') {
      throw new ForkError('fork/source-not-found', `session "${request.sessionId}" not found`)
    }
    throw new ForkError('fork/failed', `fork source unavailable: ${messageOf(error)}`)
  }

  const events = observation.events
  const boundary = request.atSeq === undefined
    ? latestCompletedPrefixBoundary(events)
    : SessionSeq(request.atSeq)
  if (boundary === undefined) {
    throw new ForkError('fork/unavailable', `session "${request.sessionId}" has no completed turn to fork from`)
  }
  const cut = Number(boundary)
  if (events[cut]?.seq !== boundary) {
    const last = events.at(-1)?.seq
    throw new ForkError(
      'fork/at-seq-invalid',
      `event ${String(request.atSeq)} does not exist in session "${request.sessionId}" (last seq: ${String(last ?? 'none')})`,
    )
  }

  const seed = buildForkSeed(events, boundary)
  const childId = `session-${randomUUID()}` as SessionId
  const inherited = SessionLogOffset(cut + 1)

  let prepared
  try {
    prepared = ctx.sessions.prepare(childId, {
      seed,
      inheritedEventCount: inherited,
      meta: {
        ...(observation.header.cwd === undefined ? {} : { cwd: observation.header.cwd }),
        isSeeded: true,
      },
    })
  } catch (error) {
    throw new ForkError('fork/failed', `cannot prepare child session: ${messageOf(error)}`)
  }

  // Persist the child by itself: no Agent, no loop, no model request. The seed
  // already carries the inherited marker and the closers for an open cut.
  let handle
  try {
    handle = await persistence.create(prepared.header, { inheritedEventCount: inherited })
    await handle.append(seed)
    await handle.flush()
  } catch (error) {
    await handle?.close().catch(() => {})
    throw new ForkError('fork/failed', `cannot persist child session: ${messageOf(error)}`)
  }
  await handle.close()

  return {
    sourceSessionId: request.sessionId,
    sessionId: childId,
    ...(request.atSeq === undefined ? {} : { atSeq: request.atSeq }),
  }
}

/** Message text without stack, prompt content, or credentials. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
