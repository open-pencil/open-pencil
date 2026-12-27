import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { boardDriver } from '#tests/helpers/canvas/board-driver'
import { connectorDriver } from '#tests/helpers/canvas/connector-driver'
import { getEditingTextId, getNodeById } from '#tests/helpers/store'
import { toolbarToolTestId } from '#tests/helpers/test-ids'

const editor = useEditorSetupWithClear()
const board = boardDriver(() => editor.page)
const connectors = connectorDriver(() => editor.page)

let ids: Record<string, string> = {}

test.beforeEach(async () => {
  await editor.page.keyboard.press('Escape')
  await connectors.showOrigin()
  ids = await connectors.addBoxes([
    { name: 'A', x: 0, y: 0, width: 200, height: 200 },
    { name: 'B', x: 500, y: 100, width: 200, height: 200 }
  ])
})

async function drag(from: [number, number], to: [number, number]) {
  const start = connectors.point(...from)
  const end = connectors.point(...to)
  await editor.canvas.drag(start.x, start.y, end.x, end.y, 12)
  await editor.canvas.waitForRender()
}

/** Types `label` once the connector's label is open for typing, then closes it. */
async function typeLabel(label: string) {
  await expect.poll(() => getEditingTextId(editor.page)).not.toBeNull()
  await editor.page.keyboard.type(label)
  await editor.page.keyboard.press('Escape')
  await editor.canvas.waitForRender()
}

async function lastConnector() {
  const connector = (await connectors.connectors()).at(-1)
  if (!connector) throw new Error('Missing connector')
  return connector
}

test('the toolbar keeps the connector tool hidden', async () => {
  await expect(editor.page.getByTestId(toolbarToolTestId('CONNECTOR'))).toHaveCount(0)
})

test('the connector tool joins the layers a drag starts and ends on, and stays picked', async () => {
  await connectors.showTool()
  await connectors.pickTool()
  await drag([100, 100], [600, 200])
  const connector = await lastConnector()
  expect(connector.start).toMatchObject({ nodeId: ids.A, magnet: 'AUTO' })
  expect(connector.end).toMatchObject({ nodeId: ids.B, magnet: 'AUTO' })
  expect((await connectors.focus()).tool).toBe('CONNECTOR')
})

test('hovering a layer with the tool outlines it with its magnets', async () => {
  await connectors.showTool()
  await connectors.pickTool()
  const point = connectors.point(30, 100)
  await editor.canvas.hover(point.x, point.y)
  await editor.canvas.waitForRender()
  expect((await connectors.focus()).target).toEqual({ nodeId: ids.A, magnet: 'LEFT' })
})

test('a selected connector’s end drags to another layer', async () => {
  await connectors.showTool()
  await connectors.pickTool()
  await drag([100, 100], [400, 450])
  const drawn = await lastConnector()
  expect(drawn.end?.nodeId).toBeNull()
  await editor.page.keyboard.press('v')
  await connectors.select(drawn.id)

  // The free end sits where the drag ended; its handle is dragged from there.
  const { x, y } = drawn.end?.position ?? { x: 0, y: 0 }
  await drag([x, y], [600, 200])
  expect((await lastConnector()).end).toMatchObject({ nodeId: ids.B })
})

test('Escape while dragging a connector end puts it back', async () => {
  await connectors.showTool()
  await connectors.pickTool()
  await drag([100, 100], [400, 450])
  const drawn = await lastConnector()
  await editor.page.keyboard.press('v')
  await connectors.select(drawn.id)
  const box = await editor.canvas.canvas.boundingBox()
  if (!box) throw new Error('Missing canvas')
  const { x, y } = drawn.end?.position ?? { x: 0, y: 0 }
  const from = connectors.point(x, y)
  const to = connectors.point(600, 200)
  await editor.page.mouse.move(box.x + from.x, box.y + from.y)
  await editor.page.mouse.down()
  await editor.page.mouse.move(box.x + to.x, box.y + to.y, { steps: 8 })
  await editor.page.keyboard.press('Escape')
  await editor.page.mouse.up()
  await editor.canvas.waitForRender()
  expect((await lastConnector()).end).toEqual(drawn.end)
})

test('Enter on a selected connector types its label', async () => {
  await connectors.showTool()
  await connectors.pickTool()
  await drag([100, 100], [600, 200])
  await editor.page.keyboard.press('v')
  const connector = await lastConnector()
  await connectors.select(connector.id)
  await editor.page.keyboard.press('Enter')
  await typeLabel('Next')
  expect((await lastConnector()).label).toBe('Next')
})

test('double-clicking a connector types its label', async () => {
  await connectors.showTool()
  await connectors.pickTool()
  await drag([100, 100], [600, 200])
  await editor.page.keyboard.press('v')
  const connector = await lastConnector()
  const point = await connectors.linePoint(connector.id)
  const at = connectors.point(point.x, point.y)
  const box = await editor.canvas.canvas.boundingBox()
  if (!box) throw new Error('Missing canvas')
  await editor.page.mouse.dblclick(box.x + at.x, box.y + at.y)
  await typeLabel('Next')
  expect((await lastConnector()).label).toBe('Next')
})

test('the Connector section sets the line type and end caps', async () => {
  await connectors.showTool()
  await connectors.pickTool()
  await drag([100, 100], [600, 200])
  await editor.page.keyboard.press('v')
  const connector = await lastConnector()
  await connectors.select(connector.id)
  const section = editor.page.getByRole('region', { name: 'Connector' })
  await section.getByRole('combobox', { name: 'Line' }).click()
  await editor.page.getByRole('option', { name: 'Curved' }).click()
  await section.getByRole('combobox', { name: 'End point' }).click()
  await editor.page.getByRole('option', { name: 'Circle arrow' }).click()
  expect(await connectors.style(connector.id)).toEqual({
    line: 'CURVED',
    startCap: 'NONE',
    endCap: 'CIRCLE_FILLED'
  })
})

test("the Connector section draws the line in FigJam's palette, thick, and dashed", async () => {
  await connectors.showTool()
  await connectors.pickTool()
  await drag([100, 100], [600, 200])
  await editor.page.keyboard.press('v')
  const connector = await lastConnector()
  await connectors.select(connector.id)
  const section = editor.page.getByRole('region', { name: 'Connector' })
  await section
    .getByRole('radiogroup', { name: 'Color' })
    .getByRole('radio', { name: 'Blue', exact: true })
    .click()
  await section.locator('[data-property="connector-dashed"]').click()
  await section.locator('[data-property="connector-thick"]').click()
  await expect(section.locator('[data-property="connector-thick"]')).toHaveAttribute(
    'aria-pressed',
    'true'
  )
  expect(await connectors.lineStroke(connector.id)).toEqual({
    color: '#3dadff',
    weight: 8,
    dash: [40, 24]
  })
})

test('quick-add creates a connected shape on a board and undo removes both', async () => {
  await board.open()
  try {
    await connectors.showOrigin()
    await connectors.select(ids.A)
    await editor.canvas.waitForRender()
    const point = connectors.point(220, 100)
    const box = await editor.canvas.canvas.boundingBox()
    if (!box) throw new Error('Missing canvas')
    await editor.page.mouse.click(box.x + point.x, box.y + point.y)
    await editor.canvas.waitForRender()
    const connector = await lastConnector()
    expect(connector.start?.nodeId).toBe(ids.A)
    const copyId = connector.end?.nodeId
    if (!copyId) throw new Error('Missing connected shape')
    expect(await getNodeById(editor.page, copyId)).toMatchObject({
      type: 'RECTANGLE',
      x: 344,
      y: 0
    })
    await editor.page.keyboard.press('ControlOrMeta+z')
    await editor.canvas.waitForRender()
    expect(await getNodeById(editor.page, connector.id)).toBeNull()
    expect(await getNodeById(editor.page, copyId)).toBeNull()
    expect(await getNodeById(editor.page, ids.A)).not.toBeNull()
  } finally {
    await board.close()
  }
})

test('dragging a quick-add handle on a board connects the selected shape even when its edge is covered', async () => {
  await board.open()
  try {
    await connectors.showOrigin()
    await connectors.addBoxes([{ name: 'Cover', x: 185, y: 50, width: 30, height: 100 }])
    await connectors.select(ids.A)
    await editor.canvas.waitForRender()
    await drag([220, 100], [600, 200])
    const connector = await lastConnector()
    expect(connector.start).toMatchObject({ nodeId: ids.A, magnet: 'RIGHT' })
    expect(connector.end?.nodeId).toBe(ids.B)
  } finally {
    await board.close()
  }
})

test('a quick-add handle follows scrolling under a pointer that stays where it is', async () => {
  await board.open()
  try {
    await connectors.showOrigin()
    await connectors.select(ids.A)
    const point = connectors.point(220, 100)
    const surface = editor.page.getByTestId('canvas-element')
    await editor.canvas.hover(point.x, point.y)
    await expect.poll(connectors.quickAddHover).toMatchObject({ side: 'RIGHT', active: true })
    await expect(surface).toHaveCSS('cursor', 'pointer')
    // The shape's edge comes under the pointer, which resizes it there.
    await editor.page.mouse.wheel(-20, 0)
    await expect.poll(async () => (await connectors.quickAddHover())?.active ?? false).toBe(false)
    await expect(surface).toHaveCSS('cursor', /url/)
    await editor.page.mouse.wheel(0, 200)
    await expect(surface).not.toHaveCSS('cursor', /url/)
    await editor.page.mouse.wheel(0, -200)
    await expect.poll(async () => (await connectors.quickAddHover())?.side).toBe('RIGHT')
    await editor.page.mouse.wheel(20, 0)
    await expect(surface).toHaveCSS('cursor', 'pointer')
    await editor.page.mouse.wheel(0, 200)
    await expect.poll(connectors.quickAddHover).toBeNull()
    await expect(surface).not.toHaveCSS('cursor', 'pointer')
    await editor.page.mouse.wheel(0, -200)
    await expect.poll(connectors.quickAddHover).toMatchObject({ side: 'RIGHT', active: true })
    await expect(surface).toHaveCSS('cursor', 'pointer')
    await editor.page.keyboard.press('Control')
    await editor.canvas.waitForRender()
    await expect(surface).toHaveCSS('cursor', 'pointer')
  } finally {
    await board.close()
  }
})
