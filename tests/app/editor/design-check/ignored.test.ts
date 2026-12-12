import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'

import { ignoresOnPages } from '@/app/editor/design-check/ignored'

function twoPages() {
  const graph = new SceneGraph()
  const first = graph.getPages()[0]
  const second = graph.addPage('Second')
  const card = graph.createNode('FRAME', first.id, { name: 'Card' })
  const caption = graph.createNode('TEXT', card.id, { name: 'Caption', text: 'Caption' })
  const banner = graph.createNode('FRAME', second.id, { name: 'Banner' })
  return { graph, first, second, card, caption, banner }
}

describe('ignores listed for restoring', () => {
  test('include an ignore whose layer the check no longer flags', () => {
    const { graph, first, caption } = twoPages()
    const fixed = { nodeId: caption.id, ruleId: 'color-contrast' }

    expect(ignoresOnPages([fixed], graph, [first.id])).toEqual([fixed])
  })

  test('keep to the pages asked for, in their order', () => {
    const { graph, first, second, caption, banner } = twoPages()
    const onFirst = { nodeId: caption.id, ruleId: 'min-text-size' }
    const onSecond = { nodeId: banner.id, ruleId: 'no-empty-frames' }

    expect(ignoresOnPages([onSecond, onFirst], graph, [first.id])).toEqual([onFirst])
    expect(ignoresOnPages([onSecond, onFirst], graph, [first.id, second.id])).toEqual([
      onFirst,
      onSecond
    ])
  })

  test('leave out an ignore whose layer is deleted or not loaded', () => {
    const { graph, first, card, caption } = twoPages()
    const deleted = { nodeId: caption.id, ruleId: 'min-text-size' }
    const unloaded = { nodeId: '9:99', ruleId: 'min-text-size' }
    const kept = { nodeId: card.id, ruleId: 'no-empty-frames' }
    graph.deleteNode(caption.id)

    expect(ignoresOnPages([deleted, unloaded, kept], graph, [first.id])).toEqual([kept])
  })

  test('keep to the selected layers and what they hold when asked', () => {
    const { graph, first, card, caption, banner } = twoPages()
    const onCaption = { nodeId: caption.id, ruleId: 'color-contrast' }
    const onCard = { nodeId: card.id, ruleId: 'no-empty-frames' }
    const onBanner = { nodeId: banner.id, ruleId: 'no-empty-frames' }
    const ignores = [onCard, onCaption, onBanner]

    expect(ignoresOnPages(ignores, graph, [first.id], new Set([card.id]))).toEqual([
      onCard,
      onCaption
    ])
    expect(ignoresOnPages(ignores, graph, [first.id], new Set([caption.id]))).toEqual([onCaption])
    expect(ignoresOnPages(ignores, graph, [first.id], new Set())).toEqual([])
  })

  test('list a duplicated ignore once', () => {
    const { graph, first, card } = twoPages()
    const ignore = { nodeId: card.id, ruleId: 'no-empty-frames' }

    expect(ignoresOnPages([ignore, { ...ignore }], graph, [first.id])).toEqual([ignore])
  })
})
