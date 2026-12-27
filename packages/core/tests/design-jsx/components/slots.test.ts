import { describe, expect, test } from 'bun:test'

import { renderJSX } from '@open-pencil/core/design-jsx'
import { sceneNodeToJSX } from '@open-pencil/design-jsx'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createComponentPropertyId } from '@open-pencil/scene-graph/components'
import { createSlotProperty, instanceSlotFrames } from '@open-pencil/scene-graph/slots'
import { getNodeOrThrow } from '@open-pencil/test-support/assert'

const CARD = `<Component name="Card" w={240} flex="col" gap={8} p={16}>
  <Text name="Title">Title</Text>
  <Frame name="Body" w="fill" flex="col"><Text name="Placeholder">Empty</Text></Frame>
  <Frame name="Footer" w="fill" flex="row" />
</Component>`

/** A graph with the Card component, its frames named in `slots` made slots. */
async function card(...slots: string[]) {
  const graph = new SceneGraph()
  const [component] = await renderJSX(graph, CARD)
  for (const name of slots) {
    const frame = graph.getChildren(component.id).find((child) => child.name === name)
    if (!frame || !createSlotProperty(graph, frame.id, createComponentPropertyId()))
      throw new Error(`Cannot make ${name} a slot`)
  }
  return graph
}

/** Each slot of the instance by name, with the names of the layers in it. */
function slotLayers(graph: SceneGraph, instance: { id: string }) {
  return Object.fromEntries(
    instanceSlotFrames(graph, getNodeOrThrow(graph, instance.id)).map((frame) => [
      frame.name,
      graph.getChildren(frame.id).map((child) => child.name)
    ])
  )
}

describe('instance slots', () => {
  test('puts the layers inside <Instance> in its only slot, in place of the default', async () => {
    const graph = await card('Body')
    const [instance] = await renderJSX(
      graph,
      '<Instance of="Card"><Text name="First">One</Text><Text name="Second">Two</Text></Instance>'
    )
    expect(slotLayers(graph, instance)).toEqual({ Body: ['First', 'Second'] })
  })

  test('fills a slot named as a prop, with an element or a fragment', async () => {
    const graph = await card('Body', 'Footer')
    const [instance] = await renderJSX(
      graph,
      `<Instance of="Card"
        Body={<Text name="Copy">Hi</Text>}
        Footer={<><Frame name="Ok" /><Frame name="Cancel" /></>}
      />`
    )
    expect(slotLayers(graph, instance)).toEqual({ Body: ['Copy'], Footer: ['Ok', 'Cancel'] })
  })

  test('keeps the default content of a slot the instance does not fill', async () => {
    const graph = await card('Body', 'Footer')
    const [instance] = await renderJSX(graph, '<Instance of="Card" Footer={<Frame name="Ok" />} />')
    expect(slotLayers(graph, instance)).toEqual({ Body: ['Placeholder'], Footer: ['Ok'] })
  })

  test('rejects content that has no slot to go in', async () => {
    const none = await card()
    await expect(
      renderJSX(none, '<Instance of="Card"><Text>Lost</Text></Instance>')
    ).rejects.toThrow('<Instance> of Card has no slot for the layers inside it')

    const several = await card('Body', 'Footer')
    await expect(
      renderJSX(several, '<Instance of="Card"><Text>Lost</Text></Instance>')
    ).rejects.toThrow('has several slots (Body, Footer); fill each by name')
    await expect(
      renderJSX(several, '<Instance of="Card" Aside={<Text>Lost</Text>} />')
    ).rejects.toThrow('<Instance> of Card has no slot named Aside')
    await expect(renderJSX(several, '<Instance of="Card">Lost</Instance>')).rejects.toThrow(
      '<Instance> holds layers, not text'
    )
  })

  test('rejects text in a fragment that fills a slot by name', async () => {
    const graph = await card('Body', 'Footer')
    await expect(
      renderJSX(graph, '<Instance of="Card" Body={<>Lost<Text>Hi</Text></>} />')
    ).rejects.toThrow('<Instance> holds layers, not text')
  })

  test('rejects a slot given text rather than layers', async () => {
    const graph = await card('Body')
    await expect(renderJSX(graph, '<Instance of="Card" Body="Lost" />')).rejects.toThrow(
      'Body is a slot: fill it with layers'
    )
    await expect(
      renderJSX(graph, '<Instance of="Card" properties={{ Body: "Lost" }} />')
    ).rejects.toThrow('Body is a slot: fill it with layers')
  })

  test('fills a slot that shares its name with an exposed instance', async () => {
    const graph = new SceneGraph()
    const [component] = await renderJSX(
      graph,
      `<>
        <Component name="Badge"><Text text={property('Label', 'New')} /></Component>
        <Component name="Panel" flex="col">
          <Instance name="Body" of="Badge" exposed />
          <Frame name="Body" flex="col" />
        </Component>
      </>`
    ).then((roots) => roots.slice(1))
    const frame = graph.getChildren(component.id).find((child) => child.type === 'FRAME')
    if (!frame || !createSlotProperty(graph, frame.id, createComponentPropertyId()))
      throw new Error('Cannot make Body a slot')
    const [instance] = await renderJSX(
      graph,
      '<Instance of="Panel" Body={<Text name="Copy">Hi</Text>} />'
    )
    expect(slotLayers(graph, instance)).toEqual({ Body: ['Copy'] })
  })

  test('rejects filling by name a slot named like a layer prop', async () => {
    const graph = await card('Body')
    await expect(renderJSX(graph, '<Instance of="Card" name={<Text>Hi</Text>} />')).rejects.toThrow(
      'cannot fill a slot named name by name'
    )
  })

  test('fills by name a slot named like a non-instance prop such as content', async () => {
    const graph = new SceneGraph()
    const [component] = await renderJSX(
      graph,
      '<Component name="Panel" flex="col"><Frame name="content" flex="col" /></Component>'
    )
    const [frame] = graph.getChildren(component.id)
    if (!frame || !createSlotProperty(graph, frame.id, createComponentPropertyId()))
      throw new Error('Cannot make content a slot')
    const [instance] = await renderJSX(
      graph,
      '<Instance of="Panel" content={<Text name="Copy">Hi</Text>} />'
    )
    expect(instance.warnings).toBeUndefined()
    expect(slotLayers(graph, instance)).toEqual({ content: ['Copy'] })
  })

  test('renders a component a named fill uses before the fill, wherever it is written', async () => {
    const graph = await card('Body', 'Footer')
    const [instance] = await renderJSX(
      graph,
      '<><Instance of="Card" Body={<Instance name="Tag" of="Badge" />} /><Component name="Badge" /></>'
    )
    expect(slotLayers(graph, instance)).toEqual({ Body: ['Tag'], Footer: [] })
  })

  test('reads the Markdown of a named fill before rendering it', async () => {
    const graph = await card('Body', 'Footer')
    const [instance] = await renderJSX(
      graph,
      '<Instance of="Card" Body={<Text name="Copy" markdown>**Hi**</Text>} />'
    )
    expect(slotLayers(graph, instance).Body).toEqual(['Copy'])
  })

  test('rejects one slot filled both inside the tags and by name', async () => {
    const graph = await card('Body')
    await expect(
      renderJSX(graph, '<Instance of="Card" Body={<Text />}><Text /></Instance>')
    ).rejects.toThrow('<Instance> fills Body twice')
  })

  test('leaves nothing behind when slot content fails to render', async () => {
    const graph = await card('Body')
    const page = graph.getPages()[0]
    const before = graph.getChildren(page.id).length
    await expect(
      renderJSX(graph, '<Instance of="Card"><Instance of="Missing" /></Instance>')
    ).rejects.toThrow('component not found')
    expect(graph.getChildren(page.id)).toHaveLength(before)
  })

  test('writes the content of its only slot back between its tags', async () => {
    const graph = await card('Body')
    const [instance] = await renderJSX(
      graph,
      '<Instance of="Card"><Text name="Copy">Hi</Text></Instance>'
    )
    const jsx = sceneNodeToJSX(instance.id, graph)
    expect(jsx).toStartWith('<Instance name="Card" of="Card">')
    expect(jsx).toContain('<Text name="Copy"')

    const [copy] = await renderJSX(graph, jsx)
    expect(copy.type).toBe('INSTANCE')
    expect(slotLayers(graph, copy)).toEqual({ Body: ['Copy'] })
    expect(sceneNodeToJSX(copy.id, graph)).toBe(jsx)
  })

  test('writes an instance that emptied its slot as the frame it draws', async () => {
    const graph = await card('Body')
    const [instance] = await renderJSX(graph, '<Instance of="Card" Body={<></>} />')
    expect(slotLayers(graph, instance)).toEqual({ Body: [] })
    const jsx = sceneNodeToJSX(instance.id, graph)
    expect(jsx).toStartWith('<Frame name="Card"')
    expect(jsx).not.toContain('Placeholder')
  })
})
