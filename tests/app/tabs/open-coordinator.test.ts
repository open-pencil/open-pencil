import { expect, test } from 'bun:test'

import { asDouble } from '@open-pencil/test-support/doubles'

import type { EditorStore } from '@/app/editor/session'
import { createFileOpenCoordinator } from '@/app/tabs/open/coordinator'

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
  const removed = {
    identity: { handle: stale, path: null },
    store: asDouble<EditorStore>({}),
    completion: Promise.resolve(undefined)
  }
  const live = {
    identity: { handle, path: null },
    store: asDouble<EditorStore>({}),
    completion: Promise.resolve(undefined)
  }
  coordinator.add(removed)
  coordinator.add(live)

  const pending = coordinator.findPending(live.identity)
  await compared.promise
  coordinator.remove(removed)
  matched.resolve(true)

  expect(await pending).toBe(live)
})
