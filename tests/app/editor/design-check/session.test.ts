import { afterEach, describe, expect, jest, spyOn, test } from 'bun:test'

import { nextTick, toRaw, watch } from 'vue'

import { fontManager } from '@open-pencil/core/text'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createDeferred } from '@open-pencil/std/async'

import { createEditorStore } from '@/app/editor/session'
import { appPreferences, parseAppPreferences } from '@/app/settings/preferences/store'

const stores: ReturnType<typeof createEditorStore>[] = []
const teardowns: (() => void)[] = []
let previousPreferences: typeof appPreferences.value | undefined
afterEach(() => {
  for (const teardown of teardowns.splice(0)) teardown()
  for (const store of stores.splice(0)) store.dispose()
  if (previousPreferences) appPreferences.value = previousPreferences
  previousPreferences = undefined
  jest.useRealTimers()
})

/** Canvas markers follow the preference, which a fresh profile now leaves off. */
function setMarkersOnCanvas(showOnCanvas: boolean) {
  previousPreferences ??= structuredClone(toRaw(appPreferences.value))
  const preferences = structuredClone(toRaw(appPreferences.value))
  preferences.designCheck.showOnCanvas = showOnCanvas
  appPreferences.value = preferences
}

/** Two pages, each with text small enough for the design check to mark on the canvas. */
function twoPagesWithIssues() {
  setMarkersOnCanvas(true)
  const graph = new SceneGraph()
  const first = graph.getPages()[0]
  const second = graph.addPage('Second')
  const [firstText, secondText] = [first, second].map((page) =>
    graph.createNode('TEXT', page.id, { name: 'Caption', text: 'Caption', fontSize: 8 })
  )
  const store = createEditorStore(graph)
  stores.push(store)
  const checkedPages: string[] = []
  watch(
    store.designCheck.snapshot,
    (snapshot) => {
      if (snapshot) checkedPages.push(snapshot.pageId)
    },
    { flush: 'sync' }
  )
  const markedNodes = () => (store.state.designIssues?.markers ?? []).map((m) => m.nodeId)
  return { store, first, second, firstText, secondText, checkedPages, markedNodes }
}

/** The editor's own switch; the app's adds a progress overlay with timers of its own. */
async function switchPage(store: ReturnType<typeof createEditorStore>, pageId: string) {
  const prepared = await store.preparePage(pageId)
  if (prepared) store.commitPageSwitch(prepared)
  await nextTick()
}

/** Lets the check scheduled after a change run. */
async function settleCheck() {
  jest.advanceTimersByTime(1000)
  await nextTick()
}

describe('canvas markers', () => {
  test('stay off when nothing is stored, and appear once turned on', async () => {
    jest.useFakeTimers()
    // This harness has no localStorage, so an empty profile is the value nothing stored parses to.
    previousPreferences ??= structuredClone(toRaw(appPreferences.value))
    appPreferences.value = parseAppPreferences(null)

    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const text = graph.createNode('TEXT', page.id, {
      name: 'Caption',
      text: 'Caption',
      fontSize: 8
    })
    const store = createEditorStore(graph)
    stores.push(store)
    await nextTick()

    expect(store.designCheck.enabled.value).toBe(false)
    expect(store.designCheck.snapshot.value).toBeNull()
    expect(store.state.designIssues?.markers ?? []).toEqual([])

    setMarkersOnCanvas(true)
    await nextTick()

    expect((store.state.designIssues?.markers ?? []).map((marker) => marker.nodeId)).toEqual([
      text.id
    ])
  })
})

describe('the design check across a page switch', () => {
  test('checks the new page once, after the switch', async () => {
    jest.useFakeTimers()
    const { store, first, second, firstText, secondText, checkedPages, markedNodes } =
      twoPagesWithIssues()
    expect(store.designCheck.snapshot.value?.pageId).toBe(first.id)
    expect(markedNodes()).toEqual([firstText.id])

    await switchPage(store, second.id)
    // The previous page's markers would point at layers that are no longer shown.
    expect(markedNodes()).toEqual([])
    expect(checkedPages).toEqual([])

    await settleCheck()
    expect(checkedPages).toEqual([second.id])
    expect(markedNodes()).toEqual([secondText.id])
  })

  test('opening an issue on another page checks that page right away', async () => {
    jest.useFakeTimers()
    const { store, second, secondText, checkedPages } = twoPagesWithIssues()
    const issue = {
      id: `min-text-size:${secondText.id}:0`,
      ruleId: 'min-text-size',
      nodeId: secondText.id,
      pageId: second.id,
      severity: 'warning' as const,
      message: '',
      nodeName: 'Caption',
      nodePath: ['Caption']
    }

    await store.designCheck.openIssue(issue)

    // The Lint panel focuses the issue's row, which needs the new page's issues already.
    expect(checkedPages).toEqual([second.id])
    expect(store.designCheck.snapshot.value?.issues.map(({ id }) => id)).toContain(issue.id)
    expect(store.designCheck.focusedIssueId.value).toBe(issue.id)
  })
})

describe('a page visited before', () => {
  test('shows its last result at once when nothing on it changed', async () => {
    jest.useFakeTimers()
    const { store, first, second, secondText, markedNodes } = twoPagesWithIssues()
    await switchPage(store, second.id)
    await settleCheck()
    await switchPage(store, first.id)
    await settleCheck()

    await switchPage(store, second.id)

    // Before the check that follows the switch runs.
    expect(markedNodes()).toEqual([secondText.id])
  })

  test('shows the first page checked at once too', async () => {
    jest.useFakeTimers()
    const { store, first, second, firstText, markedNodes } = twoPagesWithIssues()
    await switchPage(store, second.id)
    // The second page's check replaces the first's result; the background checks wait longer.
    jest.advanceTimersByTime(300)
    await nextTick()

    await switchPage(store, first.id)

    expect(markedNodes()).toEqual([firstText.id])
  })

  test('waits for a new check when it changed while away', async () => {
    jest.useFakeTimers()
    const { store, first, second, secondText, markedNodes } = twoPagesWithIssues()
    await switchPage(store, second.id)
    await settleCheck()
    await switchPage(store, first.id)
    await settleCheck()
    store.updateNode(secondText.id, { fontSize: 16 })

    await switchPage(store, second.id)
    expect(markedNodes()).toEqual([])

    await settleCheck()
    expect(markedNodes()).toEqual([])
  })
})

describe('the focused issue', () => {
  test('is dropped as soon as its layer is deleted', () => {
    const { store, firstText } = twoPagesWithIssues()
    store.designCheck.openMarker([firstText.id])
    expect(store.designCheck.focusedIssueId.value).not.toBeNull()

    // Until the next check, the panel still lists the deleted layer's issue and would reveal it.
    store.deleteSelected()

    expect(store.designCheck.focusedIssueId.value).toBeNull()
  })

  test('is dropped once the check no longer finds it', async () => {
    jest.useFakeTimers()
    const { store, firstText } = twoPagesWithIssues()
    store.designCheck.openMarker([firstText.id])

    store.updateNode(firstText.id, { fontSize: 16 })
    await nextTick()
    jest.advanceTimersByTime(1000)
    await nextTick()

    expect(store.designCheck.focusedIssueId.value).toBeNull()
  })
})

describe('an ignored finding', () => {
  test('leaves the check, the markers and the other pages until restored', async () => {
    jest.useFakeTimers()
    const { store, firstText, secondText, second, markedNodes } = twoPagesWithIssues()
    const pageIssues = () => store.designCheck.snapshot.value?.issues.map(({ nodeId }) => nodeId)
    const pageIgnored = () =>
      store.designCheck.snapshot.value?.ignored.map(({ nodeId, ruleId }) => [nodeId, ruleId])
    expect(pageIssues()).toContain(firstText.id)

    const ignored = [
      { nodeId: firstText.id, ruleId: 'min-text-size' },
      { nodeId: secondText.id, ruleId: 'min-text-size' }
    ]
    store.designCheck.setIgnored(ignored, true)
    await nextTick()
    await settleCheck()

    expect(pageIssues()).not.toContain(firstText.id)
    expect(pageIgnored()).toEqual([[firstText.id, 'min-text-size']])
    expect(markedNodes()).toEqual([])
    const secondPage = store.designCheck.pages.results.value.get(second.id)
    expect(secondPage?.issues.map(({ nodeId }) => nodeId)).not.toContain(secondText.id)
    expect(secondPage?.ignored.map(({ nodeId }) => nodeId)).toEqual([secondText.id])

    store.designCheck.setIgnored([ignored[0]], false)
    await nextTick()
    await settleCheck()

    expect(pageIssues()).toContain(firstText.id)
    expect(pageIgnored()).toEqual([])
    expect(markedNodes()).toEqual([firstText.id])
  })

  test('comes back when the ignore is undone', async () => {
    jest.useFakeTimers()
    const { store, firstText, markedNodes } = twoPagesWithIssues()
    store.designCheck.setIgnored([{ nodeId: firstText.id, ruleId: 'min-text-size' }], true)
    await nextTick()
    expect(markedNodes()).toEqual([])

    store.undo.undo()
    await nextTick()
    await settleCheck()

    expect(store.designCheck.snapshot.value?.ignored).toEqual([])
    expect(markedNodes()).toEqual([firstText.id])
  })
})

describe('opening an ignored finding layer', () => {
  function presentEachPageSwitch(store: ReturnType<typeof createEditorStore>) {
    store.onPreparationEvent('preparation:updated', (preparation) => {
      if (preparation.phase === 'preparing-render') {
        queueMicrotask(() => store.preparationController.acknowledgePresentation(store.state))
      }
    })
  }

  test('on another page switches through a page preparation and selects it', async () => {
    const { store, second, secondText } = twoPagesWithIssues()
    presentEachPageSwitch(store)
    const preparations: string[] = []
    store.onPreparationEvent('preparation:started', ({ kind }) => preparations.push(kind))

    await store.designCheck.openLayer(secondText.id)

    expect(preparations).toEqual(['page-switch'])
    expect(store.state.currentPageId).toBe(second.id)
    expect([...store.state.selectedIds]).toEqual([secondText.id])
  })

  test('leaves the selection alone when another page switch takes over', async () => {
    const { store, secondText } = twoPagesWithIssues()
    presentEachPageSwitch(store)
    const third = store.graph.addPage('Third').id
    store.graph.updateNode(secondText.id, { fontFamily: 'Sample Slow' })
    const fontRequested = createDeferred<undefined>()
    const releaseFont = createDeferred<null>()
    const load = spyOn(fontManager, 'loadFont').mockImplementation(async (family) => {
      if (family !== 'Sample Slow') {
        return null
      }
      fontRequested.resolve(undefined)
      return releaseFont.promise
    })
    teardowns.push(() => {
      releaseFont.resolve(null)
      load.mockRestore()
    })

    const opening = store.designCheck.openLayer(secondText.id)
    await fontRequested.promise
    await store.switchPage(third)
    releaseFont.resolve(null)
    await opening

    expect(store.state.currentPageId).toBe(third)
    expect([...store.state.selectedIds]).toEqual([])
  })
})
