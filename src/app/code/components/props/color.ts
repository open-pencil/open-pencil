import {
  collectionVariables,
  parseCSSFallback,
  parseCSSName,
  variableCSSNames
} from '@open-pencil/dom-css/export'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { colorToHex8, parseColor } from '@open-pencil/scene-graph/color'
import type { Color } from '@open-pencil/scene-graph/primitives'

/** A colour variable a colour prop may point at, as a variable picker lists it. */
export interface ColorPropVariable {
  id: string
  name: string
  collection?: string
  color?: Color
}

/** The document's colour variables, each with the colour it has for the layer `nodeId`. */
export function colorPropVariables(graph: SceneGraph, nodeId: string): ColorPropVariable[] {
  return graph.getLiveVariables().flatMap((variable) =>
    variable.type === 'COLOR'
      ? [
          {
            id: variable.id,
            name: variable.name,
            collection: graph.variableCollections.get(variable.collectionId)?.name,
            color: graph.resolveColorVariableForNode(nodeId, variable.id)
          }
        ]
      : []
  )
}

/**
 * A colour variable as a component takes it: its custom property, which the project's own
 * styles answer where they define it, then the colour it has for the layer `nodeId` now, as
 * CSS with its opacity, for a project that does not.
 */
export function variableColorPropValue(
  graph: SceneGraph,
  nodeId: string,
  variableId: string
): string | undefined {
  const name = variableCSSNames(collectionVariables(graph)).get(variableId)
  const color = graph.resolveColorVariableForNode(nodeId, variableId)
  return name && color ? `var(--${name}, ${colorToHex8(color)})` : undefined
}

/** A colour prop's value as a panel shows it. */
export interface ColorPropShown {
  color: Color
  /** The variable the value points at, where it names one of the document's. */
  variableId?: string
}

/**
 * What a colour prop holding `value` shows for the layer `nodeId`: the colour of the variable
 * whose custom property it names, as the document has it now, else the colour it writes or
 * falls back to. A value that is no colour shows black, as an unset one does.
 */
export function shownColorProp(graph: SceneGraph, nodeId: string, value: unknown): ColorPropShown {
  const text = typeof value === 'string' ? value : ''
  const name = parseCSSName(text)
  if (name === undefined) return { color: parseColor(text) }
  for (const [id, cssName] of variableCSSNames(collectionVariables(graph))) {
    const color = cssName === name ? graph.resolveColorVariableForNode(nodeId, id) : undefined
    if (color) return { color, variableId: id }
  }
  return { color: parseColor(parseCSSFallback(text) ?? '') }
}
