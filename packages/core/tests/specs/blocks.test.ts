import { describe, expect, test } from 'bun:test'

import { renderTree } from '@open-pencil/core/design-jsx'
import {
  createSpecNode,
  readSpecMarkdown,
  renderSpecMarkdown,
  replaceSpecBlocks,
  specBlockState
} from '@open-pencil/core/specs'
import { Component, Rectangle } from '@open-pencil/design-jsx'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { readSpecBlock } from '@open-pencil/scene-graph/specs'
import { makeSceneGraph } from '@open-pencil/test-support/scene'

import {
  insertSpecBlock,
  joinSpecBlock,
  proseBlock,
  shorthandSpecBlock,
  splitSpecBlock,
  turnSpecBlockInto,
  typedMark,
  type SpecBlockEdit
} from '#core/specs/edit'

async function spec(markdown: string) {
  const graph = makeSceneGraph()
  const node = createSpecNode(graph, graph.getPages()[0].id)
  await renderSpecMarkdown(graph, node.id, markdown)
  return { graph, node }
}

function prose(graph: SceneGraph, node: SceneNode, index: number) {
  const block = proseBlock(graph, graph.getChildren(node.id)[index])
  if (!block) throw new Error(`Block ${index} is not prose`)
  return block
}

/** The spec's Markdown once `edit` is drawn, and the kind of each block. */
async function applied(graph: SceneGraph, node: SceneNode, edit: SpecBlockEdit | null) {
  if (!edit) throw new Error('Expected an edit')
  const replaced = node.childIds.slice(edit.index, edit.index + edit.count).map((id) => ({ id }))
  await replaceSpecBlocks(graph, node.id, replaced, edit.blocks)
  return {
    markdown: await readSpecMarkdown(graph, node),
    kinds: graph.getChildren(node.id).map((layer) => readSpecBlock(layer)?.kind),
    focus: edit.focus
  }
}

/** Types `text` into block `index` as its whole text, plain. */
function type(graph: SceneGraph, node: SceneNode, index: number, text: string) {
  graph.updateNode(graph.getChildren(node.id)[index].id, { text, styleRuns: [] })
}

describe('Enter in a spec block', () => {
  test('splits a paragraph at the caret, keeping each side’s marks', async () => {
    const { graph, node } = await spec('Hello **bold** words.\n')
    const result = await applied(graph, node, await splitSpecBlock(prose(graph, node, 0), 8))
    expect(result.markdown).toBe('Hello **bo**\n\n**ld** words.\n')
    expect(result.focus).toEqual({ block: 1, tail: 'ld words.'.length })
  })

  test('at the end of a heading starts an empty paragraph after it', async () => {
    const { graph, node } = await spec('# Title\n')
    const result = await applied(graph, node, await splitSpecBlock(prose(graph, node, 0), 5))
    expect(result.kinds).toEqual(['heading', 'paragraph'])
    expect(result.markdown).toBe('# Title\n')
    expect(result.focus).toEqual({ block: 1, tail: 0 })
  })

  test('in the middle of a heading leaves the rest as a paragraph', async () => {
    const { graph, node } = await spec('## Checkout flow\n')
    const result = await applied(graph, node, await splitSpecBlock(prose(graph, node, 0), 9))
    expect(result.markdown).toBe('## Checkout\n\nflow\n')
  })

  test('on a code fence turns the paragraph into a code block', async () => {
    const { graph, node } = await spec('Intro\n')
    type(graph, node, 0, '```ts')
    const result = await applied(graph, node, await splitSpecBlock(prose(graph, node, 0), 5))
    expect(result.kinds).toEqual(['code'])
    expect(result.markdown).toBe('```ts\n\n```\n')
  })

  test('on the empty last line of a list leaves the list for a paragraph', async () => {
    const { graph, node } = await spec('- one\n- two\n')
    const list = graph.getChildren(node.id)[0]
    graph.updateNode(list.id, {
      text: 'one\ntwo\n',
      textParagraphs: [...list.textParagraphs, list.textParagraphs[0]]
    })
    const result = await applied(graph, node, await splitSpecBlock(prose(graph, node, 0), 8))
    expect(result.kinds).toEqual(['list', 'paragraph'])
    expect(result.markdown).toBe('- one\n- two\n')
  })

  test('on an empty to-do leaves the list for a paragraph', async () => {
    const { graph, node } = await spec('- [ ] one\n')
    const list = graph.getChildren(node.id)[0]
    graph.updateNode(list.id, {
      text: `${list.text}\n`,
      textParagraphs: [...list.textParagraphs, list.textParagraphs[0]]
    })
    const caret = graph.getChildren(node.id)[0].text.length
    const result = await applied(graph, node, await splitSpecBlock(prose(graph, node, 0), caret))
    expect(result.kinds).toEqual(['list', 'paragraph'])
    expect(result.markdown).toBe('- [ ] one\n')
  })

  test('on a code fence keeps the link definitions the paragraph carried', async () => {
    const { graph, node } = await spec('[d]: /docs\n\nIntro\n\nSee [docs][d].\n')
    type(graph, node, 0, '```')
    const result = await applied(graph, node, await splitSpecBlock(prose(graph, node, 0), 3))
    expect(result.markdown).toBe('[d]: /docs\n\n```\n\n```\n\nSee [docs][d].\n')
  })

  test('elsewhere in a list is the text editor’s', async () => {
    const { graph, node } = await spec('- one\n- two\n')
    expect(await splitSpecBlock(prose(graph, node, 0), 3)).toBeNull()
  })
})

describe('Backspace at the start of a spec block', () => {
  test('joins its text to the end of the prose block before it', async () => {
    const { graph, node } = await spec('# Title\n\nMore *words*.\n')
    const block = prose(graph, node, 1)
    const result = await applied(
      graph,
      node,
      await joinSpecBlock(graph, block, graph.getChildren(node.id)[0])
    )
    expect(result.markdown).toBe('# TitleMore *words*.\n')
    expect(result.focus).toEqual({ block: 0, tail: 'More words.'.length })
  })

  test('removes an empty block after a block of another kind', async () => {
    const { graph, node } = await spec('---\n\nGone\n')
    type(graph, node, 1, '')
    const block = prose(graph, node, 1)
    const result = await applied(
      graph,
      node,
      await joinSpecBlock(graph, block, graph.getChildren(node.id)[0])
    )
    expect(result.kinds).toEqual(['rule'])
  })
})

describe('typed shorthand', () => {
  for (const [typed, caret, markdown, kind] of [
    ['# Title', 2, '# Title\n', 'heading'],
    ['### Small', 4, '### Small\n', 'heading'],
    ['- item', 2, '- item\n', 'list'],
    ['* item', 2, '- item\n', 'list'],
    ['1. first', 3, '1. first\n', 'list'],
    ['[] task', 3, '- [ ] task\n', 'list'],
    ['[ ] task', 4, '- [ ] task\n', 'list'],
    ['[x] done', 4, '- [x] done\n', 'list'],
    ['> said', 2, '> said\n', 'quote']
  ] as const) {
    test(`\`${typed.slice(0, caret)}\` turns a paragraph into a ${kind}`, async () => {
      const { graph, node } = await spec('Placeholder\n')
      type(graph, node, 0, typed)
      const result = await applied(
        graph,
        node,
        await shorthandSpecBlock(prose(graph, node, 0), caret)
      )
      expect(result.kinds).toEqual([kind])
      expect(result.markdown).toBe(markdown)
    })
  }

  test('an empty heading stays a heading until it is typed into', async () => {
    const { graph, node } = await spec('Placeholder\n')
    type(graph, node, 0, '## ')
    const result = await applied(graph, node, await shorthandSpecBlock(prose(graph, node, 0), 3))
    expect(result.kinds).toEqual(['heading'])
    type(graph, node, 0, 'Typed')
    expect(await readSpecMarkdown(graph, node)).toBe('## Typed\n')
  })

  test('words or a missing space are not shorthand', async () => {
    const { graph, node } = await spec('Placeholder\n')
    type(graph, node, 0, 'no shorthand')
    expect(await shorthandSpecBlock(prose(graph, node, 0), 3)).toBeNull()
    type(graph, node, 0, '#hash')
    expect(await shorthandSpecBlock(prose(graph, node, 0), 1)).toBeNull()
  })
})

test('blocks are replaced only while the layers they were computed against are in place', async () => {
  const { graph, node } = await spec('One\n\nTwo\n')
  const edit = await splitSpecBlock(prose(graph, node, 0), 3)
  if (!edit) throw new Error('Expected an edit')
  const replaced = node.childIds.slice(edit.index, edit.index + edit.count).map((id) => ({ id }))
  // A drawing before it puts another block first.
  await renderSpecMarkdown(graph, node.id, 'Zero\n\nOne\n\nTwo\n')
  graph.deleteNode(replaced[0].id)
  expect(replaceSpecBlocks(graph, node.id, replaced, edit.blocks)).rejects.toThrow('changed')
  await replaceSpecBlocks(graph, node.id, replaced, edit.blocks).catch(() => undefined)
  expect(await readSpecMarkdown(graph, node)).toBe('Zero\n\nTwo\n')
})

test('a block changed before its replacement ran keeps the change', async () => {
  const { graph, node } = await spec('One\n\nTwo\n')
  const edit = await splitSpecBlock(prose(graph, node, 0), 3)
  if (!edit) throw new Error('Expected an edit')
  const [layer] = graph.getChildren(node.id)
  const replaced = [{ id: layer.id, shown: specBlockState(graph, layer) }]
  // A collaborator types into the block meanwhile.
  graph.updateNode(layer.id, { text: 'One more', styleRuns: [] })
  expect(replaceSpecBlocks(graph, node.id, replaced, edit.blocks)).rejects.toThrow('changed')
  await replaceSpecBlocks(graph, node.id, replaced, edit.blocks).catch(() => undefined)
  expect(graph.getChildren(node.id).map((child) => child.text)).toEqual(['One more', 'Two'])
})

test('an open box in a quote is a character it shows, not an empty to-do', async () => {
  const { graph, node } = await spec('> said\n')
  type(graph, node, 0, 'said\n⬜')
  expect(await splitSpecBlock(prose(graph, node, 0), 6)).toBeNull()
})

test('a list left whole for a paragraph keeps the link definitions it carried', async () => {
  const { graph, node } = await spec('[d]: /docs\n\n- one\n\nSee [docs][d].\n')
  const list = graph.getChildren(node.id)[0]
  graph.updateNode(list.id, { text: '', styleRuns: [] })
  const result = await applied(graph, node, await splitSpecBlock(prose(graph, node, 0), 0))
  expect(result.kinds).toEqual(['paragraph', 'paragraph'])
  expect(result.markdown).toBe('[d]: /docs\n\nSee [docs][d].\n')

  // Typed into, the paragraph writes its words after the definitions it carries.
  type(graph, node, 0, 'Typed')
  expect(await readSpecMarkdown(graph, node)).toBe('[d]: /docs\n\nTyped\n\nSee [docs][d].\n')
})

test('an empty to-do from shorthand stays a to-do once it is typed into', async () => {
  const { graph, node } = await spec('Placeholder\n')
  type(graph, node, 0, '[] ')
  await applied(graph, node, await shorthandSpecBlock(prose(graph, node, 0), 3))
  const [list] = graph.getChildren(node.id)
  graph.updateNode(list.id, { text: `${list.text}Ship it`, styleRuns: [] })
  expect(await readSpecMarkdown(graph, node)).toBe('- [ ] Ship it\n')
})

describe('typed inline Markdown', () => {
  /** The text and styled characters after typing `typed` into a plain paragraph. */
  async function marked(typed: string) {
    const { graph, node } = await spec('Placeholder\n')
    type(graph, node, 0, typed)
    const mark = await typedMark(prose(graph, node, 0).text, typed.length)
    if (!mark) return null
    const { text, styleRuns } = mark.changes
    return {
      text,
      caret: mark.caret,
      styled: styleRuns.map((run) => [text.slice(run.start, run.start + run.length), run.style])
    }
  }

  test('a closing delimiter styles the words and drops the delimiters', async () => {
    expect(await marked('say **ssss**')).toEqual({
      text: 'say ssss',
      caret: 8,
      styled: [['ssss', { fontWeight: 700 }]]
    })
    expect((await marked('an *idea*'))?.styled).toEqual([['idea', { italic: true }]])
    expect((await marked('~~gone~~'))?.styled).toEqual([
      ['gone', { textDecoration: 'STRIKETHROUGH' }]
    ])
    expect((await marked('run `pay()`'))?.text).toBe('run pay()')
    expect((await marked('```dssds```'))?.text).toBe('dssds')
  })

  test('half a closing run, or delimiters that are not Markdown, change nothing', async () => {
    expect(await marked('**ssss*')).toBeNull()
    expect(await marked('2 * 3 *')).toBeNull()
    expect(await marked('snake_case_')).toBeNull()
    expect(await marked('a * b')).toBeNull()
  })
})

describe('turning a block into another type', () => {
  async function turned(
    markdown: string,
    index: number,
    type: Parameters<typeof turnSpecBlockInto>[4]
  ) {
    const { graph, node } = await spec(markdown)
    const layer = graph.getChildren(node.id)[index]
    const block = readSpecBlock(layer)
    if (!block) throw new Error('Expected a block')
    const text = layer.type === 'TEXT' ? layer : graph.getChildren(layer.id)[0]
    return applied(graph, node, await turnSpecBlockInto(block, text, index, 0, type))
  }

  test('keeps the words and their marks, a heading’s bold included', async () => {
    expect((await turned('Pay the **total** now\n', 0, 'heading2')).markdown).toBe(
      '## Pay the **total** now\n'
    )
    expect((await turned('## Pay the **total**\n', 0, 'paragraph')).markdown).toBe(
      'Pay the **total**\n'
    )
  })

  test('makes lines items, and a to-do list’s boxes go when it becomes anything else', async () => {
    expect((await turned('- one\n- two\n', 0, 'numbered')).markdown).toBe('1. one\n2. two\n')
    expect((await turned('- [ ] ship it\n', 0, 'quote')).markdown).toBe('> ship it\n')
  })

  test('code keeps only its characters, either way', async () => {
    expect((await turned('Run `pay()` now\n', 0, 'code')).markdown).toBe(
      '```\nRun pay() now\n```\n'
    )
    expect((await turned('```ts\npay()\n```\n', 0, 'paragraph')).markdown).toBe('pay()\n')
  })
})

describe('a pick from the / menu', () => {
  /** Types `typed` as block `index`'s whole text and picks `insertion` with the caret at its end. */
  async function picked(
    markdown: string,
    typed: string,
    insertion: Parameters<typeof insertSpecBlock>[3],
    graph = makeSceneGraph()
  ) {
    const node = createSpecNode(graph, graph.getPages()[0].id)
    await renderSpecMarkdown(graph, node.id, markdown)
    const index = graph.getChildren(node.id).length - 1
    type(graph, node, index, typed)
    const block = prose(graph, node, index)
    const edit = await insertSpecBlock(block, typed.lastIndexOf('/'), typed.length, insertion)
    return applied(graph, node, edit)
  }

  test('turns the block it empties into the pick, keeping the blocks around it', async () => {
    const result = await picked('# Title\n\nx\n', '/hea', { kind: 'block', type: 'heading2' })
    expect(result.markdown).toBe('# Title\n\n##\n')
    expect(result.focus).toEqual({ block: 0, tail: 0 })
  })

  test('turns an empty to-do item into the pick', async () => {
    const result = await picked('- [ ] x\n', '/hea', {
      kind: 'block',
      type: 'heading2'
    })
    expect(result.markdown).toBe('##\n')
  })

  test('follows the words the block keeps with the pick', async () => {
    const result = await picked('x\n', 'Steps /to', { kind: 'block', type: 'todo' })
    expect(result.kinds).toEqual(['paragraph', 'list'])
    expect(result.markdown).toBe('Steps\n\n- [ ]\n')
    expect(result.focus).toEqual({ block: 1, tail: 0 })
  })

  test('a divider or instance is followed by a paragraph that typing goes on in', async () => {
    const rule = await picked('x\n', '/div', { kind: 'rule' })
    expect(rule.kinds).toEqual(['rule', 'paragraph'])
    expect(rule.focus).toEqual({ block: 1, tail: 0 })

    const graph = makeSceneGraph()
    await renderTree(graph, Component({ name: 'Badge', w: 40, h: 20, children: Rectangle({}) }))
    const instance = await picked('x\n', '/bad', { kind: 'instance', of: 'Badge' }, graph)
    expect(instance.kinds).toEqual(['instance', 'paragraph'])
    expect(instance.markdown).toContain('::instance{component="Badge"}')
  })
})

test('a to-do list draws its boxes, its words alone in the text, and writes their ticks back', async () => {
  const { graph, node } = await spec('- [ ] Pay\n- [x] Ship\n  - [ ] Wrap\n')
  const [list] = graph.getChildren(node.id)
  expect(list.text).toBe('Pay\nShip\nWrap')
  expect(list.textParagraphs).toEqual([
    { listType: 'CHECKLIST', indentation: 1 },
    { listType: 'CHECKLIST', indentation: 1, checked: true },
    { listType: 'CHECKLIST', indentation: 2 }
  ])
  graph.updateNode(list.id, {
    textParagraphs: list.textParagraphs.map((paragraph, index) =>
      index === 0 ? { ...paragraph, checked: true } : paragraph
    )
  })
  expect(await readSpecMarkdown(graph, node)).toBe('- [x] Pay\n- [x] Ship\n  - [ ] Wrap\n')
})

test('`[x] ` over several lines ticks only the item it starts', async () => {
  const { graph, node } = await spec('Placeholder\n')
  type(graph, node, 0, '[x] done\nnext')
  const result = await applied(graph, node, await shorthandSpecBlock(prose(graph, node, 0), 4))
  expect(result.markdown).toBe('- [x] done\n- [ ] next\n')
})
