import { clipboardLayers, type ClipboardNodeTree } from '#core/editor/clipboard/snapshot'

/** The layers of `tree` that match, none of them inside another that does. */
export function outermostLayers(
  tree: ClipboardNodeTree,
  matches: (layer: ClipboardNodeTree) => boolean
): ClipboardNodeTree[] {
  if (matches(tree)) {
    return [tree]
  }
  return (tree.children ?? []).flatMap((child) => outermostLayers(child, matches))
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
