import { describe, expect, it } from 'bun:test'

import {
  finishRenderPlacement,
  renderJSX,
  renderTree,
  resolveRenderPlacement,
  stageJSXPreview,
  type RenderPlacementInput
} from '@open-pencil/core/design-jsx'
import { FigmaAPI } from '@open-pencil/core/figma-api'
import { ALL_TOOLS } from '@open-pencil/core/tools'
import { createStreamingJSXParser } from '@open-pencil/design-jsx'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { readIcon } from '@open-pencil/scene-graph/icons'
import { createInstance, deleteKeepingUsedMainComponents } from '@open-pencil/scene-graph/instances'
import { expectDefined, getNodeOrThrow } from '@open-pencil/test-support/assert'

import { buildIconData } from '#core/icons/artwork'

function setupToolTest() {
  const graph = new SceneGraph()
  return { graph, figma: new FigmaAPI(graph) }
}

function getTool(name: string) {
  return expectDefined(
    ALL_TOOLS.find((tool) => tool.name === name),
    `tool ${name}`
  )
}

type LayoutTree = Pick<
  SceneNode,
  'type' | 'name' | 'x' | 'y' | 'width' | 'height' | 'rotation' | 'clipsContent'
> & { children: LayoutTree[] }

function layoutTree(graph: SceneGraph, id: string): LayoutTree {
  const node = getNodeOrThrow(graph, id)
  const { type, name, x, y, width, height, rotation, clipsContent } = node
  return {
    type,
    name,
    x,
    y,
    width,
    height,
    rotation,
    clipsContent,
    children: node.childIds.map((childId) => layoutTree(graph, childId))
  }
}

async function fixture(hug = false) {
  const { graph, figma } = setupToolTest()
  const [board] = await renderJSX(
    graph,
    `<Frame name="Board" x={70} y={90} w=${hug ? '"hug"' : '{360}'} h=${hug ? '"hug"' : '{240}'} flex="col" p={20}>
      <Frame name="Row" w="${hug ? 'hug' : 'fill'}" h={100} flex="row" p={16} gap={12}>
        <Rect name="Left" w={40} h={40}/><Rect name="Right" w={50} h={40}/>
      </Frame>
    </Frame>`
  )
  const row = expectDefined(
    [...graph.getAllNodes()].find((node) => node.name === 'Row'),
    'row'
  )
  const left = expectDefined(
    [...graph.getAllNodes()].find((node) => node.name === 'Left'),
    'left'
  )
  return { graph, figma, boardId: board.id, rowId: row.id, leftId: left.id }
}

async function usedMainFixture() {
  const { graph, figma } = setupToolTest()
  const [shelf] = await renderJSX(
    graph,
    '<Frame name="Shelf"><Component name="Pebble"><Rect name="Dot" w={10} h={10}/></Component></Frame>'
  )
  const [main] = graph.getChildren(shelf.id)
  const use = expectDefined(createInstance(graph, main.id, figma.currentPageId), 'instance')
  return { graph, figma, shelf, main, use }
}

async function compareToFinal(
  setup: Awaited<ReturnType<typeof fixture>>,
  jsx: string,
  input: RenderPlacementInput
) {
  const { graph, figma } = setup
  const original = structuredClone([...graph.nodes])
  const tree = expectDefined(createStreamingJSXParser().append(jsx).tree, 'preview tree')
  const staged = expectDefined(
    await stageJSXPreview(graph, tree, input, figma.currentPageId),
    'staged preview'
  )
  expect([...graph.nodes]).toEqual(original)
  const expected = staged.nodeIds.map((id) => layoutTree(staged.graph, id))
  await getTool('render').execute(figma, { ...input, jsx })
  const page = getNodeOrThrow(graph, figma.currentPageId)
  const actual = page.childIds
    .filter((id) => expected.some((node) => node.name === graph.getNode(id)?.name))
    .map((id) => layoutTree(graph, id))
  expect(actual).toEqual(expected)
  return staged
}

describe('shared render/preview placement', () => {
  it('lays out an appended Fill child against real siblings and padding', async () => {
    const setup = await fixture()
    const staged = await compareToFinal(setup, '<Rect name="New" w="fill" h="fill"/>', {
      parent_id: setup.rowId
    })
    expect(staged.replaceId).toBe(setup.boardId)
    const row = getNodeOrThrow(setup.graph, setup.rowId)
    const added = getNodeOrThrow(setup.graph, row.childIds[2])
    expect(added.x).toBe(130)
    expect(added.width).toBe(174)
    expect(added.height).toBe(68)
  })

  it('uses insertion order before computing Fill dimensions', async () => {
    const setup = await fixture()
    await compareToFinal(setup, '<Rect name="New" w="fill" h={60}/>', {
      parent_id: setup.rowId,
      insert_index: 1
    })
    const row = getNodeOrThrow(setup.graph, setup.rowId)
    expect(row.childIds.map((id) => setup.graph.getNode(id)?.name)).toEqual([
      'Left',
      'New',
      'Right'
    ])
  })

  it('replaces a child without retaining the old child in layout calculations', async () => {
    const setup = await fixture()
    await compareToFinal(setup, '<Rect name="New" w="fill" h="fill"/>', {
      replace_id: setup.leftId
    })
    // The replaced layer is updated in place, so it keeps its id.
    expect(getNodeOrThrow(setup.graph, setup.leftId).name).toBe('New')
    const row = getNodeOrThrow(setup.graph, setup.rowId)
    expect(row.childIds.map((id) => setup.graph.getNode(id)?.name)).toEqual(['New', 'Right'])
  })

  it('replaces a layer where it is once rendered, after edits made while it rendered', async () => {
    const setup = await fixture()
    const { graph, figma, rowId, leftId } = setup
    const placement = resolveRenderPlacement(graph, { replace_id: leftId }, figma.currentPageId)
    const results = await renderJSX(graph, '<Rect name="New" w={20} h={20}/>', placement)
    // Another edit lands while the render waits for fonts.
    graph.createNode('RECTANGLE', rowId, { name: 'Early', width: 10, height: 10 })
    graph.insertChildAt(graph.getChildren(rowId).at(-1)?.id ?? '', rowId, 0)

    finishRenderPlacement(graph, results, placement)

    const row = getNodeOrThrow(graph, rowId)
    expect(row.childIds.map((id) => graph.getNode(id)?.name)).toEqual(['Early', 'New', 'Right'])
  })

  it('undoes a render whose layer to replace was deleted while it rendered', async () => {
    const setup = await fixture()
    const { graph, figma, rowId, leftId } = setup
    const placement = resolveRenderPlacement(graph, { replace_id: leftId }, figma.currentPageId)
    const results = await renderJSX(graph, '<Rect name="New" w={20} h={20}/>', placement)
    graph.deleteNode(leftId)

    expect(() => finishRenderPlacement(graph, results, placement)).toThrow('was deleted')
    const row = getNodeOrThrow(graph, rowId)
    expect(row.childIds.map((id) => graph.getNode(id)?.name)).toEqual(['Right'])
  })

  it('keeps several replacement roots together when edits put them before the target', async () => {
    const setup = await fixture()
    const { graph, figma, rowId, leftId } = setup
    const placement = resolveRenderPlacement(graph, { replace_id: leftId }, figma.currentPageId)
    const results = await renderJSX(
      graph,
      '<><Rect name="N1" w={10} h={10}/><Rect name="N2" w={10} h={10}/></>',
      placement
    )
    for (const [index, result] of results.entries()) graph.insertChildAt(result.id, rowId, index)

    finishRenderPlacement(graph, results, placement)

    const row = getNodeOrThrow(graph, rowId)
    expect(row.childIds.map((id) => graph.getNode(id)?.name)).toEqual(['N1', 'N2', 'Right'])
  })

  it('keeps the layer to replace when it moved to another parent while the JSX rendered', async () => {
    const setup = await fixture()
    const { graph, figma, boardId, rowId, leftId } = setup
    const placement = resolveRenderPlacement(graph, { replace_id: leftId }, figma.currentPageId)
    const results = await renderJSX(graph, '<Rect name="New" w={20} h={20}/>', placement)
    graph.insertChildAt(leftId, boardId, 0)

    expect(() => finishRenderPlacement(graph, results, placement)).toThrow('moved')
    expect(getNodeOrThrow(graph, leftId).parentId).toBe(boardId)
    expect(getNodeOrThrow(graph, rowId).childIds.map((id) => graph.getNode(id)?.name)).toEqual([
      'Right'
    ])
  })

  it('undoes a render whose layer to replace left the canvas with its deleted main component', async () => {
    const { graph, figma, shelf, main } = await usedMainFixture()
    const [dot] = graph.getChildren(main.id)
    const placement = resolveRenderPlacement(graph, { replace_id: dot.id }, figma.currentPageId)
    const results = await renderJSX(graph, '<Rect name="New" w={20} h={20}/>', placement)
    deleteKeepingUsedMainComponents(graph, [shelf.id])

    expect(() => finishRenderPlacement(graph, results, placement)).toThrow('was deleted')
    expect(graph.getChildren(main.id).map((node) => node.name)).toEqual(['Dot'])
    expect(graph.getNode(results[0].id)).toBeUndefined()
  })

  it('renders into a main component deleted before the render began', async () => {
    const { graph, figma, shelf, main, use } = await usedMainFixture()
    deleteKeepingUsedMainComponents(graph, [shelf.id])
    await getTool('render').execute(figma, { parent_id: main.id, jsx: '<Rect name="New"/>' })

    expect(graph.getChildren(main.id).map((node) => node.name)).toEqual(['Dot', 'New'])
    expect(graph.getNode(use.id)?.componentId).toBe(main.id)
  })

  it.each([
    { name: 'deleted', isUsed: false },
    { name: 'deleted but used, so off the canvas', isUsed: true }
  ])('undoes a render waiting for an icon into a component $name', async ({ isUsed }) => {
    const { graph, figma, shelf, main, use } = await usedMainFixture()
    if (!isUsed) {
      graph.deleteNode(use.id)
    }
    figma.icons = {
      ...figma.icons,
      async icons(names) {
        deleteKeepingUsedMainComponents(graph, [shelf.id])
        const square = buildIconData(
          { body: '<path d="M2 2h20v20H2z"/>', width: 24, height: 24 },
          'test',
          'square',
          24
        )
        return new Map(names.map((name) => [name, square]))
      }
    }
    const rendering = getTool('render').execute(figma, {
      parent_id: main.id,
      jsx: '<Icon name="test:square"/>'
    })

    await expect(rendering).rejects.toThrow('The parent to render into was deleted')
    const names = [...graph.getAllNodes()].map((node) => node.name)
    expect(names.filter((name) => name === 'Dot')).toHaveLength(isUsed ? 2 : 0)
    expect(graph.getChildren(use.id).map((node) => node.name)).toEqual(isUsed ? ['Dot'] : [])
    expect([...graph.getAllNodes()].some((node) => readIcon(node))).toBe(false)
  })

  it('keeps the layer to replace when an edit moved it into its replacement', async () => {
    const setup = await fixture()
    const { graph, figma, rowId, leftId } = setup
    const placement = resolveRenderPlacement(graph, { replace_id: leftId }, figma.currentPageId)
    const results = await renderJSX(graph, '<Frame name="New" w={40} h={40}/>', placement)
    graph.insertChildAt(leftId, results[0].id, 0)

    expect(() => finishRenderPlacement(graph, results, placement)).toThrow('moved')
    expect(getNodeOrThrow(graph, leftId).parentId).toBe(rowId)
    expect(graph.getNode(results[0].id)).toBeUndefined()
  })

  it('keeps the layer to replace when an edit moved it into its replacement and deleted its parent', async () => {
    const setup = await fixture()
    const { graph, figma, rowId, leftId } = setup
    const placement = resolveRenderPlacement(graph, { replace_id: leftId }, figma.currentPageId)
    const results = await renderJSX(graph, '<Frame name="New" w={40} h={40}/>', placement)
    graph.insertChildAt(leftId, results[0].id, 0)
    graph.insertChildAt(results[0].id, figma.currentPageId, 0)
    graph.deleteNode(rowId)

    expect(() => finishRenderPlacement(graph, results, placement)).toThrow('moved')
    expect(getNodeOrThrow(graph, leftId).parentId).toBe(figma.currentPageId)
    expect(getNodeOrThrow(graph, figma.currentPageId).childIds[0]).toBe(leftId)
    expect(graph.getNode(results[0].id)).toBeUndefined()
  })

  it('keeps the parent of the layer to replace, and its layers, when an edit moved it into the replacement', async () => {
    const setup = await fixture()
    const { graph, figma, boardId, rowId, leftId } = setup
    const placement = resolveRenderPlacement(graph, { replace_id: leftId }, figma.currentPageId)
    const results = await renderJSX(graph, '<Frame name="New" w={40} h={40}/>', placement)
    graph.insertChildAt(results[0].id, boardId, 0)
    graph.insertChildAt(rowId, results[0].id, 0)

    expect(() => finishRenderPlacement(graph, results, placement)).toThrow('moved')
    expect(getNodeOrThrow(graph, boardId).childIds).toEqual([rowId])
    expect(getNodeOrThrow(graph, rowId).childIds.map((id) => graph.getNode(id)?.name)).toEqual([
      'Left',
      'Right'
    ])
    expect(graph.getNode(results[0].id)).toBeUndefined()
  })

  it('keeps the layer to replace when its replacement was deleted while it rendered', async () => {
    const setup = await fixture()
    const { graph, figma, leftId } = setup
    const placement = resolveRenderPlacement(graph, { replace_id: leftId }, figma.currentPageId)
    const results = await renderJSX(graph, '<Rect name="New" w={20} h={20}/>', placement)
    for (const result of results) graph.deleteNode(result.id)

    expect(() => finishRenderPlacement(graph, results, placement)).toThrow('lost its replacement')
    expect(graph.getNode(leftId)).toBeDefined()
  })

  it('recomputes Hug ancestors rather than positioning a detached child', async () => {
    const setup = await fixture(true)
    const before = getNodeOrThrow(setup.graph, setup.boardId).width
    await compareToFinal(setup, '<Rect name="New" w={140} h={80}/>', {
      parent_id: setup.rowId,
      insert_index: 1
    })
    expect(getNodeOrThrow(setup.graph, setup.boardId).width).toBeGreaterThan(before)
  })

  it('preserves replacement coordinates unless explicitly overridden by tool arguments', async () => {
    const setup = await fixture()
    await compareToFinal(setup, '<Frame name="Replacement" x={999} y={999} w={200} h={160}/>', {
      replace_id: setup.boardId,
      x: 30
    })
    const replacement = expectDefined(
      [...setup.graph.getAllNodes()].find((node) => node.name === 'Replacement'),
      'replacement'
    )
    expect({ x: replacement.x, y: replacement.y }).toEqual({ x: 30, y: 90 })
  })

  it('preserves rotated, clipped ancestors in the staged subtree', async () => {
    const setup = await fixture()
    setup.graph.updateNode(setup.boardId, { rotation: 20, clipsContent: true })
    await compareToFinal(setup, '<Rect name="New" w={300} h={180}/>', { parent_id: setup.rowId })
  })

  it('reports a top-level insertion slot and inserts fragment roots contiguously', async () => {
    const setup = await fixture()
    const staged = await compareToFinal(
      setup,
      '<><Rect name="A" w={40} h={40}/><Rect name="B" w={60} h={60}/></>',
      { insert_index: 0 }
    )
    expect(staged.replaceId).toBeUndefined()
    expect(staged.insertIndex).toBe(0)
    const page = getNodeOrThrow(setup.graph, setup.figma.currentPageId)
    expect(page.childIds.map((id) => setup.graph.getNode(id)?.name)).toEqual(['A', 'B', 'Board'])
  })

  it('stages an instance written before its component', async () => {
    const setup = await fixture()
    const staged = await compareToFinal(
      setup,
      '<><Instance name="Copy" of="Tile"/><Component name="Tile" w={40} h={40}/></>',
      { insert_index: 0 }
    )
    const [copy, tile] = staged.renderedIds.map((id) => getNodeOrThrow(staged.graph, id))
    expect(copy?.type).toBe('INSTANCE')
    expect(copy?.componentId).toBe(tile?.id)
  })

  it('rejects nonexistent targets before mutating the document', async () => {
    const setup = await fixture()
    const before = structuredClone([...setup.graph.nodes])
    await expect(
      getTool('render').execute(setup.figma, { jsx: '<Rect/>', replace_id: 'missing' })
    ).rejects.toThrow('replacement target')
    expect([...setup.graph.nodes]).toEqual(before)
  })
})

describe('streamed previews', () => {
  it('feeds progressive snapshots into the existing renderer on isolated graphs', async () => {
    const parser = createStreamingJSXParser()
    const chunks = [
      '<Frame w={400} h={200}>',
      '<Rect w={20} h={30} />',
      '<Rect w={40} h={50} /></Frame>'
    ]
    for (const [index, chunk] of chunks.entries()) {
      const tree = expectDefined(parser.append(chunk).tree, 'preview tree')
      const graph = new SceneGraph()
      const result = await renderTree(graph, tree)
      const frame = getNodeOrThrow(graph, result.id)
      expect(frame.width).toBe(400)
      expect(frame.height).toBe(200)
      expect(frame.childIds).toHaveLength(index)
    }
  })

  it('stages an instance of a component the page context leaves out', async () => {
    const { graph, figma } = setupToolTest()
    const elsewhere = graph.addPage('Components')
    graph.createNode('COMPONENT', elsewhere.id, { name: 'Button', width: 80, height: 32 })
    const tree = expectDefined(
      createStreamingJSXParser().append('<Instance component="Button"/>').tree,
      'preview tree'
    )
    const staged = expectDefined(
      await stageJSXPreview(graph, tree, { x: 0, y: 0 }, figma.currentPageId),
      'staged preview'
    )
    const [id] = staged.renderedIds
    const instance = getNodeOrThrow(staged.graph, expectDefined(id, 'instance'))
    expect(instance.type).toBe('INSTANCE')
    expect(instance.width).toBe(80)
  })

  it('stages the component of a shared name the tool finds', async () => {
    const { graph, figma } = setupToolTest()
    const elsewhere = graph.addPage('Components')
    const holder = graph.createNode('FRAME', elsewhere.id, { name: 'Holder' })
    graph.createNode('COMPONENT', holder.id, { name: 'Button', width: 80, height: 32 })
    graph.createNode('COMPONENT', elsewhere.id, { name: 'Button', width: 200, height: 32 })
    const tree = expectDefined(
      createStreamingJSXParser().append('<Instance component="Button"/>').tree,
      'preview tree'
    )
    const staged = expectDefined(
      await stageJSXPreview(graph, tree, { x: 0, y: 0 }, figma.currentPageId),
      'staged preview'
    )
    const [id] = staged.renderedIds
    expect(getNodeOrThrow(staged.graph, expectDefined(id, 'instance')).width).toBe(80)
  })

  it('stages the component of a shared name the tool finds, though a dependency adds another', async () => {
    const { graph, figma } = setupToolTest()
    const elsewhere = graph.addPage('Components')
    const holder = graph.createNode('FRAME', elsewhere.id, { name: 'Holder' })
    graph.createNode('COMPONENT', holder.id, { name: 'Button', width: 80, height: 32 })
    const other = graph.createNode('COMPONENT', elsewhere.id, {
      name: 'Button',
      width: 200,
      height: 32
    })
    const card = graph.createNode('COMPONENT', elsewhere.id, {
      name: 'Card',
      width: 300,
      height: 50
    })
    expectDefined(createInstance(graph, other.id, card.id), 'instance in card')
    const tree = expectDefined(
      createStreamingJSXParser().append('<><Instance component="Button"/><Instance of="Card"/></>')
        .tree,
      'preview tree'
    )
    const staged = expectDefined(
      await stageJSXPreview(graph, tree, { x: 0, y: 0 }, figma.currentPageId),
      'staged preview'
    )
    const [id] = staged.renderedIds
    expect(getNodeOrThrow(staged.graph, expectDefined(id, 'instance')).width).toBe(80)
  })

  it("stages the document's component of a name the JSX also defines, as the tool finds it", async () => {
    const { graph, figma } = setupToolTest()
    const elsewhere = graph.addPage('Components')
    graph.createNode('COMPONENT', elsewhere.id, { name: 'Button', width: 80, height: 32 })
    const jsx = '<><Component name="Button" w={200} h={32}/><Instance of="Button"/></>'
    const tree = expectDefined(createStreamingJSXParser().append(jsx).tree, 'preview tree')
    const staged = expectDefined(
      await stageJSXPreview(graph, tree, { x: 0, y: 0 }, figma.currentPageId),
      'staged preview'
    )
    await getTool('render').execute(figma, { jsx, x: 0, y: 0 })
    const rendered = graph.getChildren(figma.currentPageId).find((node) => node.type === 'INSTANCE')
    const stagedInstance = getNodeOrThrow(
      staged.graph,
      expectDefined(staged.renderedIds[1], 'instance')
    )
    expect(stagedInstance.width).toBe(expectDefined(rendered, 'rendered instance').width)
  })

  it("stages an exposed instance switched to another of its set's variants", async () => {
    const { graph, figma } = setupToolTest()
    const elsewhere = graph.addPage('Components')
    await renderJSX(
      graph,
      `<>
        <ComponentSet name="Action">
          <Component name="State=Default" w={20} h={20} />
          <Component name="State=Pressed" w={40} h={20} />
        </ComponentSet>
        <Component name="Card"><Instance name="Action" of="Action" exposed /></Component>
      </>`,
      { parentId: elsewhere.id }
    )
    const tree = expectDefined(
      createStreamingJSXParser().append(`<Instance of="Card" Action={{ State: 'Pressed' }} />`)
        .tree,
      'preview tree'
    )
    const staged = expectDefined(
      await stageJSXPreview(graph, tree, { x: 0, y: 0 }, figma.currentPageId),
      'staged preview'
    )
    const [id] = staged.renderedIds
    const [action] = staged.graph.getChildren(expectDefined(id, 'card'))
    expect(action?.width).toBe(40)
  })
})
