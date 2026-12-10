import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { cachedCoverDriver } from '#tests/helpers/canvas/cached-cover/driver'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')

test('the Home card cover composed from shown tiles matches the page', async () => {
  const driver = cachedCoverDriver(() => editor.page)
  await driver.show()

  const cover = await driver.coverFromTiles()

  editor.canvas.assertNoErrors()
  expect(cover).toMatchSnapshot('cached-tile-cover.png')
})
