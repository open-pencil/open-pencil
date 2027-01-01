import type { ClipboardNodeTree } from '#core/editor/clipboard/snapshot'

/** A clipboard tree's layers, the root first. */
export function clipboardLayers(tree: ClipboardNodeTree): ClipboardNodeTree[] {
  return [tree, ...(tree.children ?? []).flatMap(clipboardLayers)]
}

export function separateDependencies(
  dependencies: readonly ClipboardNodeTree[],
  createdTrees: readonly ClipboardNodeTree[]
): ClipboardNodeTree[] {
  const insideAnotherTree = new Set(
    [...dependencies, ...createdTrees]
      .flatMap(({ children = [] }) => children.flatMap(clipboardLayers))
      .map(({ id }) => id)
  )
  return dependencies.filter(({ id }) => !insideAnotherTree.has(id))
}
