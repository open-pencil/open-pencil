import { describe, expect, it } from 'bun:test'

import { renderJSX, stageSpecPreview } from '@open-pencil/core/design-jsx'
import { FigmaAPI } from '@open-pencil/core/figma-api'
import { streamingSpecMarkdown } from '@open-pencil/core/specs'
import { ALL_TOOLS } from '@open-pencil/core/tools'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { readSpecBlock } from '@open-pencil/scene-graph/specs'
import { expectDefined, getNodeOrThrow } from '@open-pencil/test-support/assert'
import { makeSceneGraph } from '@open-pencil/test-support/scene'

function tool(name: string) {
  return expectDefined(
    ALL_TOOLS.find((found) => found.name === name),
    `tool ${name}`
  )
}

/** Where a spec stands, and the kinds of the blocks it draws. */
function drawn(graph: SceneGraph, id: string) {
  const { x, y, width, height } = getNodeOrThrow(graph, id)
  const blocks = graph.getChildren(id).map((layer) => readSpecBlock(layer)?.kind)
  return { x, y, width, height, blocks }
}

async function created(figma: FigmaAPI, input: Record<string, unknown>): Promise<string> {
  const result = await tool('create_spec').execute(figma, input)
  return expectDefined(
    typeof result === 'object' && result && 'id' in result && typeof result.id === 'string'
      ? result.id
      : undefined,
    'created spec'
  )
}

describe('streamed spec Markdown', () => {
  it('closes what is open and drops a lone opener', () => {
    expect(streamingSpecMarkdown('# Title\n\nSome **bold')).toBe('# Title\n\nSome **bold**')
    expect(streamingSpecMarkdown('Words *')).toBe('Words')
  })

  it('shows a link as its words until its URL is written', () => {
    expect(streamingSpecMarkdown('See [the docs](https://ex')).not.toContain('](')
  })

  it("holds a component's fence line until it ends", () => {
    const opening = '# Title\n\n::instance{component="But'
    expect(streamingSpecMarkdown(opening)).toBe('# Title\n\n')
    expect(streamingSpecMarkdown(`${opening}ton"}\n`)).toContain('::instance{component="Button"}')
  })
})

describe('spec previews', () => {
  it('stage a new spec where create_spec places it, leaving the document as it was', async () => {
    const graph = makeSceneGraph()
    const figma = new FigmaAPI(graph)
    const input = { markdown: '# Title\n\nWords.\n\n- one\n- two', x: 40, y: 60, width: 400 }
    const before = structuredClone([...graph.nodes])

    const staged = expectDefined(
      await stageSpecPreview(graph, input, figma.currentPageId),
      'staged spec'
    )
    expect([...graph.nodes]).toEqual(before)
    expect(staged.replaceId).toBeUndefined()

    const id = await created(figma, input)
    const [stagedId] = staged.renderedIds
    expect(drawn(staged.graph, expectDefined(stagedId, 'staged spec id'))).toEqual(drawn(graph, id))
  })

  it('stage a new spec without a position beside the content, as create_spec places it', async () => {
    const graph = makeSceneGraph()
    const figma = new FigmaAPI(graph)
    graph.createNode('FRAME', figma.currentPageId, { x: 100, y: 60, width: 300, height: 200 })
    const input = { markdown: '# Beside\n\nWords.' }
    const staged = expectDefined(
      await stageSpecPreview(graph, input, figma.currentPageId),
      'staged spec'
    )
    const id = await created(figma, input)
    const [stagedId] = staged.renderedIds
    expect(drawn(staged.graph, expectDefined(stagedId, 'staged spec id'))).toEqual(drawn(graph, id))
    expect(getNodeOrThrow(graph, id).x).toBeGreaterThan(400)
  })

  it("stage set_spec's Markdown in place of the spec it rewrites", async () => {
    const graph = makeSceneGraph()
    const figma = new FigmaAPI(graph)
    const id = await created(figma, { markdown: '# Old', x: 120, y: 80, width: 520 })
    const markdown = '# New\n\nLonger words than before.\n\n> A quote.'

    const staged = expectDefined(
      await stageSpecPreview(graph, { id, markdown }, figma.currentPageId),
      'staged spec'
    )
    expect(staged.replaceId).toBe(id)
    expect(drawn(graph, id).blocks).toEqual(['heading'])

    await tool('set_spec').execute(figma, { id, markdown })
    expect(drawn(staged.graph, id)).toEqual(drawn(graph, id))
  })

  it("stage set_spec's Markdown on the spec as it looks, its fill kept", async () => {
    const graph = makeSceneGraph()
    const figma = new FigmaAPI(graph)
    const id = await created(figma, { markdown: '# Old' })
    const fills = [
      { type: 'SOLID' as const, color: { r: 1, g: 0.9, b: 0.6, a: 1 }, opacity: 1, visible: true }
    ]
    graph.updateNode(id, { fills })

    const staged = expectDefined(
      await stageSpecPreview(graph, { id, markdown: '# New' }, figma.currentPageId),
      'staged spec'
    )
    expect(getNodeOrThrow(staged.graph, id).fills).toEqual(fills)
    expect(getNodeOrThrow(graph, id).fills).toEqual(fills)
  })

  it('stage the components instance blocks name, as the tools draw them', async () => {
    const graph = makeSceneGraph()
    const figma = new FigmaAPI(graph)
    const elsewhere = graph.addPage('Components')
    graph.createNode('COMPONENT', elsewhere.id, { name: 'Button', width: 80, height: 32 })
    const markdown = '# Title\n\n::instance{component="Button"}\n'

    const newSpec = expectDefined(
      await stageSpecPreview(graph, { markdown, x: 0, y: 0 }, figma.currentPageId),
      'staged spec'
    )
    const id = await created(figma, { markdown, x: 0, y: 0 })
    const [stagedId] = newSpec.renderedIds
    expect(drawn(newSpec.graph, expectDefined(stagedId, 'staged spec id'))).toEqual(
      drawn(graph, id)
    )
    const layers = (g: SceneGraph, spec: string) => g.getChildren(spec).map((layer) => layer.type)
    expect(layers(graph, id)).toEqual(['TEXT', 'INSTANCE'])
    expect(layers(newSpec.graph, expectDefined(stagedId, 'staged spec id'))).toEqual([
      'TEXT',
      'INSTANCE'
    ])

    const rewrite = { id, markdown: `# Other\n\n::instance{component="Button"}\n` }
    const rewritten = expectDefined(
      await stageSpecPreview(graph, rewrite, figma.currentPageId),
      'staged rewrite'
    )
    await tool('set_spec').execute(figma, rewrite)
    expect(layers(rewritten.graph, id)).toEqual(['TEXT', 'INSTANCE'])
    expect(drawn(rewritten.graph, id)).toEqual(drawn(graph, id))
  })

  it("stage the component an instance block's swap names", async () => {
    const graph = makeSceneGraph()
    const figma = new FigmaAPI(graph)
    const elsewhere = graph.addPage('Components')
    const [, , arrow] = await renderJSX(
      graph,
      `<>
        <Component name="Star" w={4} h={4} />
        <Component name="Button"><Instance name="Icon" of={property('Icon', 'Star')} /></Component>
        <Component name="Arrow" w={4} h={4} />
      </>`,
      { parentId: elsewhere.id }
    )
    const markdown = '::instance{component="Button" Icon="Arrow"}\n'
    const staged = expectDefined(
      await stageSpecPreview(graph, { markdown, x: 0, y: 0 }, figma.currentPageId),
      'staged spec'
    )
    const [specId] = staged.renderedIds
    const [instance] = staged.graph.getChildren(expectDefined(specId, 'staged spec id'))
    const [icon] = staged.graph.getChildren(instance?.id ?? '')
    expect(icon?.componentId).toBe(arrow.id)
  })

  it('stage nothing for an ID that names no spec', async () => {
    const graph = makeSceneGraph()
    const figma = new FigmaAPI(graph)
    const page = figma.currentPageId
    expect(await stageSpecPreview(graph, { id: page, markdown: '# New' }, page)).toBeNull()
  })
})
