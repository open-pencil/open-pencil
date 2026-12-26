import type { DesignElement } from '#dom-css/types'

import type { SceneNode } from '@open-pencil/scene-graph'
import { CODE_SOURCE_ATTRIBUTE, withCodeSource } from '@open-pencil/scene-graph/code-components'

import type { LayerSources } from '../variables/bindings'

/**
 * Remembers the element a layer was built for. An element a code component rendered also says
 * where its source writes it, which the layer keeps.
 */
export function recordSource(sources: LayerSources, node: SceneNode, element: DesignElement): void {
  sources.set(node.id, element)
  node.pluginData = withCodeSource(node, element.attrs[CODE_SOURCE_ATTRIBUTE])
}
