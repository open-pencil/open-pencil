import 'fake-indexeddb/auto'
import { expect, test } from 'bun:test'

import { createDeferred } from '@open-pencil/std/async'

import { createConversationHistory } from '@/app/ai/chat/history/controller'
import { createConversationStore } from '@/app/ai/chat/history/idb'

test('recovery adopted while the history loads opens its selection, not an empty draft', async () => {
  const store = createConversationStore()
  const restoredId = crypto.randomUUID()
  const now = new Date().toISOString()
  await store.write({
    id: restoredId,
    documentId: 'recovery:kept',
    documentName: 'Untitled',
    title: 'Recovered chat',
    titleSource: 'manual',
    createdAt: now,
    updatedAt: now,
    profileId: null,
    backend: 'direct',
    interrupted: false,
    messages: []
  })
  await store.select('recovery:kept', restoredId)

  let recoveryId = 'new-tab'
  const reading = createDeferred<undefined>()
  const adopted = createDeferred<undefined>()
  const history = createConversationHistory(
    {
      getEditor: () => ({
        state: { documentName: 'Untitled' },
        getRecoveryId: () => recoveryId,
        getSourceIdentity: () => ({ path: null, handle: null }),
        getDocumentFilePath: () => null,
        getStorageBinding: () => null
      }),
      ensureChat: async () => null,
      profileId: () => null,
      resetChat: async () => undefined,
      backend: () => 'direct',
      resumingAgent: () => null
    },
    {
      ...store,
      getSelected: async (documentId) => {
        reading.resolve(undefined)
        await adopted.promise
        return store.getSelected(documentId)
      }
    }
  )
  const loading = history.initialize()
  await reading.promise
  recoveryId = 'kept'
  adopted.resolve(undefined)
  await loading
  // The panel checks again once the document finished opening.
  await history.initialize()

  expect(history.current.value?.id).toBe(restoredId)
  expect(history.readOnly.value).toBe(false)
})
