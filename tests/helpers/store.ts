import type { Page } from '@playwright/test'

import type { SceneNode } from '@open-pencil/scene-graph'

/** What the probes below read of a layer; add a field here when a spec needs one more. */
const LAYER_FIELDS = [
  'id',
  'type',
  'name',
  'componentId',
  'childIds',
  'x',
  'y',
  'width',
  'height',
  'rotation',
  'flipX',
  'visible',
  'locked',
  'clipsContent',
  'layoutMode',
  'layoutWrap',
  'layoutGrow',
  'layoutAlignSelf',
  'primaryAxisSizing',
  'counterAxisSizing',
  'primaryAxisAlign',
  'counterAxisAlign',
  'itemSpacing',
  'counterAxisSpacing',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'minWidth',
  'maxWidth',
  'minHeight',
  'maxHeight',
  'relativeWidth',
  'relativeHeight',
  'cornerRadius',
  'independentCorners',
  'fills',
  'strokes',
  'strokeWeight',
  'independentStrokeWeights',
  'vectorNetwork',
  'text',
  'textAutoResize',
  'fontSize',
  'fontFamily',
  'fontWeight',
  'italic',
  'styleRuns'
] as const satisfies readonly (keyof SceneNode)[]

export type LayerSnapshot = Pick<SceneNode, (typeof LAYER_FIELDS)[number]>

/** The selected layers, the layers on the page in view, those in its first layer, or one by ID. */
type LayerSource = 'selection' | 'page' | 'first-frame' | { id: string }

/** The layers of `source` in order, with null for one the document does not hold. */
function readLayers(page: Page, source: LayerSource): Promise<(LayerSnapshot | null)[]> {
  return page.evaluate(
    ({ source, fields }) => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('OpenPencil store not initialized')
      const layerIds = () => {
        if (typeof source === 'object') return [source.id]
        if (source === 'selection') return [...store.state.selectedIds]
        const layers = store.graph.getChildren(store.state.currentPageId)
        if (source === 'page') return layers.map((layer) => layer.id)
        return store.graph.getChildren(layers[0].id).map((layer) => layer.id)
      }
      return layerIds().map((id) => {
        const node = store.graph.getNode(id)
        if (!node) return null
        return Object.fromEntries(fields.map((field) => [field, node[field]])) as LayerSnapshot
      })
    },
    { source, fields: LAYER_FIELDS }
  )
}

/** How many layers are selected. */
export function getSelectedCount(page: Page) {
  return page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    return store.state.selectedIds.size
  })
}

export function getSelectedIds(page: Page) {
  return page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    return [...store.state.selectedIds]
  })
}

export function getFirstSelectedNodeId(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    return [...store.state.selectedIds][0] ?? null
  })
}

export function getActiveTool(page: Page) {
  return page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    return store.state.activeTool
  })
}

export function getZoom(page: Page) {
  return page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    return store.state.zoom
  })
}

/** How many layers the page in view holds directly. */
export function getPageChildCount(page: Page) {
  return page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    return store.graph.getChildren(store.state.currentPageId).length
  })
}

/**
 * The layers on the page in view, or with `inFrame`, the layers inside its first one, as a web
 * page opens in a frame the size of its window.
 */
export async function getPageChildren(page: Page, { inFrame = false }: { inFrame?: boolean } = {}) {
  const layers = await readLayers(page, inFrame ? 'first-frame' : 'page')
  return layers.filter((layer) => layer !== null)
}

/** The background color of the page in view, as the canvas shows it. */
export function getPageColor(page: Page) {
  return page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    return store.state.pageColor
  })
}

/** Every text layer on the current page, at any depth: its text and the family and weight it is set in. */
export function getPageTexts(page: Page) {
  return page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    return store.graph
      .flattenTree(store.state.currentPageId)
      .filter(({ node }) => node.type === 'TEXT')
      .map(({ node }) => ({
        text: node.text,
        fontFamily: node.fontFamily,
        fontWeight: node.fontWeight
      }))
  })
}

/** The first selected layer, or null when nothing is selected. */
export async function getSelectedNode(page: Page) {
  const [layer] = await readLayers(page, 'selection')
  return layer ?? null
}

export async function getSelectedNodes(page: Page) {
  const layers = await readLayers(page, 'selection')
  return layers.map((layer) => {
    if (!layer) throw new Error('A selected layer is missing from the document')
    return layer
  })
}

export async function getNodeById(page: Page, id: string) {
  const [layer] = await readLayers(page, { id })
  return layer
}

export function getEditingTextId(page: Page) {
  return page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    return store.state.editingTextId
  })
}
