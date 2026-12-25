import { afterEach, describe, expect, test } from 'bun:test'

import { until } from '@vueuse/core'
import { noop } from 'es-toolkit'

import { SceneGraph } from '@open-pencil/scene-graph'
import { asDouble } from '@open-pencil/test-support/doubles'

import {
  answerConflictPrompt,
  conflictPrompt,
  type ConflictChoice
} from '@/app/document/io/save/conflict/prompt'
import { saveAskingToReplace } from '@/app/document/io/save/conflict/save'
import { FileChangedOnDiskError } from '@/app/document/io/source/modified'
import { createEditorStore, type EditorStore } from '@/app/editor/session'

import { settle } from '#tests/helpers/async'

const stores: EditorStore[] = []

/** A file on disk that another program can change; `onWritten` runs before a save swaps in. */
function fileOnDisk() {
  const file = {
    modified: 1,
    content: 'opened',
    onWritten: noop as () => void,
    change() {
      file.modified += 10
      file.content = 'theirs'
    }
  }
  const handle = asDouble<FileSystemFileHandle>({
    kind: 'file',
    name: 'Checkout.fig',
    getFile: async () => new File([file.content], 'Checkout.fig', { lastModified: file.modified }),
    createWritable: async () => {
      const written = new WritableStream({
        close() {
          file.modified++
          file.content = 'ours'
        }
      })
      const pipeInto = new WritableStream({
        write: () => file.onWritten()
      })
      return Object.assign(pipeInto, { close: () => written.close() })
    }
  })
  return { file, handle }
}

async function openEdited() {
  const { file, handle } = fileOnDisk()
  const store = createEditorStore(new SceneGraph())
  stores.push(store)
  store.setDocumentSource('Checkout.fig', 'fig', handle)
  await settle()
  store.markDocumentChanged()
  return { file, store }
}

afterEach(() => {
  for (const store of stores.splice(0)) store.dispose()
})

describe('saving over a file another program changed', () => {
  test('is refused, keeping the file and the edits', async () => {
    const { file, store } = await openEdited()
    file.change()
    await expect(store.saveFigFile()).rejects.toBeInstanceOf(FileChangedOnDiskError)
    expect(file.content).toBe('theirs')
    expect(store.hasUnsavedChanges()).toBe(true)
  })

  test('is refused when the change comes while the save is written', async () => {
    const { file, store } = await openEdited()
    file.onWritten = () => {
      if (file.content !== 'theirs') file.change()
    }
    await expect(store.saveFigFile()).rejects.toBeInstanceOf(FileChangedOnDiskError)
    expect(file.content).toBe('theirs')
  })

  test('leaves saves one after another alone', async () => {
    const { file, store } = await openEdited()
    expect(await Promise.all([store.saveFigFile(), store.saveFigFile()])).toEqual([true, true])
    store.markDocumentChanged()
    expect(await store.saveFigFile()).toBe(true)
    expect(file.content).toBe('ours')
  })

  test.each<[ConflictChoice, boolean, string]>([
    ['replace', true, 'ours'],
    ['cancel', false, 'theirs']
  ])('asks the person, who may %s', async (choice, saved, content) => {
    const { file, store } = await openEdited()
    file.change()
    const saving = saveAskingToReplace(store)
    const prompt = await until(conflictPrompt).not.toBeNull()
    expect(prompt?.documentName).toBe(store.state.documentName)
    answerConflictPrompt(choice)
    expect(await saving).toBe(saved)
    expect(file.content).toBe(content)
    expect(store.hasUnsavedChanges()).toBe(!saved)
  })

  test('reloads the file in place of the edits when asked to', async () => {
    let reloads = 0
    const saved = await saveAskingToReplace(
      {
        state: { documentName: 'Checkout' },
        saveFigFile: () => Promise.reject(new FileChangedOnDiskError()),
        reloadDiscardingChanges: async () => void reloads++
      },
      async () => 'reload'
    )
    expect(saved).toBe(false)
    expect(reloads).toBe(1)
  })

  test('passes on any other failure without asking', async () => {
    const saving = saveAskingToReplace(
      {
        state: { documentName: 'Checkout' },
        saveFigFile: () => Promise.reject(new Error('Disk full')),
        reloadDiscardingChanges: () => Promise.resolve()
      },
      async () => {
        throw new Error('Unexpected question')
      }
    )
    await expect(saving).rejects.toThrow('Disk full')
  })
})
