import type { Page } from '@playwright/test'

import { getSelectedNode } from '#tests/helpers/store'

/** A Button set with a Type variant property and a Label text property, on the current page. */
export function createButtonSet(page: Page) {
  return page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const pageId = store.state.currentPageId
    const set = store.graph.createNode('COMPONENT_SET', pageId, {
      name: 'Button',
      componentKey: 'button',
      width: 260,
      height: 60,
      componentPropertyDefinitions: [
        {
          id: 'prop:type',
          name: 'Type',
          type: 'VARIANT',
          defaultValue: 'Primary',
          variantOptions: ['Primary', 'Secondary']
        },
        { id: 'prop:label', name: 'Label', type: 'TEXT', defaultValue: 'Play' }
      ]
    })
    const variants = ['Primary', 'Secondary'].map((type, index) => {
      const variant = store.graph.createNode('COMPONENT', set.id, {
        name: `Type=${type}`,
        x: index * 120,
        width: 96 + index * 20,
        height: 40,
        componentPropertyValues: { Type: type }
      })
      store.graph.createNode('TEXT', variant.id, {
        name: 'Label',
        text: 'Play',
        width: 60,
        height: 20,
        componentPropertyReferences: [{ propertyId: 'prop:label', field: 'TEXT' }]
      })
      return variant
    })
    store.requestRender()
    return { setId: set.id, primaryId: variants[0].id, secondaryId: variants[1].id }
  })
}

/** The selected layer as an instance: its component, that component's name, and its texts. */
export async function selectedInstance(page: Page) {
  const id = (await getSelectedNode(page))?.id
  if (!id) return null
  return page.evaluate((nodeId) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const node = store.graph.getNode(nodeId)
    const component = node?.componentId ? store.graph.getNode(node.componentId) : undefined
    return node
      ? {
          id: node.id,
          type: node.type,
          componentId: node.componentId,
          componentName: component?.name ?? null,
          texts: store.graph
            .getChildren(node.id)
            .filter((child) => child.type === 'TEXT')
            .map((child) => child.text)
        }
      : null
  }, id)
}

/** Places an instance of `componentId` on the page and selects it. */
export async function placeInstance(page: Page, componentId: string): Promise<void> {
  await page.evaluate((id) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const instanceId = store.createInstanceFromComponent(id, 0, 200)
    if (instanceId) store.select([instanceId])
  }, componentId)
}

/** Whether each library the document uses is turned on. */
export function enabledLibraryStates(page: Page) {
  return page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    return [...store.graph.enabledLibraries.values()].map((binding) => binding.enabled)
  })
}

/** How many layers the document holds, to tell that trying a component left it unchanged. */
export function documentLayerCount(page: Page) {
  return page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    return store.graph.nodes.size
  })
}

/** Whether the document holds a layer with `id`. */
export function layerExists(page: Page, id: string) {
  return page.evaluate((nodeId) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    return !!store.graph.getNode(nodeId)
  }, id)
}

/**
 * A Card component with a Body slot that prefers a Star component, and an instance of Card whose
 * Body holds a Star, selected.
 */
export function createSlottedCard(page: Page) {
  return page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const pageId = store.state.currentPageId
    const star = store.graph.createNode('COMPONENT', pageId, {
      name: 'Star',
      componentKey: 'star',
      width: 24,
      height: 24
    })
    const card = store.graph.createNode('COMPONENT', pageId, {
      name: 'Card',
      y: 80,
      width: 200,
      height: 120,
      componentPropertyDefinitions: [
        { id: 'card:body', name: 'Body', type: 'SLOT', defaultValue: '', preferredValues: ['star'] }
      ]
    })
    store.graph.createNode('FRAME', card.id, {
      name: 'Body',
      width: 180,
      height: 80,
      componentPropertyReferences: [{ propertyId: 'card:body', field: 'SLOT_CONTENT' }]
    })
    const instance = store.graph.createInstance(card.id, pageId, { x: 300, y: 80 })
    if (!instance) throw new Error('Instance not created')
    const [body] = store.graph.getChildren(instance.id)
    store.addInstanceToSlot(body.id, star.id)
    store.select([instance.id])
    store.requestRender()
    return { cardId: card.id, starId: star.id, instanceId: instance.id }
  })
}

/** The names of the components whose instances fill an instance's slots, in order. */
export function slotComponentNames(page: Page, instanceId: string) {
  return page.evaluate((id) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    return store.graph.getChildren(id).flatMap((frame) =>
      store.graph.getChildren(frame.id).flatMap((child) => {
        const component = child.componentId ? store.graph.getNode(child.componentId) : undefined
        return component ? [component.name] : []
      })
    )
  }, instanceId)
}
