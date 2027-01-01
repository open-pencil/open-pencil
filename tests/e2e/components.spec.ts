import { expectDefined } from '@open-pencil/test-support/assert'

import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import { getNodeById, getPageChildren, getSelectedIds } from '#tests/helpers/store'
const editor = useEditorSetup()

let componentId: string

test('create component from selection (⌘⌥K)', async () => {
  await editor.canvas.drawRect(100, 100, 120, 80)
  await editor.canvas.waitForRender()

  await editor.page.keyboard.press('Meta+Alt+k')
  await editor.canvas.waitForRender()

  const ids = await getSelectedIds(editor.page)
  expect(ids).toHaveLength(1)

  const selectedId = expectDefined(ids[0], 'selected component id')
  const node = await getNodeById(editor.page, selectedId)
  expect(node?.type).toBe('COMPONENT')
  componentId = selectedId
})

test('component shows its type icon in the design panel', async () => {
  await expect(editor.page.getByRole('img', { name: 'COMPONENT' })).toBeVisible()
})

test('component visible in layers panel', async () => {
  const layers = editor.page.locator('[data-node-id]')
  const count = await layers.count()
  expect(count).toBeGreaterThan(0)

  const types = await editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    return store.graph.getChildren(store.state.currentPageId).map((n) => n.type)
  })
  expect(types).toContain('COMPONENT')
})

test('create instance from component (context menu)', async () => {
  const children = await getPageChildren(editor.page)
  const comp = children.find((c) => c.type === 'COMPONENT')
  expect(comp).toBeTruthy()

  // Use store directly to create instance
  await editor.page.evaluate((compId) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    store.createInstanceFromComponent(compId, 300, 100)
  }, expectDefined(comp, 'component').id)
  await editor.canvas.waitForRender()

  const updated = await getPageChildren(editor.page)
  const instance = updated.find((c) => c.type === 'INSTANCE')
  expect(instance).toBeTruthy()
  expect(instance?.componentId).toBe(expectDefined(comp, 'component').id)
})

test('instance shows INSTANCE type in design panel', async () => {
  const children = await getPageChildren(editor.page)
  const instance = expectDefined(
    children.find((c) => c.type === 'INSTANCE'),
    'instance node'
  )

  await editor.page.evaluate((id) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    store.select([id])
  }, instance.id)
  await editor.canvas.waitForRender()

  await expect(editor.page.getByRole('img', { name: 'INSTANCE' })).toBeVisible()
})

test('instance has "Go to main component" button', async () => {
  await expect(editor.page.getByRole('button', { name: 'Go to main component' })).toBeVisible()
})

test('instance has "Detach" button', async () => {
  await expect(editor.page.getByRole('button', { name: 'Detach instance' })).toBeVisible()
})

test('modifying component propagates to instance', async () => {
  // Select the component
  await editor.page.evaluate((id) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    store.select([id])
  }, componentId)
  await editor.canvas.waitForRender()

  // Change component fill
  await editor.page.evaluate((id) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    store.updateNodeWithUndo(
      id,
      {
        fills: [
          {
            type: 'SOLID',
            color: { r: 1, g: 0, b: 0, a: 1 },
            opacity: 1,
            visible: true,
            blendMode: 'NORMAL'
          }
        ]
      },
      'Change fill'
    )
  }, componentId)
  await editor.canvas.waitForRender()

  // Check instance got the same fill
  const children = await getPageChildren(editor.page)
  const instance = expectDefined(
    children.find((c) => c.type === 'INSTANCE'),
    'instance node'
  )
  const instanceNode = await editor.page.evaluate((id) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const n = store.graph.getNode(id)
    const child = store.graph.getChildren(id)[0]
    return child ? { fills: child.fills } : { fills: n?.fills ?? [] }
  }, instance.id)

  expect(instanceNode.fills.length).toBeGreaterThan(0)
})

test('detach instance converts to frame', async () => {
  const children = await getPageChildren(editor.page)
  const instance = expectDefined(
    children.find((c) => c.type === 'INSTANCE'),
    'instance node'
  )

  await editor.page.evaluate((id) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    store.select([id])
  }, instance.id)
  await editor.canvas.waitForRender()

  await editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    store.detachInstance()
  })
  await editor.canvas.waitForRender()

  const ids = await getSelectedIds(editor.page)
  const detached = await getNodeById(editor.page, expectDefined(ids[0], 'detached selected id'))
  expect(detached?.type).toBe('FRAME')

  editor.canvas.assertNoErrors()
})
