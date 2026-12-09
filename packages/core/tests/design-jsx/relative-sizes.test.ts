import { describe, expect, it } from 'bun:test'

import { sceneNodeToJSX } from '@open-pencil/design-jsx'
import { SceneGraph } from '@open-pencil/scene-graph'
import { getNodeOrThrow } from '@open-pencil/test-support/assert'

import { renderJSX } from '#core/design-jsx'
import { computeAllLayouts } from '#core/layout'

async function rendered(jsx: string) {
  const graph = new SceneGraph()
  const [screen] = await renderJSX(graph, jsx)
  computeAllLayouts(graph)
  const named = (name: string) => {
    const node = [...graph.nodes.values()].find((candidate) => candidate.name === name)
    if (!node) throw new Error(`No ${name}`)
    return node
  }
  return { graph, screen, named }
}

describe('relative sizes in design JSX', () => {
  it('a share of the parent or the viewport sizes the layer and exports as written', async () => {
    const { graph, named } = await rendered(`
      <Frame name="Screen" w={1200} h={800}>
        <Frame name="Row" flex="row" w={600} h={200} p={50}>
          <Rectangle name="Half" w="50%" h={40} bg="#000" />
          <Text name="Note" w="25vw" size={12}>A note a quarter of the screen wide</Text>
        </Frame>
        <Rectangle name="Banner" x={0} y={300} w="100vw" h="10vh" bg="#f00" />
      </Frame>`)
    expect(named('Half')).toMatchObject({
      width: 250,
      relativeWidth: { percent: 50, basis: 'PARENT' }
    })
    expect(named('Note')).toMatchObject({ width: 300, textAutoResize: 'HEIGHT' })
    expect(named('Banner')).toMatchObject({ width: 1200, height: 80 })

    const exported = sceneNodeToJSX(named('Row').id, graph)
    expect(exported).toContain('w="50%"')
    expect(exported).toContain('w="25vw"')
    expect(sceneNodeToJSX(named('Banner').id, graph)).toContain('h="10vh"')
  })

  it('vh is no width and vw no height', async () => {
    const { graph, named } = await rendered(
      `<Frame name="Screen" w={400} h={400}><Rectangle name="Odd" w="50vh" h={10} /></Frame>`
    )
    expect(getNodeOrThrow(graph, named('Odd').id).relativeWidth).toBeNull()
  })
})
