import {
  ok,
  fail,
  warn,
  dim,
  bold,
  cyan,
  green,
  red,
  entity,
  kv,
  tree as fmtTree,
  list as fmtList,
  node as fmtNode,
  histogram as fmtHistogram,
  summary as fmtSummary
} from 'agentfmt'

import { errorMessage } from '@open-pencil/std/errors'

export {
  ok,
  fail,
  warn,
  dim,
  bold,
  cyan,
  green,
  red,
  entity,
  kv,
  fmtTree,
  fmtList,
  fmtNode,
  fmtHistogram,
  fmtSummary
}

/** Lists found layers; `total` counts the matches when only the first of them were returned. */
export function printNodeResults(
  results: Array<{ type: string; name: string; id: string }>,
  total = results.length
): void {
  if (results.length === 0) {
    console.log('No nodes found.')
    return
  }
  const shown = total > results.length ? ` (${results.length} shown)` : ''
  console.log('')
  console.log(bold(`  Found ${total} node${total > 1 ? 's' : ''}${shown}`))
  console.log('')
  console.log(
    fmtList(
      results.map((n) => ({
        header: entity(formatType(n.type), n.name, n.id)
      }))
    )
  )
  console.log('')
}

const TYPE_LABELS: Record<string, string> = {
  FRAME: 'frame',
  RECTANGLE: 'rect',
  ROUNDED_RECTANGLE: 'rounded-rect',
  ELLIPSE: 'ellipse',
  TEXT: 'text',
  COMPONENT: 'component',
  COMPONENT_SET: 'component-set',
  INSTANCE: 'instance',
  GROUP: 'group',
  VECTOR: 'vector',
  LINE: 'line',
  POLYGON: 'polygon',
  STAR: 'star',
  BOOLEAN_OPERATION: 'boolean',
  SECTION: 'section',
  CANVAS: 'page'
}

export function formatType(type: string): string {
  return TYPE_LABELS[type] ?? type.toLowerCase()
}

export function printError(error: unknown): void {
  const message = errorMessage(error)
  console.error(fail(message))
}
