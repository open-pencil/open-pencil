import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import {
  createOverlay,
  createSwitch,
  island,
  setSwitchBehaviour,
  startPreview,
  variantLayerId
} from '#tests/helpers/components/behaviours'
import { selectNode } from '#tests/helpers/components/properties'
import { propertySection } from '#tests/helpers/properties'

const editor = useEditorSetupWithClear('/?test&no-rulers')

/** A previewed overlay of `kind` in its frame: the island, its trigger, and an item of its content. */
async function previewed(
  kind: Parameters<typeof createOverlay>[1],
  options?: Parameters<typeof createOverlay>[2]
) {
  const { frameId } = await createOverlay(editor.page, kind, options)
  await editor.canvas.waitForRender()
  await startPreview(editor.page)
  const screen = island(editor.page, frameId)
  return { screen, trigger: screen.locator('[aria-haspopup]'), apple: screen.getByText('Apple') }
}

test.afterEach(async () => {
  await editor.page.keyboard.press('Escape')
})

test('a popover opens on its trigger, and closes on Escape and on a press outside it', async () => {
  const { screen, trigger, apple } = await previewed('popover')
  // A trigger drawn as a frame is a button to assistive technology.
  await expect(screen.getByRole('button', { name: 'Pick a fruit' })).toHaveAttribute(
    'aria-haspopup',
    'dialog'
  )
  await expect(apple).toBeHidden()
  await trigger.click()
  await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  await expect(apple).toBeVisible()
  await editor.page.keyboard.press('Escape')
  await expect(apple).toBeHidden()
  await trigger.click()
  await expect(apple).toBeVisible()
  // The frame around it, away from the trigger and the content.
  await screen.click({ position: { x: 380, y: 220 } })
  await expect(apple).toBeHidden()
})

test('a tooltip shows while its trigger is hovered', async () => {
  const { trigger, apple } = await previewed('tooltip')
  await trigger.hover()
  await expect(apple).toBeVisible()
  // The open tooltip describes its trigger.
  await expect(trigger).toHaveAccessibleDescription(/Apple/)
  await editor.page.mouse.move(0, 0)
  await expect(apple).toBeHidden()
})

test('Escape closes a tooltip the pointer opened, and stays in preview', async () => {
  const { trigger, apple } = await previewed('tooltip')
  await trigger.hover()
  await expect(apple).toBeVisible()
  await editor.page.keyboard.press('Escape')
  await expect(apple).toBeHidden()
  await expect(trigger).toBeVisible()
})

test('a tooltip focus opened stays open when the pointer leaves', async () => {
  const { trigger, apple } = await previewed('tooltip')
  await trigger.hover()
  await trigger.focus()
  await expect(apple).toBeVisible()
  await editor.page.mouse.move(0, 0)
  await expect(apple).toBeVisible()
  await trigger.blur()
  await expect(apple).toBeHidden()
})

test('a select takes the item chosen in it as the value its trigger shows', async () => {
  const { trigger, apple } = await previewed('select')
  await expect(trigger).toContainText('Pick a fruit')
  await trigger.click()
  await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  // A heading in the list is not an item: pressing it chooses nothing.
  await trigger.locator('xpath=..').getByText('Fruits').click()
  await expect(trigger).toContainText('Pick a fruit')
  await expect(apple).toBeVisible()
  await trigger.locator('xpath=..').getByRole('option', { name: 'Banana' }).click()
  await expect(trigger).toContainText('Banana')
  await expect(apple).toBeHidden()
})

test('the keyboard opens a select on its first item, moves among items, and chooses one', async () => {
  const { screen, trigger } = await previewed('select')
  await trigger.focus()
  await editor.page.keyboard.press('ArrowDown')
  const apple = screen.getByRole('option', { name: 'Apple' })
  await expect(apple).toBeFocused()
  await editor.page.keyboard.press('ArrowDown')
  await expect(screen.getByRole('option', { name: 'Banana' })).toBeFocused()
  await editor.page.keyboard.press('Enter')
  await expect(trigger).toContainText('Banana')
  await expect(trigger).toBeFocused()
})

test('the arrows leave a popover closed; only lists open on them', async () => {
  const { trigger, apple } = await previewed('popover')
  await trigger.focus()
  await editor.page.keyboard.press('ArrowDown')
  await expect(apple).toBeHidden()
  await editor.page.keyboard.press('Enter')
  await expect(apple).toBeVisible()
})

test('a hover card stays open while focus is in its content', async () => {
  const { trigger, apple } = await previewed('hoverCard')
  await trigger.focus()
  await expect(apple).toBeVisible()
  // Focus moves into the content, as Tab to a link in it would.
  await apple.evaluate((layer) => {
    if (!(layer instanceof HTMLElement)) throw new Error('No layer')
    layer.tabIndex = -1
    layer.focus()
  })
  // Past the hover card's close delay.
  await editor.page.waitForTimeout(400)
  await expect(apple).toBeVisible()
})

test('a dropdown menu closes when an item is chosen', async () => {
  const { screen, trigger, apple } = await previewed('dropdownMenu')
  await trigger.click()
  await expect(screen.getByRole('menu')).toBeVisible()
  await apple.click()
  await expect(apple).toBeHidden()
})

test("a menu's label and separator are no items: the keys pass them, and a press chooses nothing", async () => {
  const { screen, trigger } = await previewed('dropdownMenu')
  await trigger.focus()
  await editor.page.keyboard.press('ArrowDown')
  await expect(screen.getByRole('menuitem', { name: 'Apple' })).toBeFocused()
  await expect(screen.getByRole('menuitem')).toHaveCount(2)
  await expect(screen.getByRole('separator')).toHaveCount(1)
  await screen.getByText('Fruits').click()
  await expect(screen.getByRole('menu')).toBeVisible()
})

test("a layer's Role in a menu makes it a label that preview never offers, in one undo step", async () => {
  const { frameId } = await createOverlay(editor.page, 'dropdownMenu')
  // Apple in the open variant's content, which preview shows while the menu is open.
  const appleId = await variantLayerId(editor.page, 'Open=On', 'Apple')
  await selectNode(editor.page, appleId)
  const role = propertySection(editor.page, 'Behaviour').getByRole('combobox', { name: 'Role' })
  await expect(role).toHaveText(/Item/)
  await role.click()
  await editor.page.getByRole('option', { name: 'Label' }).click()
  await expect(role).toHaveText(/Label/)

  await editor.canvas.waitForRender()
  await startPreview(editor.page)
  const screen = island(editor.page, frameId)
  await screen.locator('[aria-haspopup]').click()
  await expect(screen.getByRole('menuitem')).toHaveCount(1)
  await expect(screen.getByRole('menuitem', { name: 'Banana' })).toBeVisible()
  await editor.page.keyboard.press('Escape')
  await editor.page.keyboard.press('Escape')

  await editor.page.keyboard.press('ControlOrMeta+z')
  await expect(role).toHaveText(/Item/)
})

test('a dialog dims its frame behind it while open, and Escape closes it', async () => {
  const { screen, trigger, apple } = await previewed('dialog')
  const backdrop = screen.locator('[data-island-backdrop]')
  await expect(backdrop).toHaveCount(0)
  await trigger.click()
  await expect(screen.getByRole('dialog', { name: 'Fruits' })).toBeVisible()
  await expect(backdrop).toHaveCount(1)
  await expect(apple).toBeVisible()
  await editor.page.keyboard.press('Escape')
  await expect(backdrop).toHaveCount(0)
  await expect(apple).toBeHidden()
})

test('Escape closes a select open in a dialog, and leaves the dialog open', async () => {
  const select = await createOverlay(editor.page, 'select')
  // The dialog's content, and the select in it, are drawn only in its Open variant: the select
  // is found where the dialog shows open.
  const dialog = await createOverlay(editor.page, 'dialog', { openOnly: true })
  await editor.page.evaluate(
    ({ selectFrame, dialogFrame }) => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('OpenPencil store not initialized')
      const { graph } = store
      const mainOf = (frame: string) => {
        const [instance] = graph.getChildren(frame)
        const main = instance && graph.getNode(instance.componentId ?? '')
        if (!main) throw new Error('No instance')
        return main
      }
      const closedSelect = mainOf(selectFrame)
      const dialogSet = graph.getNode(mainOf(dialogFrame).parentId ?? '')
      if (!dialogSet) throw new Error('No dialog set')
      for (const variant of graph.getChildren(dialogSet.id)) {
        const content = graph.getChildren(variant.id).find((child) => child.name === 'Content')
        if (content) graph.createInstance(closedSelect.id, content.id)
      }
      graph.deleteNode(selectFrame)
    },
    { selectFrame: select.frameId, dialogFrame: dialog.frameId }
  )
  await editor.canvas.waitForRender()
  await startPreview(editor.page)
  const screen = island(editor.page, dialog.frameId)
  await screen.locator('[aria-haspopup="dialog"]').click()
  await expect(screen.getByRole('dialog')).toBeVisible()
  await screen.locator('[aria-haspopup="listbox"]').click()
  await expect(screen.getByRole('listbox')).toBeVisible()
  await editor.page.keyboard.press('Escape')
  await expect(screen.getByRole('listbox')).toBeHidden()
  await expect(screen.getByRole('dialog')).toBeVisible()
  await editor.page.keyboard.press('Escape')
  await expect(screen.getByRole('dialog')).toBeHidden()
})

test("a menu whose content only its Open variant draws lists that content's items", async () => {
  const { screen, trigger } = await previewed('dropdownMenu', { openOnly: true })
  await trigger.focus()
  await editor.page.keyboard.press('ArrowDown')
  await expect(screen.getByRole('menuitem', { name: 'Apple' })).toBeFocused()
  await expect(screen.getByRole('menuitem')).toHaveCount(2)
  await expect(screen.getByRole('separator')).toHaveCount(1)
  await editor.page.keyboard.press('ArrowDown')
  await editor.page.keyboard.press('Enter')
  await expect(screen.getByRole('menu')).toBeHidden()
})

test('a select whose content only its Open variant draws takes the item chosen in it', async () => {
  const { screen, trigger } = await previewed('select', { openOnly: true })
  await trigger.click()
  await screen.getByRole('option', { name: 'Banana' }).click()
  await expect(trigger).toContainText('Banana')
  await expect(screen.getByRole('listbox')).toBeHidden()
})

test("a switch only a popover's Open variant draws in its content works while it is open", async () => {
  const toggle = await createSwitch(editor.page)
  await setSwitchBehaviour(editor.page, toggle.setId)
  const { frameId } = await createOverlay(editor.page, 'popover', { openOnly: true })
  // The switch is in the open content alone, not on the page.
  await editor.page.evaluate(
    ({ offId, instanceId }) => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('OpenPencil store not initialized')
      const { graph } = store
      const content = [...graph.getAllNodes()].find(
        (node) =>
          node.name === 'Content' &&
          graph.closest(node.id, (each) => each.type === 'COMPONENT')?.name === 'Open=On'
      )
      if (!content) throw new Error('No open content')
      graph.createInstance(offId, content.id, { name: 'Wifi' })
      graph.deleteNode(instanceId)
    },
    { offId: toggle.offId, instanceId: toggle.instanceId }
  )
  await editor.canvas.waitForRender()
  await startPreview(editor.page)
  const screen = island(editor.page, frameId)
  await screen.locator('[aria-haspopup]').click()
  const control = screen.getByRole('switch')
  await expect(control).toHaveAttribute('aria-checked', 'false')
  await control.click()
  await expect(control).toHaveAttribute('aria-checked', 'true')
  // It keeps its state while the popover closes and opens again.
  await editor.page.keyboard.press('Escape')
  await expect(control).toBeHidden()
  await screen.locator('[aria-haspopup]').click()
  await expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true')
})
