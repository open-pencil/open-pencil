import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { boxOf, placedOverSwitches, sizedFrame } from '#core-tests/helpers/bound-size'

import { type ConstraintType, type SceneGraph, type SceneNode } from '@open-pencil/scene-graph'

import { computeAllLayouts, setTextMeasurer } from '#core/layout'

describe('mode switches there and back through a layer a variable resizes', () => {
  beforeEach(() => setTextMeasurer((node) => ({ width: node.text.length * 8, height: 16 })))
  afterEach(() => setTextMeasurer(null))

  function lockedIcon(
    graph: SceneGraph,
    parentId: string,
    constraints: Partial<SceneNode>,
    boundVariables: Record<string, string>,
    locksRatio: boolean
  ) {
    const placed = {
      x: 40,
      y: 40,
      width: 20,
      height: 20,
      horizontalConstraint: 'SCALE',
      verticalConstraint: 'SCALE',
      ...constraints
    } as const
    return graph.createNode('RECTANGLE', parentId, {
      ...placed,
      targetAspectRatio: locksRatio ? { x: placed.width, y: placed.height } : null,
      boundVariables
    })
  }

  const figmaLockedCases: [string, Partial<SceneNode>, number, number][] = [
    ['centered', { verticalConstraint: 'CENTER' }, 14, 10],
    ['pinned to the bottom', { verticalConstraint: 'MAX' }, -12, -20]
  ]

  for (const [name, constraints, lockedY, freeY] of figmaLockedCases) {
    test(`places a layer with a locked ratio and both sides bound as Figma when ${name}`, () => {
      const { graph, tokens, box, setMode } = sizedFrame([100, 60], [100, 40])
      const side = graph.createVariable('Side', 'FLOAT', tokens.id, 20)
      side.valuesByMode.small = 12
      const bindings = { width: side.id, height: side.id }
      const locked = lockedIcon(graph, box.id, constraints, bindings, true)
      const free = lockedIcon(graph, box.id, constraints, bindings, false)

      const steps = placedOverSwitches(tokens, setMode, [locked, free])

      expect(steps[0]).toEqual([
        [24, lockedY, 12, 12, 0, 0],
        [24, freeY, 12, 12, 0, 0]
      ])
      expect(steps[1]).toEqual([
        [40, 40, 20, 20, 0, 0],
        [40, 40, 20, 20, 0, 0]
      ])
      expect(steps.slice(2)).toEqual([...steps.slice(0, 2), ...steps.slice(0, 2)])
    })
  }

  const oneSideLockedCases: [string, Partial<SceneNode>, 'width' | 'height'][] = [
    [
      'height bound and pinned to the bottom, width stretched',
      { x: 5, width: 85, horizontalConstraint: 'STRETCH', verticalConstraint: 'MAX' },
      'height'
    ],
    [
      'width bound and pinned to the right, height stretched',
      { y: 5, height: 85, horizontalConstraint: 'MAX', verticalConstraint: 'STRETCH' },
      'width'
    ]
  ]

  for (const [name, constraints, boundSide] of oneSideLockedCases) {
    test(`places a layer with a locked ratio as its unlocked twin when ${name}`, () => {
      const { graph, tokens, box, setMode } = sizedFrame([100, 60], [100, 40])
      const side = graph.createVariable('Side', 'FLOAT', tokens.id, 20)
      side.valuesByMode.small = 12
      const bindings = { [boundSide]: side.id }
      const locked = lockedIcon(graph, box.id, constraints, bindings, true)
      const free = lockedIcon(graph, box.id, constraints, bindings, false)

      const steps = placedOverSwitches(tokens, setMode, [locked, free])

      expect(steps.map(([lockedBox]) => lockedBox)).toEqual(steps.map(([, freeBox]) => freeBox))
      expect(steps.slice(2)).toEqual([...steps.slice(0, 2), ...steps.slice(0, 2)])
    })
  }

  const nestedHugCases: ConstraintType[] = ['STRETCH', 'SCALE']

  for (const constraint of nestedHugCases) {
    test(`leaves the absolute layers of a nested Hug auto layout under ${constraint} to layout`, () => {
      const { graph, tokens, box, setMode } = sizedFrame([200, 160])
      const row = graph.createNode('FRAME', box.id, {
        x: 10,
        width: 80,
        height: 20,
        layoutMode: 'HORIZONTAL',
        primaryAxisSizing: 'HUG',
        counterAxisSizing: 'HUG',
        horizontalConstraint: constraint
      })
      graph.createNode('RECTANGLE', row.id, { width: 80, height: 20 })
      const badge = graph.createNode('RECTANGLE', row.id, {
        x: 70,
        width: 10,
        height: 10,
        layoutPositioning: 'ABSOLUTE',
        horizontalConstraint: 'MAX'
      })
      computeAllLayouts(graph)

      const steps = placedOverSwitches(tokens, setMode, [badge])

      expect(steps.map(([[x]]) => x)).toEqual([70, 70, 70, 70, 70, 70])
      expect(row.width).toBe(80)
    })
  }

  test('fits a group around a text it wraps again on every switch', () => {
    setTextMeasurer((node, maxWidth) => {
      const line = node.text.length * 6
      const width = maxWidth ?? line
      return { width: Math.min(line, width), height: 15 * Math.ceil(line / width) }
    })
    const { graph, tokens, box, setMode } = sizedFrame([200, 80])
    const group = graph.createNode('GROUP', box.id, { x: 10, y: 10, width: 180, height: 35 })
    const label = graph.createNode('TEXT', group.id, {
      width: 180,
      height: 15,
      text: 'a'.repeat(30),
      textAutoResize: 'HEIGHT',
      horizontalConstraint: 'STRETCH'
    })
    graph.createNode('RECTANGLE', group.id, { y: 25, width: 10, height: 10 })

    const steps = placedOverSwitches(tokens, setMode, [group, label])

    expect(steps.slice(0, 2)).toEqual([
      [
        [10, 10, 60, 45, 0, 0],
        [0, 0, 60, 45, 0, 0]
      ],
      [
        [10, 10, 180, 35, 0, 0],
        [0, 0, 180, 15, 0, 0]
      ]
    ])
    expect(steps.slice(2)).toEqual([...steps.slice(0, 2), ...steps.slice(0, 2)])
  })

  test('turns a bound layer over on the side it stretches past zero, as a resize does', () => {
    const { graph, tokens, box, setMode } = sizedFrame([100, 100], [100, 40])
    const fixed = graph.createVariable('Fixed', 'FLOAT', tokens.id, 30)
    fixed.valuesByMode.small = 30
    const bar = (boundVariables: Record<string, string>) =>
      graph.createNode('RECTANGLE', box.id, {
        y: 10,
        width: 30,
        height: 50,
        verticalConstraint: 'STRETCH',
        boundVariables
      })
    const bound = bar({ width: fixed.id })
    const free = bar({})

    setMode('small')

    expect([...boxOf(bound), bound.flipY]).toEqual([...boxOf(free), free.flipY])
    expect(free.flipY).toBe(true)
  })
})
