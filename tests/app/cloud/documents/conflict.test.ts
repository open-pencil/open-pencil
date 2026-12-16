import { describe, expect, spyOn, test } from 'bun:test'

import {
  readConflictPreview,
  resolveCloudConflict,
  type CloudConflictChoice
} from '@/app/cloud/documents/conflict'
import { StorageConflictChangedError } from '@/app/storage/sync'

import { drainStorageSync as drain, offeredConflict } from '#tests/helpers/storage/revisions'
import { binding, setOnline, useStorageWindows } from '#tests/helpers/storage/windows'

const storage = useStorageWindows()
const { openWindow, editAndSave, stored, local, queued } = storage

/** The bytes of each document on the provider besides the original, in the order they were made. */
const copies = () =>
  [...storage.provider.documents]
    .filter(([id]) => id !== binding.documentId)
    .map(([, document]) => [...document.bytes])

/**
 * A collaborator's revision is stored, and the second window's save conflicts with it. The first
 * window offers the choice for that conflict, which it reads as the choice opens.
 */
async function offerChoice() {
  const first = await openWindow()
  const second = await openWindow()
  const third = await openWindow()
  const elsewhere = await openWindow()
  const storedWork = await editAndSave(elsewhere, 'Elsewhere')
  await drain()
  const secondWork = await editAndSave(second, 'Second')
  await drain()
  const offered = await offeredConflict(binding.documentId)
  return { first, third, storedWork, secondWork, offered }
}

describe('a conflict choice', () => {
  test.each<CloudConflictChoice>(['use-cloud', 'keep-both', 'use-mine'])(
    'made for a conflict resolved elsewhere leaves a save that conflicted since (%s)',
    async (choice) => {
      const { first, third, storedWork, secondWork, offered } = await offerChoice()
      // Meanwhile the third window keeps both, and then makes a save that conflicts in turn.
      await resolveCloudConflict(
        third,
        'keep-both',
        'Design (second window)',
        await offeredConflict(binding.documentId)
      )
      await drain()
      const thirdWork = await editAndSave(third, 'Third')
      await drain()

      // The person confirms the first window's choice, made for the conflict that is gone.
      await expect(
        resolveCloudConflict(first, choice, 'Design (copy)', offered)
      ).rejects.toBeInstanceOf(StorageConflictChangedError)
      await drain()

      expect(copies()).toEqual([secondWork])
      expect(stored()).toEqual(storedWork)
      expect(await local()).toEqual(thirdWork)
      expect(await queued()).toBe(1)
      expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
        syncStatus: 'conflict'
      })
    }
  )

  test('goes through while the save it was made for still waits first', async () => {
    const { first, third, secondWork, offered } = await offerChoice()
    // Another window's save queues behind the one the choice is for, which still waits first.
    setOnline(false)
    const thirdWork = await editAndSave(third, 'Third')

    await resolveCloudConflict(first, 'keep-both', 'Design (second window)', offered)
    setOnline(true)
    await drain()

    expect(copies()).toEqual([secondWork])
    expect(await local()).toEqual(thirdWork)
    // The save queued behind it conflicts in turn, with a choice of its own.
    expect(await offeredConflict(binding.documentId)).not.toEqual(offered)
  })
})

describe('a conflict choice’s preview', () => {
  /** The second window's save conflicts, and the copy that holds it has a preview. */
  async function previewedConflict() {
    const { first, offered } = await offerChoice()
    await storage.store.writeThumb(binding.documentId, new Uint8Array([7]))
    return { first, offered }
  }

  test('is the copy’s while the copy holds the save the choice is for', async () => {
    const { offered } = await previewedConflict()
    expect(await readConflictPreview(binding.documentId, offered)).toEqual(new Uint8Array([7]))
  })

  test('is none once another window’s save takes the copy while it is read', async () => {
    const { first, offered } = await previewedConflict()
    const readThumb = storage.store.readThumb.bind(storage.store)
    spyOn(storage.store, 'readThumb').mockImplementationOnce(async (id) => {
      setOnline(false)
      await editAndSave(first, 'First')
      return readThumb(id)
    })

    expect(await readConflictPreview(binding.documentId, offered)).toBeNull()
  })
})
