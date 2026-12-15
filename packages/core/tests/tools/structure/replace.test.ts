import { describe, expect, test } from 'bun:test'

import { createEditor, isEmptyDocumentChange } from '@open-pencil/core'
import { FigmaAPI, type FigmaNodeProxy, type FigmaSlotNode } from '@open-pencil/core/figma-api'
import { ALL_TOOLS } from '@open-pencil/core/tools'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { captureDocumentChange } from '#core/editor/history/document-change'
import { graphOf } from '#core/figma-api/graph'

/** Figma's typings only expose the slot members on `SlotNode`, so narrow before reading them. */
const isSlot = (node: FigmaNodeProxy): node is FigmaSlotNode => node.type === 'SLOT'

const replaceWith = expectDefined(
  ALL_TOOLS.find((tool) => tool.name === 'replace_node'),
  'replace_node tool'
)

describe('replace_node', () => {
  test('a replacement that fails partway keeps the original layer and adds nothing', async () => {
    const editor = createEditor()
    const pageId = editor.state.currentPageId
    const card = editor.graph.createNode('FRAME', pageId, { name: 'Card', width: 400, height: 300 })
    const photo = editor.graph.createNode('RECTANGLE', card.id, {
      name: 'Photo',
      x: 20,
      y: 30,
      width: 200,
      height: 100
    })
    const figma = new FigmaAPI(editor.graph)
    const nodesBefore = editor.graph.nodes.size
    const finish = captureDocumentChange(editor.graph, pageId)

    const error = await Promise.resolve(
      replaceWith.execute(figma, {
        id: photo.id,
        jsx: '<Frame name="Badge" w={100} h={100}><Rect name="Backdrop" w={100} h={100} /><Icon name="Icon" /></Frame>'
      })
    ).then(
      () => {
        throw new Error('the replacement succeeded')
      },
      (error: unknown) => error
    )

    expect(error).toMatchObject({ message: expect.stringContaining('Invalid icon name "Icon"') })
    expect(editor.graph.getNode(card.id)?.childIds).toEqual([photo.id])
    expect(editor.graph.getNode(photo.id)).toMatchObject({ name: 'Photo', x: 20, y: 30 })
    expect(editor.graph.nodes.size).toBe(nodesBefore)
    expect(isEmptyDocumentChange(finish())).toBe(true)
  })

  test('a replacement takes the original layer’s place among its siblings', async () => {
    const editor = createEditor()
    const pageId = editor.state.currentPageId
    const card = editor.graph.createNode('FRAME', pageId, { name: 'Card', width: 400, height: 300 })
    const names = ['First', 'Photo', 'Last'].map(
      (name) => editor.graph.createNode('RECTANGLE', card.id, { name, width: 10, height: 10 }).id
    )
    const figma = new FigmaAPI(editor.graph)

    await replaceWith.execute(figma, { id: names[1], jsx: '<Frame name="Badge" w={20} h={20} />' })

    const children = editor.graph.getChildren(card.id).map((child) => child.name)
    expect(children).toEqual(['First', 'Badge', 'Last'])
    expect(editor.graph.getNode(names[1])).toBeUndefined()
  })
})

describe('replace_node in a slot', () => {
  test('the replacement becomes the instance’s own slot content, which a sync keeps', async () => {
    const figma = new FigmaAPI(new SceneGraph())
    const graph = graphOf(figma)
    const component = figma.createComponent()
    const slot = component.createSlot()
    slot.appendChild(Object.assign(figma.createRectangle(), { name: 'Add' }))
    const instance = component.createInstance()
    const [defaultIcon] = expectDefined(instance.children.find(isSlot), 'instance slot').children

    await replaceWith.execute(figma, {
      id: defaultIcon.id,
      jsx: '<Frame name="Play" w={16} h={16} />'
    })
    // As an edit to the main component does.
    slot.children[0].name = 'Add icon'
    graph.syncInstance(instance.id)

    const instanceSlot = expectDefined(instance.children.find(isSlot), 'instance slot')
    expect(instanceSlot.children.map((child) => child.name)).toEqual(['Play'])
  })
})
