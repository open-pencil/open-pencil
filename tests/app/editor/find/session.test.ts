import { afterEach, describe, expect, jest, test } from 'bun:test'

import { nextTick } from 'vue'

import { SceneGraph } from '@open-pencil/scene-graph'

import { createFind } from '@/app/editor/find/session'
import { createEditorStore } from '@/app/editor/session'

const stores: ReturnType<typeof createEditorStore>[] = []
afterEach(() => {
  for (const store of stores.splice(0)) store.dispose()
  jest.useRealTimers()
})

/** A document whose first page holds `texts` and whose second holds one more `pencil`. */
function documentWith(...texts: string[]) {
  jest.useFakeTimers()
  const graph = new SceneGraph()
  const [page] = graph.getPages()
  const nodes = texts.map((text) => graph.createNode('TEXT', page.id, { text }))
  const archive = graph.addPage('Archive')
  const archived = graph.createNode('TEXT', archive.id, { text: 'archived pencil' })
  const store = createEditorStore(graph)
  stores.push(store)
  const { find } = store
  return {
    store,
    find,
    nodes,
    archived,
    places: () => find.matches.value.map(({ nodeId, start }) => `${nodeId}@${start}`),
    texts: () => nodes.map(({ id }) => graph.getNode(id)?.text)
  }
}

async function searchFor(
  { find }: ReturnType<typeof documentWith>,
  query: string,
  options: Partial<ReturnType<typeof documentWith>['find']['options']> = {}
) {
  find.open()
  Object.assign(find.options, { query, ...options })
  await settle()
}

async function settle() {
  await nextTick()
  jest.advanceTimersByTime(1000)
  await nextTick()
}

describe('finding', () => {
  test('selects the first match, marks them all, and walks round past the ends', async () => {
    const doc = documentWith('Pencil and pencil', 'a pencil')
    await searchFor(doc, 'pencil')
    const [a, b] = doc.nodes
    expect(doc.places()).toEqual([`${a.id}@0`, `${a.id}@11`, `${b.id}@2`])
    expect([...doc.store.state.selectedIds]).toEqual([a.id])
    expect(doc.store.state.textMatches?.matches).toHaveLength(3)

    await doc.find.goTo(-1)
    expect([...doc.store.state.selectedIds]).toEqual([b.id])
    expect(doc.store.state.textMatches?.current).toMatchObject({ nodeId: b.id })
  })

  test('follows edits while open, staying on its match, and leaves no marks once closed', async () => {
    const doc = documentWith('pencil', 'a pencil')
    await searchFor(doc, 'pencil')
    await doc.find.goTo(1)
    doc.store.updateNodeWithUndo(doc.nodes[0].id, { text: 'gone' })
    await settle()
    expect(doc.places()).toEqual([`${doc.nodes[1].id}@2`])
    expect(doc.find.index.value).toBe(0)

    doc.find.close()
    await nextTick()
    expect(doc.store.state.textMatches).toBeNull()
  })

  test('searches every page when asked', async () => {
    const doc = documentWith('pencil')
    await searchFor(doc, 'pencil', { scope: 'document' })
    expect(doc.places()).toEqual([`${doc.nodes[0].id}@0`, `${doc.archived.id}@9`])
  })
})

describe('layers found by name', () => {
  async function withNames() {
    const doc = documentWith('pencil')
    const page = doc.store.state.currentPageId
    const frame = doc.store.graph.createNode('FRAME', page, { name: 'Pencil card' })
    await searchFor(doc, 'pencil')
    return { ...doc, frame }
  }

  test('are listed and selected, with no mark on the canvas', async () => {
    const { store, find, nodes, frame, places } = await withNames()
    expect(places()).toEqual([`${nodes[0].id}@0`, `${frame.id}@0`])
    await find.goTo(1)
    expect([...store.state.selectedIds]).toEqual([frame.id])
    expect(store.state.textMatches?.matches.map(({ nodeId }) => nodeId)).toEqual([nodes[0].id])
  })

  test('are narrowed to a kind, and left out while replacing', async () => {
    const doc = await withNames()
    const { find, nodes, frame, places } = doc
    find.options.kind = 'frame'
    await settle()
    expect(places()).toEqual([`${frame.id}@0`])
    expect(find.kindCounts.value).toEqual({ text: 1, frame: 1 })

    find.replacing.value = true
    find.options.replacement = 'pen'
    await nextTick()
    expect(places()).toEqual([`${nodes[0].id}@0`])
    jest.useRealTimers()
    expect(await find.replaceAll()).toBe(1)
    expect(doc.texts()).toEqual(['pen'])
    expect(doc.store.graph.getNode(frame.id)?.name).toBe('Pencil card')
  })
})

describe('replacing', () => {
  test('one match goes at a time, even when its replacement holds the query', async () => {
    const doc = documentWith('red and red', 'red')
    await searchFor(doc, 'red', { replacement: 'redder' })
    jest.useRealTimers()
    await doc.find.replaceCurrent()
    expect(doc.texts()).toEqual(['redder and red', 'red'])
    await doc.find.replaceCurrent()
    expect(doc.texts()).toEqual(['redder and redder', 'red'])
    await doc.find.replaceCurrent()
    expect(doc.texts()).toEqual(['redder and redder', 'redder'])
  })

  test('a match an edit has just taken away leaves the next one shown, not replaced', async () => {
    const doc = documentWith('pencil', 'a pencil')
    await searchFor(doc, 'pencil', { replacement: 'pen' })
    doc.store.updateNodeWithUndo(doc.nodes[0].id, { text: 'gone' })
    await doc.find.replaceCurrent()
    expect(doc.texts()).toEqual(['gone', 'a pencil'])
    expect([...doc.store.state.selectedIds]).toEqual([doc.nodes[1].id])

    await doc.find.replaceCurrent()
    expect(doc.texts()).toEqual(['gone', 'a pen'])
  })

  test('only the match shown goes, not another that an edit or the query puts in its place', async () => {
    const doc = documentWith('pencil pencil')
    await searchFor(doc, 'pencil', { replacement: 'ink' })
    doc.store.updateNodeWithUndo(doc.nodes[0].id, { text: 'pencil' })
    await doc.find.replaceCurrent()
    expect(doc.texts()).toEqual(['pencil'])

    doc.find.options.query = 'pen'
    await doc.find.replaceCurrent()
    expect(doc.texts()).toEqual(['pencil'])
    await doc.find.replaceCurrent()
    expect(doc.texts()).toEqual(['inkcil'])
  })

  test('nothing goes when a page of the document cannot be read', async () => {
    const { store, texts } = documentWith('pencil')
    const find = createFind(store, store.state, store.switchPage)
    find.open()
    Object.assign(find.options, { query: 'pencil', replacement: 'pen', scope: 'document' })
    await settle()
    jest.useRealTimers()
    const load = jest.spyOn(store, 'loadPageNodes').mockRejectedValueOnce(new Error('unread'))
    await expect(find.replaceAll()).rejects.toThrow('unread')
    expect(texts()).toEqual(['pencil'])

    load.mockRestore()
    expect(await find.replaceAll()).toBe(2)
    expect(texts()).toEqual(['pen'])
    find.dispose()
  })

  test('nothing goes when the search changes while the document is read', async () => {
    const doc = documentWith('pencil')
    await searchFor(doc, 'pencil', { replacement: 'pen', scope: 'document' })
    jest.useRealTimers()
    for (const change of [{ scope: 'page' }, { replacement: 'brush' }, { query: 'pen' }] as const) {
      const done = doc.find.replaceAll()
      Object.assign(doc.find.options, change)
      expect(await done).toBeNull()
      expect(doc.texts()).toEqual(['pencil'])
      Object.assign(doc.find.options, { query: 'pencil', replacement: 'pen', scope: 'document' })
    }
    expect(await doc.find.replaceAll()).toBe(2)
  })

  test('nothing goes in another document that takes the place of the one searched', async () => {
    const doc = documentWith('pencil')
    await searchFor(doc, 'pencil', { replacement: 'pen', scope: 'document' })
    jest.useRealTimers()
    const { id } = doc.nodes[0]
    // The same file read again has the same ids.
    const other = new SceneGraph()
    const twin = other.createNode('TEXT', other.getPages()[0].id, { id, text: 'pencil' })
    expect(twin.id).toBe(id)
    const done = doc.find.replaceAll()
    doc.store.replaceGraph(other)
    expect(await done).toBeNull()
    expect(twin.text).toBe('pencil')
  })

  test('every match goes at once, over the text as it is now, and one undo restores it', async () => {
    const doc = documentWith('pencil', 'Pencil')
    await searchFor(doc, 'pencil', { replacement: 'pen' })
    // Not searched again yet.
    doc.store.graph.updateNode(doc.nodes[0].id, { text: 'my pencil' })
    jest.useRealTimers()
    expect(await doc.find.replaceAll()).toBe(2)
    expect(doc.texts()).toEqual(['my pen', 'Pen'])
    doc.store.undo.undo()
    expect(doc.texts()).toEqual(['my pencil', 'Pencil'])
  })

  test('it goes in as asked, and a panel closed meanwhile stays closed', async () => {
    const doc = documentWith('pencil', 'pencil')
    await searchFor(doc, 'pencil', { replacement: 'pen' })
    jest.useRealTimers()
    const done = doc.find.replaceAll()
    doc.find.options.replacement = 'brush'
    doc.find.close()
    expect(await done).toBe(2)
    expect(doc.texts()).toEqual(['pen', 'pen'])
    expect(doc.find.matches.value).toEqual([])
    expect(doc.store.state.textMatches).toBeNull()
  })
})
