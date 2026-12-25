import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { colorToHex8 } from '@open-pencil/scene-graph/color'
import {
  specTableCellFields,
  specTableFields,
  specTableRowFields,
  specTableSwatchFields,
  specTableTextFields
} from '@open-pencil/scene-graph/generated'
import { deleteKeepingUsedMainComponents } from '@open-pencil/scene-graph/instances'
import {
  getVariablesForCollection,
  lookupCollection,
  modesDefaultFirst,
  resolveVariable
} from '@open-pencil/scene-graph/variables'

import { tokenValueOf, type TokenValue } from './inline'

/** The component a `::tokens{collection="…"}` block is written as. */
export const SPEC_TOKENS_COMPONENT = 'tokens'

/** A `::tokens` table: its collection's variables, one row each, with a column per mode. */
export interface TokenTable {
  name: string
  modes: string[]
  rows: { id: string; name: string; values: TokenValue[] }[]
}

/** The table a `::tokens` block shows for the collection `ref` names; null for none. */
export function tokenTable(graph: SceneGraph, ref: string): TokenTable | null {
  const found = lookupCollection(graph, ref)
  if (found.kind !== 'found') return null
  const collection = found.value
  const modes = modesDefaultFirst(collection)
  return {
    name: collection.name,
    modes: modes.map((mode) => mode.name),
    rows: getVariablesForCollection(graph, collection.id).map((variable) => ({
      id: variable.id,
      name: variable.name,
      values: modes.map((mode) =>
        tokenValueOf(variable, resolveVariable(graph, variable.id, mode.modeId))
      )
    }))
  }
}

/** What a table shows, one line per row, to tell whether drawing it again would change it. */
export function tokenTableText(table: TokenTable): string {
  return [
    [table.name, ...table.modes].join('\t'),
    ...table.rows.map((row) => [row.name, ...row.values.map(cellText)].join('\t'))
  ].join('\n')
}

/** A value's cell as `tokenTableText` writes it: its text, after its swatch's colour if any. */
function cellText(value: TokenValue): string {
  return value.color ? `${colorToHex8(value.color)} ${value.text}` : value.text
}

function cell(graph: SceneGraph, rowId: string, name: string): SceneNode {
  return graph.createNode('FRAME', rowId, { name, ...specTableCellFields() })
}

function words(
  graph: SceneGraph,
  parentId: string,
  text: string,
  kind: 'header' | 'name' | 'value'
): SceneNode {
  return graph.createNode('TEXT', parentId, { name: text, text, ...specTableTextFields(kind) })
}

/**
 * Draws `table` into `frame`, in place of what it drew: a header row of the collection and its
 * modes, then a row per variable, a colour after a swatch.
 */
export function drawTokenTable(graph: SceneGraph, frame: SceneNode, table: TokenTable): void {
  deleteKeepingUsedMainComponents(graph, [...frame.childIds])
  graph.updateNode(frame.id, specTableFields())
  const header = graph.createNode('FRAME', frame.id, {
    name: table.name,
    ...specTableRowFields(true)
  })
  for (const title of [table.name, ...table.modes])
    words(graph, cell(graph, header.id, title).id, title, 'header')
  for (const row of table.rows) {
    const line = graph.createNode('FRAME', frame.id, {
      name: row.name,
      ...specTableRowFields(false)
    })
    words(graph, cell(graph, line.id, row.name).id, row.name, 'name')
    for (const value of row.values) {
      const box = cell(graph, line.id, value.text)
      if (value.color)
        graph.createNode('RECTANGLE', box.id, {
          name: value.text,
          ...specTableSwatchFields(value.color)
        })
      words(graph, box.id, value.text, 'value')
    }
  }
}

/** What `frame` shows now, as `tokenTableText` writes a table. */
export function drawnTokenTableText(graph: SceneGraph, frame: SceneNode): string {
  return graph
    .getChildren(frame.id)
    .map((row) =>
      graph
        .getChildren(row.id)
        .map((box) => drawnCellText(graph.getChildren(box.id)))
        .join('\t')
    )
    .join('\n')
}

/** A drawn cell as `cellText` writes one: its swatch's colour and opacity, then its words. */
function drawnCellText(layers: readonly SceneNode[]): string {
  const words = layers.find((layer) => layer.type === 'TEXT')?.text ?? ''
  const fill = layers.find((layer) => layer.type === 'RECTANGLE')?.fills[0]
  if (fill?.type !== 'SOLID') return words
  return `${colorToHex8({ ...fill.color, a: fill.opacity })} ${words}`
}
