import { describe, expect, test } from 'bun:test'

import { createCloudTestDatabase } from '#cloud-tests/helpers/database'
import { createCollaborationTicketService, createDocumentSharingService } from '#cloud/server'
import { decodeJwt } from 'jose'

const authSecret = 'collaboration-test-secret-at-least-32-characters'

async function seed() {
  const runtime = await createCloudTestDatabase()
  const workspaceId = crypto.randomUUID()
  const documentId = crypto.randomUUID()
  await runtime.database
    .insertInto('workspace')
    .values({
      id: workspaceId,
      name: 'Design',
      slug: `design-${workspaceId}`,
      createdBy: 'owner',
      ownerId: 'owner'
    })
    .execute()
  await runtime.database
    .insertInto('workspaceMember')
    .values([
      { workspaceId, userId: 'owner', role: 'admin' },
      { workspaceId, userId: 'viewer', role: 'viewer' }
    ])
    .execute()
  await runtime.database
    .insertInto('document')
    .values({ id: documentId, workspaceId, name: 'Homepage', createdBy: 'owner' })
    .execute()
  const sharing = createDocumentSharingService(runtime.database)
  return {
    runtime,
    documentId,
    sharing,
    tickets: createCollaborationTicketService({
      database: runtime.database,
      sharing,
      authSecret
    })
  }
}

describe('collaboration tickets', () => {
  test('issues signed tickets from authenticated document permissions', async () => {
    const context = await seed()
    try {
      const ticket = await context.tickets.issueUserTicket(
        { userId: 'viewer', name: 'Viewer', email: 'viewer@example.com' },
        context.documentId
      )
      expect(ticket).toMatchObject({
        documentId: context.documentId,
        permission: 'view',
        roomEpoch: 0,
        serverEnforcedWrites: false,
        principal: { kind: 'user', userId: 'viewer' }
      })
      expect(ticket.roomId).toBe(`cloud:${context.documentId}:0`)
      expect(ticket.roomKey.length).toBeGreaterThanOrEqual(43)
      expect(decodeJwt(ticket.token)).toMatchObject({
        documentId: context.documentId,
        permission: 'view',
        serverEnforcedWrites: false
      })
    } finally {
      await context.runtime.close()
    }
  })

  test('lets a token that may only read view the room, whatever its account may do', async () => {
    const context = await seed()
    try {
      const owner = { userId: 'owner', name: 'Owner', email: 'owner@example.com' }
      const reading = await context.tickets.issueUserTicket(
        { ...owner, scopes: ['documents:read'] },
        context.documentId
      )
      expect(reading.permission).toBe('view')
      const writing = await context.tickets.issueUserTicket(
        { ...owner, scopes: ['documents:write'] },
        context.documentId
      )
      expect(writing.permission).toBe('edit')
    } finally {
      await context.runtime.close()
    }
  })

  test('lets editors of an older format, or that do not say, only view a room a newer one joined', async () => {
    const context = await seed()
    try {
      const owner = { userId: 'owner', name: 'Owner', email: 'owner@example.com' }
      const viewer = { userId: 'viewer', name: 'Viewer', email: 'viewer@example.com' }
      const permission = async (actor: typeof owner, treeFormat?: number) =>
        (await context.tickets.issueUserTicket(actor, context.documentId, { treeFormat }))
          .permission
      // A room no editor that says its format joined takes any build.
      expect(await permission(owner)).toBe('edit')
      // A viewer converts nothing, so its format is not the room's.
      expect(await permission(viewer, 9)).toBe('view')
      expect(await permission(owner)).toBe('edit')
      expect(await permission(owner, 8)).toBe('edit')
      expect(await permission(owner)).toBe('view')
      expect(await permission(owner, 7)).toBe('view')
      expect(await permission(owner, 8)).toBe('edit')
      expect(await permission(owner, 9)).toBe('edit')
      expect(await permission(owner, 8)).toBe('view')

      const link = await context.sharing.createShare('owner', context.documentId, {
        permission: 'edit'
      })
      const guest = async (treeFormat?: number) =>
        (
          await context.tickets.issueShareTicket(link.share.id, {
            secret: link.secret,
            guestId: 'stable-guest-identity',
            treeFormat
          })
        ).permission
      expect(await guest()).toBe('view')
      expect(await guest(8)).toBe('view')
      expect(await guest(9)).toBe('edit')
    } finally {
      await context.runtime.close()
    }
  })

  test('binds guest tickets to capability permissions and rotated room epochs', async () => {
    const context = await seed()
    try {
      const capability = await context.sharing.createShare('owner', context.documentId, {
        permission: 'edit'
      })
      await context.runtime.database
        .updateTable('document')
        .set({ collaborationEpoch: capability.share.roomEpoch })
        .where('id', '=', context.documentId)
        .execute()
      const rotated = await context.sharing.rotateShare(
        'owner',
        context.documentId,
        capability.share.id
      )
      const ticket = await context.tickets.issueShareTicket(capability.share.id, {
        secret: rotated.secret,
        guestName: 'Guest editor',
        guestId: 'stable-guest-identity'
      })
      expect(ticket).toMatchObject({
        permission: 'edit',
        roomEpoch: 0,
        roomId: `cloud:${context.documentId}:0`,
        principal: {
          kind: 'guest',
          guestId: 'stable-guest-identity',
          name: 'Guest editor'
        },
        serverEnforcedWrites: false
      })
      const ownerTicket = await context.tickets.issueUserTicket(
        { userId: 'owner', name: 'Owner', email: 'owner@example.com' },
        context.documentId
      )
      expect(ownerTicket).toMatchObject({
        roomEpoch: 0,
        roomId: `cloud:${context.documentId}:0`,
        principal: { kind: 'user', userId: 'owner' }
      })
      const secondCapability = await context.sharing.createShare('owner', context.documentId, {
        permission: 'view'
      })
      expect(secondCapability.share.roomEpoch).toBe(0)
      const secondTicket = await context.tickets.issueShareTicket(secondCapability.share.id, {
        secret: secondCapability.secret,
        guestName: 'Guest viewer',
        guestId: 'stable-guest-viewer'
      })
      expect(secondTicket).toMatchObject({ roomEpoch: 0, roomId: `cloud:${context.documentId}:0` })
      await context.sharing.revokeShare('owner', context.documentId, secondCapability.share.id)
      const afterRevocation = await context.tickets.issueUserTicket(
        { userId: 'owner', name: 'Owner', email: 'owner@example.com' },
        context.documentId
      )
      expect(afterRevocation).toMatchObject({
        roomEpoch: 1,
        roomId: `cloud:${context.documentId}:1`
      })
    } finally {
      await context.runtime.close()
    }
  })
})
