import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { savedGlyphStatusDriver } from '#tests/helpers/fonts/saved-glyph-status'

const editor = useEditorSetupWithClear('/?test')
const scene = savedGlyphStatusDriver(() => editor.page)

test('a missing face its saved glyphs still draw reads as saved until the text is edited', async () => {
  await scene.show()
  await expect(scene.banner()).toHaveAttribute('data-tone', 'info')

  await scene.startEditingFirstText()
  await expect(scene.banner()).toHaveAttribute('data-tone', 'warning')
  await scene.stopEditing()
  await expect(scene.banner()).toHaveAttribute('data-tone', 'info')

  await scene.startEditingFirstText()
  await scene.type('!')
  await scene.stopEditing()
  await expect(scene.banner()).toHaveAttribute('data-tone', 'warning')
  await expect(scene.issues()).toBeHidden()
  await scene.expandIssues()
  await expect(scene.issues()).toBeVisible()
})
