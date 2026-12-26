import { describe, expect, test } from 'bun:test'

import { renderJSX, renderTree } from '@open-pencil/core/design-jsx'
import {
  createSpecNode,
  parseSpecBlocks,
  readSpecMarkdown,
  renderSpecMarkdown,
  replaceInMarkdown,
  specBlockLines
} from '@open-pencil/core/specs'
import { Component, Rectangle } from '@open-pencil/design-jsx'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { generatedFrameText } from '@open-pencil/scene-graph/generated'
import { readSpecBlock } from '@open-pencil/scene-graph/specs'
import { makeSceneGraph } from '@open-pencil/test-support/scene'

import { blockMarkdown, markdownDefinitions, parseSpecBlock } from '#core/specs/parse'
import { codeBlock, textBlock } from '#core/specs/text'
import { codeText } from '#core/text/markdown/read'

async function spec(markdown: string, graph = makeSceneGraph()) {
  const node = createSpecNode(graph, graph.getPages()[0].id)
  await renderSpecMarkdown(graph, node.id, markdown)
  return { graph, node }
}

function kinds(graph: SceneGraph, node: SceneNode) {
  return graph.getChildren(node.id).map((layer) => [layer.type, readSpecBlock(layer)?.kind])
}

/** The Markdown Comark writes from the text each block of a spec draws, as after typing. */
async function written(graph: SceneGraph, node: SceneNode): Promise<string[]> {
  return Promise.all(
    graph.getChildren(node.id).map(async (layer) => {
      const block = readSpecBlock(layer)
      if (!block) return ''
      const parsed = await parseSpecBlock(block.source)
      const text = generatedFrameText(graph, node, layer)
      if (!parsed.node || !text) return block.source
      const tree =
        block.kind === 'code' ? codeBlock(text.text, parsed.node) : textBlock(text, parsed.node)
      return blockMarkdown(tree)
    })
  )
}

const CANONICAL = [
  '# Title',
  '### Smaller heading',
  'Some **bold**, *italic*, ~~gone~~ and `code` with a [link](https://openpencil.dev).',
  'A paragraph\nover two lines.',
  '- one\n- two\n  - nested',
  '1. first\n2. second',
  '- [ ] open\n- [x] done',
  '> quoted words',
  '```ts\nconst a = 1\n\nconst b = 2\n```',
  'Some **`bold code`** here.',
  '### A **bold** word',
  '- item\n  1. one\n  2. two\n  - other',
  '- First\n\n  Continuation\n- Second',
  '3. third\n4. fourth',
  '> - first\n> - second',
  '> one\n>\n> two',
  '> - bullet\n>\n> 1. numbered',
  '- ✅ a status, no task'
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
    const { graph, node } = await spec(markdown)
    expect(await readSpecMarkdown(graph, node)).toBe(markdown)
  })

  for (const source of CANONICAL) {
    test(`Comark writes a block's text back as the Markdown it read: ${JSON.stringify(source)}`, async () => {
      const { graph, node } = await spec(`${source}\n`)
      expect(await written(graph, node)).toEqual([source])
    })
  }

  test('a code block draws the code inside its fence', async () => {
    const { graph, node } = await spec('```ts\nconst a = 1\n```\n')
    const [frame] = graph.getChildren(node.id)
    const parsed = await parseSpecBlock('```ts\nconst a = 1\n```')
    expect(parsed.node && codeText(parsed.node)).toBe('const a = 1')
    expect(graph.getChildren(frame.id)[0].text).toBe('const a = 1')
  })

  test('an edited block is written by Comark and the others stay as written', async () => {
    const { graph, node } = await spec('# Title\n\n* star bullet\n\nOld words.\n')
    const paragraph = graph.getChildren(node.id)[2]
    graph.updateNode(paragraph.id, { text: 'New *words*.', styleRuns: [] })
    expect(await readSpecMarkdown(graph, node)).toBe(
      '# Title\n\n* star bullet\n\nNew \\*words\\*.\n'
    )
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

  test('a block put before the others leaves their layers as they were', async () => {
    const { graph, node } = await spec('One\n\nTwo\n')
    const [one, two] = graph.getChildren(node.id)
    await renderSpecMarkdown(graph, node.id, 'Zero\n\nOne\n\nTwo\n')
    const layers = graph.getChildren(node.id)
    expect(layers.map((layer) => layer.text)).toEqual(['Zero', 'One', 'Two'])
    expect(layers.slice(1).map((layer) => layer.id)).toEqual([one.id, two.id])
  })

  test('an indented code block keeps its indent while another block is edited', async () => {
    const markdown = 'Intro.\n\n    const a = 1\n'
    const { graph, node } = await spec(markdown)
    expect(kinds(graph, node)).toEqual([
      ['TEXT', 'paragraph'],
      ['FRAME', 'code']
    ])
    graph.updateNode(graph.getChildren(node.id)[0].id, { text: 'Edited.', styleRuns: [] })
    expect(await readSpecMarkdown(graph, node)).toBe('Edited.\n\n    const a = 1\n')
  })

  test('overlapping renders of one spec draw the last Markdown', async () => {
    const { graph, node } = await spec('One\n')
    await Promise.all([
      renderSpecMarkdown(graph, node.id, 'A\n\nB\n'),
      renderSpecMarkdown(graph, node.id, 'C\n')
    ])
    expect(graph.getChildren(node.id).map((layer) => layer.text)).toEqual(['C'])
  })

  test('an item written over two lines stays one item', async () => {
    const { graph, node } = await spec('- first\n  second\n- next\n')
    expect(graph.getChildren(node.id)[0].text).toBe('first second\nnext')
    expect(await written(graph, node)).toEqual(['- first second\n- next'])
  })

  test('a reference link keeps the URL its definition gives', async () => {
    const { graph, node } = await spec('See [docs][d].\n\nOther.\n\n[d]: https://example.org\n')
    const [see] = graph.getChildren(node.id)
    expect(see.styleRuns.some((run) => run.style.hyperlink?.value === 'https://example.org')).toBe(
      true
    )
    expect(await readSpecMarkdown(graph, node)).toBe(
      'See [docs][d].\n\nOther.\n\n[d]: https://example.org\n'
    )
  })

  test('a link definition before the first block stays with it', async () => {
    const markdown = '[d]: https://example.org\n\nSee [docs][d].\n'
    const { graph, node } = await spec(markdown)
    expect(graph.getChildren(node.id)).toHaveLength(1)
    expect(await readSpecMarkdown(graph, node)).toBe(markdown)
  })

  test('an edited block keeps the link definitions it carries, before or after it', async () => {
    for (const [markdown, edited, expected] of [
      [
        '[d]: /docs\n\nSee [docs][d].\n\nOther [docs][d].\n',
        0,
        '[d]: /docs\n\nSee more.\n\nOther [docs][d].\n'
      ],
      [
        'See [docs][d].\n\nOther [docs][d].\n\n[d]: /docs\n',
        1,
        'See [docs][d].\n\nSee more.\n\n[d]: /docs\n'
      ]
    ] as const) {
      const { graph, node } = await spec(markdown)
      const layer = graph.getChildren(node.id)[edited]
      graph.updateNode(layer.id, { text: 'See more.', styleRuns: [] })
      expect(await readSpecMarkdown(graph, node)).toBe(expected)
    }
  })

  test('front matter is one block, kept as written, and the blocks after it read as Markdown', async () => {
    const markdown =
      '---\nname: Heritage\ncolors:\n  primary: "#1A1C1E"\n---\n\n## Overview\n\n---\n'
    const { graph, node } = await spec(markdown)
    expect(kinds(graph, node).map(([, kind]) => kind)).toEqual(['raw', 'heading', 'rule'])
    expect(await readSpecMarkdown(graph, node)).toBe(markdown)
    expect(await specBlockLines(markdown)).toEqual([
      { firstLine: 0, lastLine: 4 },
      // A block's span starts with the blank lines before it, as every block's does.
      { firstLine: 5, lastLine: 6 },
      { firstLine: 8, lastLine: 8 }
    ])
  })

  test('front matter whose YAML does not read is read as Markdown, and the spec opens', async () => {
    const { graph, node } = await spec('---\nname: [\n---\n\n# Body\n')
    // Its fences read as Markdown reads them: a rule, and a heading underlined by the second.
    expect(kinds(graph, node).map(([, kind]) => kind)).toEqual(['rule', 'heading', 'heading'])
  })

  test('a link definition after front matter is found where it is written', async () => {
    expect(await markdownDefinitions('---\nname: X\n---\n\n[link][d]\n\n[d]: /docs\n')).toBe(
      '[d]: /docs'
    )
  })

  test('Markdown of no block, such as a lone link definition, is kept', async () => {
    const { graph, node } = await spec('[d]: https://example.org\n')
    expect(await readSpecMarkdown(graph, node)).toBe('[d]: https://example.org\n')
  })

  test('code keeps the spaces at the end of its last line', async () => {
    const { graph, node } = await spec('```\nx  \n')
    const [frame] = graph.getChildren(node.id)
    expect(graph.getChildren(frame.id)[0].text).toBe('x  ')
  })

  test('a paragraph with an image is kept as written', async () => {
    const { graph, node } = await spec('Before ![plot](chart.png) after.\n')
    expect(kinds(graph, node)).toEqual([['TEXT', 'raw']])
  })

  test('an ::instance block is an instance of the component it names', async () => {
    const graph = makeSceneGraph()
    await renderTree(graph, Component({ name: 'Badge', w: 40, h: 20, children: Rectangle({}) }))
    const { node } = await spec('::instance{component="Badge"}\n::\n', graph)
    const [instance] = graph.getChildren(node.id)
    expect(instance.type).toBe('INSTANCE')
    expect(readSpecBlock(instance)?.kind).toBe('instance')
  })

  test('an ::instance block reads its `:name` bindings as JSON values', async () => {
    const graph = makeSceneGraph()
    await renderTree(graph, Component({ name: 'Badge', w: 40, h: 20, children: Rectangle({}) }))
    const { node } = await spec('::instance{component="Badge" :w="80"}\n::\n', graph)
    expect(graph.getChildren(node.id)[0].width).toBe(80)
  })

  test('an ::instance block writes a nested instance swapped to another component', async () => {
    const graph = makeSceneGraph()
    await renderJSX(
      graph,
      `<Component name="Star" w={4} h={4} />
       <Component name="Heart" w={6} h={6} />
       <Component name="Card" w={40} h={20}><Instance name="Icon" of="Star" /></Component>`
    )
    const { node } = await spec('::instance{component="Card"}\n::\n', graph)
    const [instance] = graph.getChildren(node.id)
    const heart = [...graph.getAllNodes()].find((item) => item.name === 'Heart')
    if (!heart) throw new Error('Missing Heart')
    graph.swapInstanceComponent(graph.getChildren(instance.id)[0].id, heart.id)
    const markdown = await readSpecMarkdown(graph, node)
    expect(markdown).toContain('Icon:component: Heart')

    const again = await spec(markdown, graph)
    const icon = graph.getChildren(graph.getChildren(again.node.id)[0].id)[0]
    expect(graph.getNode(icon.componentId ?? '')?.name).toBe('Heart')
  })

  test('a changed code or prose block keeps its layer, so what follows the layer follows it', async () => {
    const { graph, node } = await spec('# Title\n\n```\na\n```\n')
    const before = graph.getChildren(node.id).map((layer) => layer.id)
    await renderSpecMarkdown(graph, node.id, '# Renamed\n\n```\nb\n```\n')
    expect(graph.getChildren(node.id).map((layer) => layer.id)).toEqual(before)
    expect(await readSpecMarkdown(graph, node)).toBe('# Renamed\n\n```\nb\n```\n')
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

describe('the lines of a spec block', () => {
  test('pair with the blocks a spec draws, from first line to last with words', async () => {
    const markdown =
      '# Title\n\nWords\non two lines\n\n::instance{component="Badge"}\n::\n\n\n- one\n- two\n'
    expect(await specBlockLines(markdown)).toEqual([
      { firstLine: 0, lastLine: 0 },
      { firstLine: 2, lastLine: 3 },
      { firstLine: 5, lastLine: 6 },
      { firstLine: 9, lastLine: 10 }
    ])
    expect((await parseSpecBlocks(markdown)).length).toBe(4)
  })
})
