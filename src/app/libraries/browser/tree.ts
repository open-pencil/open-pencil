import { uniq, uniqBy } from 'es-toolkit/array'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { variantOptions } from '@open-pencil/scene-graph/components'

/** One component or component set in the browser's sidebar. */
export interface ComponentTreeItem {
  node: SceneNode
  /** Its name after the last `/`, as the group above it carries the rest. */
  label: string
}

/** Components sharing a `Group/` prefix of their names; the empty name holds ungrouped ones. */
export interface ComponentTreeGroup {
  name: string
  items: ComponentTreeItem[]
}

/** A page of a file or library, with the components on it. */
export interface ComponentTreePage {
  id: string
  name: string
  groups: ComponentTreeGroup[]
}

function pageOf(graph: SceneGraph, node: SceneNode): SceneNode | null {
  const pageId = graph.pageOf(node.id)
  return pageId ? (graph.getNode(pageId) ?? null) : null
}

/** The components a file offers: sets and standalone components, not copies from libraries. */
export function fileComponents(graph: SceneGraph): SceneNode[] {
  return [...graph.nodes.values()].filter((node) => {
    if (node.librarySource?.readOnly) return false
    if (node.type === 'COMPONENT_SET') return !pageOf(graph, node)?.internalOnly
    if (node.type !== 'COMPONENT') return false
    const parent = node.parentId ? graph.getNode(node.parentId) : null
    return parent?.type !== 'COMPONENT_SET' && !pageOf(graph, node)?.internalOnly
  })
}

/**
 * Components by page, then by the `Group/` prefix of their names, as a design system names them;
 * a query keeps those whose full name holds it.
 */
export function componentTree(
  graph: SceneGraph,
  components: SceneNode[],
  query: string,
  locale: string
): ComponentTreePage[] {
  const normalized = query.trim().toLocaleLowerCase(locale)
  const compare = (a: string, b: string) => a.localeCompare(b, locale)
  const pages = new Map<string, { id: string; name: string; groups: Map<string, SceneNode[]> }>()
  for (const node of components) {
    if (normalized && !node.name.toLocaleLowerCase(locale).includes(normalized)) continue
    const page = pageOf(graph, node)
    if (!page) continue
    const entry = pages.get(page.id) ?? { id: page.id, name: page.name, groups: new Map() }
    const slash = node.name.lastIndexOf('/')
    const group = slash > 0 ? node.name.slice(0, slash).trim() : ''
    entry.groups.set(group, [...(entry.groups.get(group) ?? []), node])
    pages.set(page.id, entry)
  }
  const pageOrder = graph.getPages().map((page) => page.id)
  return [...pages.values()]
    .sort((a, b) => pageOrder.indexOf(a.id) - pageOrder.indexOf(b.id))
    .map((page) => ({
      id: page.id,
      name: page.name,
      groups: [...page.groups.entries()]
        .sort(([a], [b]) => compare(a, b))
        .map(([name, nodes]) => ({
          name,
          items: nodes
            .map((node) => ({
              node,
              label: node.name.slice(node.name.lastIndexOf('/') + 1).trim()
            }))
            .sort((a, b) => compare(a.label, b.label))
        }))
    }))
}

/** A component set's variants laid out by their variant properties. */
export interface VariantMatrix {
  /** The properties the rows vary, joined, empty when a single property varies. */
  rowLabel: string
  /** The property the columns vary. */
  columnLabel: string
  columns: string[]
  rows: Array<{ label: string; cells: Array<SceneNode | null> }>
}

function variantPropertyNames(set: SceneNode, variants: SceneNode[]): string[] {
  const defined = set.componentPropertyDefinitions
    .filter((definition) => definition.type === 'VARIANT')
    .map((definition) => definition.name)
  return defined.length > 0
    ? defined
    : uniq(variants.flatMap((variant) => Object.keys(variant.componentPropertyValues)))
}

/**
 * The variants of `set` as a table: the last variant property across, the others down, each in
 * the order the set lists its values. A set without variant properties has none.
 */
export function variantMatrix(graph: SceneGraph, set: SceneNode): VariantMatrix | null {
  const variants = graph.getChildren(set.id).filter((child) => child.type === 'COMPONENT')
  const names = variantPropertyNames(set, variants)
  const columnName = names.at(-1)
  if (!columnName || variants.length === 0) return null
  const rowNames = names.slice(0, -1)
  const values = (name: string) => {
    const definition = set.componentPropertyDefinitions.find((item) => item.name === name)
    return variantOptions(graph, set, { name, variantOptions: definition?.variantOptions })
  }
  const columns = values(columnName)
  // Rows are the combinations variants use, in the order the set lists each property's values,
  // so a sparse set lists only its own rows rather than every combination.
  const order = rowNames.map((name) => values(name))
  const rowKey = (variant: SceneNode) =>
    rowNames.map((name) => variant.componentPropertyValues[name] ?? '')
  const keys = uniqBy(variants.map(rowKey), (key) => JSON.stringify(key)).sort((a, b) => {
    for (const [index, list] of order.entries()) {
      const difference = list.indexOf(a[index]) - list.indexOf(b[index])
      if (difference !== 0) return difference
    }
    return 0
  })
  const cells = new Map<string, SceneNode>()
  for (const variant of variants) {
    const column = variant.componentPropertyValues[columnName]
    // A variant without a value the columns list has no cell; the set is listed plainly instead.
    if (!columns.includes(column)) return null
    const cell = JSON.stringify([...rowKey(variant), column])
    // Two variants with the same values cannot share a cell; the set is listed plainly instead.
    if (cells.has(cell)) return null
    cells.set(cell, variant)
  }
  const rows = keys.map((key) => ({
    label: key.join(' · '),
    cells: columns.map((column) => cells.get(JSON.stringify([...key, column])) ?? null)
  }))
  return { rowLabel: rowNames.join(' · '), columnLabel: columnName, columns, rows }
}
