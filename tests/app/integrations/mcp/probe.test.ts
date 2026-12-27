import { describe, expect, test } from 'bun:test'

import { SdkErrorCode, SdkHttpError, UnauthorizedError } from '@modelcontextprotocol/client'

import { createDeferred } from '@open-pencil/std/async'

import { MCPSignInRequiredError } from '@/app/integrations/mcp/oauth/provider'
import { testMCPConnection } from '@/app/integrations/mcp/probe'
import type { MCPToolSession } from '@/app/integrations/mcp/tools'

import { SEARCH_TOOL } from '#tests/helpers/mcp/tools'

const URL = 'https://example.com/mcp'

function session(closed: string[] = []): MCPToolSession {
  return {
    listTools: async () => [SEARCH_TOOL, { ...SEARCH_TOOL, name: 'fetch' }],
    callTool: async () => ({ content: [] }),
    close: async () => {
      closed.push('closed')
    }
  }
}

function failing(error: unknown) {
  return async (): Promise<MCPToolSession> => {
    throw error
  }
}

function httpError(status: number) {
  return new SdkHttpError(SdkErrorCode.ClientHttpNotImplemented, `HTTP ${status}`, { status })
}

const noToken = { url: URL, bearer: false, token: async () => null }

describe('testMCPConnection', () => {
  test('counts the tools the server lists and closes the session', async () => {
    const closed: string[] = []
    const result = await testMCPConnection(noToken, undefined, async () => session(closed))
    expect(result).toEqual({ ok: true, tools: 2 })
    await Promise.resolve()
    expect(closed).toEqual(['closed'])
  })

  test('sends the bearer token it is given', async () => {
    let sent: Record<string, string> = {}
    const result = await testMCPConnection(
      { url: URL, bearer: true, token: async () => 'secret' },
      undefined,
      async (_url, headers) => {
        sent = await headers()
        return session()
      }
    )
    expect(result.ok).toBe(true)
    expect(sent).toEqual({ Authorization: 'Bearer secret' })
  })

  test('sends no token and never reads one without bearer authentication', async () => {
    let read = false
    let sent: Record<string, string> = { unexpected: 'yes' }
    await testMCPConnection(
      {
        url: URL,
        bearer: false,
        token: async () => {
          read = true
          return 'secret'
        }
      },
      undefined,
      async (_url, headers) => {
        sent = await headers()
        return session()
      }
    )
    expect(read).toBe(false)
    expect(sent).toEqual({})
  })

  test('asks for a token before connecting when bearer authentication has none', async () => {
    let connected = false
    const result = await testMCPConnection(
      { url: URL, bearer: true, token: async () => null },
      undefined,
      async () => {
        connected = true
        return session()
      }
    )
    expect(result).toEqual({ ok: false, reason: 'missing-token' })
    expect(connected).toBe(false)
  })

  test('reports a token read that never finishes as a timeout', async () => {
    const stalled = createDeferred<string | null>()
    const result = await testMCPConnection(
      { url: URL, bearer: true, token: () => stalled.promise },
      undefined,
      async () => session(),
      10
    )
    expect(result).toEqual({ ok: false, reason: 'timeout' })
  })

  test('rejects with the cause when the saved token cannot be read', async () => {
    const locked = new Error('Keychain locked')
    const pending = testMCPConnection(
      { url: URL, bearer: true, token: () => Promise.reject(locked) },
      undefined,
      async () => session()
    )
    await expect(pending).rejects.toBe(locked)
  })

  test.each([
    { answer: 'an unauthorized answer', error: new UnauthorizedError(), reason: 'auth' },
    { answer: 'a sign-in that ran out', error: new MCPSignInRequiredError(), reason: 'sign-in' },
    { answer: '403', error: httpError(403), reason: 'auth' },
    { answer: '404', error: httpError(404), reason: 'not-found' },
    { answer: '502', error: httpError(502), reason: 'server-error' },
    { answer: '405', error: httpError(405), reason: 'not-mcp' },
    { answer: 'a body that is not MCP', error: new Error('Unexpected token'), reason: 'not-mcp' },
    {
      answer: 'no response in the browser',
      error: new TypeError('Failed'),
      reason: 'browser-network'
    }
  ])('reads $answer as $reason', async ({ error, reason }) => {
    const result = await testMCPConnection(noToken, undefined, failing(error))
    expect(result).toEqual({ ok: false, reason })
  })

  test('rejects when the caller aborts, so a stale result is never shown', async () => {
    const controller = new AbortController()
    const pending = testMCPConnection(noToken, controller.signal, (_url, _headers, signal) => {
      return new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(signal.reason))
      })
    })
    controller.abort()
    await expect(pending).rejects.toBeDefined()
  })
})
