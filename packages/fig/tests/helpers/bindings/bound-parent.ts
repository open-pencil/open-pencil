import { applyDocumentLayoutBindings, type SavedBoxes } from '#fig/document/bindings/layout'
import { mapValues } from 'es-toolkit/object'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'

export const NOTHING_SAVED: SavedBoxes = { sizes: new Set(), placements: new Set() }

export type Constraint = SceneNode['horizontalConstraint']

type BoundSize = { width: number } | { height: number } | { width: number; height: number }

export interface LockedChildCase {
  parent: BoundSize
  constraints: [Constraint, Constraint]
  childBinding?: BoundSize
  locked?: boolean
  child?: Partial<SceneNode>
}

export function childOfBoundParent({
  parent,
  constraints,
  childBinding = { height: 20 },
  locked = true,
  child: props = {}
}: LockedChildCase) {
  const graph = new SceneGraph()
  const collection = graph.createCollection('Sizes')
  const variable = (name: string, value: number) =>
    graph.createVariable(name, 'FLOAT', collection.id, value).id
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
    width: 100,
    height: 80,
    boundVariables: mapValues(parent, (value, field) => variable(`Frame ${field}`, value))
  })
  const [horizontalConstraint, verticalConstraint] = constraints
  const child = graph.createNode('RECTANGLE', frame.id, {
    x: 10,
    y: 10,
    width: 40,
    height: 20,
    horizontalConstraint,
    verticalConstraint,
    targetAspectRatio: locked ? { x: 2, y: 1 } : null,
    boundVariables: mapValues(childBinding, (value, field) => variable(`Child ${field}`, value)),
    ...props
  })
  applyDocumentLayoutBindings(graph, NOTHING_SAVED, [frame, child])
  return child
}
