import { defineCommand } from 'citty'

import type { GetNodeResult } from '@open-pencil/core/tools'
import { colorToHex } from '@open-pencil/scene-graph/color'
import { isRecord } from '@open-pencil/std/records'

import { appTargetOptions } from '#cli/app/target'
import { fmtNode, formatType } from '#cli/format'
import { loadToolResult } from '#cli/tool-data'

function numberField(data: GetNodeResult, key: string): number | undefined {
  const value = data[key]
  return typeof value === 'number' ? value : undefined
}

function stringField(data: GetNodeResult, key: string): string | undefined {
  const value = data[key]
  return typeof value === 'string' ? value : undefined
}

/** The first visible solid fill as hex, with its opacity when it is not opaque. */
function solidFill(data: GetNodeResult): string | undefined {
  const fills = data.fills
  if (!Array.isArray(fills)) return undefined
  for (const fill of fills) {
    if (!isRecord(fill) || fill.type !== 'SOLID' || fill.visible === false) continue
    const color = fill.color
    if (!isRecord(color)) continue
    const { r, g, b } = color
    if (typeof r !== 'number' || typeof g !== 'number' || typeof b !== 'number') continue
    const hex = colorToHex({ r, g, b, a: 1 })
    const opacity = typeof fill.opacity === 'number' ? fill.opacity : 1
    return opacity < 1 ? `${hex} ${Math.round(opacity * 100)}%` : hex
  }
  return undefined
}

/** Each bound field by the name of the variable it is bound to. */
function boundVariables(data: GetNodeResult): Record<string, string> {
  const bound = data.boundVariables
  if (!isRecord(bound)) return {}
  const names: Record<string, string> = {}
  for (const [field, binding] of Object.entries(bound)) {
    if (isRecord(binding) && typeof binding.variableName === 'string') {
      names[`var:${field}`] = binding.variableName
    }
  }
  return names
}

export default defineCommand({
  meta: { name: 'node', description: 'Show detailed node properties by ID' },
  args: {
    file: {
      type: 'positional',
      description: 'Document file path (omit to connect to running app)',
      required: false
    },
    id: { type: 'string', description: 'Node ID', required: true },
    ...appTargetOptions,
    json: { type: 'boolean', description: 'Output as JSON' }
  },
  async run({ args }) {
    const data = await loadToolResult<GetNodeResult>(
      args.file,
      'get_node',
      { id: args.id, depth: 0 },
      args
    )

    if (args.json) {
      console.log(JSON.stringify(data, null, 2))
      return
    }

    const nodeData = {
      type: formatType(data.type),
      name: data.name,
      id: data.id,
      width: Math.round(numberField(data, 'width') ?? 0),
      height: Math.round(numberField(data, 'height') ?? 0),
      x: Math.round(numberField(data, 'x') ?? 0),
      y: Math.round(numberField(data, 'y') ?? 0)
    }

    const details: Record<string, unknown> = {}
    if (data.parent) details.parent = `${data.parent.name} (${data.parent.id})`
    const text = stringField(data, 'characters')
    if (text) details.text = text
    const fill = solidFill(data)
    if (fill) details.fill = fill
    const radius = numberField(data, 'cornerRadius')
    if (radius) details.radius = `${radius}px`
    const rotation = numberField(data, 'rotation')
    if (rotation) details.rotate = `${Math.round(rotation)}°`
    const opacity = numberField(data, 'opacity')
    if (opacity !== undefined && opacity < 1) details.opacity = opacity
    if (data.visible === false) details.visible = false
    if (data.locked === true) details.locked = true
    const fontFamily = stringField(data, 'fontFamily')
    if (fontFamily) details.font = `${numberField(data, 'fontSize')}px ${fontFamily}`
    const layout = stringField(data, 'layoutMode')
    if (layout) details.layout = layout.toLowerCase()
    const children = numberField(data, 'childCount')
    if (children) details.children = children
    Object.assign(details, boundVariables(data))

    console.log('')
    console.log(fmtNode(nodeData, details))
    console.log('')
  }
})
