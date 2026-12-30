import { afterEach, describe, expect, test } from 'bun:test'

import {
  installCodeComponentRenderer,
  staleCodeInstances,
  type CodeComponentRender
} from '@open-pencil/core/code-components'
import { renderJSX } from '@open-pencil/core/design-jsx'
import { sceneNodeToJSX } from '@open-pencil/design-jsx'
import { SceneGraph } from '@open-pencil/scene-graph'
import {
  codeSlotPlaceholderId,
  isCodeInstanceStale,
  readCodeSlot,
  UNDRAWN_COMPONENT_RENDER_SIZE,
  readCodeComponent,
  withCodeComponent,
  type CodeComponent,
  type CodeSlotBox
} from '@open-pencil/scene-graph/code-components'
import { getNodeOrThrow } from '@open-pencil/test-support/assert'
import { makeSceneGraph } from '@open-pencil/test-support/scene'

const CARD = `<CodeComponent x={40} y={24} file="Card.vue" source={"<template><div>{{ label }}</div></template>"} props={{ label: "Team", count: 12 }} />`

/** A renderer that draws a component as one text layer of its `label` prop. */
function labelRenderer(component: CodeComponent): Promise<CodeComponentRender> {
  const graph = makeSceneGraph()
  graph.createNode('TEXT', graph.getPages()[0].id, {
    text: String(component.props.label),
    x: 8,
    y: 8,
    width: 120,
    height: 20
  })
  return Promise.resolve({ layers: graph, props: [] })
}

const WITH_SLOTS = `<CodeComponent file="Card.vue" source={"<template><div><slot /><slot name='footer' /></div></template>"}>
  <Frame name="Badge" w={80} h={24} bg="#EEF" />
  <Frame name="Actions" slot="footer" w={200} h={40} flex="row" gap={8}>
    <Text>Buy</Text>
  </Frame>
</CodeComponent>`

/** A renderer that stacks each slot layer's stand-in below the last, 10 from the left. */
function slotRenderer(
  _component: CodeComponent,
  slots: readonly CodeSlotBox[]
): Promise<CodeComponentRender> {
  const graph = makeSceneGraph()
  const root = graph.createNode('FRAME', graph.getPages()[0].id, { width: 300, height: 200 })
  let y = 10
  for (const box of slots) {
    graph.createNode('FRAME', root.id, {
      name: codeSlotPlaceholderId(box.id),
      x: 10,
      y,
      width: box.width,
      height: box.height
    })
    y += box.height + 10
  }
  return Promise.resolve({ layers: graph, props: [] })
}

let uninstall: (() => void) | undefined

afterEach(() => {
  uninstall?.()
  uninstall = undefined
})

describe('code components in design JSX', () => {
  test('are made with their component and stay undrawn where components cannot render', async () => {
    const graph = new SceneGraph()
    const [result] = await renderJSX(graph, CARD)
    const instance = getNodeOrThrow(graph, result.id)
    expect(instance).toMatchObject({
      type: 'COMPONENT_RENDER',
      name: 'Card',
      x: 40,
      y: 24,
      width: UNDRAWN_COMPONENT_RENDER_SIZE
    })
    expect(readCodeComponent(instance)).toEqual({
      framework: 'vue',
      filename: 'Card.vue',
      source: '<template><div>{{ label }}</div></template>',
      props: { label: 'Team', count: 12 }
    })
    expect(graph.getChildren(instance.id)).toHaveLength(0)
    expect(result.warnings?.join('\n')).toContain('<CodeComponent> "Card" is not drawn here')
    expect(staleCodeInstances(graph).map((node) => node.id)).toEqual([instance.id])
  })

  test('keep a source written as a template literal as its file has it, comments included', async () => {
    const source = '<template><!-- the card --><div>{{ label }}</div></template>'
    const graph = new SceneGraph()
    const [result] = await renderJSX(
      graph,
      `<!-- a note --><CodeComponent file="Card.vue" source={\`${source}\`} />`
    )
    expect(readCodeComponent(getNodeOrThrow(graph, result.id))?.source).toBe(source)
  })

  test('leave a comment between backticks in text out, as any other comment', async () => {
    const graph = new SceneGraph()
    const [result] = await renderJSX(
      graph,
      '<Frame><Text>`</Text><!-- a note --><Text>`</Text></Frame>'
    )
    expect(graph.getChildren(result.id).map((child) => child.text)).toEqual(['`', '`'])
  })

  test('refuse slot content whose slot name a layer cannot keep', () => {
    uninstall = installCodeComponentRenderer(slotRenderer)
    const jsx = WITH_SLOTS.replace('slot="footer"', 'slot=""')
    expect(renderJSX(new SceneGraph(), jsx)).rejects.toThrow('`slot` names a slot')
  })

  test('are drawn by the installed renderer, and go stale when their props change', async () => {
    uninstall = installCodeComponentRenderer(labelRenderer)
    const graph = new SceneGraph()
    const [result] = await renderJSX(graph, CARD)
    const instance = getNodeOrThrow(graph, result.id)
    expect(result.warnings).toBeUndefined()
    expect(graph.getChildren(instance.id).map((child) => child.text)).toEqual(['Team'])
    expect(instance).toMatchObject({ width: 120, height: 20 })
    expect(isCodeInstanceStale(graph, instance)).toBe(false)

    const component = readCodeComponent(instance)
    if (!component) throw new Error('The instance lost its component')
    graph.updateNode(instance.id, {
      pluginData: withCodeComponent(instance, { ...component, props: { label: 'Solo' } })
    })
    expect(staleCodeInstances(graph).map((node) => node.id)).toEqual([instance.id])
  })

  test('write back as CodeComponent elements, without the layers they draw', async () => {
    uninstall = installCodeComponentRenderer(labelRenderer)
    const graph = new SceneGraph()
    const [result] = await renderJSX(graph, CARD)
    const jsx = sceneNodeToJSX(result.id, graph)
    expect(jsx).toStartWith('<CodeComponent x={40} y={24} file="Card.vue" source=')
    expect(jsx).toContain('props={{ label: "Team", count: 12 }}')
    expect(jsx).not.toContain('<Text')
    const again = new SceneGraph()
    const [reread] = await renderJSX(again, jsx)
    expect(sceneNodeToJSX(reread.id, again)).toBe(jsx)
    expect(readCodeComponent(getNodeOrThrow(again, reread.id))).toEqual(
      readCodeComponent(getNodeOrThrow(graph, result.id))
    )
  })

  test('the layers between its tags are its slot content, placed by the render', async () => {
    uninstall = installCodeComponentRenderer(slotRenderer)
    const graph = new SceneGraph()
    const [result] = await renderJSX(graph, WITH_SLOTS)
    expect(result.warnings).toBeUndefined()
    const [drawn, badge, actions] = graph.getChildren(result.id)
    expect(graph.getChildren(drawn.id)).toHaveLength(2)
    expect([badge.name, readCodeSlot(badge), badge.x, badge.y]).toEqual([
      'Badge',
      'default',
      10,
      10
    ])
    expect([actions.name, readCodeSlot(actions), actions.x, actions.y]).toEqual([
      'Actions',
      'footer',
      10,
      44
    ])
    expect(graph.getChildren(actions.id).map((child) => child.text)).toEqual(['Buy'])
    expect(isCodeInstanceStale(graph, getNodeOrThrow(graph, result.id))).toBe(false)

    const jsx = sceneNodeToJSX(result.id, graph)
    expect(jsx).toContain('<Frame name="Badge"')
    expect(jsx).toMatch(/<Frame name="Actions"[^>]* slot="footer"/)
    const again = new SceneGraph()
    const [reread] = await renderJSX(again, jsx)
    expect(sceneNodeToJSX(reread.id, again)).toBe(jsx)
  })

  test('a component that fails to render leaves no layer behind', async () => {
    uninstall = installCodeComponentRenderer(() => Promise.reject(new Error('Unexpected token')))
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    await expect(renderJSX(graph, CARD)).rejects.toThrow('Unexpected token')
    expect(graph.getChildren(page)).toHaveLength(0)
  })

  test('a file that is no component is refused', async () => {
    const graph = new SceneGraph()
    await expect(
      renderJSX(graph, '<CodeComponent file="notes.md" source="# Notes" />')
    ).rejects.toThrow('the name of a .vue, .tsx, or .jsx file')
  })

  test("a project's module is named by src, and written back by it", async () => {
    const rendered: CodeComponent[] = []
    uninstall = installCodeComponentRenderer((component) => {
      rendered.push(component)
      return labelRenderer(component)
    })
    const graph = new SceneGraph()
    const jsx = '<CodeComponent src="/src/components/Card.vue" props={{ label: "Team" }} />'
    const [result] = await renderJSX(graph, jsx)

    expect(rendered).toEqual([
      {
        framework: 'vue',
        filename: 'Card.vue',
        source: '',
        module: '/src/components/Card.vue',
        props: { label: 'Team' }
      }
    ])
    expect(getNodeOrThrow(graph, result.id).name).toBe('Card')
    expect(sceneNodeToJSX(result.id, graph)).toBe(jsx)
  })

  test('a component a module exports by name is named by export, and written back by it', async () => {
    const rendered: CodeComponent[] = []
    uninstall = installCodeComponentRenderer((component) => {
      rendered.push(component)
      return labelRenderer(component)
    })
    const graph = new SceneGraph()
    const jsx = '<CodeComponent src="/src/components/ui/card.tsx" export="CardHeader" />'
    const [result] = await renderJSX(graph, jsx)

    expect(rendered[0]).toMatchObject({
      module: '/src/components/ui/card.tsx',
      export: 'CardHeader'
    })
    expect(getNodeOrThrow(graph, result.id).name).toBe('CardHeader')
    expect(sceneNodeToJSX(result.id, graph)).toBe(jsx)
  })

  test('a module that is no component file, or no path of a project, is refused', async () => {
    const graph = new SceneGraph()
    await expect(renderJSX(graph, '<CodeComponent src="/src/styles.css" />')).rejects.toThrow(
      'needs `src` to name'
    )
    await expect(
      renderJSX(graph, '<CodeComponent src="https://elsewhere.example/Card.vue" />')
    ).rejects.toThrow()
  })
})
