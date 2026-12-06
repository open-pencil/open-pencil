import { describe, expect, jest, test } from 'bun:test'

import { reactive, ref } from 'vue'

import { createEditor } from '@open-pencil/core'

import { createDocumentChanges } from '@/app/document/io/changes'
import { createDocumentRecovery } from '@/app/document/recovery/controller'
import { createMemoryRecoveryStore } from '@/app/document/recovery/memory'
import { RECOVERY_COPY_TIMING } from '@/app/document/recovery/schedule'
import type { RecoverySnapshotInput, RecoveryStore } from '@/app/document/recovery/types'

/** Lets promises and Vue's watchers run, without any timer. */
async function settle() {
  for (let step = 0; step < 20; step++) await Promise.resolve()
}

function deferredWriteStore() {
  const memory = createMemoryRecoveryStore()
  let release: (() => void) | null = null
  const store: RecoveryStore = {
    ...memory,
    async write(input: RecoverySnapshotInput) {
      await new Promise<void>((resolve) => {
        release = resolve
      })
      return memory.write(input)
    }
  }
  return { store, release: () => release?.() }
}

function deferredRemoveStore() {
  const memory = createMemoryRecoveryStore()
  let release: (() => void) | null = null
  const store: RecoveryStore = {
    ...memory,
    async remove(id: string) {
      await new Promise<void>((resolve) => {
        release = resolve
      })
      await memory.remove(id)
    }
  }
  return { store, release: () => release?.() }
}

/** Snapshots built by default hold the version they were built at, to show which one was kept. */
function setup(
  buildFigFile?: () => Promise<Uint8Array>,
  initialEnabled = true,
  injectedStore?: RecoveryStore
) {
  const state = reactive({ documentName: 'Agent draft' })
  const version = ref(0)
  const store = injectedStore ?? createMemoryRecoveryStore()
  const autosaving = ref(false)
  const enabled = ref(initialEnabled)
  const recovery = createDocumentRecovery({
    state,
    version: () => version.value,
    store,
    recoveryId: 'recovery-1',
    autosaves: () => autosaving.value,
    isEnabled: () => enabled.value,
    buildFigFile: buildFigFile ?? (async () => new Uint8Array([version.value]))
  })
  return {
    version,
    store,
    recovery,
    setAutosaves: (value: boolean) => (autosaving.value = value),
    setEnabled: (value: boolean) => (enabled.value = value)
  }
}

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

describe('document recovery controller', () => {
  test('persists source-less changes and skips untouched documents', async () => {
    const { version, store, recovery } = setup()
    await recovery.persistNow()
    expect(await store.list()).toEqual([])

    version.value = 1
    await recovery.persistNow()
    expect((await store.read('recovery-1'))?.figBytes[0]).toBe(1)
    recovery.disposeRecovery()
  })

  test('makes the copy again once layout changes it, and not for a document saved elsewhere', async () => {
    const { version, layout, store, recovery } = setupLayout()
    version.value = 1
    await recovery.persistNow()
    expect((await store.read('recovery-1'))?.figBytes[0]).toBe(0)

    // Text measured again once its fonts arrive is no edit, but the copy should show it.
    layout.value = 1
    await recovery.persistNow()
    expect((await store.read('recovery-1'))?.figBytes[0]).toBe(1)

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
      expect((await store.read('recovery-1'))?.figBytes[0]).toBe(1)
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
    expect((await store.read('recovery-1'))?.figBytes[0]).toBe(1)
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
      expect((await store.read('recovery-1'))?.figBytes[0]).toBe(1)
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
      expect((await store.read('recovery-1'))?.figBytes[0]).toBe(0)

      jest.advanceTimersByTime(RECOVERY_COPY_TIMING.maxWaitMs)
      await settle()
      writes.release()
      await settle()
      expect((await store.read('recovery-1'))?.figBytes[0]).toBe(1)
    } finally {
      recovery.disposeRecovery()
      jest.useRealTimers()
    }
  })

  test('does not serialize or persist while disabled', async () => {
    let builds = 0
    const { version, store, recovery } = setup(async () => {
      builds++
      return new Uint8Array([1])
    }, false)
    version.value = 1
    await recovery.persistNow()
    expect(builds).toBe(0)
    expect(await store.list()).toEqual([])
    recovery.disposeRecovery()
  })

  test('removes the owned snapshot when disabled and resumes from the current version', async () => {
    const { version, store, recovery, setEnabled } = setup()
    version.value = 1
    await recovery.persistNow()
    expect(await store.list()).toHaveLength(1)

    setEnabled(false)
    await Promise.resolve()
    await Promise.resolve()
    expect(await store.list()).toEqual([])

    version.value = 2
    setEnabled(true)
    await recovery.persistNow()
    expect(await store.list()).toEqual([])

    version.value = 3
    await recovery.persistNow()
    expect((await store.read('recovery-1'))?.figBytes[0]).toBe(3)
    recovery.disposeRecovery()
  })

  test('waits for disable cleanup before writing after re-enable', async () => {
    const deferred = deferredRemoveStore()
    const { version, store, recovery, setEnabled } = setup(undefined, true, deferred.store)
    version.value = 1
    await recovery.persistNow()

    setEnabled(false)
    setEnabled(true)
    version.value = 2
    const nextWrite = recovery.persistNow()
    await Promise.resolve()
    expect((await store.read('recovery-1'))?.figBytes[0]).toBe(1)

    deferred.release()
    await nextWrite
    expect((await store.read('recovery-1'))?.figBytes[0]).toBe(2)
    recovery.disposeRecovery()
  })

  test('does not persist documents autosave writes to their source', async () => {
    const { version, store, recovery, setAutosaves } = setup()
    setAutosaves(true)
    version.value = 1
    await recovery.persistNow()
    expect(await store.list()).toEqual([])
    recovery.disposeRecovery()
  })

  test('keeps a copy of unwritten edits once autosave stops', async () => {
    const { version, store, recovery, setAutosaves } = setup()
    setAutosaves(true)
    version.value = 1
    await recovery.persistNow()
    expect(await store.list()).toEqual([])

    // No further edit: stopping autosave alone writes the copy, long before the edit debounce.
    setAutosaves(false)
    await Bun.sleep(0)
    expect((await store.list()).map((copy) => copy.id)).toEqual(['recovery-1'])
    recovery.disposeRecovery()
  })

  test('recovery coalesces 100 changes during encoding to the latest version', async () => {
    let release: (() => void) | null = null
    let calls = 0
    const { version, store, recovery } = setup(async () => {
      calls++
      if (calls === 1) {
        await new Promise<void>((resolve) => {
          release = resolve
        })
      }
      return new Uint8Array([version.value])
    })
    version.value = 1
    const pending = recovery.persistNow()
    await Promise.resolve()
    for (let next = 2; next <= 101; next++) {
      version.value = next
      void recovery.persistNow()
    }
    const releaseFirst = () => {
      if (release) release()
    }
    releaseFirst()
    await pending

    expect(calls).toBe(2)
    expect((await store.read('recovery-1'))?.figBytes[0]).toBe(101)
    recovery.disposeRecovery()
  })

  test('propagates persistence failures to close and reload callers', async () => {
    const state = reactive({ documentName: 'Draft' })
    const version = ref(0)
    const store = createMemoryRecoveryStore()
    const memoryWrite = store.write.bind(store)
    let writeAttempts = 0
    store.write = async (input) => {
      writeAttempts++
      if (writeAttempts === 1) throw new Error('recovery storage unavailable')
      return memoryWrite(input)
    }
    const recovery = createDocumentRecovery({
      state,
      version: () => version.value,
      store,
      recoveryId: 'recovery-1',
      autosaves: () => false,
      buildFigFile: () => new Uint8Array([version.value])
    })
    version.value = 1

    await expect(recovery.persistNow()).rejects.toThrow('recovery storage unavailable')
    await recovery.persistNow()
    expect(writeAttempts).toBe(2)
    expect((await store.read('recovery-1'))?.figBytes[0]).toBe(1)
    recovery.disposeRecovery()
  })

  test('successful save removes recovery data', async () => {
    const { version, store, recovery } = setup()
    version.value = 1
    await recovery.persistNow()
    expect(await store.list()).toHaveLength(1)

    await recovery.markProtectedVersion(1)
    expect(await store.list()).toEqual([])
    recovery.disposeRecovery()
  })

  test('save waits for an active write before deleting its snapshot', async () => {
    const deferred = deferredWriteStore()
    const state = reactive({ documentName: 'Draft' })
    const version = ref(0)
    const recovery = createDocumentRecovery({
      state,
      version: () => version.value,
      store: deferred.store,
      recoveryId: 'recovery-1',
      autosaves: () => false,
      buildFigFile: () => new Uint8Array([1])
    })
    version.value = 1
    const write = recovery.persistNow()
    await Promise.resolve()
    const cleanup = recovery.markProtectedVersion(1)
    deferred.release()
    await Promise.all([write, cleanup])

    expect(await deferred.store.list()).toEqual([])
    recovery.disposeRecovery()
  })

  test('discard waits for an active write before deleting its snapshot', async () => {
    const deferred = deferredWriteStore()
    const state = reactive({ documentName: 'Draft' })
    const version = ref(0)
    const recovery = createDocumentRecovery({
      state,
      version: () => version.value,
      store: deferred.store,
      recoveryId: 'recovery-1',
      autosaves: () => false,
      buildFigFile: () => new Uint8Array([1])
    })
    version.value = 1
    const write = recovery.persistNow()
    await Promise.resolve()
    const discard = recovery.discardRecovery()
    deferred.release()
    await Promise.all([write, discard])

    expect(await deferred.store.list()).toEqual([])
    recovery.disposeRecovery()
  })

  test('adoption waits for an active write and removes the previous recovery id', async () => {
    const deferred = deferredWriteStore()
    const state = reactive({ documentName: 'Draft' })
    const version = ref(0)
    const recovery = createDocumentRecovery({
      state,
      version: () => version.value,
      store: deferred.store,
      recoveryId: 'previous',
      autosaves: () => false,
      buildFigFile: () => new Uint8Array([1])
    })
    version.value = 1
    const write = recovery.persistNow()
    await Promise.resolve()
    const adoption = recovery.adoptRecoverySnapshot('recovered')
    deferred.release()
    await Promise.all([write, adoption])

    expect(recovery.getRecoveryId()).toBe('recovered')
    expect(await deferred.store.read('previous')).toBeNull()
    recovery.disposeRecovery()
  })

  test('preserves a snapshot newer than the saved version', async () => {
    const { version, store, recovery } = setup()
    version.value = 2
    await recovery.persistNow()

    await recovery.markProtectedVersion(1)

    expect((await store.read('recovery-1'))?.figBytes[0]).toBe(2)
    recovery.disposeRecovery()
  })

  test('follows content edits, not render requests', async () => {
    const editor = createEditor()
    const changes = createDocumentChanges(editor)
    const store = createMemoryRecoveryStore()
    const recovery = createDocumentRecovery({
      state: { documentName: 'Draft' },
      version: changes.capture,
      store,
      recoveryId: 'recovery-1',
      autosaves: () => false,
      buildFigFile: () => new Uint8Array([changes.capture()])
    })
    try {
      for (let i = 0; i < 5; i++) editor.requestRender()
      await recovery.persistNow()
      expect(await store.list()).toEqual([])

      editor.createShape('RECTANGLE', 0, 0, 100, 100)
      await recovery.persistNow()
      expect((await store.read('recovery-1'))?.figBytes[0]).toBe(changes.capture())
    } finally {
      recovery.disposeRecovery()
      changes.dispose()
      editor.dispose()
    }
  })

  test('writes a copy of edits by itself, and waits as long as a copy costs before the next', async () => {
    jest.useFakeTimers()
    const version = ref(0)
    const memory = createMemoryRecoveryStore()
    const written: number[] = []
    const store: RecoveryStore = {
      ...memory,
      async write(input) {
        const meta = await memory.write(input)
        written.push(input.figBytes[0])
        return meta
      }
    }
    // The clock the controller reads moves with the timers, and a copy takes 4 s of it.
    let now = 0
    const advance = async (ms: number) => {
      now += ms
      jest.advanceTimersByTime(ms)
      await settle()
    }
    let building: () => void = () => undefined
    let builds = 0
    const recovery = createDocumentRecovery({
      state: reactive({ documentName: 'Draft' }),
      version: () => version.value,
      store,
      recoveryId: 'recovery-1',
      autosaves: () => false,
      timing: { quietMs: 3000, maxWaitMs: 10_000, costSpacing: 10 },
      now: () => now,
      async buildFigFile() {
        builds++
        const copied = version.value
        await new Promise<void>((resolve) => {
          building = resolve
        })
        now += 4000
        return new Uint8Array([copied])
      }
    })
    try {
      version.value = 1
      await settle()
      await advance(3000)
      // An edit while the copy is written: its pause ends after the copy, which took 4 s, so the
      // next copy still waits 40 s from when that one started.
      version.value = 2
      await settle()
      building()
      await settle()
      expect(written).toEqual([1])
      await advance(3000)
      expect(builds).toBe(1)
      await advance(30_000)
      expect(builds).toBe(1)
      await advance(3000)
      expect(builds).toBe(2)
      building()
      await settle()
      expect(written).toEqual([1, 2])
    } finally {
      recovery.disposeRecovery()
      jest.useRealTimers()
    }
  })
})
