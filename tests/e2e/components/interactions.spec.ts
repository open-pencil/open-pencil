import type { SceneNode } from '@open-pencil/scene-graph'

import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { island, startPreview } from '#tests/helpers/components/behaviours'

const editor = useEditorSetupWithClear('/?test&no-rulers')

/**
 * A screen with a button whose Off variant shows Hover under the pointer and goes to On when
 * clicked, and a loader that goes from Start to Done by itself.
 */
function createScreen() {
  return editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const { graph } = store
    const pageId = store.state.currentPageId
    const solid = (r: number, g: number, b: number) => [
      { type: 'SOLID' as const, color: { r, g, b, a: 1 }, opacity: 1, visible: true }
    ]
    const colors = { gray: solid(0.8, 0.8, 0.8), red: solid(1, 0, 0), green: solid(0, 0.8, 0) }
    const set = (name: string, x: number, variants: [string, keyof typeof colors][]) => {
      const { id } = graph.createNode('COMPONENT_SET', pageId, { name, x, y: 420 })
      return variants.map(([value, color]) =>
        graph.createNode('COMPONENT', id, {
          name: `State=${value}`,
          componentPropertyValues: { State: value },
          width: 100,
          height: 40,
          fills: colors[color]
        })
      )
    }
    let id = 0
    type Trigger = SceneNode['interactions'][number]['trigger']
    const change = (trigger: Trigger, targetId: string) => ({
      id: `5:${++id}`,
      trigger,
      actions: [
        { type: 'LINK' as const, navigation: 'CHANGE_TO' as const, targetId, transition: null }
      ]
    })
    const [off, hover, on] = set('Button', 120, [
      ['Off', 'gray'],
      ['Hover', 'red'],
      ['On', 'green']
    ])
    graph.updateNode(off.id, { interactions: [change({ type: 'ON_HOVER' }, hover.id)] })
    graph.updateNode(hover.id, { interactions: [change({ type: 'ON_CLICK' }, on.id)] })
    graph.updateNode(on.id, { interactions: [change({ type: 'ON_CLICK' }, off.id)] })
    const [start, done] = set('Loader', 320, [
      ['Start', 'gray'],
      ['Done', 'green']
    ])
    graph.updateNode(start.id, {
      interactions: [change({ type: 'AFTER_TIMEOUT', timeout: 0.1 }, done.id)]
    })
    const screen = graph.createNode('FRAME', pageId, {
      name: 'Screen',
      x: 120,
      y: 120,
      width: 300,
      height: 200,
      fills: solid(1, 1, 1)
    })
    const button = graph.createInstance(off.id, screen.id, { name: 'Button', x: 20, y: 20 })
    graph.createInstance(start.id, screen.id, { name: 'Loader', x: 20, y: 100 })
    if (!button) throw new Error('No instance')
    store.requestRender()
    return { screen: screen.id, button: button.id, off: off.id }
  })
}

test('a component with "Change to" interactions changes under the pointer in preview', async () => {
  const ids = await createScreen()
  await editor.canvas.waitForRender()
  await startPreview(editor.page)
  const layer = (name: string) => island(editor.page, ids.screen).locator(`[data-layer="${name}"]`)
  const fill = (name: string, color: string) =>
    expect(layer(name)).toHaveCSS('background-color', color)
  const [gray, red, green] = ['rgb(204, 204, 204)', 'rgb(255, 0, 0)', 'rgb(0, 204, 0)']

  await fill('Button', gray)
  await layer('Button').hover()
  await fill('Button', red)
  await editor.page.mouse.move(4, 400)
  await fill('Button', gray)
  await layer('Button').click()
  await fill('Button', green)
  await editor.page.mouse.move(4, 400)
  await fill('Button', green)
  // The loader's own change came by itself.
  await fill('Loader', green)

  const component = await editor.page.evaluate(
    (id) => window.openPencil?.getStore?.()?.graph.getNode(id)?.componentId,
    ids.button
  )
  expect(component).toBe(ids.off)

  await editor.page.keyboard.press('Escape')
  await startPreview(editor.page)
  await fill('Button', gray)
})

test('an island is made when the view comes near it, and stays', async () => {
  const ids = await createScreen()
  await editor.canvas.waitForRender()
  const pan = (dx: number) =>
    editor.page.evaluate((dx) => window.openPencil?.getStore?.()?.pan(dx, 0), dx)
  await pan(-20_000)
  await startPreview(editor.page)
  const screen = island(editor.page, ids.screen)
  await editor.canvas.waitForRender()
  await expect(screen).toHaveCount(0)
  await pan(20_000)
  await expect(screen.locator('[data-layer="Button"]')).toBeVisible()
  await pan(-20_000)
  await editor.canvas.waitForRender()
  await expect(screen).toHaveCount(1)
})
