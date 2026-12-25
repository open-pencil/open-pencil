import { afterEach, beforeEach, describe, expect, spyOn, test, type Mock } from 'bun:test'

import type { CloudDiscovery } from '@open-pencil/cloud/contract'
import { createDeferred } from '@open-pencil/std/async'
import { fetchStub } from '@open-pencil/test-support/fetch'

import { addCloudServer, cloudServers, removeCloudServer } from '@/app/cloud/servers/store'
import {
  cloudConnection,
  forgetCloudConnection,
  refreshCloudConnection
} from '@/app/cloud/sessions/connection'
import { disconnectCloudServer } from '@/app/cloud/sessions/sign-out'
import {
  createMemoryLocalCanvasStore,
  resetLocalCanvasStoreForTests
} from '@/app/storage/local-store'

import { cloudDiscoveryFixture } from '#tests/helpers/cloud/discovery'

const ORIGIN = 'https://sign-out.example.com'
const user = { userId: 'user-1', email: 'ada@example.com', name: 'Ada' }

/** The account status the server answers with, or null once the session is over. */
let status: string | null = 'active'
/** Whether the server answers at all. */
let online = true
let token: string | null = null
/** The server and token each session was ended with. */
let revoked: { authURL: string; token: string | undefined }[] = []
let fetchSpy: Mock<typeof fetch>
let warn: Mock<typeof console.warn>
const dependencies = {
  revoke: (discovery: CloudDiscovery, options?: { accessToken?: string }) => {
    revoked.push({ authURL: discovery.authURL, token: options?.accessToken })
    return Promise.resolve()
  },
  read: () => Promise.resolve(token),
  clear: () => {
    token = null
    return Promise.resolve()
  }
}

beforeEach(() => {
  online = true
  token = null
  revoked = []
  resetLocalCanvasStoreForTests(createMemoryLocalCanvasStore())
  warn = spyOn(console, 'warn').mockImplementation(() => undefined)
  fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(
    fetchStub(async (input) => {
      if (!online) throw new TypeError('offline')
      const { origin, pathname } = new URL(input instanceof Request ? input.url : String(input))
      if (pathname === '/.well-known/openpencil')
        return Response.json(cloudDiscoveryFixture(origin))
      if (pathname === '/api/workspaces') return Response.json({ workspaces: [] })
      if (pathname !== '/api/account/status') return new Response(null, { status: 404 })
      return status
        ? Response.json({ user, state: status })
        : Response.json({ error: { code: 'unauthorized' } }, { status: 401 })
    })
  )
})

afterEach(() => {
  fetchSpy.mockRestore()
  warn.mockRestore()
  resetLocalCanvasStoreForTests()
  for (const server of cloudServers.value) {
    forgetCloudConnection(server.id)
    removeCloudServer(server.id)
  }
})

async function connected(accountStatus: string | null) {
  status = accountStatus
  const server = await addCloudServer({ kind: 'self-hosted', url: ORIGIN })
  await refreshCloudConnection(server)
  return server
}

describe('disconnecting a Cloud server', () => {
  test.each(['active', 'pending', 'terms', 'two-step', 'rejected', 'revoked'])(
    'ends the session of an account that is %s',
    async (accountStatus) => {
      const server = await connected(accountStatus)
      expect(await disconnectCloudServer(server.id, dependencies)).toBe(true)
      expect(revoked).toHaveLength(1)
      expect(cloudServers.value).toHaveLength(0)
    }
  )

  test('asks nothing of a server that has no session', async () => {
    const server = await connected(null)
    expect(cloudConnection(server.id).state).toBe('signed-out')
    expect(await disconnectCloudServer(server.id, dependencies)).toBe(true)
    expect(revoked).toHaveLength(0)
    expect(cloudServers.value).toHaveLength(0)
  })

  test('ends a session another tab may have renewed since it expired', async () => {
    const server = await connected('active')
    status = null
    const known = cloudServers.value.find(({ id }) => id === server.id)
    if (!known) throw new Error('The server is not listed')
    await refreshCloudConnection(known)
    expect(cloudConnection(server.id).state).toBe('expired')
    expect(await disconnectCloudServer(server.id, dependencies)).toBe(true)
    expect(revoked).toHaveLength(1)
  })

  test('finds a server it has not reached yet before ending the session there', async () => {
    const url = 'https://not-reached-yet.example.com'
    const server = await addCloudServer({ kind: 'self-hosted', url })
    token = 'kept'
    expect(cloudConnection(server.id).discovery).toBeNull()
    expect(await disconnectCloudServer(server.id, dependencies)).toBe(true)
    expect(revoked).toEqual([{ authURL: cloudDiscoveryFixture(url).authURL, token: 'kept' }])
  })

  test('says the session may be active when a server not reached yet stays out of reach', async () => {
    const server = await addCloudServer({
      kind: 'self-hosted',
      url: 'https://never-reached.example.com'
    })
    token = 'kept'
    online = false
    expect(await disconnectCloudServer(server.id, dependencies)).toBe(false)
    expect(revoked).toHaveLength(0)
    expect(token).toBeNull()
    expect(cloudServers.value).toHaveLength(0)
  })

  test('forgets the server and says so when its session could not be ended', async () => {
    const server = await connected('pending')
    const revoke = () => Promise.reject(new Error('offline'))
    expect(await disconnectCloudServer(server.id, { ...dependencies, revoke })).toBe(false)
    expect(cloudServers.value).toHaveLength(0)
  })

  test('gives up on a server that never answers', async () => {
    const server = await connected('active')
    const revoke = () => createDeferred<undefined>().promise
    expect(await disconnectCloudServer(server.id, { ...dependencies, revoke, deadlineMs: 1 })).toBe(
      false
    )
    expect(cloudServers.value).toHaveLength(0)
  })

  test('keeps the token of a sign-in that finished while the old one was read', async () => {
    const server = await connected('active')
    token = 'old'
    const read = () => {
      const current = token
      token = 'new'
      return Promise.resolve(current)
    }
    expect(await disconnectCloudServer(server.id, { ...dependencies, read })).toBe(true)
    expect(revoked.map((ended) => ended.token)).toEqual(['old'])
    expect(token).toBe('new')
  })

  test('leaves a sign-in made while the server answers alone', async () => {
    const server = await connected('active')
    token = 'old'
    const asked = createDeferred<string | undefined>()
    const answer = createDeferred<undefined>()
    const disconnected = disconnectCloudServer(server.id, {
      ...dependencies,
      revoke: (_discovery, options) => {
        asked.resolve(options?.accessToken)
        return answer.promise
      }
    })
    expect(cloudServers.value).toHaveLength(0)
    expect(await asked.promise).toBe('old')

    await connected('active')
    token = 'new'
    answer.resolve(undefined)

    expect(await disconnected).toBe(true)
    expect(token).toBe('new')
    expect(cloudServers.value).toHaveLength(1)
    expect(cloudConnection(server.id).state).toBe('signed-in')
  })
})
