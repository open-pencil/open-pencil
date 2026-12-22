import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test'

import type { WebSocket } from 'ws'

import { asDouble } from '@open-pencil/test-support/doubles'

import { createMCPAccess } from '#mcp/auth'
import { createBrowserRPCBridge } from '#mcp/browser-rpc'

const AUTH_TOKEN = 'test-bridge-token'
const RPC_BODY = { command: 'eval', args: { code: 'return 1' } }

describe('an edit that takes turns at its document', () => {
  const RUN_MS = 100
  const TURN_MS = 2_000

  beforeEach(() => {
    jest.useFakeTimers()
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  /** A bridge with one call sent to an app that answers only what the test has it say. */
  function sendEdit(signal?: AbortSignal) {
    const received: { type: string; id: string }[] = []
    const ws = asDouble<WebSocket>({
      OPEN: 1,
      readyState: 1,
      send: (data: string) => received.push(JSON.parse(data)),
      close: () => undefined
    })
    const bridge = createBrowserRPCBridge({
      access: createMCPAccess(AUTH_TOKEN, null),
      onConnectionChange: () => undefined,
      rpcTimeoutMs: RUN_MS,
      turnTimeoutMs: TURN_MS
    })
    const appSays = (message: object) => bridge.handleMessage(JSON.stringify(message), ws)
    appSays({ type: 'register', token: AUTH_TOKEN })
    // Settled into a value, so a call that fails before the test looks is not an unhandled error.
    const answer = bridge.sendRPC(RPC_BODY, signal).catch((error: unknown) => error)
    const id = received.find(({ type }) => type === 'request')?.id
    return {
      answer,
      says: (type: string, body: object = {}) => appSays({ ...body, type, id }),
      cancelled: () => received.some((message) => message.type === 'cancel' && message.id === id)
    }
  }

  test('is not timed while it waits, and has its whole run once it starts', async () => {
    const edit = sendEdit()
    jest.advanceTimersByTime(RUN_MS - 1)
    edit.says('queued')
    jest.advanceTimersByTime(TURN_MS - 1)
    edit.says('started')
    jest.advanceTimersByTime(RUN_MS - 1)
    expect(edit.cancelled()).toBe(false)
    edit.says('response', { ok: true })
    expect(await edit.answer).toMatchObject({ ok: true })
  })

  test('is cancelled when it runs past its deadline', async () => {
    const edit = sendEdit()
    edit.says('queued')
    edit.says('started')
    jest.advanceTimersByTime(RUN_MS)
    expect(edit.cancelled()).toBe(true)
    expect(String(await edit.answer)).toContain('RPC timeout (')
  })

  test('is cancelled when its turn never comes', async () => {
    const edit = sendEdit()
    edit.says('queued')
    jest.advanceTimersByTime(TURN_MS)
    expect(edit.cancelled()).toBe(true)
    expect(String(await edit.answer)).toContain('for other edits to this document')
  })

  test('fails within the run deadline when the app never queues it', async () => {
    const edit = sendEdit()
    jest.advanceTimersByTime(RUN_MS)
    expect(edit.cancelled()).toBe(true)
    expect(String(await edit.answer)).toContain('RPC timeout (')
  })

  test('is cancelled in the app once its client gives up', async () => {
    const client = new AbortController()
    const edit = sendEdit(client.signal)
    edit.says('queued')
    client.abort(new Error('The client gave up'))
    expect(edit.cancelled()).toBe(true)
    expect(String(await edit.answer)).toContain('The client gave up')
  })

  test('never reaches the app when its client gave up before it was sent', async () => {
    const edit = sendEdit(AbortSignal.abort(new Error('The client gave up')))
    expect(String(await edit.answer)).toContain('The client gave up')
    expect(edit.cancelled()).toBe(false)
  })

  test('stops waiting for an app to connect once its client gives up', async () => {
    const client = new AbortController()
    const bridge = createBrowserRPCBridge({
      access: createMCPAccess(AUTH_TOKEN, null),
      onConnectionChange: () => undefined
    })
    const answer = bridge.sendRPC(RPC_BODY, client.signal).catch((error: unknown) => error)
    client.abort(new Error('The client gave up'))
    expect(String(await answer)).toContain('The client gave up')
  })
})
