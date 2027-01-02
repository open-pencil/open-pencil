import { describe, expect, test } from 'bun:test'

import { encodeArchive } from '#core-tests/helpers/fig/archive'
import { recordsOf } from '#core-tests/helpers/fig/patch'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import { symbolOverridesOf } from '@open-pencil/fig/instance-overrides'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import type { Interaction } from '@open-pencil/scene-graph/interactions'
import { reopenFig } from '@open-pencil/test-support/fig/fixtures'
import { layerNamed } from '@open-pencil/test-support/traversal'

import { firstUnclaimedLocalId } from '#core/io/formats/fig/export/setup'

const open = (localID: number, url: string): Interaction => ({
  id: `5:${localID}`,
  trigger: { type: 'ON_CLICK' },
  actions: [{ type: 'URL', url, newTab: false }]
})
const record = (localID: number, url: string) => ({
  id: { sessionID: 5, localID },
  event: { interactionType: 'ON_CLICK' },
  actions: [{ connectionType: 'URL', connectionURL: url, openUrlInNewTab: false }],
  isDeleted: false,
  stateManagementVersion: 1
})
const removed = (localID: number) => ({ id: { sessionID: 5, localID }, isDeleted: true })

const urls = (node: SceneNode) =>
  node.interactions.map(({ actions: [action] }) => (action.type === 'URL' ? action.url : null))

/** A placed button whose label does two things, and the instance's copy of the label. */
function placed(graph: SceneGraph) {
  const instance = layerNamed(graph, 'Placed')
  const [label] = graph.getChildren(instance.id)
  const component = layerNamed(graph, 'Component')
  const [source] = graph.getChildren(component.id)
  const change = (id: string, interactions: Interaction[]) => {
    graph.updateNode(id, { interactions })
    graph.syncInstances(component.id)
  }
  return { instance, label, source, component, change }
}

function button(): SceneGraph {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const component = graph.createNode('COMPONENT', page.id, {
    name: 'Component',
    width: 40,
    height: 20
  })
  graph.createNode('RECTANGLE', component.id, {
    name: 'Label',
    width: 10,
    height: 10,
    interactions: [open(1, 'a'), open(2, 'b')]
  })
  graph.createInstance(component.id, page.id, { name: 'Placed' })
  return graph
}

describe('interactions of a layer in an instance', () => {
  test('are saved as Figma claims them, and read back following the component', async () => {
    const graph = button()
    const { label } = placed(graph)
    graph.updateNode(label.id, { interactions: [open(3, 'mine')] })
    recordInstanceOverride(graph, label.id, ['interactions'])

    const bytes = await exportFigFile(graph)
    const claim = [...recordsOf(bytes).values()]
      .flatMap((change) => symbolOverridesOf(change))
      .find((override) => override.prototypeInteractions !== undefined)
    // The instance's own first, then the component's it removes.
    expect(claim?.prototypeInteractions).toEqual([record(3, 'mine'), removed(1), removed(2)])

    const reopened = await parseFigFile(bytes.slice().buffer)
    const { label: copy, source, change } = placed(reopened)
    expect(urls(copy)).toEqual(['mine'])
    change(source.id, [open(1, 'a2'), open(4, 'later')])
    expect(urls(placed(reopened).label)).toEqual(['later', 'mine'])
  })

  test('keep their ids to themselves as new layers and interactions are numbered', () => {
    const graph = button()
    const { label, source } = placed(graph)
    graph.updateNode(source.id, { interactions: [{ ...open(1, 'a'), id: '1:7000' }] })
    expect(firstUnclaimedLocalId(graph, [])).toBe(7001)
    graph.updateNode(label.id, { interactions: [{ ...open(1, 'mine'), id: '1:8000' }] })
    recordInstanceOverride(graph, label.id, ['interactions'])
    graph.updateNode(label.id, { interactions: [] })
    expect(firstUnclaimedLocalId(graph, [])).toBe(8001)
  })

  test('claimed in a file merge over the component’s by id', async () => {
    const parsed = parseFigBuffer((await exportFigFile(button())).slice().buffer)
    const label = parsed.nodeChanges.find(({ name }) => name === 'Label')
    const instance = parsed.nodeChanges.find(({ name }) => name === 'Placed') as NodeChange
    if (!label?.guid || !instance.symbolData) throw new Error('Missing records')
    Object.assign(instance.symbolData, {
      symbolOverrides: [
        {
          guidPath: { guids: [label.guid] },
          prototypeInteractions: [record(2, 'b2'), record(3, 'c'), removed(1)]
        }
      ]
    })
    const graph = await parseFigFile(encodeArchive(parsed).slice().buffer)
    expect(urls(placed(graph).label)).toEqual(['b2', 'c'])
    expect(urls(placed(await reopenFig(graph)).label)).toEqual(['b2', 'c'])

    // Back to what the component does, the instance claims nothing.
    const { label: copy, source } = placed(graph)
    graph.updateNode(copy.id, { interactions: structuredClone(source.interactions) })
    recordInstanceOverride(graph, copy.id, ['interactions'])
    const saved = JSON.stringify(
      [...recordsOf(await exportFigFile(graph)).values()].map(symbolOverridesOf)
    )
    expect(saved).not.toContain('prototypeInteractions')
  })

  test('retargeted by the instance keep following the component for the rest', async () => {
    const graph = button()
    const { label, source, change } = placed(graph)
    const [first, second] = ['First', 'Second'].map((name) =>
      graph.createNode('FRAME', graph.getPages()[0].id, { name })
    )
    const link = (targetId: string, type: 'ON_CLICK' | 'ON_HOVER'): Interaction => ({
      id: '5:7',
      trigger: { type },
      actions: [{ type: 'LINK', navigation: 'NAVIGATE', targetId, transition: null }]
    })
    change(source.id, [link(first.id, 'ON_CLICK')])
    graph.updateNode(label.id, { interactions: [link(second.id, 'ON_CLICK')] })
    recordInstanceOverride(graph, label.id, ['interactions'])

    const bytes = await exportFigFile(graph)
    const records = recordsOf(bytes)
    const target = [...records.values()].find(({ name }) => name === 'Second')?.guid
    const claim = [...records.values()]
      .flatMap((record) => symbolOverridesOf(record))
      .find((override) => override.prototypeInteractions !== undefined)
    // Figma writes the target alone, without what starts the interaction.
    expect(claim?.prototypeInteractions).toEqual([
      {
        id: { sessionID: 5, localID: 7 },
        event: {},
        actions: [{ transitionNodeID: target }],
        isDeleted: false,
        stateManagementVersion: 1
      }
    ])

    const reopened = await parseFigFile(bytes.slice().buffer)
    const opened = placed(reopened)
    opened.change(opened.source.id, [link(layerNamed(reopened, 'First').id, 'ON_HOVER')])
    expect(placed(reopened).label.interactions).toEqual([
      link(layerNamed(reopened, 'Second').id, 'ON_HOVER')
    ])
  })

  test('retargeted to a layer the file lacks go on naming it, and nothing new takes its GUID', async () => {
    const graph = button()
    const { label, source, change } = placed(graph)
    const link = (targetId: string): Interaction => ({
      id: '5:7',
      trigger: { type: 'ON_CLICK' },
      actions: [{ type: 'LINK', navigation: 'NAVIGATE', targetId, transition: null }]
    })
    const first = graph.createNode('FRAME', graph.getPages()[0].id, { name: 'First' })
    change(source.id, [link(first.id)])
    graph.updateNode(label.id, { interactions: [link('1:9000')] })
    recordInstanceOverride(graph, label.id, ['interactions'])
    expect(firstUnclaimedLocalId(graph, [])).toBe(9001)

    const claim = [...recordsOf(await exportFigFile(graph)).values()]
      .flatMap((record) => symbolOverridesOf(record))
      .find((override) => override.prototypeInteractions !== undefined)
    expect(claim?.prototypeInteractions).toMatchObject([
      { event: {}, actions: [{ transitionNodeID: { sessionID: 1, localID: 9000 } }] }
    ])
    expect(placed(await reopenFig(graph)).label.interactions).toEqual([link('1:9000')])
  })

  test('are the instance’s own on the instance itself', async () => {
    const graph = button()
    const { instance, component, change } = placed(graph)
    change(component.id, [open(8, 'main')])
    graph.updateNode(instance.id, { interactions: [] })
    recordInstanceOverride(graph, instance.id, ['interactions'])
    const reopened = await reopenFig(graph)
    expect(urls(placed(reopened).instance)).toEqual([])
    placed(reopened).change(placed(reopened).component.id, [open(8, 'main2'), open(9, 'new')])
    expect(urls(placed(reopened).instance)).toEqual(['new'])
  })
})
