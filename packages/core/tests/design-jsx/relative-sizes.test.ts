import { describe, expect, it } from 'bun:test'

import { sceneNodeToJSX } from '@open-pencil/design-jsx'
import { SceneGraph } from '@open-pencil/scene-graph'
import { syncInstances } from '@open-pencil/scene-graph/instances'
import { layoutSizing, type LayoutSizingAxis } from '@open-pencil/scene-graph/layout'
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

describe('an instance with a relative size', () => {
  it('drops the size bindings both its shares replace and keeps following the others', async () => {
    const { graph, named } = await rendered(`
      <Frame name="Screen" w={800} h={400}>
        <Component name="Card" w={200} h={100} />
        <Frame name="Holder" x={0} y={200} w={400} h={100} />
      </Frame>`)
    const card = named('Card')
    const collection = graph.createCollection('Card')
    const bind = (field: string, value: number) => {
      const variable = graph.createVariable(field, 'FLOAT', collection.id, value)
      graph.bindVariable(card.id, field, variable.id)
    }
    bind('width', 200)
    bind('height', 100)
    bind('opacity', 1)
    const [copy] = await renderJSX(graph, '<Instance of="Card" w="50%" h="50%" />', {
      parentId: named('Holder').id
    })
    expect(Object.keys(getNodeOrThrow(graph, copy.id).boundVariables)).toEqual(['opacity'])

    const faded = graph.createVariable('faded', 'FLOAT', collection.id, 0.5)
    graph.bindVariable(card.id, 'opacity', faded.id)
    syncInstances(graph, card.id)
    expect(getNodeOrThrow(graph, copy.id).boundVariables).toEqual({ opacity: faded.id })
  })

  it('keeps its share and its size through a sync with its component', async () => {
    const { graph, named } = await rendered(`
      <Frame name="Screen" w={800} h={400}>
        <Component name="Chip" flex="row" p={4}><Rectangle w={20} h={20} /></Component>
        <Frame name="Holder" x={0} y={100} w={400} h={100}>
          <Instance name="Wide" of="Chip" w="50%" />
        </Frame>
      </Frame>`)
    const wide = named('Wide')
    expect([wide.width, wide.primaryAxisSizing]).toEqual([200, 'FIXED'])
    syncInstances(graph, named('Chip').id)
    computeAllLayouts(graph)
    const synced = named('Wide')
    expect([synced.width, synced.primaryAxisSizing, synced.relativeWidth]).toEqual([
      200,
      'FIXED',
      { percent: 50, basis: 'PARENT' }
    ])
  })

  it('an inherited share keeps following its component', async () => {
    const { graph, named } = await rendered(`
      <Frame name="Screen" w={800} h={400}>
        <Frame name="Holder" x={0} y={100} w={400} h={100}>
          <Component name="Half" w="50%" h={20} />
          <Instance name="Copy" of="Half" />
        </Frame>
      </Frame>`)
    expect(named('Copy').width).toBe(200)
    graph.updateNode(named('Half').id, { relativeWidth: { percent: 75, basis: 'PARENT' } })
    syncInstances(graph, named('Half').id)
    expect(named('Copy').relativeWidth).toEqual({ percent: 75, basis: 'PARENT' })
  })

  it('a number for a side replaces the share it would inherit', async () => {
    const { named } = await rendered(`
      <Frame name="Screen" w={800} h={400}>
        <Frame name="Row" flex="row" x={0} y={100} w={400} h={100}>
          <Component name="Half" w="50%" h={20} />
          <Instance name="Narrow" of="Half" width={100} />
        </Frame>
      </Frame>`)
    const narrow = named('Narrow')
    expect([narrow.width, narrow.relativeWidth]).toEqual([100, null])
  })

  it('an inherited share sizes the instance against its own parent through a sync', async () => {
    const { graph, named } = await rendered(`
      <Frame name="Screen" w={800} h={400}>
        <Component name="Half" w="50%" h={20} />
        <Frame name="Holder" x={0} y={100} w={400} h={100}>
          <Instance name="Copy" of="Half" />
        </Frame>
      </Frame>`)
    expect([named('Half').width, named('Copy').width]).toEqual([400, 200])
    syncInstances(graph, named('Half').id)
    computeAllLayouts(graph)
    expect(named('Copy').width).toBe(200)
  })

  it('a number, hug, or fill keeps a share the component gains later off that side', async () => {
    const { graph, named } = await rendered(`
      <Frame name="Screen" w={800} h={400}>
        <Component name="Chip" flex="row" p={4}><Rectangle w={20} h={20} /></Component>
        <Frame name="Row" flex="row" x={0} y={100} w={400} h={100}>
          <Instance name="Typed" of="Chip" width={100} />
          <Instance name="Hugging" of="Chip" w="hug" />
        </Frame>
      </Frame>`)
    graph.updateNode(named('Chip').id, { relativeWidth: { percent: 50, basis: 'PARENT' } })
    syncInstances(graph, named('Chip').id)
    computeAllLayouts(graph)
    expect([named('Typed').width, named('Typed').relativeWidth]).toEqual([100, null])
    expect([named('Hugging').width, named('Hugging').relativeWidth]).toEqual([28, null])
  })

  it('hug or fill replaces the share an instance would inherit', async () => {
    const { named } = await rendered(`
      <Frame name="Screen" w={800} h={400}>
        <Component name="Half" flex="row" p={4} w="50%"><Rectangle w={20} h={20} /></Component>
        <Frame name="Row" flex="row" x={0} y={100} w={400} h={100}>
          <Instance name="Hugging" of="Half" w="hug" />
        </Frame>
      </Frame>`)
    const hugging = named('Hugging')
    expect([hugging.width, hugging.relativeWidth, hugging.primaryAxisSizing]).toEqual([
      28,
      null,
      'HUG'
    ])
  })

  it('hug on a grid instance changes the side it was written on', async () => {
    const { graph, named } = await rendered(`
      <Frame name="Screen" w={800} h={400}>
        <Component name="Cells" grid columns="20px" rows="20px" w={100} h={60}>
          <Rectangle w={20} h={20} />
        </Component>
        <Instance name="Hugging" of="Cells" w="hug" />
      </Frame>`)
    const hugging = named('Hugging')
    const sizing = (axis: LayoutSizingAxis) => layoutSizing(graph, hugging, axis)
    expect([sizing('HORIZONTAL'), sizing('VERTICAL')]).toEqual(['HUG', 'FIXED'])
  })

  it('places what is inside along a side that starts at no size', async () => {
    const { graph, named } = await rendered(`
      <Frame name="Screen" w={800} h={400}>
        <Component name="Rule" w={100} h={0}>
          <Rectangle name="End" x={80} w={20} h={0} constraints={{ horizontal: 'MAX' }} />
        </Component>
        <Frame name="Holder" x={0} y={100} w={400} h={100}>
          <Instance name="Long" of="Rule" w="50%" />
        </Frame>
      </Frame>`)
    const long = named('Long')
    expect(long.width).toBe(200)
    expect(graph.getChildren(long.id)[0]?.x).toBe(180)
  })
})
