import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import { createEditor, liveFrames, playIslandRoots, resolvePlayState } from '@open-pencil/core'
import { SceneGraph } from '@open-pencil/scene-graph'
import { emptyBehaviour, findLayerByPath, layerPath } from '@open-pencil/scene-graph/behaviours'
import { createCodeInstance, readCodeComponent } from '@open-pencil/scene-graph/code-components'
import { instanceMainComponent } from '@open-pencil/scene-graph/instances'
import { DEFAULT_MOTION_TIMELINE } from '@open-pencil/scene-graph/motion'
import { createSlide, createSlideGrid, createSlideRow } from '@open-pencil/scene-graph/slides'
import { reconcileVariableBindings } from '@open-pencil/scene-graph/variables'

/** The editors a test opens, disposed after it whether it passes or not. */
const opened: ReturnType<typeof createEditor>[] = []
const open = () => {
  const editor = createEditor()
  opened.push(editor)
  return editor
}
afterEach(() => {
  for (const editor of opened.splice(0)) editor.dispose()
})

/** A Switch set (State × Interaction) and a card frame holding an Off instance with a label. */
function switchCard() {
  const editor = open()
  const graph = editor.graph
  const pageId = editor.state.currentPageId
  const set = graph.createNode('COMPONENT_SET', pageId, {
    name: 'Switch',
    componentPropertyDefinitions: [
      {
        id: 'state',
        name: 'State',
        type: 'VARIANT',
        defaultValue: 'Off',
        variantOptions: ['Off', 'On']
      },
      {
        id: 'interaction',
        name: 'Interaction',
        type: 'VARIANT',
        defaultValue: 'Default',
        variantOptions: ['Default', 'Hover']
      }
    ]
  })
  const variant = (state: string, interaction: string) =>
    graph.createNode('COMPONENT', set.id, {
      name: `State=${state}, Interaction=${interaction}`,
      componentPropertyValues: { State: state, Interaction: interaction }
    })
  const off = variant('Off', 'Default')
  const on = variant('On', 'Default')
  const offHover = variant('Off', 'Hover')
  editor.setBehaviour(set.id, {
    ...emptyBehaviour('switch'),
    booleans: { value: { propertyId: 'state', on: 'On', off: 'Off' } }
  })
  const card = graph.createNode('FRAME', pageId, { name: 'Card', x: 400 })
  const instance = graph.createInstance(off.id, card.id)
  if (!instance) throw new Error('No instance')
  graph.updateNode(instance.id, { name: 'Wifi' })
  graph.createNode('FRAME', pageId, { name: 'Empty', x: 800 })
  return { editor, graph, pageId, card, instance, off, on, offHover }
}

describe('preview islands', () => {
  test('a top-level layer holding a control is an island; main components and empty layers are not', () => {
    const { graph, pageId, card } = switchCard()
    expect(playIslandRoots(graph, pageId)).toEqual([card.id])
  })

  test('a code component, or a layer holding one, is an island and keeps its component there', () => {
    const { graph, pageId, card } = switchCard()
    const component = {
      framework: 'vue' as const,
      filename: 'Card.vue',
      source: '<template><div /></template>',
      props: { label: 'Hello' }
    }
    const alone = createCodeInstance(graph, pageId, component)
    const holder = graph.createNode('FRAME', pageId, { name: 'Holder' })
    const held = createCodeInstance(graph, holder.id, component)
    expect(playIslandRoots(graph, pageId)).toEqual([card.id, alone.id, holder.id])

    const shown = resolvePlayState(graph, holder.id, new Map())
    const copy = shown.getNode(held.id)
    expect(copy?.type).toBe('COMPONENT_RENDER')
    expect(copy && readCodeComponent(copy)).toEqual(component)
  })

  test("in a deck, a slide's own layers holding controls are islands, not the deck", () => {
    const { graph, pageId, card } = switchCard()
    const grid = createSlideGrid(graph, pageId)
    const slide = createSlide(graph, createSlideRow(graph, grid.id).id)
    graph.reparentNode(card.id, slide.id)
    graph.createNode('TEXT', slide.id, { name: 'Title' })
    expect(playIslandRoots(graph, pageId)).toEqual([card.id])
  })

  test('a section is one island, whose frames play on their own timelines', () => {
    const { editor, graph, pageId, card } = switchCard()
    const clock = spyOn(performance, 'now').mockReturnValue(100_000)
    try {
      const section = graph.createNode('SECTION', pageId)
      graph.reparentNode(card.id, section.id)
      graph.updateNode(card.id, { timeline: { ...DEFAULT_MOTION_TIMELINE, duration: 5 } })
      const inner = graph.createNode('FRAME', card.id)
      expect(playIslandRoots(graph, pageId)).toEqual([section.id])
      editor.playFrame(section.id)
      expect(liveFrames(graph, editor.state).islands.map(({ id }) => id)).toEqual([section.id])
      clock.mockReturnValue(103_000)
      expect(editor.playTimelineTime(card.id)).toBeCloseTo(3)
      editor.stopFrame(section.id)
      expect(editor.playTimelineTime(card.id)).toBeNull()

      editor.playFrame(card.id)
      expect(editor.playTimelineTime(inner.id)).toBeNull()
    } finally {
      clock.mockRestore()
    }
  })

  test('a state shows the matching variant on a private copy and leaves the document alone', () => {
    const { graph, card, instance, off, on } = switchCard()
    const path = layerPath(graph, card.id, instance.id)
    expect(path).toBe('Wifi')

    const shown = resolvePlayState(graph, card.id, new Map([[path, { variants: { State: 'On' } }]]))
    const copy = shown.getChildren(card.id)[0]
    expect(copy && instanceMainComponent(shown, copy)?.id).toBe(on.id)
    expect(instanceMainComponent(graph, instance)?.id).toBe(off.id)
  })

  test('an instance named after its variant keeps its path through a state switch', () => {
    const { graph, card, off, on } = switchCard()
    // Left with its default name, which is its variant's, as instances placed from a set are.
    const instance = graph.createInstance(off.id, card.id)
    if (!instance) throw new Error('No instance')
    const path = layerPath(graph, card.id, instance.id)
    expect(instance.name).toBe(off.name)

    const shown = resolvePlayState(graph, card.id, new Map([[path, { variants: { State: 'On' } }]]))
    const copy = findLayerByPath(shown, card.id, path)
    expect(copy && instanceMainComponent(shown, copy)?.id).toBe(on.id)
    expect(copy?.name).toBe(off.name)
    // The same path switches it back, so a control toggles both ways.
    const back = resolvePlayState(graph, card.id, new Map([[path, { variants: { State: 'Off' } }]]))
    const restored = findLayerByPath(back, card.id, path)
    expect(restored && instanceMainComponent(back, restored)?.id).toBe(off.id)
  })

  test('a preferred state shows only where the set draws it with the required values', () => {
    const { graph, card, instance, on, offHover } = switchCard()
    const path = layerPath(graph, card.id, instance.id)
    const shownWith = (state: string) => {
      const shown = resolvePlayState(
        graph,
        card.id,
        new Map([[path, { variants: { State: state }, prefer: { Interaction: 'Hover' } }]])
      )
      const copy = shown.getChildren(card.id)[0]
      return copy && instanceMainComponent(shown, copy)?.id
    }
    expect(shownWith('Off')).toBe(offHover.id)
    // No hovered On variant: the switch shows On as designed.
    expect(shownWith('On')).toBe(on.id)
  })

  test('a control reveals a layer the design hides, such as a closed panel', () => {
    const { graph, card } = switchCard()
    const hidden = graph.createNode('FRAME', card.id, { name: 'Panel', visible: false })
    const shown = resolvePlayState(graph, card.id, new Map([['Wifi', { reveal: ['Panel'] }]]))
    expect(shown.getNode(hidden.id)?.visible).toBe(true)
    expect(graph.getNode(hidden.id)?.visible).toBe(false)
  })

  test('a replaced document previews from its designed state', () => {
    const editor = open()
    editor.startPlay()
    editor.resetPlay()
    editor.replaceGraph(new SceneGraph())
    expect(editor.state.canvasView).toMatchObject({ id: 'play', revision: 2 })
  })

  test('a copy paints bound colors as the document stores them, edits included', () => {
    const { graph, card } = switchCard()
    const collection = graph.createCollection('Theme')
    const dark = collection.defaultModeId
    graph.addMode(collection.id, 'light', 'Light', dark)
    const surface = graph.createVariable('Surface', 'COLOR', collection.id, {
      r: 0.1,
      g: 0.1,
      b: 0.1,
      a: 1
    })
    surface.valuesByMode.light = { r: 1, g: 1, b: 1, a: 1 }
    graph.updateNode(card.id, {
      fills: [{ type: 'SOLID', color: { r: 0.1, g: 0.1, b: 0.1, a: 1 }, opacity: 1, visible: true }]
    })
    graph.bindVariable(card.id, 'fills/0/color', surface.id)
    const pageId = graph.pageOf(card.id) ?? ''
    graph.updateNode(pageId, { variableModes: { [collection.id]: 'light' } })
    reconcileVariableBindings(graph, { subtrees: [pageId] })
    // Figma keeps an edit to a bound paint until its variable's color changes.
    const stored = graph.getNode(card.id)?.fills[0]
    if (!stored) throw new Error('Missing fill')
    graph.updateNode(card.id, { fills: [{ ...stored, opacity: 0.5 }] })

    const shown = resolvePlayState(graph, card.id, new Map()).getNode(card.id)?.fills[0]

    expect(shown?.color).toEqual({ r: 1, g: 1, b: 1, a: 1 })
    expect(shown?.opacity).toBe(0.5)
  })
})

test('an instance whose links loop back to it, as damaged data can, resolves unchanged', () => {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const card = graph.createNode('FRAME', pageId, { name: 'Card' })
  const first = graph.createNode('INSTANCE', card.id, { name: 'First' })
  const second = graph.createNode('INSTANCE', card.id, { name: 'Second', componentId: first.id })
  graph.updateNode(first.id, { componentId: second.id })

  const shown = resolvePlayState(
    graph,
    card.id,
    new Map([['First', { variants: { State: 'On' } }]])
  )
  expect(shown.getNode(first.id)?.componentId).toBe(second.id)
})
