import { describe, expect, test } from 'bun:test'

import { createCloudTestDatabase } from '#cloud-tests/helpers/database'
import {
  createCollaborationTicketService,
  createDocumentSharingService,
  DocumentNotFoundError,
  type CloudPolicy
} from '#cloud/server'
import { decodeJwt } from 'jose'

import { TREE_FORMAT } from '@open-pencil/collab'
import { asDouble } from '@open-pencil/test-support/doubles'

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
      const older = TREE_FORMAT - 1
      // A room no editor that says its format joined takes any build.
      expect(await permission(owner)).toBe('edit')
      // A viewer converts nothing, so its format is not the room's.
      expect(await permission(viewer, TREE_FORMAT)).toBe('view')
      expect(await permission(owner)).toBe('edit')
      expect(await permission(owner, older)).toBe('edit')
      expect(await permission(owner)).toBe('view')
      expect(await permission(owner, older - 1)).toBe('view')
      expect(await permission(owner, older)).toBe('edit')
      expect(await permission(owner, TREE_FORMAT)).toBe('edit')
      expect(await permission(owner, older)).toBe('view')
      // No released build records a format newer than the server's, so it neither edits nor
      // leaves the room to it.
      expect(await permission(owner, TREE_FORMAT + 1000)).toBe('view')
      expect(await permission(owner, TREE_FORMAT)).toBe('edit')

      const link = await context.sharing.createShare('owner', context.documentId, {
        permission: 'edit'
      })
      const guest = async (treeFormat?: number) =>
        await context.tickets.issueShareTicket(link.share.id, {
          secret: link.secret,
          guestId: 'stable-guest-identity',
          treeFormat
        })
      expect((await guest()).permission).toBe('view')
      expect((await guest(older)).permission).toBe('view')
      expect((await guest(TREE_FORMAT + 1)).permission).toBe('view')
      const current = await guest(TREE_FORMAT)
      expect(current.permission).toBe('edit')
      // The relay holds the room's editors to the format the token names.
      expect(decodeJwt(current.token).treeFormat).toBe(TREE_FORMAT)
    } finally {
      await context.runtime.close()
    }
  })

  test('tells an editor that said its format, and only one, that a newer build holds the room', async () => {
    const context = await seed()
    try {
      const owner = { userId: 'owner', name: 'Owner', email: 'owner@example.com' }
      const viewer = { userId: 'viewer', name: 'Viewer', email: 'viewer@example.com' }
      const ticket = async (actor: typeof owner, treeFormat?: number) =>
        await context.tickets.issueUserTicket(actor, context.documentId, { treeFormat })
      expect((await ticket(owner, TREE_FORMAT)).readOnly).toBeUndefined()
      expect(await ticket(owner, TREE_FORMAT - 1)).toMatchObject({
        permission: 'view',
        readOnly: 'editor-outdated'
      })
      // A build that sends no format reads no reason but the storage limit.
      const unsaid = await ticket(owner)
      expect(unsaid.permission).toBe('view')
      expect(unsaid.readOnly).toBeUndefined()
      // A viewer could not edit with any build.
      expect((await ticket(viewer, TREE_FORMAT - 1)).readOnly).toBeUndefined()
      // A format newer than the server's is the server being behind, not the editor.
      expect((await ticket(owner, TREE_FORMAT + 1)).readOnly).toBeUndefined()

      const link = await context.sharing.createShare('owner', context.documentId, {
        permission: 'edit'
      })
      const guest = async (treeFormat?: number) =>
        await context.tickets.issueShareTicket(link.share.id, {
          secret: link.secret,
          guestId: 'stable-guest-identity',
          treeFormat
        })
      expect(await guest(TREE_FORMAT - 1)).toMatchObject({
        permission: 'view',
        readOnly: 'editor-outdated'
      })
      expect((await guest()).readOnly).toBeUndefined()
      expect((await guest(TREE_FORMAT)).readOnly).toBeUndefined()
    } finally {
      await context.runtime.close()
    }
  })

  test('gives a ticket whose format another one overtakes meanwhile only viewing', async () => {
    const context = await seed()
    try {
      const { database } = context.runtime
      // The storage limit is checked between reading the document and recording its format.
      const policy = asDouble<CloudPolicy>({
        boolean: async () => true,
        number: async () => {
          await database
            .updateTable('document')
            .set({ collaborationFormat: TREE_FORMAT })
            .where('id', '=', context.documentId)
            .execute()
          return Number.MAX_SAFE_INTEGER
        }
      })
      const tickets = createCollaborationTicketService({
        database,
        sharing: context.sharing,
        authSecret,
        policy
      })
      const owner = { userId: 'owner', name: 'Owner', email: 'owner@example.com' }
      const ticket = await tickets.issueUserTicket(owner, context.documentId, {
        treeFormat: TREE_FORMAT - 1
      })
      expect(ticket).toMatchObject({ permission: 'view', readOnly: 'editor-outdated' })
    } finally {
      await context.runtime.close()
    }
  })

  /** Tickets whose policy check runs `meanwhile` once, at the step it names. */
  function interruptedTickets(
    context: Awaited<ReturnType<typeof seed>>,
    step: 'access' | 'storage',
    meanwhile: () => Promise<void>
  ) {
    let pending = true
    const interrupt = async (at: typeof step) => {
      if (at !== step || !pending) return
      pending = false
      await meanwhile()
    }
    return createCollaborationTicketService({
      database: context.runtime.database,
      sharing: context.sharing,
      authSecret,
      policy: asDouble<CloudPolicy>({
        // Collaboration is checked once access is known, and storage once the room is.
        boolean: async () => {
          await interrupt('access')
          return true
        },
        number: async () => {
          await interrupt('storage')
          return Number.MAX_SAFE_INTEGER
        }
      })
    })
  }

  async function roomOf(context: Awaited<ReturnType<typeof seed>>) {
    return await context.runtime.database
      .selectFrom('document')
      .select(['collaborationEpoch', 'collaborationFormat'])
      .where('id', '=', context.documentId)
      .executeTakeFirstOrThrow()
  }

  for (const step of ['access', 'storage'] as const) {
    test(`gives someone removed during the ${step} check no way into the next room and leaves its format`, async () => {
      const context = await seed()
      try {
        const { database } = context.runtime
        const editor = { userId: 'editor', name: 'Editor', email: 'editor@example.com' }
        await database
          .insertInto('documentGrant')
          .values({
            id: crypto.randomUUID(),
            documentId: context.documentId,
            userId: editor.userId,
            permission: 'edit',
            createdBy: 'owner'
          })
          .execute()
        const tickets = interruptedTickets(context, step, () =>
          context.sharing.revokeGrant('owner', context.documentId, editor.userId)
        )
        const ticket = await tickets.issueUserTicket(editor, context.documentId, {
          treeFormat: TREE_FORMAT
        })
        expect(await roomOf(context)).toEqual({ collaborationEpoch: 1, collaborationFormat: 0 })
        // The relay turns away a ticket for a room its document has left.
        expect(ticket.roomEpoch).toBe(0)
      } finally {
        await context.runtime.close()
      }
    })

    test(`gives a link revoked during the ${step} check no way into the next room and leaves its format`, async () => {
      const context = await seed()
      try {
        const link = await context.sharing.createShare('owner', context.documentId, {
          permission: 'edit'
        })
        const tickets = interruptedTickets(context, step, () =>
          context.sharing.revokeShare('owner', context.documentId, link.share.id)
        )
        const ticket = await tickets.issueShareTicket(link.share.id, {
          secret: link.secret,
          treeFormat: TREE_FORMAT
        })
        expect(await roomOf(context)).toEqual({ collaborationEpoch: 1, collaborationFormat: 0 })
        expect(ticket.roomEpoch).toBe(0)
      } finally {
        await context.runtime.close()
      }
    })
  }

  test('never opens the next room to someone whose access was just removed', async () => {
    const context = await seed()
    try {
      const link = await context.sharing.createShare('owner', context.documentId, {
        permission: 'edit'
      })
      const tickets = interruptedTickets(context, 'access', () =>
        context.sharing.revokeShare('owner', context.documentId, link.share.id)
      )
      const ticket = await tickets.issueShareTicket(link.share.id, { secret: link.secret })
      expect(ticket.roomEpoch).toBe(0)
    } finally {
      await context.runtime.close()
    }
  })

  for (const step of ['access', 'storage'] as const) {
    test(`gives no ticket for a document taken down during the ${step} check and leaves its format`, async () => {
      const context = await seed()
      try {
        const tickets = interruptedTickets(context, step, async () => {
          await context.runtime.database
            .updateTable('document')
            .set({ disabledAt: new Date() })
            .where('id', '=', context.documentId)
            .execute()
        })
        const owner = { userId: 'owner', name: 'Owner', email: 'owner@example.com' }
        const outcome = await tickets
          .issueUserTicket(owner, context.documentId, { treeFormat: TREE_FORMAT })
          .catch((error: unknown) => error)
        expect((await roomOf(context)).collaborationFormat).toBe(0)
        expect(outcome).toBeInstanceOf(DocumentNotFoundError)
      } finally {
        await context.runtime.close()
      }
    })
  }

  test('gives a link that only views no ticket for a document taken down meanwhile', async () => {
    const context = await seed()
    try {
      const link = await context.sharing.createShare('owner', context.documentId, {
        permission: 'view'
      })
      const tickets = interruptedTickets(context, 'access', async () => {
        await context.runtime.database
          .updateTable('document')
          .set({ disabledAt: new Date() })
          .where('id', '=', context.documentId)
          .execute()
      })
      await expect(
        tickets.issueShareTicket(link.share.id, { secret: link.secret })
      ).rejects.toBeInstanceOf(DocumentNotFoundError)
    } finally {
      await context.runtime.close()
    }
  })

  test('only lets an editor view when a newer build joins its room meanwhile', async () => {
    const context = await seed()
    try {
      const { database } = context.runtime
      const setFormat = async (collaborationFormat: number) => {
        await database
          .updateTable('document')
          .set({ collaborationFormat })
          .where('id', '=', context.documentId)
          .execute()
      }
      // The room already holds the editor's own format, so its ticket raises nothing.
      await setFormat(TREE_FORMAT - 1)
      const tickets = interruptedTickets(context, 'storage', () => setFormat(TREE_FORMAT))
      const owner = { userId: 'owner', name: 'Owner', email: 'owner@example.com' }
      const ticket = await tickets.issueUserTicket(owner, context.documentId, {
        treeFormat: TREE_FORMAT - 1
      })
      expect(ticket).toMatchObject({ permission: 'view', readOnly: 'editor-outdated' })
    } finally {
      await context.runtime.close()
    }
  })

  test('keeps a tab out of the room a restore opened, so it loads the restored document first', async () => {
    for (const treeFormat of [undefined, TREE_FORMAT]) {
      const context = await seed()
      try {
        const tickets = interruptedTickets(context, 'storage', async () => {
          await context.runtime.database
            .updateTable('document')
            .set({ collaborationEpoch: 1 })
            .where('id', '=', context.documentId)
            .execute()
        })
        const owner = { userId: 'owner', name: 'Owner', email: 'owner@example.com' }
        const ticket = await tickets.issueUserTicket(owner, context.documentId, { treeFormat })
        // The relay answers it by saying the document was restored, and the tab loads it again.
        expect(ticket.roomEpoch).toBe(0)
        expect((await roomOf(context)).collaborationFormat).toBe(0)
      } finally {
        await context.runtime.close()
      }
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
