import { describe, expect, test } from 'bun:test'

import { renderTree } from '@open-pencil/core/design-jsx'
import {
  createSpecNode,
  renderSpecMarkdown,
  replaceInMarkdown,
  specMarkdown,
  syncSpecText
} from '@open-pencil/core/specs'
import { Component, Rectangle } from '@open-pencil/design-jsx'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { generatedFrameText } from '@open-pencil/scene-graph/generated'
import { readSpecBlock } from '@open-pencil/scene-graph/specs'
import { makeSceneGraph } from '@open-pencil/test-support/scene'

async function spec(markdown: string, graph = makeSceneGraph()) {
  const node = createSpecNode(graph, graph.getPages()[0].id)
  await renderSpecMarkdown(graph, node.id, markdown)
  return { graph, node }
}

function kinds(graph: SceneGraph, node: SceneNode) {
  return graph.getChildren(node.id).map((layer) => [layer.type, readSpecBlock(layer)?.kind])
}

/** Writes every text of a spec back as if it had been typed into, unchanged. */
function retype(graph: SceneGraph, node: SceneNode) {
  for (const layer of graph.getChildren(node.id)) {
    const text = generatedFrameText(graph, node, layer)
    if (text) syncSpecText(graph, text)
  }
}

const CANONICAL = [
  '# Title',
  '### Smaller heading',
  'Some **bold**, *italic*, ~~gone~~ and `code` with a [link](https://openpencil.dev).',
  'A paragraph\nover two lines.',
  '- one\n- two\n   - nested',
  '1. first\n2. second',
  '- [ ] open\n- [x] done',
  '> quoted words',
  '```ts\nconst a = 1\n\nconst b = 2\n```'
]

describe('a spec draws its Markdown as one layer per block', () => {
  test('blocks become texts, code frames, dividers, and raw Markdown', async () => {
    const { graph, node } = await spec(
      '# Title\n\nWords\n\n- a\n\n```\nx\n```\n\n---\n\n| a |\n| - |\n| 1 |\n'
    )
    expect(kinds(graph, node)).toEqual([
      ['TEXT', 'heading'],
      ['TEXT', 'paragraph'],
      ['TEXT', 'list'],
      ['FRAME', 'code'],
      ['RECTANGLE', 'rule'],
      ['TEXT', 'raw']
    ])
    expect(graph.getChildren(node.id)[0].fontSize).toBe(32)
  })

  test('the spec keeps the Markdown it was given', async () => {
    const markdown = '# Title\n\n* star bullets\n\nText with __underscores__.\n'
    const { node } = await spec(markdown)
    expect(specMarkdown(node)).toBe(markdown)
  })

  for (const source of CANONICAL) {
    test(`typing into a block writes back the Markdown it read: ${JSON.stringify(source)}`, async () => {
      const { graph, node } = await spec(`${source}\n`)
      retype(graph, node)
      expect(specMarkdown(node)).toBe(`${source}\n`)
    })
  }

  test('an edited block is written back and the others stay as written', async () => {
    const { graph, node } = await spec('# Title\n\n* star bullet\n\nOld words.\n')
    const paragraph = graph.getChildren(node.id)[2]
    graph.updateNode(paragraph.id, { text: 'New words.', styleRuns: [] })
    expect(syncSpecText(graph, paragraph)).toBe(true)
    expect(specMarkdown(node)).toBe('# Title\n\n* star bullet\n\nNew words.\n')
  })

  test('drawing new Markdown keeps the layers of blocks that did not change', async () => {
    const { graph, node } = await spec('# Title\n\nOne\n\nTwo\n')
    const [title, one] = graph.getChildren(node.id)
    await renderSpecMarkdown(graph, node.id, '# Title\n\nOne, edited\n\nTwo\n\nThree\n')
    const layers = graph.getChildren(node.id)
    expect(layers.map((layer) => layer.text)).toEqual(['Title', 'One, edited', 'Two', 'Three'])
    expect(layers[0].id).toBe(title.id)
    expect(layers[1].id).toBe(one.id)
  })

  test('an ::instance block is an instance of the component it names', async () => {
    const graph = makeSceneGraph()
    await renderTree(graph, Component({ name: 'Badge', w: 40, h: 20, children: Rectangle({}) }))
    const { node } = await spec('::instance{component="Badge"}\n::\n', graph)
    const [instance] = graph.getChildren(node.id)
    expect(instance.type).toBe('INSTANCE')
    expect(readSpecBlock(instance)?.kind).toBe('instance')
  })

  test('an ::instance block naming no component shows its Markdown', async () => {
    const { graph, node } = await spec('::instance{component="Missing"}\n::\n')
    const [layer] = graph.getChildren(node.id)
    expect(layer.type).toBe('TEXT')
    expect(layer.text).toBe('::instance{component="Missing"}\n::')
    expect(readSpecBlock(layer)?.kind).toBe('instance')
  })
})

describe('replacing text in a spec’s Markdown', () => {
  test('replaces the one occurrence', () => {
    expect(replaceInMarkdown('# A\n\nB\n', 'B', 'C')).toBe('# A\n\nC\n')
  })

  test('refuses text that is missing or occurs more than once', () => {
    expect(() => replaceInMarkdown('a a', 'b', 'c')).toThrow('not in the spec')
    expect(() => replaceInMarkdown('a a', 'a', 'c')).toThrow('more than once')
  })
})
