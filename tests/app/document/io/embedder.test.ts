import { describe, expect, test } from 'bun:test'

import { ref } from 'vue'

import { connectOpenPencilFrame } from '@open-pencil/embed'
import { createDeferred } from '@open-pencil/std/async'
import { FakeWindow, pair, settle } from '@open-pencil/test-support/embed/windows'

import { startEmbedderBridge, type EmbeddedDocument } from '@/app/document/io/embedder'
import type { DocumentKeeper } from '@/app/document/io/types'

const PAGE = 'https://host.example'
const APP = 'https://design.example'

function harness({
  tabOpen = true,
  opening = Promise.resolve(),
  onOpening = () => undefined
}: { tabOpen?: boolean; opening?: Promise<unknown>; onOpening?: () => void } = {}) {
  const pageWindow = new FakeWindow(PAGE)
  const appWindow = new FakeWindow(APP)
  const { toPage, toFrame } = pair(pageWindow, appWindow)
  const kept: File[] = []
  const page = connectOpenPencilFrame(
    { contentWindow: toFrame },
    {
      origin: APP,
      listener: pageWindow,
      save: ({ file }) => {
        kept.push(file)
        return {}
      }
    }
  )
  const edited = ref(false)
  const opened: string[] = []
  let keeper: DocumentKeeper | null = null
  const document: EmbeddedDocument = {
    state: { documentName: 'Design', documentKind: 'design' },
    hasUnsavedChanges: () => edited.value,
    saveFigFileCopy: async (write) => {
      await write(new Uint8Array([1, 2, 3]))
      edited.value = false
      return true
    },
    setKeptDocumentSource: (next) => {
      keeper = next
    }
  }
  const stop = startEmbedderBridge(PAGE, Object.assign(appWindow, { parent: toPage }), {
    open: async (file) => {
      onOpening()
      await opening
      opened.push(`${file.name}:${file.size}`)
      return document
    },
    isOpen: () => tabOpen
  })
  return { page, edited, opened, kept, keeper: () => keeper, stop, appWindow }
}

describe('startEmbedderBridge', () => {
  test('opens the page’s file and saves it back through the page', async () => {
    const { page, edited, opened, kept, keeper } = harness()
    const names: string[] = []
    const edits: boolean[] = []
    page.on('opened', ({ name }) => names.push(name))
    page.on('edited', (event) => edits.push(event.edited))
    await page.ready

    await page.open(new File(['abcd'], 'design.fig'), { save: true })
    expect(opened).toEqual(['design.fig:4'])
    await settle()
    expect(names).toEqual(['Design'])

    edited.value = true
    await settle()
    await keeper()?.keep(new File(['saved'], 'design.fig'))
    expect(await kept[0]?.text()).toBe('saved')
    expect(edits).toEqual([true])
  })

  test('leaves saving to the document when the page keeps nothing', async () => {
    const { page, keeper } = harness()
    await page.ready
    await page.open(new File(['abcd'], 'design.fig'))
    expect(keeper()).toBeNull()
  })

  test('exports the open document as a .fig file', async () => {
    const { page, edited } = harness()
    await page.ready
    await page.open(new File(['abcd'], 'design.fig'))
    edited.value = true
    const file = await page.export()
    expect(file.name).toBe('Design.fig')
    expect([...new Uint8Array(await file.arrayBuffer())]).toEqual([1, 2, 3])
  })

  test('refuses an export before an open, or after its tab closed', async () => {
    const first = harness()
    await first.page.ready
    await expect(first.page.export()).rejects.toThrow('No document is open')

    const closed = harness({ tabOpen: false })
    await closed.page.ready
    await closed.page.open(new File(['abcd'], 'design.fig'))
    await expect(closed.page.export()).rejects.toThrow('No document is open')
  })

  test('stays quiet about a file that finishes opening after it stopped', async () => {
    const opening = createDeferred<undefined>()
    const entered = createDeferred<undefined>()
    const { page, edited, opened, stop, appWindow } = harness({
      opening: opening.promise,
      onOpening: () => entered.resolve(undefined)
    })
    const heard: string[] = []
    page.on('opened', () => heard.push('opened'))
    page.on('edited', () => heard.push('edited'))
    await page.ready
    void page.open(new File(['abcd'], 'design.fig')).catch(() => undefined)
    await entered.promise
    stop()
    opening.resolve(undefined)
    await settle()
    edited.value = true
    await settle()
    expect(opened).toEqual(['design.fig:4'])
    expect(heard).toEqual([])
    expect(appWindow.listening).toBe(0)
  })
})
