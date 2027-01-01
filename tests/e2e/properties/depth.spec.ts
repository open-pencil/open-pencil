import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'

const editor = useEditorSetupWithClear()

// What a tilt draws is checked against Figma in packages/core/tests/canvas/tilt/figma.test.ts.
test('a layer is turned from the Effects section, with its outline following it', async () => {
  const { page, canvas } = editor
  await canvas.drawRect(200, 200, 160, 120)
  await canvas.waitForRender()
  await page.getByRole('button', { name: 'Add 3D effect' }).click()
  // Perspective is a frame's to give.
  await expect(page.getByRole('menuitem', { name: 'Perspective' })).toBeDisabled()
  await page.getByRole('menuitem', { name: '3D transform' }).click()

  await page.locator('[data-property="rotateY"]').click()
  await page.keyboard.type('60')
  await page.keyboard.press('Enter')
  await canvas.waitForRender()
  const drawn = () =>
    page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('No editor')
      const [id] = store.state.selectedIds
      return store.graph.getNode(id)?.transform3d
    })
  expect(await drawn()).toMatchObject({ rotateY: 60, rotateX: 0 })

  // Half as wide now: a press where the layer's edge was takes nothing, and one inside takes it.
  await canvas.click(210, 260)
  expect(
    await canvas.canvas
      .page()
      .evaluate(() => window.openPencil?.getStore?.().state.selectedIds.size)
  ).toBe(0)
  await canvas.click(280, 260)
  await expect(page.locator('[data-property="transform-3d"]')).toBeVisible()

  await page
    .locator('[data-property="transform-3d"]')
    .getByRole('button', { name: 'Remove effect' })
    .click()
  await expect(page.locator('[data-property="transform-3d"]')).toHaveCount(0)
  await canvas.undo()
  expect(await drawn()).toMatchObject({ rotateY: 60 })
})

test('a frame that preserves 3D puts its nearer layer over the one painted last', async () => {
  const { page, canvas } = editor
  await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('No editor')
    const { graph, state } = store
    const frame = graph.createNode('FRAME', state.currentPageId, {
      name: 'scene',
      x: 200,
      y: 200,
      width: 200,
      height: 160
    })
    const turn = { rotateX: 0, rotateY: 0, rotateZ: 0, backfaceVisible: true, visible: true }
    for (const [name, translateZ] of [
      ['near', 80],
      ['far', 20]
    ] as const) {
      graph.createNode('RECTANGLE', frame.id, {
        name,
        x: 50,
        y: 40,
        width: 100,
        height: 80,
        fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }],
        transform3d: { type: 'FIXED_ORDER', translateZ, ...turn }
      })
    }
    store.select([frame.id])
    store.requestRender()
  })
  const hit = () =>
    page.evaluate(() => window.openPencil?.getStore?.().graph.hitTestDeep(300, 280)?.name)
  expect(await hit()).toBe('far')

  await page.getByRole('button', { name: 'Add 3D effect' }).click()
  await page.getByRole('menuitem', { name: 'Perspective' }).click()
  await page.getByRole('checkbox', { name: 'Preserve 3D' }).click()
  await canvas.waitForRender()
  expect(await hit()).toBe('near')
  await canvas.undo()
  expect(await hit()).toBe('far')
})
