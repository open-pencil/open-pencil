import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import {
  activeDocumentName,
  addComponent,
  enableLibrary,
  goToMainComponent,
  newDocument,
  publishLibraryFile,
  selectionInDocument
} from '#tests/helpers/libraries/documents'
import { getSelectedNode } from '#tests/helpers/store'

test('go to main component opens the library’s own file at the component, from a new file too', async ({
  page
}) => {
  const canvas = new CanvasHelper(page)
  await page.goto('/?test')
  await canvas.waitForInit()
  await addComponent(page, 'Badge')
  await publishLibraryFile(page, 'main-kit.fig', 'main-kit', 'Main kit')
  const library = await activeDocumentName(page)

  // A file created empty, never opened from disk.
  await newDocument(page)
  await enableLibrary(page, 'Main kit')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'List view' }).click()
  await page
    .getByTestId('asset-item')
    .filter({ hasText: 'Badge' })
    .getByTestId('asset-insert')
    .click()
  await expect.poll(async () => (await getSelectedNode(page))?.type).toBe('INSTANCE')

  await goToMainComponent(page)
  await expect
    .poll(() => selectionInDocument(page))
    .toEqual({ document: library, selected: { name: 'Badge', type: 'COMPONENT', copy: false } })
})
