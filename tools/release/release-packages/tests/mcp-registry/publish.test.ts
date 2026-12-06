import { describe, expect, test } from 'bun:test'

import { waitUntilServed, withRetries } from '#release/mcp-registry/publish'

import { asDouble } from '@open-pencil/test-support/doubles'

/** A clock that moves only when the code under test sleeps. */
function clock() {
  let time = 0
  return { now: () => time, sleep: async (ms: number) => void (time += ms) }
}

/** Answers each request with the next status, then the last one again. */
function answers(...statuses: number[]) {
  let calls = 0
  const get = async () =>
    new Response(null, { status: statuses[Math.min(calls++, statuses.length - 1)] })
  return { get: asDouble<typeof fetch>(get), calls: () => calls }
}

describe('waitUntilServed', () => {
  test('waits through npm answering 404 until it serves the version', async () => {
    const time = clock()
    const npm = answers(404, 404, 200)
    await waitUntilServed('https://npm.test/p/1', { fetch: npm.get, ...time })
    expect(npm.calls()).toBe(3)
  })

  test('gives up once npm still does not serve it at the deadline', async () => {
    const time = clock()
    const npm = answers(404)
    await expect(
      waitUntilServed('https://npm.test/p/1', { fetch: npm.get, ...time, timeoutMs: 60_000 })
    ).rejects.toThrow('still answers 404')
  })

  test('never waits past the deadline', async () => {
    const time = clock()
    const npm = answers(404)
    await expect(
      waitUntilServed('https://npm.test/p/1', { fetch: npm.get, ...time, timeoutMs: 45_000 })
    ).rejects.toThrow('still answers 404')
    expect(time.now()).toBe(45_000)
  })
})

describe('withRetries', () => {
  test('tries again after a failure and returns what succeeds', async () => {
    let tries = 0
    const result = await withRetries(
      3,
      async () => {
        if (++tries < 2) throw new Error('version not found')
        return 'listed'
      },
      async () => undefined
    )
    expect([result, tries]).toEqual(['listed', 2])
  })

  test('throws the last failure once the attempts run out', async () => {
    let tries = 0
    await expect(
      withRetries(
        3,
        async () => {
          throw new Error(`failure ${++tries}`)
        },
        async () => undefined
      )
    ).rejects.toThrow('failure 3')
  })
})
