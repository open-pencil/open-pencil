import { describe, expect, test } from 'bun:test'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { parseSketchFile } from '@open-pencil/sketch'
import { expectDefined } from '@open-pencil/test-support/assert'
import { repoPath } from '@open-pencil/test-support/paths'

const { graph, skipped } = parseSketchFile(
  new Uint8Array(
    await Bun.file(repoPath('packages/sketch/tests/fixtures/stacks.sketch')).arrayBuffer()
  )
)
const frames = graph.getChildren(graph.getPages()[0].id)
const frame = (name: string) => expectDefined(frames.find((node) => node.name === name))
const children = (g: SceneGraph, node: SceneNode) => g.getChildren(node.id)

describe('stacks', () => {
  test('read direction, gap, padding, and alignment, listing layers in the stack’s order', () => {
    const row = frame('row-basic')
    expect(row).toMatchObject({
      layoutMode: 'HORIZONTAL',
      itemSpacing: 10,
      paddingLeft: 20,
      paddingTop: 20,
      counterAxisAlign: 'CENTER',
      primaryAxisSizing: 'HUG',
      // Sketch draws a stack's first layer on top.
      itemReverseZIndex: true
    })
    expect(children(graph, row).map((node) => node.name)).toEqual(['c', 'b', 'a'])
  })

  test('let layers fill what the stack leaves, and take a layer out of it', () => {
    expect(children(graph, frame('row-fill')).map((node) => [node.name, node.layoutGrow])).toEqual([
      ['fill2', 1],
      ['fill', 1],
      ['fixed', 0]
    ])
    const free = children(graph, frame('row-absolute')).find((node) => node.name === 'free')
    expect(free?.layoutPositioning).toBe('ABSOLUTE')
  })

  test('wrap lines with the space between them', () => {
    expect(frame('row-wrap-start')).toMatchObject({ layoutWrap: 'WRAP', counterAxisSpacing: 30 })
  })

  test('keep layers where Sketch saved them where auto layout cannot match, and count them', () => {
    expect(frame('row-around').layoutMode).toBe('NONE')
    expect(skipped.get('stack auto layout cannot match')).toBe(3)
  })
})
