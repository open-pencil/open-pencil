import { describe, expect, test } from 'bun:test'

import { lint } from '#core-tests/helpers/lint'

import { createLinter } from '@open-pencil/core/lint'
import { SceneGraph } from '@open-pencil/scene-graph'

describe('touch-target-size', () => {
  test('treats a small control inside a larger control as part of that control', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const button = graph.createNode('FRAME', pageId, { name: 'Button', width: 120, height: 48 })
    graph.createNode('FRAME', button.id, { name: 'Close button', width: 16, height: 16 })
    const chip = graph.createNode('FRAME', pageId, { name: 'Chip', width: 60, height: 24 })

    const messages = lint(graph, 'touch-target-size')

    expect(messages.map((message) => message.nodeId)).toEqual([chip.id])
    expect(messages[0]?.data).toEqual({ width: 60, height: 24, minSize: 44 })
  })

  test('checks the controls in a row named in the plural, not the row', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const group = graph.createNode('FRAME', pageId, {
      name: 'Footer links',
      width: 280,
      height: 20
    })
    const first = graph.createNode('FRAME', group.id, { name: 'Link', width: 80, height: 20 })
    graph.createNode('RECTANGLE', group.id, { name: 'Divider', width: 1, height: 16 })
    const second = graph.createNode('FRAME', group.id, { name: 'Link', width: 80, height: 20 })

    const messages = lint(graph, 'touch-target-size')

    expect(messages.map((message) => message.nodeId)).toEqual([first.id, second.id])
  })

  test('keeps singularly named controls as targets even when they contain children', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const button = graph.createNode('FRAME', pageId, { name: 'Button', width: 40, height: 20 })
    graph.createNode('FRAME', button.id, { name: 'Icon', width: 16, height: 16 })

    expect(lint(graph, 'touch-target-size').map((message) => message.nodeId)).toEqual([button.id])
  })

  test('keeps a plural-named layer as a target when it has fewer than two children', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const group = graph.createNode('FRAME', pageId, { name: 'Links', width: 40, height: 20 })
    graph.createNode('FRAME', group.id, { name: 'Link', width: 80, height: 20 })

    expect(lint(graph, 'touch-target-size').map((message) => message.nodeId)).toEqual([group.id])
  })

  test('matches control names as whole words', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    graph.createNode('RECTANGLE', pageId, { name: 'Rectangle', width: 1, height: 80 })
    graph.createNode('FRAME', pageId, { name: 'Tablet preview', width: 20, height: 20 })
    const iconButton = graph.createNode('FRAME', pageId, {
      name: 'IconButton2',
      width: 32,
      height: 32
    })

    expect(lint(graph, 'touch-target-size').map((message) => message.nodeId)).toEqual([
      iconButton.id
    ])
  })

  test('checks the WCAG AA minimum in Recommended and the AAA size in Strict', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const input = graph.createNode('FRAME', pageId, { name: 'Input', width: 320, height: 40 })
    const chip = graph.createNode('FRAME', pageId, { name: 'Chip', width: 60, height: 20 })
    const flagged = (preset: string) =>
      createLinter({ preset, rules: ['touch-target-size'] })
        .lintGraph(graph, [pageId])
        .messages.map((message) => message.nodeId)

    expect(flagged('recommended')).toEqual([chip.id])
    expect(flagged('strict')).toEqual([input.id, chip.id])
  })

  test('does not treat icons as touch targets on their own', () => {
    const graph = new SceneGraph()
    graph.createNode('FRAME', graph.getPages()[0].id, { name: 'Icon', width: 16, height: 16 })
    expect(lint(graph, 'touch-target-size')).toEqual([])
  })
})
