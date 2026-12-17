import { computed } from 'vue'

import type { SceneNode, SharedStyleKind } from '@open-pencil/scene-graph'
import {
  getSharedStyles,
  sharedStyleDetachPatch,
  sharedStyleLayers,
  sharedStylePatch,
  sharedStyleRefKey,
  sharedStyleTypeForKind
} from '@open-pencil/scene-graph/shared-styles'

import { useLibraryAssetSource } from '#vue/controls/library-assets/context'
import { useNodeProps } from '#vue/controls/node-props/use'
import { useSceneComputed } from '#vue/internal/scene-computed/use'

function supportsStyle(node: SceneNode, kind: SharedStyleKind): boolean {
  if (kind === 'text') return node.type === 'TEXT'
  if (kind === 'grid') {
    return (
      node.type === 'FRAME' ||
      node.type === 'COMPONENT' ||
      node.type === 'COMPONENT_SET' ||
      node.type === 'INSTANCE'
    )
  }
  return node.type !== 'CANVAS'
}

export function useSharedStyleBinding(kind: SharedStyleKind) {
  const { store, nodes, merged } = useNodeProps()
  const refKey = sharedStyleRefKey(kind)
  const active = computed(
    () => nodes.value.length > 0 && nodes.value.every((node) => supportsStyle(node, kind))
  )
  const styleId = computed(() => merged(refKey))
  const styles = useSceneComputed(() => {
    void store.state.sceneVersion
    return getSharedStyles(store.graph, kind)
  })
  const library = useLibraryAssetSource()
  /** Styles of the file's libraries it does not hold yet, which applying brings in. */
  const libraryStyles = useSceneComputed(() => {
    void store.state.sceneVersion
    return library?.styles(kind) ?? []
  })

  function update(label: string, apply: (node: SceneNode) => Partial<SceneNode>) {
    if (!active.value) return
    const targets = nodes.value
    const run = () => {
      for (const node of targets) store.updateNodeWithUndo(node.id, apply(node), label)
    }
    if (targets.length > 1) store.undo.runBatch(label, run)
    else run()
  }

  function bind(nextStyleId: string) {
    const styleNode = sharedStyleLayers(store.graph).get(nextStyleId) ?? null
    if (styleNode?.sharedStyleType !== sharedStyleTypeForKind(kind)) return
    update(`Apply ${kind} style`, (node) =>
      sharedStylePatch(store.graph, kind, node, nextStyleId, styleNode)
    )
  }

  /**
   * Brings a library style in and applies it. Bringing it in is no step of its own: undoing the
   * style leaves the library's style in the file, as a component placed from it leaves its own.
   */
  function bindLibrary(optionId: string) {
    if (!active.value) return
    const styleId = library?.importStyle(optionId)
    if (styleId) bind(styleId)
  }

  function unbind() {
    update(`Detach ${kind} style`, () => sharedStyleDetachPatch(kind))
  }

  return { kind, active, styleId, styles, libraryStyles, bind, bindLibrary, unbind }
}
