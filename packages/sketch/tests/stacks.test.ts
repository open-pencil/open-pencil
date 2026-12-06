import { describe, expect, test } from 'bun:test'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { parseSketchFile } from '@open-pencil/sketch'
import { expectDefined } from '@open-pencil/test-support/assert'
import { repoPath } from '@open-pencil/test-support/paths'
import {
  frame as box,
  group,
  rawSketchArchive,
  rectangle,
  stackLayout,
  symbolInstance,
  symbolMaster
} from '@open-pencil/test-support/sketch/archive'

import { readLayers } from './helpers/read'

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

  test('keep a stack holding a layer that becomes nothing, such as a slice, where it is', () => {
    const stack = group(
      [rectangle({ name: 'a', frame: box(30, 0, 20, 20) }), rectangle({ name: 'b' })],
      {
        groupBehavior: 1,
        frame: box(0, 0, 50, 20),
        groupLayout: stackLayout({ allGuttersGap: 10 })
      }
    )
    // A slice in the stack's turn, which the reader draws nothing for.
    const withSlice = {
      ...stack,
      layers: [stack.layers[0], { ...rectangle(), _class: 'slice' }, stack.layers[1]]
    }
    const read = parseSketchFile(rawSketchArchive([withSlice]))
    const [node] = read.graph.getChildren(read.graph.getPages()[0].id)
    expect(node.layoutMode).toBe('NONE')
    expect(read.skipped.get('stack auto layout cannot match')).toBe(1)
  })

  test('place a symbol instance in its turn, filling what the stack leaves', () => {
    const {
      graph: read,
      children: [, stack]
    } = readLayers([
      symbolMaster('badge', [rectangle({ name: 'dot' })], { frame: box(0, 0, 20, 20) }),
      group(
        [
          rectangle({ name: 'a', frame: box(60, 0, 20, 20) }),
          symbolInstance(
            'badge',
            {},
            { name: 'b', frame: box(30, 0, 20, 20), horizontalSizing: 2 }
          ),
          rectangle({ name: 'c', frame: box(0, 0, 20, 20) })
        ],
        {
          groupBehavior: 1,
          frame: box(0, 40, 80, 20),
          groupLayout: stackLayout({ allGuttersGap: 10 })
        }
      )
    ])
    expect(children(read, stack).map((node) => [node.name, node.type, node.layoutGrow])).toEqual([
      ['c', 'RECTANGLE', 0],
      ['b', 'INSTANCE', 1],
      ['a', 'RECTANGLE', 0]
    ])
  })
})
