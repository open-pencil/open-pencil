import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { propertySection } from '#tests/helpers/properties'

const editor = useEditorSetupWithClear()

const SHADOW = {
  type: 'DROP_SHADOW',
  color: { r: 0, g: 0, b: 0, a: 0.25 },
  offset: { x: 0, y: 4 },
  radius: 4,
  spread: 0,
  visible: true
} as const

/** The types of the selected layer's effects, in order. */
function selectedEffects() {
  return editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    const [id] = store?.state.selectedIds ?? []
    const node = id ? store?.graph.getNode(id) : undefined
    return (node?.effects ?? []).map((effect) => effect.type)
  })
}

test('a layer’s Shader effects are rows of their own, after its other effects', async () => {
  await editor.page.evaluate((shadow) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const node = store.graph.createNode('RECTANGLE', store.state.currentPageId, {
      name: 'Card',
      width: 120,
      height: 80,
      effects: [shadow, { ...shadow }, { ...shadow }]
    })
    store.select([node.id])
  }, SHADOW)
  const effects = propertySection(editor.page, 'Effects')
  const shaders = editor.page.getByTestId('shader-effect-rows')
  await expect(shaders).toHaveCount(0)

  // Each row switched to Shader moves under the Shader effects heading as a row of its own.
  for (const remaining of [2, 1]) {
    await effects.locator('[data-property="effect-type"]').first().click()
    await editor.page.getByRole('option', { name: 'Shader', exact: true }).click()
    await expect(effects.locator('[data-property="effect-type"]')).toHaveCount(remaining)
  }
  await expect(shaders.locator('[data-shader-effect]')).toHaveCount(2)
  expect(await selectedEffects()).toEqual(['SHADER', 'SHADER', 'DROP_SHADOW'])

  await shaders
    .locator('[data-effect-group]')
    .first()
    .getByRole('button', { name: 'Remove effect' })
    .click()
  await expect(shaders.locator('[data-shader-effect]')).toHaveCount(1)
  expect(await selectedEffects()).toEqual(['SHADER', 'DROP_SHADOW'])
})
