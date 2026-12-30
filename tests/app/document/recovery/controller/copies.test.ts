import { describe, expect, jest, test } from 'bun:test'

import { reactive, ref } from 'vue'

import { createEditor } from '@open-pencil/core'
import { createDeferred } from '@open-pencil/std/async'

import { createDocumentChanges } from '@/app/document/io/changes'
import { createDocumentRecovery } from '@/app/document/recovery/controller'
import { createMemoryRecoveryStore } from '@/app/document/recovery/memory'
import type { RecoveryStore } from '@/app/document/recovery/types'

import { settle } from '#tests/helpers/async'
import {
  copiedBytes,
  deferredRemoveStore,
  deferredWriteStore
} from '#tests/helpers/recovery/controller'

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

describe('document recovery controller', () => {
  test('persists source-less changes and skips untouched documents', async () => {
    const { version, store, recovery } = setup()
    await recovery.persistNow()
    expect(await store.list()).toEqual([])

    version.value = 1
    await recovery.persistNow()
    expect((await copiedBytes(store, 'recovery-1'))?.[0]).toBe(1)
    recovery.disposeRecovery()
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
    await settle()
    expect(await store.list()).toEqual([])

    version.value = 2
    setEnabled(true)
    await recovery.persistNow()
    expect(await store.list()).toEqual([])

    version.value = 3
    await recovery.persistNow()
    expect((await copiedBytes(store, 'recovery-1'))?.[0]).toBe(3)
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
    await settle()
    expect((await copiedBytes(store, 'recovery-1'))?.[0]).toBe(1)

    deferred.release()
    await nextWrite
    expect((await copiedBytes(store, 'recovery-1'))?.[0]).toBe(2)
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
    expect((await copiedBytes(store, 'recovery-1'))?.[0]).toBe(101)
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
    expect((await copiedBytes(store, 'recovery-1'))?.[0]).toBe(1)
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

  for (const action of ['save', 'discard', 'disable'] as const) {
    test(`${action} removes the old snapshot even if building its replacement fails`, async () => {
      const started = createDeferred<undefined>()
      const nextCopy = createDeferred<Uint8Array>()
      const { version, store, recovery, setEnabled } = setup(async () => {
        if (version.value === 1) return new Uint8Array([1])
        started.resolve(undefined)
        return nextCopy.promise
      })

      try {
        version.value = 1
        await recovery.persistNow()
        expect((await copiedBytes(store, 'recovery-1'))?.[0]).toBe(1)

        version.value = 2
        const write = recovery.persistNow()
        await started.promise
        const cleanups = {
          save: () => recovery.markProtectedVersion(2),
          discard: () => recovery.discardRecovery(),
          disable: () => {
            setEnabled(false)
            // Writes nothing while disabled, but waits for the cleanup.
            return recovery.persistNow()
          }
        }
        const outcome = Promise.allSettled([write, cleanups[action]()])
        const failure = new Error('Could not build recovery copy')
        nextCopy.reject(failure)
        expect(await outcome).toEqual([
          { status: 'rejected', reason: failure },
          { status: 'fulfilled', value: undefined }
        ])

        expect(await store.list()).toEqual([])
      } finally {
        recovery.disposeRecovery()
      }
    })
  }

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

  test('an older save leaves newer edits scheduled for a recovery copy', async () => {
    jest.useFakeTimers()
    const version = ref(0)
    const store = createMemoryRecoveryStore()
    const waiting = createDeferred<Uint8Array>()
    let now = 0
    let interrupted = false
    const advance = async (ms: number) => {
      now += ms
      jest.advanceTimersByTime(ms)
      await settle()
    }
    const recovery = createDocumentRecovery({
      state: { documentName: 'Edited during save' },
      version: () => version.value,
      recoveryId: 'save-overlap',
      store,
      autosaves: () => false,
      timing: { quietMs: 3_000, maxWaitMs: 10_000, costSpacing: 0 },
      now: () => now,
      buildFigFile() {
        if (version.value === 2 && !interrupted) {
          interrupted = true
          return waiting.promise
        }
        return Uint8Array.of(version.value)
      }
    })

    try {
      version.value = 1
      await recovery.persistNow()
      expect((await copiedBytes(store, 'save-overlap'))?.[0]).toBe(1)

      version.value = 2
      await settle()
      await advance(3_000)
      expect(interrupted).toBe(true)

      const save = recovery.markProtectedVersion(1)
      waiting.resolve(Uint8Array.of(2))
      await save
      await advance(10_000)

      expect((await copiedBytes(store, 'save-overlap'))?.[0]).toBe(2)
    } finally {
      waiting.resolve(Uint8Array.of(2))
      recovery.disposeRecovery()
      jest.useRealTimers()
    }
  })

  test('preserves a snapshot newer than the saved version', async () => {
    const { version, store, recovery } = setup()
    version.value = 2
    await recovery.persistNow()

    await recovery.markProtectedVersion(1)

    expect((await copiedBytes(store, 'recovery-1'))?.[0]).toBe(2)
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
      expect((await copiedBytes(store, 'recovery-1'))?.[0]).toBe(changes.capture())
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
    const written: (number | undefined)[] = []
    const store: RecoveryStore = {
      ...memory,
      async write(input) {
        const meta = await memory.write(input)
        written.push((await copiedBytes(memory, input.id))?.[0])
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
