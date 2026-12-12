import type { Page } from '@playwright/test'

import { expect } from '#tests/e2e/fixtures'
import { getSelectedNode } from '#tests/helpers/store'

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
          parentId: node.parentId,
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

/** Waits until the editor of a new tab has a store, bounded by the expectation's timeout. */
export async function waitForEditor(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => !!window.openPencil?.getStore?.())).toBe(true)
}

/** Adds an instance of `componentId` to the first slot of `instanceId`, as its slot row does. */
export async function fillFirstSlot(
  page: Page,
  instanceId: string,
  componentId: string
): Promise<void> {
  await page.evaluate(
    ({ instance, component }) => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('OpenPencil store not initialized')
      const [slot] = store.graph.getChildren(instance)
      store.addInstanceToSlot(slot.id, component)
      store.select([instance])
    },
    { instance: instanceId, component: componentId }
  )
}

/** Enters `containerId`, as double-clicking into it does, so inserts land inside it. */
export async function enterContainer(page: Page, containerId: string): Promise<void> {
  await page.evaluate((id) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    store.state.enteredContainerId = id
  }, containerId)
}
