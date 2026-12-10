import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { colorToHex8 } from '@open-pencil/scene-graph/color'
import {
  isIconModified,
  isPlacedIconName,
  isNamedIcon,
  readIcon,
  readIconTint
} from '@open-pencil/scene-graph/icons'

import { positionProps, type JSXProp } from './props'

/** The color an icon's tinted paths have, as `<Icon color>` takes it. */
function tintColor(graph: SceneGraph, frame: SceneNode): string | null {
  for (const path of graph.getChildren(frame.id)) {
    const tint = readIconTint(path)
    const paint = tint.includes('fill') ? path.fills[0] : undefined
    const stroke = tint.includes('stroke') ? path.strokes[0] : undefined
    const color = paint?.color ?? stroke?.color
    if (color) return colorToHex8(color)
  }
  return null
}

/**
 * An icon frame as `<Icon>` props: its name, where it sits in its parent, its size, its color when
 * it is not black, and its layer name when someone renamed it. `null` for a layer that is not an
 * icon, or no longer draws one because its paths were edited.
 */
export function iconProps(node: SceneNode, graph: SceneGraph): JSXProp[] | null {
  const icon = readIcon(node)
  // An icon whose paths were edited exports as the paths it draws, which <Icon> would lose, as
  // does one drawn from a set of our own, which its name alone does not draw.
  if (!icon || !isNamedIcon(icon) || isIconModified(graph, node)) return null
  const color = tintColor(graph, node)
  return [
    ['name', icon.name],
    ...positionProps(node, graph),
    ['size', Math.round(Math.min(node.width, node.height))],
    ...(color && color.toLowerCase() !== '#000000' ? [['color', color] as JSXProp] : []),
    ...(isPlacedIconName(node.name, icon.name) ? [] : [['label', node.name] as JSXProp])
  ]
}
