import { afterEach, expect, test } from 'bun:test'

import {
  ownEditorStore,
  setActiveEditorStore,
  useActiveEditorStoreRef,
  useEditorStore
} from '@/app/editor/active-store'
import { createEditorStore } from '@/app/editor/session/create'

const active = useActiveEditorStoreRef()
const before = active.value
const stores: Array<ReturnType<typeof createEditorStore>> = []

afterEach(() => {
  active.value = before
  for (const store of stores.splice(0)) store.dispose()
})

test('work started through the active tab keeps its document after the tab changes', () => {
  const first = createEditorStore()
  const second = createEditorStore()
  stores.push(first, second)
  setActiveEditorStore(first)

  const own = ownEditorStore(useEditorStore())
  setActiveEditorStore(second)

  expect(own).toBe(first)
  expect(ownEditorStore(first)).toBe(first)
})
