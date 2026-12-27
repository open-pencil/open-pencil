import { describe, expect, test } from 'bun:test'

import { contractClient, outcome } from '#cloud-tests/helpers/contract'
import { trashApp } from '#cloud-tests/helpers/trash'

describe('Cloud document creation', () => {
  test('answers a create for an id it already holds by what that document is', async () => {
    const context = await trashApp()
    try {
      const api = contractClient(context.app)
      const { workspaceId } = context
      const create = (id: string, inWorkspace = workspaceId) =>
        api.documents.create({ params: { workspaceId: inWorkspace }, body: { id, name: 'Again' } })

      // An editor that asks again for the document it made gets that document.
      const live = crypto.randomUUID()
      await create(live)
      expect((await create(live)).document).toMatchObject({ id: live, workspaceId })
      expect(await context.listed()).toEqual([live])

      // One moved to Trash before the editor saved again takes no saves until restored.
      await context.remove(live)
      expect(await outcome(create(live))).toEqual({ status: 409, code: 'document_in_trash' })
      expect(await context.trash()).toMatchObject([{ id: live }])

      // Another workspace's id is not one to take.
      const elsewhere = await api.workspaces.create({ body: { name: 'Other', slug: 'other' } })
      const other = crypto.randomUUID()
      await create(other, elsewhere.workspace.id)
      expect(await outcome(create(other))).toMatchObject({ status: 403, code: 'forbidden' })
      expect(await context.listed()).toEqual([])
    } finally {
      await context.runtime.close()
    }
  })
})
