import { afterEach, describe, expect, test } from 'bun:test'

import { createEditor, type Editor } from '@open-pencil/core'
import { buildFigmaClipboardHTML } from '@open-pencil/core/clipboard'
import { parseFigmaClipboard } from '@open-pencil/fig/clipboard'
import { symbolOverridesOf } from '@open-pencil/fig/instance-overrides'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import {
  interactionTargetIds,
  mapInteractionReferences
} from '@open-pencil/scene-graph/interactions'
import { expectDefined } from '@open-pencil/test-support/assert'

import { captureClipboardSnapshot } from '#core/editor/clipboard/snapshot'

let editor: Editor

afterEach(() => editor.dispose())

function setup() {
  editor = createEditor()
  const about = editor.graph.createNode('FRAME', editor.state.currentPageId, { name: 'About' })
  const home = editor.graph.createNode('FRAME', editor.state.currentPageId, {
    name: 'Home',
    interactions: [
      {
        id: '5:1',
        trigger: { type: 'ON_CLICK' },
        actions: [{ type: 'LINK', navigation: 'NAVIGATE', targetId: about.id, transition: null }]
      }
    ]
  })
  return { about, home }
}

const selected = (name: string) =>
  expectDefined(
    [...editor.state.selectedIds]
      .map((id) => editor.graph.getNode(id))
      .find((node) => node?.name === name)
  )

// Figma desktop 126: a frame copied alone keeps its link, and two copied together link the copies.
describe('a prototype link', () => {
  test('of a duplicated frame keeps its screen, or takes the duplicate of one duplicated too', () => {
    const { about, home } = setup()
    editor.select([home.id])
    editor.duplicateSelected()
    expect(interactionTargetIds(selected('Home').interactions)).toEqual([about.id])

    editor.select([home.id, about.id])
    editor.duplicateSelected()
    expect(selected('About').id).not.toBe(about.id)
    expect(interactionTargetIds(selected('Home').interactions)).toEqual([selected('About').id])
  })

  test('copied to Figma names its screen only when that is copied too', async () => {
    await initCodec()
    const { about, home } = setup()
    const copied = async (nodes: (typeof home)[]) => {
      const html = expectDefined(await buildFigmaClipboardHTML(nodes, editor.graph))
      const { nodes: records } = expectDefined(await parseFigmaClipboard(html))
      return {
        link: JSON.stringify(records.find(({ name }) => name === 'Home')?.prototypeInteractions),
        about: records.find(({ name }) => name === 'About')?.guid
      }
    }
    expect((await copied([home])).link).not.toContain('transitionNodeID')
    const both = await copied([home, about])
    expect(both.link).toContain(`"transitionNodeID":${JSON.stringify(expectDefined(both.about))}`)
  })

  test('of a component copied to Figma beside its screen names the copied screen', async () => {
    await initCodec()
    const { about, home } = setup()
    const { graph, state } = editor
    const component = graph.createNode('COMPONENT', state.currentPageId, {
      name: 'Button',
      interactions: structuredClone(home.interactions)
    })
    const instance = expectDefined(graph.createInstance(component.id, state.currentPageId))
    const html = expectDefined(await buildFigmaClipboardHTML([instance, about], graph))
    const { nodes } = expectDefined(await parseFigmaClipboard(html))
    const record = nodes.find(({ name, type }) => name === 'Button' && type === 'SYMBOL')
    expect(record?.prototypeInteractions?.[0]).toMatchObject({
      actions: [{ transitionNodeID: nodes.find(({ name }) => name === 'About')?.guid }]
    })
  })

  test('of a pasted instance goes where the component pasted with it does', async () => {
    const { about, home } = setup()
    const { graph, state } = editor
    const component = graph.createNode('COMPONENT', state.currentPageId, { name: 'Button' })
    graph.createNode('RECTANGLE', component.id, { interactions: home.interactions })
    const frame = graph.createNode('FRAME', state.currentPageId, { name: 'Screen' })
    graph.createInstance(component.id, frame.id)
    const snapshot = captureClipboardSnapshot(graph, [about, frame])
    editor.dispose()

    editor = createEditor()
    await editor.pasteSnapshot(snapshot)
    const [instance] = editor.graph.getChildren(selected('Screen').id)
    const [label] = editor.graph.getChildren(instance.id)
    const [source] = editor.graph.getChildren(expectDefined(instance.componentId))
    expect(interactionTargetIds(source.interactions)).toEqual([selected('About').id])
    expect(interactionTargetIds(label.interactions)).toEqual([selected('About').id])
  })

  test('added to the component after its instance was copied is on the pasted instance', async () => {
    const { about, home } = setup()
    const { graph, state } = editor
    const component = graph.createNode('COMPONENT', state.currentPageId, { name: 'Button' })
    const source = graph.createNode('RECTANGLE', component.id)
    const frame = graph.createNode('FRAME', state.currentPageId, { name: 'Screen' })
    graph.createInstance(component.id, frame.id)
    const snapshot = captureClipboardSnapshot(graph, [frame])
    graph.updateNode(source.id, { interactions: structuredClone(home.interactions) })
    graph.syncInstances(component.id)

    await editor.pasteSnapshot(snapshot)
    const [instance] = graph.getChildren(selected('Screen').id)
    expect(instance.componentId).toBe(component.id)
    const [label] = graph.getChildren(instance.id)
    expect(interactionTargetIds(label.interactions)).toEqual([about.id])
  })

  test('an instance changes is pasted going to the pasted screen', async () => {
    const { about, home } = setup()
    const { graph, state } = editor
    const component = graph.createNode('COMPONENT', state.currentPageId, { name: 'Button' })
    const source = graph.createNode('RECTANGLE', component.id, {
      interactions: structuredClone(home.interactions)
    })
    const other = graph.createNode('FRAME', state.currentPageId, { name: 'Other' })
    const [follows, claims] = ['Follows', 'Claims'].map((name) =>
      expectDefined(graph.createInstance(component.id, state.currentPageId, { name }))
    )
    const [label] = graph.getChildren(claims.id)
    graph.updateNode(label.id, {
      interactions: mapInteractionReferences(source.interactions, { target: () => other.id })
    })
    recordInstanceOverride(graph, label.id, ['interactions'])

    const snapshot = captureClipboardSnapshot(graph, [about, other, follows, claims])
    await editor.pasteSnapshot(snapshot)
    const shown = () =>
      ['Follows', 'Claims'].map((name) =>
        interactionTargetIds(graph.getChildren(selected(name).id)[0].interactions)
      )
    const expected = [[about.id], [selected('Other').id]]
    expect(selected('Other').id).not.toBe(other.id)
    expect(shown()).toEqual(expected)
    graph.syncInstances(component.id)
    expect(shown()).toEqual(expected)
  })

  test('an instance sends elsewhere is copied to Figma whole, as a paste gives it another id', async () => {
    await initCodec()
    const { about, home } = setup()
    const { graph, state } = editor
    const other = graph.createNode('FRAME', state.currentPageId, { name: 'Other' })
    const component = graph.createNode('COMPONENT', state.currentPageId, { name: 'Button' })
    graph.createNode('RECTANGLE', component.id, {
      name: 'Label',
      interactions: structuredClone(home.interactions)
    })
    const instance = expectDefined(graph.createInstance(component.id, state.currentPageId))
    const [label] = graph.getChildren(instance.id)
    graph.updateNode(label.id, {
      interactions: mapInteractionReferences(label.interactions, { target: () => other.id })
    })
    recordInstanceOverride(graph, label.id, ['interactions'])

    const html = expectDefined(
      await buildFigmaClipboardHTML([about, other, component, instance], graph)
    )
    const { nodes } = expectDefined(await parseFigmaClipboard(html))
    const claims = nodes
      .flatMap((record) => symbolOverridesOf(record))
      .flatMap((override) => override.prototypeInteractions ?? [])
    expect(claims).toMatchObject([
      {
        event: { interactionType: 'ON_CLICK' },
        actions: [
          {
            connectionType: 'INTERNAL_NODE',
            transitionNodeID: nodes.find(({ name }) => name === 'Other')?.guid
          }
        ]
      }
    ])
  })
})
