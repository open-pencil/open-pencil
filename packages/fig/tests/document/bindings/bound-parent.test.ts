import { expect, test } from 'bun:test'

import {
  childOfBoundParent,
  NOTHING_SAVED,
  type Constraint,
  type LockedChildCase
} from '#fig-tests/helpers/bindings/bound-parent'
import { applyDocumentLayoutBindings } from '#fig/document/bindings/layout'

import { SceneGraph } from '@open-pencil/scene-graph'

const WIDER = { width: 200 }
const TALLER = { height: 160 }
const BOTH = { ...WIDER, ...TALLER }

// Figma keeps the child's size and moves it, in a frame and in an instance.
test.each([
  ['wider', 'STRETCH', 'MIN', WIDER, { height: 20 }, { x: 10, y: 10, width: 40, height: 20 }],
  ['wider', 'SCALE', 'MIN', WIDER, { height: 20 }, { x: 20, y: 10, width: 40, height: 20 }],
  ['taller', 'MIN', 'STRETCH', TALLER, { width: 40 }, { x: 10, y: 10, width: 40, height: 20 }],
  ['taller', 'MIN', 'SCALE', TALLER, { width: 40 }, { x: 10, y: 20, width: 40, height: 20 }],
  ['both', 'STRETCH', 'MIN', BOTH, { height: 20 }, { x: 10, y: 10, width: 40, height: 20 }],
  ['both', 'MIN', 'SCALE', BOTH, { width: 40 }, { x: 10, y: 20, width: 40, height: 20 }]
] satisfies [
  string,
  Constraint,
  Constraint,
  LockedChildCase['parent'],
  LockedChildCase['childBinding'],
  object
][])(
  'a locked child bound to its own size keeps it when its bound parent grows %s (%s/%s)',
  (_growth, horizontal, vertical, parent, childBinding, box) => {
    const child = childOfBoundParent({ parent, constraints: [horizontal, vertical], childBinding })
    expect(child).toMatchObject(box)
  }
)

test('a locked child bound to a new size takes it when a bound parent resizes it', () => {
  const child = childOfBoundParent({
    parent: WIDER,
    constraints: ['STRETCH', 'MIN'],
    childBinding: { height: 30 }
  })
  expect(child.height).toBe(30)
})

test('a child bound to its own width stretches with a bound parent', () => {
  const child = childOfBoundParent({
    parent: WIDER,
    constraints: ['STRETCH', 'MIN'],
    childBinding: { width: 40 },
    locked: false
  })
  expect(child).toMatchObject({ x: 10, width: 140, height: 20 })
})

test('a locked child bound within float noise of its own size keeps it', () => {
  const child = childOfBoundParent({
    parent: WIDER,
    constraints: ['STRETCH', 'MIN'],
    child: { height: Math.fround(20.000001) }
  })
  expect(child).toMatchObject({ x: 10, width: 40 })
})

test('a locked child bound to a missing variable keeps that side when a bound parent resizes it', () => {
  const child = childOfBoundParent({
    parent: WIDER,
    constraints: ['STRETCH', 'MIN'],
    child: { boundVariables: { height: 'VariableID:missing' } }
  })
  expect(child).toMatchObject({ x: 10, width: 140, height: 20 })
})

// Figma desktop 126, switching the frame's mode: its constraints move the child at its old size,
// then the child's own binding resizes it from its top-left, the side its locked ratio follows too.
test.each([
  ['wider', 'STRETCH', 'MIN', WIDER, { height: 30 }, true, { x: 10, y: 10, width: 60, height: 30 }],
  ['wider', 'MAX', 'MIN', WIDER, { height: 30 }, true, { x: 110, y: 10, width: 60, height: 30 }],
  ['wider', 'CENTER', 'MIN', WIDER, { height: 30 }, true, { x: 60, y: 10, width: 60, height: 30 }],
  ['taller', 'MIN', 'MAX', TALLER, { width: 60 }, true, { x: 10, y: 90, width: 60, height: 30 }],
  ['taller', 'MIN', 'CENTER', TALLER, { width: 60 }, true, { x: 10, y: 50, width: 60, height: 30 }],
  [
    'taller',
    'MAX',
    'STRETCH',
    TALLER,
    { height: 30 },
    true,
    { x: -150, y: 10, width: 60, height: 30 }
  ],
  ['wider', 'MAX', 'MIN', WIDER, { width: 60 }, true, { x: 110, y: 10, width: 60, height: 30 }],
  ['wider', 'CENTER', 'MIN', WIDER, { width: 60 }, true, { x: 60, y: 10, width: 60, height: 30 }],
  [
    'wider',
    'STRETCH',
    'MIN',
    WIDER,
    { height: 30 },
    false,
    { x: 10, y: 10, width: 140, height: 30 }
  ],
  ['wider', 'MAX', 'MIN', WIDER, { width: 60 }, false, { x: 110, y: 10, width: 60, height: 20 }],
  ['wider', 'CENTER', 'MIN', WIDER, { width: 60 }, false, { x: 60, y: 10, width: 60, height: 20 }],
  ['taller', 'MIN', 'MAX', TALLER, { width: 60 }, false, { x: 10, y: 90, width: 60, height: 20 }],
  [
    'taller',
    'MAX',
    'STRETCH',
    TALLER,
    { height: 30 },
    false,
    { x: 10, y: 10, width: 40, height: 30 }
  ]
] satisfies [
  string,
  Constraint,
  Constraint,
  LockedChildCase['parent'],
  LockedChildCase['childBinding'],
  boolean,
  object
][])(
  'a child bound to a new size moves with its bound parent growing %s at its old size (%s/%s, locked %s)',
  (_growth, horizontal, vertical, parent, childBinding, locked, box) => {
    const child = childOfBoundParent({
      parent,
      constraints: [horizontal, vertical],
      childBinding,
      locked
    })
    expect(child).toMatchObject(box)
  }
)

test('a child bound to its own position keeps it when a bound parent moves it by constraints', () => {
  const graph = new SceneGraph()
  const collection = graph.createCollection('Positions')
  const variable = (name: string, value: number) =>
    graph.createVariable(name, 'FLOAT', collection.id, value).id
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
    width: 100,
    height: 80,
    boundVariables: { width: variable('Frame width', 200) }
  })
  const child = graph.createNode('RECTANGLE', frame.id, {
    x: 10,
    y: 10,
    width: 40,
    height: 20,
    horizontalConstraint: 'MAX',
    boundVariables: { x: variable('Child x', 10) }
  })
  applyDocumentLayoutBindings(graph, NOTHING_SAVED, [frame, child])
  expect(graph.getNode(child.id)).toMatchObject({ x: 10, width: 40 })
})
