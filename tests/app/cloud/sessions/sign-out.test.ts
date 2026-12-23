import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import { fetchStub } from '@open-pencil/test-support/fetch'

import { addCloudServer, cloudServers, removeCloudServer } from '@/app/cloud/servers/store'
import {
  cloudConnection,
  forgetCloudConnection,
  refreshCloudConnection
} from '@/app/cloud/sessions/connection'
import { disconnectCloudServer } from '@/app/cloud/sessions/sign-out'

import { cloudDiscoveryFixture } from '#tests/helpers/cloud/discovery'

const ORIGIN = 'https://sign-out.example.com'
const user = { userId: 'user-1', email: 'ada@example.com', name: 'Ada' }

/** The account status the server answers with, or null once the session is over. */
let status: string | null = 'active'
let revoked = 0
const dependencies = {
  revoke: () => {
    revoked += 1
    return Promise.resolve()
  },
  clear: () => Promise.resolve()
}

beforeEach(() => {
  revoked = 0
  spyOn(globalThis, 'fetch').mockImplementation(
    fetchStub(async (input) => {
      const { pathname } = new URL(input instanceof Request ? input.url : String(input))
      if (pathname === '/.well-known/openpencil')
        return Response.json(cloudDiscoveryFixture(ORIGIN))
      if (pathname === '/api/workspaces') return Response.json({ workspaces: [] })
      if (pathname !== '/api/account/status') return new Response(null, { status: 404 })
      return status
        ? Response.json({ user, state: status })
        : Response.json({ error: { code: 'unauthorized' } }, { status: 401 })
    })
  )
})

afterEach(() => {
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
      expect(revoked).toBe(1)
      expect(cloudServers.value).toHaveLength(0)
    }
  )

  test('asks nothing of a server that has no session', async () => {
    const server = await connected(null)
    expect(cloudConnection(server.id).state).toBe('signed-out')
    expect(await disconnectCloudServer(server.id, dependencies)).toBe(true)
    expect(revoked).toBe(0)
    expect(cloudServers.value).toHaveLength(0)
  })

  test('forgets the server and says so when its session could not be ended', async () => {
    const server = await connected('pending')
    const warn = spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      const revoke = () => Promise.reject(new Error('offline'))
      expect(await disconnectCloudServer(server.id, { ...dependencies, revoke })).toBe(false)
      expect(cloudServers.value).toHaveLength(0)
    } finally {
      warn.mockRestore()
    }
  })
})
