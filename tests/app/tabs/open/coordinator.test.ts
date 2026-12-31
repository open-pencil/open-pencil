import { expect, test } from 'bun:test'

import { asDouble } from '@open-pencil/test-support/doubles'

import type { EditorPreparationHandle } from '@/app/editor/preparation/types'
import type { EditorStore } from '@/app/editor/session'
import { createFileOpenCoordinator, createPendingFileOpen } from '@/app/tabs/open/coordinator'

test('a pending open removed during handle comparison cannot be reused', async () => {
  const coordinator = createFileOpenCoordinator()
  const compared = Promise.withResolvers<undefined>()
  const matched = Promise.withResolvers<boolean>()
  const stale = asDouble<FileSystemFileHandle>({
    isSameEntry() {
      compared.resolve(undefined)
      return matched.promise
    }
  })
  const handle = asDouble<FileSystemFileHandle>({})
  const removed = createPendingFileOpen(
    { handle: stale, path: null },
    asDouble<EditorStore>({}),
    asDouble<EditorPreparationHandle>({})
  )
  const live = createPendingFileOpen(
    { handle, path: null },
    asDouble<EditorStore>({}),
    asDouble<EditorPreparationHandle>({})
  )
  coordinator.add(removed)
  coordinator.add(live)

  const pending = coordinator.findPending(live.identity)
  await compared.promise
  coordinator.remove(removed)
  matched.resolve(true)

  expect((await pending)?.identity.handle === handle).toBe(true)
})
