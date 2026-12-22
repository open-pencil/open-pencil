import { expectDefined } from '@open-pencil/test-support/assert'

import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import type * as BoundSizeScene from '#tests/helpers/canvas/bound-size/scene'
import { pageScene } from '#tests/helpers/canvas/page-scene'
import { selectNode } from '#tests/helpers/components/properties'
import { propertyField, propertySection } from '#tests/helpers/properties'
import { getNodeById, getSelectedNode } from '#tests/helpers/store'

const editor = useEditorSetup()

function xField() {
  return propertyField(editor.page, 'x')
}

async function editField(field: ReturnType<typeof xField>) {
  await field.click()
  return field.getByRole('spinbutton', { name: 'X Axis' })
}

async function numericFieldValue(field: ReturnType<typeof xField>): Promise<number> {
  return Number(expectDefined(await field.getAttribute('aria-valuenow'), 'field value'))
}

test.beforeEach(async () => {
  await editor.canvas.clearCanvas()
  await editor.canvas.drawRect(120, 100, 80, 80)
})

test('NumberField commits arithmetic and relative expressions', async () => {
  const field = xField()
  const before = await numericFieldValue(field)

  let input = await editField(field)
  await expect(field).not.toHaveAttribute('role')
  await expect(input).toHaveAttribute('role', 'spinbutton')
  await expect(input).toHaveAttribute('aria-label', 'X Axis')
  await expect(field.getByRole('spinbutton')).toHaveCount(1)
  await input.fill('*2')
  await input.press('Enter')
  await editor.canvas.waitForRender()
  expect((await getSelectedNode(editor.page))?.x).toBe(before * 2)

  input = await editField(field)
  await input.press('ArrowRight')
  await input.pressSequentially('+10')
  await input.press('Enter')
  await editor.canvas.waitForRender()
  expect((await getSelectedNode(editor.page))?.x).toBe(before * 2 + 10)
  await expect(field).toHaveAttribute('aria-valuenow', String(before * 2 + 10))
  editor.canvas.assertNoErrors()
})

test('NumberField reads a leading minus as the sign of the number', async () => {
  const field = xField()
  for (const typed of ['-18', '-20']) {
    const input = await editField(field)
    await input.fill(typed)
    await input.press('Enter')
    await editor.canvas.waitForRender()
    expect((await getSelectedNode(editor.page))?.x).toBe(Number(typed))
  }

  // Stepping and leaving a negative value keep it as it reads.
  const input = await editField(field)
  await input.press('ArrowUp')
  await input.press('Enter')
  await editor.canvas.waitForRender()
  expect((await getSelectedNode(editor.page))?.x).toBe(-19)
  editor.canvas.assertNoErrors()
})

test('NumberField invalid input and Escape restore the previous value', async () => {
  const field = xField()
  // Cancellation restores the exact graph coordinate, not its rounded display value.
  const before = expectDefined((await getSelectedNode(editor.page))?.x, 'original x')

  let input = await editField(field)
  await input.fill('77')
  await editor.canvas.waitForRender()
  expect((await getSelectedNode(editor.page))?.x).toBe(77)
  await input.press('Escape')
  await editor.canvas.waitForRender()
  expect((await getSelectedNode(editor.page))?.x).toBe(before)

  // A number too large to hold never reaches the layer, even while it is typed.
  input = await editField(field)
  await input.fill('1e309')
  await editor.canvas.waitForRender()
  expect((await getSelectedNode(editor.page))?.x).toBe(before)
  await input.press('Enter')

  input = await editField(field)
  await input.fill('constructor')
  await input.press('Enter')
  await editor.canvas.waitForRender()
  expect((await getSelectedNode(editor.page))?.x).toBe(before)
  await expect(field).not.toHaveAttribute('data-editing')
  editor.canvas.assertNoErrors()
})

test('NumberField Arrow keys honor Shift and Alt multipliers', async () => {
  const field = xField()
  const before = await numericFieldValue(field)
  const input = await editField(field)

  await input.press('ArrowUp')
  await input.press('Shift+ArrowUp')
  await input.press('Alt+ArrowDown')
  await input.press('Enter')
  await editor.canvas.waitForRender()

  expect((await getSelectedNode(editor.page))?.x).toBe(before + 10.9)
  editor.canvas.assertNoErrors()
})

test('mixed numeric edits cancel per-node values and commit zero in one undo step', async () => {
  await editor.canvas.drawRect(300, 100, 80, 80)
  await editor.canvas.selectAll()
  const values = () =>
    editor.page.evaluate(() =>
      window.openPencil
        ?.getStore?.()
        .getSelectedNodes()
        .map((node) => node.x)
    )
  const original = await values()
  let input = await editField(xField())
  await input.fill('77')
  expect(await values()).toEqual([77, 77])
  await input.press('Escape')
  expect(await values()).toEqual(original)
  input = await editField(xField())
  await input.fill('0')
  await input.press('Enter')
  expect(await values()).toEqual([0, 0])
  await editor.page.evaluate(() => window.openPencil?.getStore?.().undoAction())
  expect(await values()).toEqual(original)
})

test('NumberField exposes mixed state through canonical data attributes', async () => {
  await editor.canvas.drawRect(300, 100, 80, 80)
  await editor.canvas.selectAll()
  await editor.canvas.waitForRender()

  await expect(xField()).toHaveAttribute('data-mixed')
  await expect(xField()).not.toHaveAttribute('aria-valuenow')
  editor.canvas.assertNoErrors()
})

test('an untouched bound size sends nothing, and the next layer still takes a typed size', async () => {
  const ids = await pageScene<typeof BoundSizeScene>(
    () => editor.page,
    '/tests/helpers/canvas/bound-size/scene.ts'
  ).build('createBoundSizeScene')
  const width = () => editor.page.getByRole('spinbutton', { name: 'Width', exact: true })
  const widthOf = async (id: string) => (await getNodeById(editor.page, id))?.width

  await selectNode(editor.page, ids.remote)
  // The panel gives the field the rounded width, 100; the bound field begins from 100.4.
  await expect(width()).toHaveAttribute('aria-valuenow', '100.4')
  await width().focus()
  await expect(propertyField(editor.page, 'width')).toHaveAttribute('data-editing')
  await width().blur()
  await expect(propertyField(editor.page, 'width')).not.toHaveAttribute('data-editing')
  expect(await widthOf(ids.remote)).toBe(100.4)

  await selectNode(editor.page, ids.frame)
  await expect(width()).toHaveAttribute('aria-valuenow', '100')
  await width().focus()
  await width().fill('150')
  await width().press('Enter')
  await editor.canvas.waitForRender()
  expect([await widthOf(ids.frame), await widthOf(ids.bar)]).toEqual([150, 70])
  editor.canvas.assertNoErrors()
})

test('NumberField keeps the unit after the number and the caret after a press past the text', async () => {
  const field = propertyField(editor.page, 'opacity').first()
  const unitGap = () =>
    field.evaluate((root) => {
      const text = root.querySelector('input') ?? root.querySelector('[data-slot=number]')
      const unit = root.querySelector('[data-slot=unit]')
      if (!text || !unit) throw new Error('Opacity text or unit missing')
      return unit.getBoundingClientRect().left - text.getBoundingClientRect().right
    })
  // At rest and while editing, the unit follows the digits whatever their count.
  expect(Math.abs(await unitGap())).toBeLessThan(3)

  await field.click()
  const input = field.getByRole('spinbutton', { name: 'Opacity' })
  await expect(input).toBeFocused()
  expect(Math.abs(await unitGap())).toBeLessThan(3)

  // A press on the empty end of the field keeps editing and appends rather than replaces.
  const box = expectDefined(await field.boundingBox(), 'opacity field bounds')
  await editor.page.mouse.click(box.x + box.width - 30, box.y + box.height / 2)
  await expect(input).toBeFocused()
  await editor.page.keyboard.type('0')
  await expect(input).toHaveValue('1000')
  await input.press('Escape')
  editor.canvas.assertNoErrors()
})

/** Presses the field and drags it sideways, still holding the button. */
async function pressAndDrag(field: ReturnType<typeof xField>, dx = 18) {
  const { page } = editor
  await field.scrollIntoViewIfNeeded()
  const box = expectDefined(await field.boundingBox(), 'field bounds')
  const x = box.x + box.width / 4
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y, { steps: 6 })
  await expect(field).toHaveAttribute('data-scrubbing', '')
}

test('Escape cancels a number field drag without clearing the layer selection', async () => {
  const { page, canvas } = editor
  const field = xField()
  const before = expectDefined(await getSelectedNode(page), 'selected layer')
  await pressAndDrag(field)
  await expect(field).not.toHaveAttribute('aria-valuenow', String(before.x))
  // Held down, the key repeats; none of them reach the canvas.
  await page.keyboard.down('Escape')
  await expect(field).not.toHaveAttribute('data-scrubbing')
  await page.keyboard.down('Escape')
  await page.keyboard.up('Escape')
  await page.mouse.up()
  await canvas.waitForRender()
  const after = await getSelectedNode(page)
  expect(after?.id).toBe(before.id)
  expect(after?.x).toBe(before.x)

  // Once let go, the next Escape is the canvas's again.
  await page.keyboard.press('Escape')
  expect(await getSelectedNode(page)).toBeNull()
  canvas.assertNoErrors()
})

test('Escape during a drag puts back each layer of a mixed selection', async () => {
  const { page, canvas } = editor
  const ids = await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const pageId = store.state.currentPageId
    const nodes = [
      { x: 100, opacity: 0.8, cornerRadius: 4, strokeMiterLimit: 4 },
      { x: 250, opacity: 0.4, cornerRadius: 12, strokeMiterLimit: 8 },
      { x: 480, opacity: 0.6, cornerRadius: 0, strokeMiterLimit: 6 }
    ].map((values) =>
      store.graph.createNode('RECTANGLE', pageId, { y: 300, width: 80, height: 80, ...values })
    )
    store.undo.clear()
    store.select(nodes.map((node) => node.id))
    return nodes.map((node) => node.id)
  })
  const read = () =>
    page.evaluate((nodeIds) => {
      const store = window.openPencil?.getStore?.()
      return {
        canUndo: store?.undo.canUndo,
        layers: nodeIds.map((id) => {
          const node = store?.graph.getNode(id)
          return [node?.x, node?.opacity, node?.cornerRadius]
        })
      }
    }, ids)
  const before = await read()
  const appearance = propertySection(page, 'Appearance')
  for (const field of [
    appearance.locator('[data-property="opacity"]'),
    propertyField(page, 'cornerRadius'),
    propertyField(page, 'selection-spacing')
  ]) {
    await expect(field).toHaveAttribute('data-mixed')
    await pressAndDrag(field)
    expect((await read()).layers).not.toEqual(before.layers)
    // The field follows the drag, so it shows the one value the layers now share.
    await expect(field).toHaveAttribute('aria-valuenow')
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await canvas.waitForRender()
    expect(await read()).toEqual(before)
  }
  canvas.assertNoErrors()
})

test('Escape during a text field drag keeps the text style', async () => {
  const { page, canvas } = editor
  const id = await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const text = store.graph.createNode('TEXT', store.state.currentPageId, {
      text: 'Styled',
      fontSize: 20,
      width: 100,
      height: 24,
      textStyleId: 'linked-style'
    })
    store.select([text.id])
    store.undo.clear()
    return text.id
  })
  const read = () =>
    page.evaluate((nodeId) => {
      const node = window.openPencil?.getStore?.().graph.getNode(nodeId)
      return {
        fontSize: node?.fontSize,
        paragraphSpacing: node?.paragraphSpacing,
        textStyleId: node?.textStyleId,
        canUndo: window.openPencil?.getStore?.().undo.canUndo
      }
    }, id)
  const before = await read()
  for (const [property, key] of [
    ['fontSize', 'fontSize'],
    ['paragraph-spacing', 'paragraphSpacing']
  ] as const) {
    const field = propertyField(page, property)
    await pressAndDrag(field)
    const dragged = await read()
    expect(dragged[key]).not.toBe(before[key])
    await expect(field).toHaveAttribute('aria-valuenow', String(dragged[key]))
    expect(dragged.textStyleId).toBeNull()
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await canvas.waitForRender()
    expect(await read()).toEqual(before)
    await expect(field).toHaveAttribute('aria-valuenow', String(before[key]))
  }
  canvas.assertNoErrors()
})

test('spacing dragged until the layers overlap keeps its field and is one undo step', async () => {
  const { page, canvas } = editor
  const ids = await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const nodes = [100, 185, 270].map((x) =>
      store.graph.createNode('RECTANGLE', store.state.currentPageId, {
        x,
        y: 300,
        width: 80,
        height: 80
      })
    )
    store.undo.clear()
    store.select(nodes.map((node) => node.id))
    return nodes.map((node) => node.id)
  })
  const xs = () =>
    page.evaluate(
      (nodeIds) => nodeIds.map((id) => window.openPencil?.getStore?.().graph.getNode(id)?.x),
      ids
    )
  const field = propertyField(page, 'selection-spacing')
  await expect(field).toHaveAttribute('aria-valuenow', '5')
  await pressAndDrag(field, -18)
  await expect(field).toHaveAttribute('aria-valuenow', '-13')
  expect(await xs()).toEqual([100, 167, 234])
  await page.mouse.up()
  await canvas.waitForRender()
  expect(await xs()).toEqual([100, 167, 234])
  await canvas.undo()
  expect(await xs()).toEqual([100, 185, 270])
  canvas.assertNoErrors()
})
