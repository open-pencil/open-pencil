import { expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'

import { createPlainRenderer } from '../renderer'

const renderer = createPlainRenderer()
const WARNING =
  'Children of <Instance> are ignored. To fill a slot, render into the slot layer with parent_id.'

test.each(['<Text>New text</Text>', '<Frame name="Body"><Text>New text</Text></Frame>'])(
  'reports ignored content in <Instance>: %s',
  async (children) => {
    const graph = new SceneGraph()
    await renderer.renderJSX(graph, '<Component name="Card"><Text>Title</Text></Component>')
    const [instance] = await renderer.renderJSX(graph, `<Instance of="Card">${children}</Instance>`)
    expect(instance.type).toBe('INSTANCE')
    expect(instance.childIds).toHaveLength(1)
    expect(instance.warnings).toEqual([WARNING])
  }
)

test('does not warn about absent or whitespace-only instance children', async () => {
  const graph = new SceneGraph()
  await renderer.renderJSX(graph, '<Component name="Card" />')
  for (const jsx of ['<Instance of="Card" />', '<Instance of="Card">   </Instance>']) {
    const [result] = await renderer.renderJSX(graph, jsx)
    expect(result.warnings).toBeUndefined()
  }
})
