import { expect, test } from 'bun:test'

import { renderJSX } from '@open-pencil/core/design-jsx'
import { readSpecMarkdown } from '@open-pencil/core/specs'
import { sceneNodeToJSX } from '@open-pencil/design-jsx'
import { readSpecBlock } from '@open-pencil/scene-graph/specs'
import { makeSceneGraph } from '@open-pencil/test-support/scene'

test('<Spec> draws its Markdown as blocks, and exports as the Markdown it keeps', async () => {
  const graph = makeSceneGraph()
  const [result] = await renderJSX(graph, '<Spec x={40} markdown={"# Title\\n\\nWords.\\n"} />')
  const spec = graph.getNode(result.id)
  if (!spec) throw new Error('No spec rendered')
  expect(spec.type).toBe('SPEC')
  expect(await readSpecMarkdown(graph, spec)).toBe('# Title\n\nWords.\n')
  expect(graph.getChildren(spec.id).map((layer) => readSpecBlock(layer)?.kind)).toEqual([
    'heading',
    'paragraph'
  ])

  const jsx = sceneNodeToJSX(spec.id, graph)
  const again = makeSceneGraph()
  const [rendered] = await renderJSX(again, jsx)
  const reread = again.getNode(rendered.id)
  if (!reread) throw new Error('No spec rendered from the export')
  expect(await readSpecMarkdown(again, reread)).toBe('# Title\n\nWords.\n')
  expect(reread.x).toBe(40)
})

test("<Spec> draws an instance block's component within the render", async () => {
  const graph = makeSceneGraph()
  graph.createNode('COMPONENT', graph.getPages()[0].id, { name: 'Button', width: 80, height: 32 })
  const [result] = await renderJSX(
    graph,
    '<Spec markdown={"# Title\\n\\n::instance{component=\\"Button\\"}\\n"} />'
  )
  expect(graph.getChildren(result.id).map((layer) => layer.type)).toEqual(['TEXT', 'INSTANCE'])
})

test('<Spec> draws an instance of a component the render defines after it', async () => {
  const graph = makeSceneGraph()
  const [result] = await renderJSX(
    graph,
    `<>
      <Spec markdown={"::instance{component=\\"Button\\"}\\n"} />
      <Component name="Button" w={80} h={32} />
    </>`
  )
  expect(graph.getChildren(result.id).map((layer) => layer.type)).toEqual(['INSTANCE'])
})

test("an instance of a component holding a <Spec> copies the spec's blocks", async () => {
  const graph = makeSceneGraph()
  const results = await renderJSX(
    graph,
    `<>
      <Component name="Card"><Spec markdown={"# Title\\n"} /></Component>
      <Instance of="Card" />
    </>`
  )
  const instance = results[1]
  const [spec] = graph.getChildren(instance.id)
  expect(graph.getChildren(spec?.id ?? '').map((layer) => readSpecBlock(layer)?.kind)).toEqual([
    'heading'
  ])
})

test("<Spec> draws an instance block's swap to a component the render defines after it", async () => {
  const graph = makeSceneGraph()
  const results = await renderJSX(
    graph,
    `<>
      <Spec markdown={"::instance{component=\\"Button\\" Icon=\\"Arrow\\"}\\n"} />
      <Component name="Star" w={4} h={4} />
      <Component name="Button"><Instance name="Icon" of={property('Icon', 'Star')} /></Component>
      <Component name="Arrow" w={4} h={4} />
    </>`
  )
  const [instance] = graph.getChildren(results[0].id)
  const [icon] = graph.getChildren(instance?.id ?? '')
  expect(icon?.componentId).toBe(results[3].id)
})
