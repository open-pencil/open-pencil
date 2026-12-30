import { describe, expect, jest, test } from 'bun:test'

import { reactive, ref } from 'vue'

import { createDocumentRecovery } from '@/app/document/recovery/controller'
import { createMemoryRecoveryStore } from '@/app/document/recovery/memory'
import { RECOVERY_COPY_TIMING } from '@/app/document/recovery/schedule'
import type { RecoveryStore } from '@/app/document/recovery/types'

import { settle } from '#tests/helpers/async'
import { copiedBytes, deferredWriteStore } from '#tests/helpers/recovery/controller'

/** A source-less document whose copies hold the layout they were made with. */
function setupLayout(store: RecoveryStore = createMemoryRecoveryStore()) {
  const version = ref(0)
  const layout = ref(0)
  const recovery = createDocumentRecovery({
    state: reactive({ documentName: 'Spec' }),
    version: () => version.value,
    layoutVersion: () => layout.value,
    store,
    recoveryId: 'recovery-1',
    autosaves: () => false,
    now: () => 0,
    buildFigFile: async () => new Uint8Array([layout.value])
  })
  return { version, layout, store, recovery }
}

describe('recovery copies and layout', () => {
  test('makes the copy again once layout changes it, and not for a document saved elsewhere', async () => {
    const { version, layout, store, recovery } = setupLayout()
    version.value = 1
    await recovery.persistNow()
    expect((await copiedBytes(store, 'recovery-1'))?.[0]).toBe(0)

    // Text measured again once its fonts arrive is no edit, but the copy should show it.
    layout.value = 1
    await recovery.persistNow()
    expect((await copiedBytes(store, 'recovery-1'))?.[0]).toBe(1)

    // Saved to its source, the document needs no copy, whatever layout does next.
    await recovery.markProtectedVersion(1)
    layout.value = 2
    await recovery.persistNow()
    expect(await store.list()).toEqual([])
    recovery.disposeRecovery()
  })

  test('keeps a copy newer than the saved version current with layout', async () => {
    jest.useFakeTimers()
    const { version, layout, store, recovery } = setupLayout()
    try {
      version.value = 1
      await recovery.persistNow()
      version.value = 2
      await recovery.persistNow()
      // The copies the edits scheduled find nothing left to write.
      jest.advanceTimersByTime(RECOVERY_COPY_TIMING.maxWaitMs)
      await settle()

      // A slow save of version 1 ends after the copy of version 2, which stays and still gets
      // the layout's copy by itself.
      await recovery.markProtectedVersion(1)
      layout.value = 1
      await settle()
      jest.advanceTimersByTime(RECOVERY_COPY_TIMING.quietMs)
      await settle()
      expect((await copiedBytes(store, 'recovery-1'))?.[0]).toBe(1)
    } finally {
      recovery.disposeRecovery()
      jest.useRealTimers()
    }
  })

  test('does not write a removed copy back when layout changes during the removal', async () => {
    const memory = createMemoryRecoveryStore()
    const removal = Promise.withResolvers<undefined>()
    const writing = Promise.withResolvers<undefined>()
    let removing = false
    const store: RecoveryStore = {
      ...memory,
      async write(input) {
        if (removing) await writing.promise
        return memory.write(input)
      },
      async remove(id) {
        removing = true
        await removal.promise
        await memory.remove(id)
      }
    }
    const { version, layout, recovery } = setupLayout(store)
    version.value = 1
    await recovery.persistNow()

    const saved = recovery.markProtectedVersion(1)
    await settle()
    layout.value = 1
    const copy = recovery.persistNow()
    await settle()
    removal.resolve(undefined)
    await saved
    writing.resolve(undefined)
    await copy
    expect(await memory.list()).toEqual([])
    recovery.disposeRecovery()
  })

  test('makes the first copy again when layout changes while it is written', async () => {
    const writes = deferredWriteStore()
    const { version, layout, store, recovery } = setupLayout(writes.store)
    version.value = 1
    const copy = recovery.persistNow()
    await settle()
    layout.value = 1
    writes.release()
    await settle()
    writes.release()
    await copy
    expect((await copiedBytes(store, 'recovery-1'))?.[0]).toBe(1)
    recovery.disposeRecovery()
  })

  test('waits as long as a copy costs before the copy layout changed during it', async () => {
    jest.useFakeTimers()
    const version = ref(0)
    const layout = ref(0)
    const store = createMemoryRecoveryStore()
    let now = 0
    const advance = async (ms: number) => {
      now += ms
      jest.advanceTimersByTime(ms)
      await settle()
    }
    let building: () => void = () => undefined
    let builds = 0
    const recovery = createDocumentRecovery({
      state: reactive({ documentName: 'Spec' }),
      version: () => version.value,
      layoutVersion: () => layout.value,
      store,
      recoveryId: 'recovery-1',
      autosaves: () => false,
      timing: RECOVERY_COPY_TIMING,
      now: () => now,
      async buildFigFile() {
        builds++
        const copied = layout.value
        await new Promise<undefined>((resolve) => {
          building = () => resolve(undefined)
        })
        now += 4000
        return new Uint8Array([copied])
      }
    })
    try {
      version.value = 1
      await settle()
      await advance(RECOVERY_COPY_TIMING.quietMs)
      // Fonts arrive while the copy, which takes 4 s, is written.
      layout.value = 1
      await settle()
      building()
      await settle()
      expect(builds).toBe(1)
      await advance(30_000)
      expect(builds).toBe(1)
      await advance(10_000)
      expect(builds).toBe(2)
      building()
      await settle()
      expect((await copiedBytes(store, 'recovery-1'))?.[0]).toBe(1)
    } finally {
      recovery.disposeRecovery()
      jest.useRealTimers()
    }
  })

  test("does not write a saved document's copy back after a copy asked for during the save", async () => {
    const writes = deferredWriteStore()
    const { version, layout, store, recovery } = setupLayout(writes.store)
    version.value = 1
    const first = recovery.persistNow()
    await settle()
    writes.release()
    await first

    // A copy asked for now is written while fonts arrive and the document is saved.
    version.value = 2
    const copy = recovery.persistNow()
    await settle()
    layout.value = 1
    const saved = recovery.markProtectedVersion(2)
    await settle()
    writes.release()
    await settle()
    writes.release()
    await Promise.all([copy, saved])
    expect(await store.list()).toEqual([])
    recovery.disposeRecovery()
  })

  test('brings a copy an older save keeps up to date with layout that changed while it was written', async () => {
    jest.useFakeTimers()
    const writes = deferredWriteStore()
    const { version, layout, store, recovery } = setupLayout(writes.store)
    try {
      // The edits' own copy starts once they pause.
      version.value = 2
      await settle()
      jest.advanceTimersByTime(RECOVERY_COPY_TIMING.quietMs)
      await settle()
      // Fonts arrive while it is written, and a slow save of version 1 ends meanwhile.
      layout.value = 1
      await settle()
      const saved = recovery.markProtectedVersion(1)
      await settle()
      writes.release()
      await saved
      expect((await copiedBytes(store, 'recovery-1'))?.[0]).toBe(0)

      jest.advanceTimersByTime(RECOVERY_COPY_TIMING.maxWaitMs)
      await settle()
      writes.release()
      await settle()
      expect((await copiedBytes(store, 'recovery-1'))?.[0]).toBe(1)
    } finally {
      recovery.disposeRecovery()
      jest.useRealTimers()
    }
  })
})
