import { cloudTestApp } from '#cloud-tests/helpers/app'
import { cloudTestConfig } from '#cloud-tests/helpers/config'
import { outcome } from '#cloud-tests/helpers/contract'
import type { WorkspaceRole } from '#cloud/contract'
import { type CloudActor, type CloudErrorReporter } from '#cloud/server'

export const DAY_MS = 24 * 60 * 60_000

export const people = {
  alice: { userId: crypto.randomUUID(), email: 'alice@example.com', name: 'Alice' },
  bob: { userId: crypto.randomUUID(), email: 'bob@example.com', name: 'Bob' },
  carol: { userId: crypto.randomUUID(), email: 'carol@example.com', name: 'Carol' }
} satisfies Record<string, CloudActor>

export type TrashAppOptions = {
  /** Bob and Carol join the workspace with these roles. */
  roles?: Partial<Record<'bob' | 'carol', WorkspaceRole>>
  /** How long a document deleted forever waits; the deployment default, 7 days, when not given. */
  purgeGraceMs?: number
  reportError?: CloudErrorReporter
}

/**
 * A Cloud app where Alice administers a workspace, Studio, and Bob and Carol join it with the
 * roles a test gives them; each call acts as whoever `as` picked, Alice first.
 */
export async function trashApp({ roles = {}, purgeGraceMs, reportError }: TrashAppOptions = {}) {
  const {
    runtime,
    objects,
    app,
    api,
    as: actAs
  } = await cloudTestApp({
    config: cloudTestConfig(
      purgeGraceMs === undefined ? {} : { documentPurgeGraceMs: purgeGraceMs }
    ),
    actor: people.alice,
    reportError
  })
  await runtime.database
    .insertInto('user')
    .values(
      Object.values(people).map((person) => ({
        id: person.userId,
        name: person.name,
        email: person.email,
        emailVerified: true
      }))
    )
    .execute()
  const workspace = await api.workspaces.create({ body: { name: 'Studio', slug: 'studio' } })
  const workspaceId = workspace.workspace.id
  for (const person of ['bob', 'carol'] as const) {
    const role = roles[person]
    if (!role) continue
    await runtime.database
      .insertInto('workspaceMember')
      .values({ workspaceId, userId: people[person].userId, role })
      .execute()
  }
  return {
    runtime,
    objects,
    app,
    workspaceId,
    as(person: keyof typeof people) {
      actAs(people[person])
    },
    async create(name: string): Promise<string> {
      return (await api.documents.create({ params: { workspaceId }, body: { name } })).document.id
    },
    async remove(documentId: string) {
      await api.documents.remove({ params: { documentId } })
    },
    async trash() {
      return (await api.documents.listTrash()).documents
    },
    async listed() {
      return (await api.documents.list({ params: { workspaceId } })).documents.map(
        (entry) => entry.id
      )
    },
    /** How restoring the document ended: `'ok'`, or the refusal's status and code. */
    restore(documentId: string) {
      return outcome(api.documents.restore({ params: { documentId } }))
    },
    /** How deleting the document for good ended. */
    purge(documentId: string) {
      return outcome(api.documents.purge({ params: { documentId } }))
    },
    /** The workspace's recorded storage usage, in bytes. */
    async usage(): Promise<number> {
      const usage = await runtime.database
        .selectFrom('workspaceStorageUsage')
        .select('committedBytes')
        .where('workspaceId', '=', workspaceId)
        .executeTakeFirst()
      return Number(usage?.committedBytes ?? 0)
    },
    /** The document's row, or undefined once cleanup destroyed it. */
    row(documentId: string) {
      return runtime.database
        .selectFrom('document')
        .select(['id', 'deletedAt', 'purgedAt', 'purgedBy', 'purgedBytes'])
        .where('id', '=', documentId)
        .executeTakeFirst()
    },
    /** Moves a document's deletion back in time, as if it had waited in Trash. */
    async deletedAgo(documentId: string, ms: number) {
      await runtime.database
        .updateTable('document')
        .set({ deletedAt: new Date(Date.now() - ms) })
        .where('id', '=', documentId)
        .execute()
    },
    /** Gives a document a saved revision, as a save would, and counts its bytes. */
    async withRevision(documentId: string, file = 'revision') {
      const storageObjectId = crypto.randomUUID()
      const revisionId = crypto.randomUUID()
      const objectKey = `documents/${workspaceId}/${documentId}/${file}.fig`
      await runtime.database
        .insertInto('storageObject')
        .values({
          id: storageObjectId,
          objectKey,
          checksum: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
          byteSize: 128,
          contentType: 'application/octet-stream'
        })
        .execute()
      await runtime.database
        .insertInto('documentRevision')
        .values({ id: revisionId, documentId, storageObjectId, createdBy: people.alice.userId })
        .execute()
      await runtime.database
        .updateTable('document')
        .set({ currentRevisionId: revisionId })
        .where('id', '=', documentId)
        .execute()
      await runtime.database
        .insertInto('workspaceStorageUsage')
        .values({ workspaceId, committedBytes: 128 })
        .onConflict((conflict) =>
          conflict.column('workspaceId').doUpdateSet((expression) => ({
            committedBytes: expression('workspaceStorageUsage.committedBytes', '+', 128)
          }))
        )
        .execute()
      return objectKey
    }
  }
}
