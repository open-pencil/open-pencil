import { afterEach, beforeEach, describe, expect, spyOn, test, type Mock } from 'bun:test'

import { nextTick, shallowRef } from 'vue'

import { createDeferred } from '@open-pencil/std/async'
import { fetchStub } from '@open-pencil/test-support/fetch'

import { startCloudRoom } from '@/app/cloud/rooms/live'
import { addCloudServer, cloudServers, removeCloudServer } from '@/app/cloud/servers/store'
import { refreshCloudConnection } from '@/app/cloud/sessions/connection'
import { CLOUD_STORAGE_PROVIDER_ID } from '@/app/cloud/sessions/token'
import type { StorageDocumentBinding } from '@/app/integrations/storage'
import { closeTab, createTab } from '@/app/tabs'

import { cloudDiscoveryFixture } from '#tests/helpers/cloud/discovery'

const ORIGIN = 'https://moving.example.com'
const ORIGINAL = '3b2c1d0e-9f8a-4b7c-8d6e-5f4a3b2c1d0e'
const MOVED = '7e6d5c4b-3a29-4f18-9e07-d6c5b4a39281'

/** Collaboration tickets asked for, by document. */
let tickets: string[] = []
/** Answers the moved document's ticket request, once the test has seen it. */
let movedTicketAsked = createDeferred<undefined>()
/** The original document's next ticket request waits for this, when a test sets it. */
let heldOriginalTicket: ReturnType<typeof createDeferred<undefined>> | null = null
/** Says the original document's held ticket request arrived. */
let originalTicketAsked = createDeferred<undefined>()
let fetching: Mock<typeof fetch>
/** Tabs a test opened, closed once it ends. */
const openedTabs: string[] = []

beforeEach(() => {
  tickets = []
  movedTicketAsked = createDeferred<undefined>()
  heldOriginalTicket = null
  originalTicketAsked = createDeferred<undefined>()
  fetching = spyOn(globalThis, 'fetch').mockImplementation(
    fetchStub(async (input) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      if (url.pathname === '/.well-known/openpencil') {
        return Response.json(cloudDiscoveryFixture(ORIGIN))
      }
      if (url.pathname === '/api/account/status') {
        return Response.json({
          user: { userId: 'user-1', email: 'ann@example.com', name: 'Ann' },
          state: 'active'
        })
      }
      if (url.pathname === '/api/workspaces') return Response.json({ workspaces: [] })
      const ticket = /^\/api\/documents\/([^/]+)\/collaboration-ticket$/.exec(url.pathname)
      if (ticket?.[1]) {
        tickets.push(ticket[1])
        if (ticket[1] === MOVED) movedTicketAsked.resolve(undefined)
        const held = ticket[1] === ORIGINAL ? heldOriginalTicket : null
        if (held) {
          // Answered once released, as not on the server yet: its room waits for its first upload.
          heldOriginalTicket = null
          originalTicketAsked.resolve(undefined)
          await held.promise
          return Response.json({ error: { code: 'not_found' } }, { status: 404 })
        }
        // The moved document is not on the server yet, so its room waits for its first upload; a
        // refusal ends the original's start at once.
        return ticket[1] === MOVED
          ? Response.json({ error: { code: 'not_found' } }, { status: 404 })
          : Response.json({ error: { code: 'forbidden' } }, { status: 403 })
      }
      return Response.json({ error: { code: 'not_found' } }, { status: 404 })
    })
  )
})

afterEach(async () => {
  for (const id of openedTabs.splice(0)) await closeTab(id, 'discard')
  for (const server of cloudServers.value) removeCloudServer(server.id)
  fetching.mockRestore()
})

/** An open tab of a signed-in server's Cloud document, whose binding the test moves. */
async function movingTab() {
  const server = await addCloudServer({ kind: 'self-hosted', url: ORIGIN })
  await refreshCloudConnection(server)
  const bindingOf = (documentId: string): StorageDocumentBinding => ({
    providerId: CLOUD_STORAGE_PROVIDER_ID,
    profileId: server.id,
    containerId: 'workspace',
    documentId
  })
  const binding = shallowRef(bindingOf(ORIGINAL))
  const { id, store } = createTab()
  openedTabs.push(id)
  spyOn(store, 'getStorageBinding').mockImplementation(() => binding.value)
  return { store, moveTo: (documentId: string) => (binding.value = bindingOf(documentId)) }
}

describe('a Cloud tab whose save to a new document fails', () => {
  test('joins its original document’s room again once the move is undone', async () => {
    const { store, moveTo } = await movingTab()
    // Save to binds the new document while it writes, and the tab's room follows it there.
    moveTo(MOVED)
    const startingMoved = startCloudRoom(store).catch(() => undefined)
    await movedTicketAsked.promise
    // The write fails, and the tab is bound to its original document again.
    moveTo(ORIGINAL)
    await startCloudRoom(store).catch(() => undefined)
    await startingMoved

    expect(tickets).toEqual([MOVED, ORIGINAL])
  })
})

describe('a Cloud tab that moves while its room’s ticket is on its way', () => {
  test('joins its room once a failed Save to puts it back on the document', async () => {
    const { store, moveTo } = await movingTab()
    const ticket = createDeferred<undefined>()
    heldOriginalTicket = ticket
    const starting = startCloudRoom(store).catch(() => undefined)
    await originalTicketAsked.promise
    // Save to binds the new document, which stops the start waiting for this one's room.
    moveTo(MOVED)
    await nextTick()
    // The write fails, and the tab is bound to its original document again while a start is still
    // on its way, so the tabs' watch starts nothing.
    moveTo(ORIGINAL)
    await startCloudRoom(store).catch(() => undefined)
    ticket.resolve(undefined)
    await starting

    expect(tickets).toEqual([ORIGINAL, ORIGINAL])
  })
})
