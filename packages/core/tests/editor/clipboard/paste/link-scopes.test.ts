import { afterEach, describe, expect, test } from 'bun:test'

import {
  cardEditor,
  disposeCardEditors,
  fillMainSlot,
  firstPage,
  layerNamed,
  openEditor,
  slotOf
} from '#core-tests/helpers/slot-card'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { isInstanceLayerId, recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import {
  interactionTargetIds,
  resolvedInteractions,
  type Interaction
} from '@open-pencil/scene-graph/interactions'
import { expectDefined } from '@open-pencil/test-support/assert'

afterEach(disposeCardEditors)

const linkTo = (targetId: string, index: number): Interaction => ({
  id: `7:${index + 1}`,
  trigger: { type: 'ON_CLICK' },
  actions: [{ type: 'LINK', navigation: 'SCROLL_TO', targetId, transition: null }]
})

type Source = 'the copy a slot shows' | 'an instance'
type Paste = 'stays' | 'is pasted anew' | 'comes to another document'

/** A copy of `Item`, which holds `Label`, `Go` and `Leaf use`, an instance of `Leaf` with `Tip`. */
async function copyOfItem(source: Source, paste: Paste) {
  const editor = await cardEditor()
  const { graph } = editor
  const page = firstPage(graph)
  const board = graph.createNode('FRAME', page, { name: 'Board', y: 1200 })
  const leaf = graph.createNode('COMPONENT', board.id, { name: 'Leaf' })
  const tip = graph.createNode('RECTANGLE', leaf.id, { name: 'Tip' })
  const item = layerNamed(graph, 'Item')
  const label = graph.createNode('RECTANGLE', item.id, { name: 'Label' })
  graph.createNode('RECTANGLE', item.id, { name: 'Go' })
  graph.createInstance(leaf.id, item.id, { name: 'Leaf use' })
  const dot = graph.createNode('RECTANGLE', page, { name: 'Dot' })
  const pastedBeside = [label, tip, dot]
  if (paste === 'is pasted anew') {
    graph.reparentNode(item.id, board.id)
    pastedBeside.push(board)
  }
  if (source === 'an instance') {
    const copy = expectDefined(graph.createInstance(item.id, page, { name: 'Copy' }))
    return { editor, copy, pastedBeside }
  }
  fillMainSlot(editor)
  return { editor, copy: layerNamed(graph, 'Item', slotOf(graph).id), pastedBeside }
}

/** The layer of that name that no instance shows. */
const mainLayerNamed = (graph: SceneGraph, name: string) =>
  expectDefined(
    [...graph.getAllNodes()].find((node) => node.name === name && !isInstanceLayerId(node.id))
  )

const claimingLayer = (graph: SceneGraph, root: SceneNode, name: string) =>
  name === 'root' ? root : layerNamed(graph, name, root.id)

/** The layers the links of `layer` go to, by where they are. */
function linkPlaces(graph: SceneGraph, root: SceneNode, layer: SceneNode, pastedDot: SceneNode) {
  const componentId = expectDefined(layer.componentId ?? root.componentId)
  return interactionTargetIds(resolvedInteractions(graph, layer)).map((id) => {
    if (id === pastedDot.id) {
      return 'the pasted Dot'
    }
    const name = expectDefined(graph.getNode(id)).name
    if (graph.isWithin(id, root.id)) {
      return `${name} of the copy`
    }
    return graph.isWithin(id, componentId) ? `${name} of the component` : `another ${name}`
  })
}

const ITEM_LINKS = ['Item', 'Label', 'Dot']
const OF_COMPONENT = ['Item of the component', 'Label of the component', 'the pasted Dot']
const LEAF_CLAIM = {
  layer: 'Leaf use',
  links: ['Leaf', 'Tip', 'Dot'],
  places: ['Leaf of the component', 'Tip of the component', 'the pasted Dot']
}

const SHOWN_CLAIMS = [
  {
    layer: 'root',
    links: ITEM_LINKS,
    places: ['Item of the copy', 'Label of the component', 'the pasted Dot']
  },
  {
    layer: 'Go',
    links: ITEM_LINKS,
    places: ['Item of the copy', 'Label of the copy', 'the pasted Dot']
  },
  LEAF_CLAIM
]
const INSTANCE_CLAIMS = [
  { layer: 'root', links: ITEM_LINKS, places: OF_COMPONENT },
  {
    layer: 'Go',
    links: ITEM_LINKS,
    places: ['Item of the component', 'Label of the copy', 'the pasted Dot']
  },
  LEAF_CLAIM
]

const CASES: Array<[Source, Paste, typeof SHOWN_CLAIMS]> = [
  ['the copy a slot shows', 'stays', SHOWN_CLAIMS],
  ['an instance', 'stays', INSTANCE_CLAIMS],
  ['an instance', 'is pasted anew', INSTANCE_CLAIMS],
  ['an instance', 'comes to another document', INSTANCE_CLAIMS]
]

describe.each(CASES)(
  'the links %s claims, copied beside layers of its component that %s',
  (source, paste, claims) => {
    test.each(claims)('on $layer go to the same layers', async ({ layer, links, places }) => {
      const { editor, copy, pastedBeside } = await copyOfItem(source, paste)
      const claiming = claimingLayer(editor.graph, copy, layer)
      const targets = links.map((name) => mainLayerNamed(editor.graph, name).id)
      editor.graph.updateNode(claiming.id, { interactions: targets.map(linkTo) })
      recordInstanceOverride(editor.graph, claiming.id, ['interactions'])
      editor.select([copy, ...pastedBeside].map(({ id }) => id))
      const snapshot = expectDefined((await editor.prepareCopy()).snapshot, 'snapshot')

      const target = paste === 'comes to another document' ? openEditor() : editor
      const { graph } = target
      target.clearSelection()
      await target.pasteSnapshot(snapshot, { x: 900, y: 900 })
      const pasted = [...target.state.selectedIds].map((id) => expectDefined(graph.getNode(id)))
      const [rootId, dotId] = [copy.name, 'Dot'].map(
        (name) => expectDefined(pasted.find((node) => node.name === name)).id
      )
      const expectPlaces = () => {
        const root = expectDefined(graph.getNode(rootId))
        const dot = expectDefined(graph.getNode(dotId))
        expect(linkPlaces(graph, root, claimingLayer(graph, root, layer), dot)).toEqual(places)
      }
      expectPlaces()
      const components = [...graph.getAllNodes()].filter(({ type }) => type === 'COMPONENT')
      for (const { id } of components) {
        graph.syncInstances(id)
      }
      expectPlaces()
      target.undoAction()
      target.redoAction()
      target.flushComponentSync()
      expectPlaces()
    })
  }
)
