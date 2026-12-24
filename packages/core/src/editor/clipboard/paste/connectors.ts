import type { ConnectorEndpoint, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { endOnCopy } from '@open-pencil/scene-graph/connectors'
import {
  copyLayerId,
  instanceLayerId,
  instanceScope,
  parseInstanceLayerId
} from '@open-pencil/scene-graph/instances'

import { clipboardLayers, type ClipboardNodeTree } from '#core/editor/clipboard/snapshot'

interface PastedIds {
  /** The new ids of layers of their own. */
  readonly issued: ReadonlySet<string>
  readonly remap: (id: string) => string
}

/**
 * The layer of `instance`, pasted for the copied component `root`, that shows `layer` of it. A
 * component an instance shows names its layers from that instance, beside its own id.
 */
function pastedInstanceLayerId(
  graph: SceneGraph,
  instance: SceneNode,
  root: ClipboardNodeTree,
  layer: ClipboardNodeTree
): string {
  const scope = instanceScope(instance)
  const rootAddress = parseInstanceLayerId(root.id)
  const layerAddress = parseInstanceLayerId(layer.id)
  if (rootAddress && layerAddress) {
    const pathInComponent = layerAddress.path.slice(rootAddress.path.length - 1)
    return instanceLayerId(scope.owner, [...scope.prefix, ...pathInComponent])
  }
  return copyLayerId(graph, scope, layer)
}

/** Joins pasted connectors to the layers pasted with them. */
export function createPastedConnectorEnds(graph: SceneGraph, { issued, remap }: PastedIds) {
  /** What instances pasted for main components show, by the component layer each stands for. */
  const shownLayers = new Map<string, { id: string; copiedScale: number }>()

  function recordPastedInstance(source: ClipboardNodeTree, instance: SceneNode): void {
    shownLayers.set(source.id, { id: instance.id, copiedScale: source.componentScale })
    for (const layer of (source.children ?? []).flatMap(clipboardLayers)) {
      const id = pastedInstanceLayerId(graph, instance, source, layer)
      if (graph.getNode(id)) {
        shownLayers.set(layer.id, { id, copiedScale: layer.componentScale })
      }
    }
  }

  function pastedEnd(id: string, end: ConnectorEndpoint | null): ConnectorEndpoint | null {
    if (!end?.nodeId) {
      return end
    }
    // A connector inside an instance keeps its component's ends, which change only when the
    // component is pasted too. Its path names the pasted component's layers by then.
    const definition = parseInstanceLayerId(id)?.path.at(-1)
    if (definition !== undefined && !issued.has(definition)) {
      return end
    }
    const shown = shownLayers.get(end.nodeId)
    return shown
      ? endOnCopy(graph, end, shown.id, shown.copiedScale)
      : { ...end, nodeId: remap(end.nodeId) }
  }

  function pastedEnds(
    source: ClipboardNodeTree,
    id: string
  ): Pick<SceneNode, 'connectorStart' | 'connectorEnd'> {
    return {
      connectorStart: pastedEnd(id, source.connectorStart),
      connectorEnd: pastedEnd(id, source.connectorEnd)
    }
  }

  return { recordPastedInstance, pastedEnds }
}
