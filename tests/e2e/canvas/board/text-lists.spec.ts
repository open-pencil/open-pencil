import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { boardDriver } from '#tests/helpers/canvas/board-driver'
import { stickyDriver } from '#tests/helpers/canvas/sticky-driver'

const editor = useEditorSetupWithClear()
const board = boardDriver(() => editor.page)
const sticky = stickyDriver(() => editor.page)

test.beforeEach(async () => {
  await editor.page.keyboard.press('Escape')
  await board.open()
  await sticky.showOrigin()
})

test.afterEach(() => board.close())

/** Types `typed` as a board text's whole words, from its start. */
async function typeIntoText(typed: string) {
  await board.addSelected('TEXT', 40, 40, 240, 40)
  await editor.page.keyboard.press('Enter')
  await editor.page.keyboard.type(typed)
}

test('`[ ] ` starts a checklist on a board, and Enter goes on with another item', async () => {
  await typeIntoText('[ ] Buy milk')
  await editor.page.keyboard.press('Enter')
  await editor.page.keyboard.type('Eggs')
  await expect
    .poll(() => board.editedText())
    .toEqual({
      text: 'Buy milk\nEggs',
      paragraphs: [
        { listType: 'CHECKLIST', indentation: 1 },
        { listType: 'CHECKLIST', indentation: 1 }
      ]
    })
})

test('`[x] ` starts a ticked item, and `- ` and `1. ` start bulleted and numbered lists', async () => {
  await typeIntoText('[x] Done')
  await expect
    .poll(() => board.editedText())
    .toEqual({
      text: 'Done',
      paragraphs: [{ listType: 'CHECKLIST', indentation: 1, checked: true }]
    })
  await editor.page.keyboard.press('Escape')
  await editor.page.keyboard.press('Escape')

  await typeIntoText('- one')
  await expect
    .poll(async () => (await board.editedText()).paragraphs)
    .toEqual([{ listType: 'UNORDERED', indentation: 1 }])
  await editor.page.keyboard.press('Escape')
  await editor.page.keyboard.press('Escape')

  await typeIntoText('1. first')
  await expect
    .poll(async () => (await board.editedText()).paragraphs)
    .toEqual([{ listType: 'ORDERED', indentation: 1 }])
})

test('a click ticks a box hung outside its text', async () => {
  const id = await board.addChecklist(100, 100, true)
  // The panels a design shows close as the board opens, which moves the view once more, so the
  // origin is shown again until it stays where it was put.
  const origin = sticky.point(0, 0)
  await expect
    .poll(async () => {
      await sticky.showOrigin()
      await editor.canvas.waitForRender()
      return board.pan()
    })
    .toEqual(origin)
  // The first box hangs left of the text, half an indent before its words, on its first line.
  const box = sticky.point(100 - 12, 100 + 10)
  await editor.canvas.click(box.x, box.y)
  await expect.poll(() => board.ticks(id)).toEqual([true, false])
})
