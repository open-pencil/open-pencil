import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import { deckDriver } from '#tests/helpers/canvas/deck-driver'

const editor = useEditorSetup('/?test&no-chrome')
const deck = deckDriver(() => editor.page)

test.afterEach(() => deck.close())

test('Slide view shows only its slide, clipped, with the rulers counting from its corner', async () => {
  const [first] = await deck.open([2])
  await deck.addBoxPastRightEdge(first)
  await deck.show(first)
  await deck.place(0.3, 40, 60)
  await editor.canvas.waitForRender()
  editor.canvas.assertNoErrors()
  expect(await editor.canvas.screenshotCanvasRegion(900, 600)).toMatchSnapshot('slide-view.png')
})

test('Grid view numbers its slides and outlines a selected one without handles', async () => {
  const ids = await deck.open([3, 1])
  await deck.show(null)
  await deck.place(0.1, 40, 60)
  await deck.select([ids[1]])
  await editor.canvas.waitForRender()
  editor.canvas.assertNoErrors()
  expect(await editor.canvas.screenshotCanvasRegion(900, 600)).toMatchSnapshot('grid-view.png')
})

test('a presented slide fills the screen on black, clipped, with layers its build holds back hidden', async () => {
  const [first] = await deck.open([2])
  await deck.addBoxPastRightEdge(first)
  await deck.addAnimatedBox(first, 'Held back')
  await deck.present(first)
  await expect(editor.page.getByTestId('slides-presentation')).toHaveScreenshot('presentation.png')
  await deck.stopPresenting()
})

test('a presented slide draws its layers as their timeline has them', async () => {
  // The timeline waits for a trigger, so the slide holds its first keyframes.
  const [first] = await deck.open([1])
  await deck.addTimelineBox(first)
  await deck.present(first)
  await expect(editor.page.getByTestId('slides-presentation')).toHaveScreenshot(
    'presentation-timeline.png'
  )
  await deck.stopPresenting()
})

test('a presented slide draws a trimmed path and a staggered text as their timeline has them', async () => {
  // Held at its start, the line shows the first 40% it travels and the letters wait above.
  const [first] = await deck.open([1])
  await deck.addPresetLayers(first)
  await deck.present(first)
  await expect(editor.page.getByTestId('slides-presentation')).toHaveScreenshot(
    'presentation-presets.png'
  )
  await deck.stopPresenting()
})
