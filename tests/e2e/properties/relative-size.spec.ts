import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { propertyField } from '#tests/helpers/properties'
import { getNodeById } from '#tests/helpers/store'

const editor = useEditorSetupWithClear()

/** A frame 160 wide in one 300 wide, inside a top-level frame 360 wide; returns the inner one. */
async function nestedFrame(): Promise<string> {
  return editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const top = store.createShape('FRAME', 0, 0, 360, 240)
    const middle = store.createShape('FRAME', 20, 20, 300, 200, top)
    const inner = store.createShape('FRAME', 10, 10, 160, 100, middle)
    store.select([inner])
    return inner
  })
}

async function choose(option: string) {
  await propertyField(editor.page, 'width').getByRole('combobox', { name: 'Width' }).click()
  await editor.page.getByRole('option', { name: option, exact: true }).click()
}

test('a relative share reads to two decimals while the layer keeps it exact', async () => {
  const id = await nestedFrame()
  const width = propertyField(editor.page, 'width')

  await choose('Relative')
  await expect(width).toHaveAttribute('aria-valuenow', '53.33')
  await expect(width).toContainText('%')
  const parentShare = (await getNodeById(editor.page, id))?.relativeWidth
  expect(parentShare?.basis).toBe('PARENT')
  expect(parentShare?.percent).toBeCloseTo(160 / 3, 10)

  await choose('Top-level frame')
  await expect(width).toHaveAttribute('aria-valuenow', '44.44')
  await expect(width).toContainText('vw')
  const share = (await getNodeById(editor.page, id))?.relativeWidth
  expect(share?.basis).toBe('VIEWPORT')
  expect(share?.percent).toBeCloseTo(400 / 9, 10)

  // Opening the field and leaving it unedited writes nothing back, not the rounded share.
  await width.click()
  await width.getByRole('spinbutton', { name: 'Width' }).press('Enter')
  expect((await getNodeById(editor.page, id))?.relativeWidth).toEqual(share)
})
