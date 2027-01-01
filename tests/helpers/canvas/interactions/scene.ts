import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { emptyBehaviour, withBehaviour } from '@open-pencil/scene-graph/behaviours'
import { solid } from '@open-pencil/test-support/paints'

type Interaction = SceneNode['interactions'][number]

const COLORS = { gray: solid(0.8, 0.8, 0.8), red: solid(1, 0, 0), green: solid(0, 0.8, 0) }

/** A set below the screen whose `State` variants are drawn in the given colours. */
function variants(
  graph: SceneGraph,
  pageId: string,
  name: string,
  x: number,
  states: [string, keyof typeof COLORS][]
) {
  const set = graph.createNode('COMPONENT_SET', pageId, {
    name,
    x,
    y: 420,
    componentPropertyDefinitions: [
      {
        id: 'state',
        name: 'State',
        type: 'VARIANT',
        defaultValue: states[0]?.[0] ?? '',
        variantOptions: states.map(([value]) => value)
      }
    ]
  })
  return states.map(([value, color]) =>
    graph.createNode('COMPONENT', set.id, {
      name: `State=${value}`,
      componentPropertyValues: { State: value },
      width: 100,
      height: 40,
      fills: [COLORS[color]]
    })
  )
}

function changesTo(
  graph: SceneGraph,
  from: SceneNode,
  trigger: Interaction['trigger'],
  { id: targetId }: SceneNode
) {
  const interaction: Interaction = {
    id: `5:${from.interactions.length + 1}`,
    trigger,
    actions: [{ type: 'LINK', navigation: 'CHANGE_TO', targetId, transition: null }]
  }
  graph.updateNode(from.id, { interactions: [...from.interactions, interaction] })
}

function screen(graph: SceneGraph, pageId: string, width = 300) {
  const { id } = graph.createNode('FRAME', pageId, {
    name: 'Screen',
    x: 120,
    y: 120,
    width,
    height: 200,
    clipsContent: false,
    fills: [solid(1, 1, 1)]
  })
  return id
}

/** A loader that goes from Start to Done by itself after `timeout` seconds: its Start variant. */
function loader(graph: SceneGraph, pageId: string, timeout: number) {
  const [start, done] = variants(graph, pageId, 'Loader', 120, [
    ['Start', 'gray'],
    ['Done', 'green']
  ])
  changesTo(graph, start, { type: 'AFTER_TIMEOUT', timeout }, done)
  return start
}

/** A screen with a panel that opens when clicked, and the variant it opens to. */
function panelOnScreen(graph: SceneGraph, pageId: string) {
  const [closed, open] = variants(graph, pageId, 'Panel', 320, [
    ['Closed', 'gray'],
    ['Open', 'red']
  ])
  changesTo(graph, closed, { type: 'ON_CLICK' }, open)
  const screenId = screen(graph, pageId)
  graph.createInstance(closed.id, screenId, { name: 'Panel', x: 20, y: 20 })
  return { screenId, open }
}

/** A screen with a button whose Off variant shows Hover under the pointer and goes to On when clicked. */
export function button(graph: SceneGraph, pageId: string) {
  const [off, hover, on] = variants(graph, pageId, 'Button', 120, [
    ['Off', 'gray'],
    ['Hover', 'red'],
    ['On', 'green']
  ])
  changesTo(graph, off, { type: 'ON_HOVER' }, hover)
  changesTo(graph, hover, { type: 'ON_CLICK' }, on)
  changesTo(graph, on, { type: 'ON_CLICK' }, off)
  const screenId = screen(graph, pageId)
  const instance = graph.createInstance(off.id, screenId, { name: 'Button', x: 20, y: 20 })
  if (!instance) throw new Error('No instance')
  return { screen: screenId, button: instance.id, off: off.id }
}

/**
 * A screen without a width, and a loader drawn `x` to the right of it that goes from Start to Done
 * by itself after `timeout` seconds.
 */
export function loaderOutside(graph: SceneGraph, pageId: string, x: number, timeout: number) {
  const start = loader(graph, pageId, timeout)
  const screenId = screen(graph, pageId, 0)
  graph.createInstance(start.id, screenId, { name: 'Loader', x, y: 20 })
  return { screen: screenId }
}

/**
 * A screen with a panel that opens when clicked on a loader `x` to the right, outside the screen,
 * that goes from Start to Done after `timeout` seconds.
 */
export function loaderInOpenPanel(graph: SceneGraph, pageId: string, x: number, timeout: number) {
  const start = loader(graph, pageId, timeout)
  const { screenId, open } = panelOnScreen(graph, pageId)
  graph.updateNode(open.id, { clipsContent: false })
  graph.createInstance(start.id, open.id, { name: 'Loader', x, y: 0 })
  return { screen: screenId }
}

/** A screen with a panel that opens when clicked on settings that hold a switch, drawn off. */
export function switchInOpenPanel(graph: SceneGraph, pageId: string) {
  const [off] = variants(graph, pageId, 'Switch', 120, [
    ['Off', 'gray'],
    ['On', 'green']
  ])
  const set = graph.getNode(off.parentId ?? '')
  if (!set) throw new Error('No set')
  graph.updateNode(set.id, {
    pluginData: withBehaviour(set, {
      ...emptyBehaviour('switch'),
      booleans: { value: { propertyId: 'state', on: 'On', off: 'Off' } }
    })
  })
  const { screenId, open } = panelOnScreen(graph, pageId)
  graph.updateNode(open.id, { height: 120 })
  graph.createInstance(off.id, open.id, { name: 'Wifi', x: 0, y: 60 })
  return { screen: screenId }
}
