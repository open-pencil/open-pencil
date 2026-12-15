import 'fake-indexeddb/auto'
import { afterEach, expect, spyOn, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { createEditorStore, type EditorStore } from '@/app/editor/session/create'
import {
  addAgent,
  follow,
  followedLabel,
  presenceByPage,
  presenceOf,
  renameAgent,
  setOwnerColor,
  setPeers,
  type AgentHandle
} from '@/app/presence/registry'

const stores: ReturnType<typeof createEditorStore>[] = []
afterEach(() => {
  for (const store of stores.splice(0)) store.dispose()
})

function setup() {
  const store = createEditorStore()
  stores.push(store)
  return { store, pageId: store.state.currentPageId, other: store.graph.addPage('Other').id }
}

const red = { r: 1, g: 0, b: 0, a: 1 }

test('draws active agents on their page, in their owner color', () => {
  const { store, pageId, other } = setup()
  const here = addAgent(store, 'chat')
  const there = addAgent(store, 'chat')
  here.update({ status: 'editing', cursor: { x: 5, y: 6, pageId } })
  there.update({ status: 'editing', cursor: { x: 1, y: 1, pageId: other } })
  setOwnerColor(store, red)
  expect(store.state.presenceCursors).toEqual([
    {
      id: `agent:${here.id}`,
      kind: 'agent',
      name: here.name,
      color: red,
      x: 5,
      y: 6,
      selection: undefined,
      outline: undefined
    }
  ])
})

test('hides idle agents and gives each a different callsign', () => {
  const { store, pageId } = setup()
  const agents = Array.from({ length: 5 }, () => addAgent(store, 'chat'))
  expect(new Set(agents.map((agent) => agent.name)).size).toBe(5)
  agents[0]?.update({ status: 'idle', cursor: { x: 0, y: 0, pageId } })
  expect(store.state.presenceCursors).toEqual([])
})

/** The color each agent's cursor is drawn in, as comparable strings. */
function cursorColors(store: EditorStore, agents: readonly AgentHandle[]): string[] {
  return agents.map((agent) => {
    const cursor = store.state.presenceCursors.find((entry) => entry.id === `agent:${agent.id}`)
    return JSON.stringify(expectDefined(cursor, `a cursor for ${agent.name}`).color)
  })
}

function startWorking(store: EditorStore, pageId: string, count: number): AgentHandle[] {
  return Array.from({ length: count }, (_, index) => {
    const agent = addAgent(store, 'acp')
    agent.update({ status: 'editing', cursor: { x: index * 10, y: 0, pageId } })
    return agent
  })
}

test('outside a room, each of our agents is drawn in a color of its own', () => {
  const { store, pageId } = setup()
  const agents = startWorking(store, pageId, 4)
  expect(new Set(cursorColors(store, agents)).size).toBe(4)
})

test('an agent keeps its color while others come and go, and a newcomer takes a free one', () => {
  const { store, pageId } = setup()
  const [leaving, ...staying] = startWorking(store, pageId, 3)
  const before = cursorColors(store, staying)
  leaving?.remove()
  expect(cursorColors(store, staying)).toEqual(before)

  const newcomer = startWorking(store, pageId, 1)
  expect(before).not.toContain(cursorColors(store, newcomer)[0])
})

test('more agents than colors are all still drawn in one', () => {
  const { store, pageId } = setup()
  const agents = startWorking(store, pageId, 20)
  expect(cursorColors(store, agents).every(Boolean)).toBe(true)
})

test('in a room, all of our agents wear our color, as our peers see them', () => {
  const { store, pageId } = setup()
  setOwnerColor(store, red)
  startWorking(store, pageId, 3)
  expect(store.state.presenceCursors.map((cursor) => cursor.color)).toEqual([red, red, red])
})

test('page lists and the follow label show an agent in the color of its cursor', () => {
  const { store, pageId } = setup()
  const agents = startWorking(store, pageId, 3)
  const entries = presenceByPage(store).get(pageId) ?? []
  for (const agent of agents) {
    const [color] = cursorColors(store, [agent])
    const entry = entries.find((candidate) => candidate.id === `agent:${agent.id}`)
    expect(JSON.stringify(entry?.color)).toBe(color)
    follow(store, { kind: 'agent', agentId: agent.id })
    expect(JSON.stringify(followedLabel(store)?.color)).toBe(color)
  }
})

test('draws people and their agents with the person color', () => {
  const { store, pageId } = setup()
  setPeers(store, [
    {
      clientId: 3,
      name: 'Ana',
      color: red,
      cursor: { x: 1, y: 2, pageId },
      agents: [
        { id: 'a', name: 'Orbit', kind: 'mcp', status: 'thinking', cursor: { x: 3, y: 4, pageId } }
      ]
    }
  ])
  expect(
    store.state.presenceCursors.map(({ kind, name, color }) => ({ kind, name, color }))
  ).toEqual([
    { kind: 'person', name: 'Ana', color: red },
    { kind: 'agent', name: 'Orbit', color: red }
  ])
})

test('follows the page on screen', async () => {
  const { store, other } = setup()
  addAgent(store, 'chat').update({ status: 'editing', cursor: { x: 1, y: 1, pageId: other } })
  expect(store.state.presenceCursors).toHaveLength(0)
  store.preparationController.acknowledgePresentation({
    renderVersion: Number.MAX_SAFE_INTEGER,
    sceneVersion: Number.MAX_SAFE_INTEGER
  })
  await store.switchPage(other)
  expect(store.state.presenceCursors).toHaveLength(1)
})

/** The canvas point at the middle of the viewport. */
function centered(store: ReturnType<typeof createEditorStore>) {
  const { panX, panY, zoom } = store.state
  const { width, height } = store.getViewportSize()
  return { x: (width / 2 - panX) / zoom, y: (height / 2 - panY) / zoom }
}

test('following an agent takes the view to its page and keeps its cursor centered', async () => {
  const { store, other } = setup()
  store.preparationController.acknowledgePresentation({
    renderVersion: Number.MAX_SAFE_INTEGER,
    sceneVersion: Number.MAX_SAFE_INTEGER
  })
  const agent = addAgent(store, 'chat')
  agent.update({ status: 'editing', cursor: { x: 300, y: 200, pageId: other } })
  const switched = new Promise<string>((resolve) => {
    store.onEditorEvent('page:changed', resolve)
  })
  follow(store, { kind: 'agent', agentId: agent.id })
  expect(await switched).toBe(other)
  expect(centered(store)).toEqual({ x: 300, y: 200 })

  agent.update({ cursor: { x: 500, y: 100, pageId: other } })
  expect(centered(store)).toEqual({ x: 500, y: 100 })
})

/** Where the world point (x, y) is on screen. */
function screenOf(store: EditorStore, x: number, y: number) {
  const { panX, panY, zoom } = store.state
  return { x: x * zoom + panX, y: y * zoom + panY }
}

/** A page with a tall frame holding two layers and a small frame beside it, in an 800 × 600 view. */
function withFrames() {
  const { store, pageId } = setup()
  store.setViewportSize(800, 600)
  const tall = store.graph.createNode('FRAME', pageId, {
    x: 100,
    y: 100,
    width: 1400,
    height: 3000
  })
  const header = store.graph.createNode('RECTANGLE', tall.id, {
    x: 0,
    y: 0,
    width: 1400,
    height: 80
  })
  const footer = store.graph.createNode('TEXT', tall.id, { x: 20, y: 2900, width: 200, height: 40 })
  const small = store.graph.createNode('FRAME', pageId, {
    x: 2000,
    y: 100,
    width: 300,
    height: 200
  })
  return { store, pageId, tall, header, footer, small }
}

test('following an agent frames the top-level frame it works on, read from its top', () => {
  const { store, pageId, header } = withFrames()
  store.zoomToLevel(0.1)
  const agent = addAgent(store, 'chat')
  agent.update({ status: 'editing', cursor: { x: 100, y: 100, pageId }, selection: [header.id] })
  follow(store, { kind: 'agent', agentId: agent.id })
  // Zoom to selection's insets with the toolbar's leave a 700 × 440 area at (60, 60).
  expect(store.state.zoom).toBe(0.5)
  expect(screenOf(store, 800, 100)).toEqual({ x: 60 + 700 / 2, y: 60 })
})

test('the view rests while the agent stays in a frame and moves when it goes to another', () => {
  const { store, pageId, header, footer, small } = withFrames()
  const agent = addAgent(store, 'chat')
  agent.update({ status: 'editing', cursor: { x: 100, y: 100, pageId }, selection: [header.id] })
  follow(store, { kind: 'agent', agentId: agent.id })
  const framed = { panX: store.state.panX, panY: store.state.panY, zoom: store.state.zoom }

  agent.update({ cursor: { x: 120, y: 3000, pageId }, selection: [footer.id] })
  expect({ panX: store.state.panX, panY: store.state.panY, zoom: store.state.zoom }).toEqual(framed)

  agent.update({ cursor: { x: 2000, y: 100, pageId }, selection: [small.id] })
  expect(store.state.zoom).toBe(1)
  expect(screenOf(store, 2150, 200)).toEqual({ x: 60 + 700 / 2, y: 60 + 440 / 2 })
})

test('the view frames the work again after following the cursor in between', () => {
  const { store, pageId, header } = withFrames()
  const agent = addAgent(store, 'chat')
  agent.update({ status: 'editing', cursor: { x: 100, y: 100, pageId }, selection: [header.id] })
  follow(store, { kind: 'agent', agentId: agent.id })
  const framed = { panX: store.state.panX, panY: store.state.panY, zoom: store.state.zoom }

  agent.update({ cursor: { x: 5000, y: 5000, pageId }, selection: [] })
  expect(centered(store)).toEqual({ x: 5000, y: 5000 })

  agent.update({ cursor: { x: 100, y: 100, pageId }, selection: [header.id] })
  expect({ panX: store.state.panX, panY: store.state.panY, zoom: store.state.zoom }).toEqual(framed)
})

test('a selection left on another page does not frame the page the cursor moved to', async () => {
  const { store, pageId, header } = withFrames()
  const other = store.graph.addPage('Other').id
  store.preparationController.acknowledgePresentation({
    renderVersion: Number.MAX_SAFE_INTEGER,
    sceneVersion: Number.MAX_SAFE_INTEGER
  })
  const agent = addAgent(store, 'chat')
  agent.update({ status: 'editing', cursor: { x: 100, y: 100, pageId }, selection: [header.id] })
  follow(store, { kind: 'agent', agentId: agent.id })
  const switched = new Promise<string>((resolve) => {
    store.onEditorEvent('page:changed', resolve)
  })
  // A cursor-only update keeps the selection, which is still on the first page.
  agent.update({ cursor: { x: 300, y: 200, pageId: other } })
  expect(await switched).toBe(other)
  expect(centered(store)).toEqual({ x: 300, y: 200 })
})

test('an idle agent keeps its followers; a departed one releases them', () => {
  const { store, pageId } = setup()
  const agent = addAgent(store, 'chat')
  agent.update({ status: 'editing', cursor: { x: 10, y: 10, pageId } })
  follow(store, { kind: 'agent', agentId: agent.id })
  agent.update({ status: 'idle', cursor: undefined })
  expect(presenceOf(store).following.value).toEqual({ kind: 'agent', agentId: agent.id })
  agent.remove()
  expect(presenceOf(store).following.value).toBeNull()
})

test('following a person matches their zoom, and stops when they leave', () => {
  const { store, pageId } = setup()
  const ana = { clientId: 4, name: 'Ana', color: red, agents: [] }
  setPeers(store, [{ ...ana, cursor: { x: 40, y: 50, pageId, zoom: 2 } }])
  follow(store, { kind: 'person', clientId: 4 })
  expect(store.state.zoom).toBe(2)
  expect(centered(store)).toEqual({ x: 40, y: 50 })
  setPeers(store, [])
  expect(presenceOf(store).following.value).toBeNull()
})

test('switching to another page yourself stops following', async () => {
  const { store, pageId, other } = setup()
  store.preparationController.acknowledgePresentation({
    renderVersion: Number.MAX_SAFE_INTEGER,
    sceneVersion: Number.MAX_SAFE_INTEGER
  })
  const ana = { clientId: 4, name: 'Ana', color: red, agents: [] }
  setPeers(store, [{ ...ana, cursor: { x: 40, y: 50, pageId, zoom: 1 } }])
  follow(store, { kind: 'person', clientId: 4 })
  expect(followedLabel(store)).toEqual({ kind: 'person', name: 'Ana', color: red })
  await store.switchPage(other)
  expect(presenceOf(store).following.value).toBeNull()
})

test('following survives the target moving on while its page switch is in flight', async () => {
  const { store, other } = setup()
  store.preparationController.acknowledgePresentation({
    renderVersion: Number.MAX_SAFE_INTEGER,
    sceneVersion: Number.MAX_SAFE_INTEGER
  })
  const third = store.graph.addPage('Third').id
  const agent = addAgent(store, 'chat')
  agent.update({ status: 'editing', cursor: { x: 10, y: 10, pageId: other } })
  const reachedThird = new Promise<void>((resolve) => {
    store.onEditorEvent('page:changed', (id) => {
      if (id === third) resolve()
    })
  })
  follow(store, { kind: 'agent', agentId: agent.id })
  // Before the switch to `other` lands, the agent moves to a third page.
  agent.update({ cursor: { x: 20, y: 20, pageId: third } })
  await reachedThird
  expect(presenceOf(store).following.value).toEqual({ kind: 'agent', agentId: agent.id })
  expect(store.state.currentPageId).toBe(third)
})

test('switching pages yourself stops following a resting agent too', async () => {
  const { store, other } = setup()
  store.preparationController.acknowledgePresentation({
    renderVersion: Number.MAX_SAFE_INTEGER,
    sceneVersion: Number.MAX_SAFE_INTEGER
  })
  const agent = addAgent(store, 'chat')
  follow(store, { kind: 'agent', agentId: agent.id })
  await store.switchPage(other)
  expect(presenceOf(store).following.value).toBeNull()
})

test('waits for a person who has not pointed anywhere yet', () => {
  const { store, pageId } = setup()
  const ana = { clientId: 4, name: 'Ana', color: red, agents: [] }
  setPeers(store, [ana])
  follow(store, { kind: 'person', clientId: 4 })
  expect(presenceOf(store).following.value).toEqual({ kind: 'person', clientId: 4 })
  setPeers(store, [{ ...ana, cursor: { x: 40, y: 50, pageId, zoom: 1 } }])
  expect(centered(store)).toEqual({ x: 40, y: 50 })
})

test('zooming yourself stops following', () => {
  const { store, pageId } = setup()
  const ana = { clientId: 4, name: 'Ana', color: red, agents: [] }
  setPeers(store, [{ ...ana, cursor: { x: 40, y: 50, pageId, zoom: 1 } }])
  follow(store, { kind: 'person', clientId: 4 })
  setPeers(store, [{ ...ana, cursor: { x: 60, y: 70, pageId, zoom: 1 } }])
  expect(presenceOf(store).following.value).toEqual({ kind: 'person', clientId: 4 })
  store.applyZoom(-100, 960, 540)
  expect(presenceOf(store).following.value).toBeNull()
})

test('the layout moving the canvas keeps following, panning yourself stops it', () => {
  const { store, pageId } = setup()
  const ana = { clientId: 4, name: 'Ana', color: red, agents: [] }
  setPeers(store, [{ ...ana, cursor: { x: 40, y: 50, pageId, zoom: 1 } }])
  follow(store, { kind: 'person', clientId: 4 })
  store.shiftPane(store.activePaneId.value, 230, 0)
  expect(presenceOf(store).following.value).toEqual({ kind: 'person', clientId: 4 })
  store.pan(10, 0)
  expect(presenceOf(store).following.value).toBeNull()
})

test('cursor updates while heading to a page do not restart the switch', async () => {
  const { store, other } = setup()
  store.preparationController.acknowledgePresentation({
    renderVersion: Number.MAX_SAFE_INTEGER,
    sceneVersion: Number.MAX_SAFE_INTEGER
  })
  const switchPage = spyOn(store, 'switchPage')
  const agent = addAgent(store, 'chat')
  agent.update({ status: 'editing', cursor: { x: 10, y: 10, pageId: other } })
  const arrived = new Promise<void>((resolve) => {
    store.onEditorEvent('page:changed', () => resolve())
  })
  follow(store, { kind: 'agent', agentId: agent.id })
  for (const x of [20, 30, 40]) agent.update({ cursor: { x, y: 10, pageId: other } })
  await arrived
  expect(switchPage).toHaveBeenCalledTimes(1)
  expect(store.state.currentPageId).toBe(other)
})

test('zooming while following heads to another page stops following', () => {
  const { store, other } = setup()
  const agent = addAgent(store, 'chat')
  agent.update({ status: 'editing', cursor: { x: 10, y: 10, pageId: other } })
  follow(store, { kind: 'agent', agentId: agent.id })
  store.applyZoom(-100, 960, 540)
  expect(presenceOf(store).following.value).toBeNull()
})

test('a cursor on a page this document lacks is waited out, not switched to', () => {
  const { store } = setup()
  const switchPage = spyOn(store, 'switchPage')
  const ana = { clientId: 4, name: 'Ana', color: red, agents: [] }
  setPeers(store, [{ ...ana, cursor: { x: 1, y: 1, pageId: 'missing', zoom: 1 } }])
  follow(store, { kind: 'person', clientId: 4 })
  expect(switchPage).not.toHaveBeenCalled()
  expect(presenceOf(store).following.value).toEqual({ kind: 'person', clientId: 4 })
})

test('stopping while following heads to another page stays where you are', async () => {
  const { store, pageId, other } = setup()
  store.preparationController.acknowledgePresentation({
    renderVersion: Number.MAX_SAFE_INTEGER,
    sceneVersion: Number.MAX_SAFE_INTEGER
  })
  const agent = addAgent(store, 'chat')
  agent.update({ status: 'editing', cursor: { x: 10, y: 10, pageId: other } })
  follow(store, { kind: 'agent', agentId: agent.id })
  follow(store, null)
  await new Promise((resolve) => {
    setTimeout(resolve, 20)
  })
  expect(store.state.currentPageId).toBe(pageId)
})

test('labels a followed agent with the person who runs it', () => {
  const { store, pageId } = setup()
  const fern = { id: 'fern', name: 'Fern', kind: 'chat' as const, status: 'editing' as const }
  setPeers(store, [
    { clientId: 4, name: 'Ana', color: red, agents: [{ ...fern, cursor: { x: 1, y: 1, pageId } }] }
  ])
  follow(store, { kind: 'agent', agentId: 'fern' })
  expect(followedLabel(store)).toEqual({ kind: 'agent', name: 'Fern', owner: 'Ana', color: red })
})

test('renames our agents, and their handles report the new name', () => {
  const { store } = setup()
  const agent = addAgent(store, 'chat')
  renameAgent(store, agent.id, '  Juniper  ')
  expect(agent.name).toBe('Juniper')
  renameAgent(store, agent.id, '   ')
  expect(agent.name).toBe('Juniper')
})

test("lists people and working agents by page, knowing an agent's page before its first edit", () => {
  const { store, pageId, other } = setup()
  setPeers(store, [
    {
      clientId: 5,
      name: 'Ana',
      color: red,
      cursor: { x: 0, y: 0, pageId },
      agents: [{ id: 'o', name: 'Orbit', kind: 'mcp', status: 'idle', pageId: other }]
    }
  ])
  const thinking = addAgent(store, 'chat')
  thinking.update({ status: 'thinking', pageId: other })
  expect(
    presenceByPage(store)
      .get(pageId)
      ?.map((entry) => entry.name)
  ).toEqual(['Ana'])
  expect(presenceByPage(store).get(other)).toEqual([
    { id: `agent:${thinking.id}`, kind: 'agent', name: thinking.name, color: expect.anything() }
  ])
})

test('keeps people with the same name apart on a page', () => {
  const { store, pageId } = setup()
  const anonymous = { name: 'Anonymous', color: red, agents: [], cursor: { x: 0, y: 0, pageId } }
  setPeers(store, [
    { ...anonymous, clientId: 4 },
    { ...anonymous, clientId: 5 }
  ])
  expect(
    presenceByPage(store)
      .get(pageId)
      ?.map((entry) => entry.id)
  ).toEqual(['person:4', 'person:5'])
})

test('without animation frames, cursors and following move at once', () => {
  const { store, pageId } = setup()
  const agent = addAgent(store, 'chat')
  agent.update({ status: 'editing', cursor: { x: 5, y: 6, pageId } })
  agent.update({ status: 'editing', cursor: { x: 50, y: 60, pageId } })
  expect(store.state.presenceCursors.map(({ x, y }) => ({ x, y }))).toEqual([{ x: 50, y: 60 }])

  follow(store, { kind: 'agent', agentId: agent.id })
  expect(centered(store)).toEqual({ x: 50, y: 60 })
})
