import { boxOf, buildScene, layerBox, settle, showPlain } from '#guide-images/app'
import { SCENE_RADIUS, toggle } from '#guide-images/scenes'
import { PANEL_RADIUS, panelClip, picture, type Shot } from '#guide-images/shots/shared'
import type { Page } from '@playwright/test'

const ZOOM = 1.3

const option = (name: string) =>
  `<Select.Item name="${name}" w="fill" px={10} py={6} rounded={6}><Text size={14} color="#18181B">${name}</Text></Select.Item>`

/** A plan select's content, drawn below its trigger and shown only when `open`. */
const planContent = (open: boolean) => `
  <Select.Content name="Content" position="absolute" x={0} y={46} w={200} h="hug" flex="col" p={4} bg="#FFFFFF" stroke="#E4E4E7" rounded={10} shadow="0 6 16 #0000001F" visible={${open}}>
    <Select.Viewport name="Options" w="fill" h="hug" flex="col">
      <Select.Group name="Personal" w="fill" h="hug" flex="col">
        <Select.Label name="Heading" w="fill" px={10} py={4}><Text size={12} weight={600} color="#71717A">Personal</Text></Select.Label>
        ${option('Free')}${option('Pro')}
      </Select.Group>
      <Select.Separator name="Divider" w="fill" h={1} bg="#E4E4E7" />
      ${option('Team')}
    </Select.Viewport>
  </Select.Content>`

const planVariant = (open: boolean) => `
  <Component name="Open=${open ? 'On' : 'Off'}" w={200} h={40}>
    <Select.Trigger name="Trigger" x={0} y={0} w={200} h={40} flex="row" items="center" justify="between" px={12} bg="#FFFFFF" stroke="#D4D4D8" rounded={8}>
      <Text name="Value" size={14} color="#18181B" text={property('Plan', 'Free')} />
      <Vector name="Chevron" d="M4 6l4 4 4-4" w={16} h={16} stroke="#71717A" strokeWidth={1.5} strokeCap="round" strokeJoin="round" />
    </Select.Trigger>${planContent(open)}
  </Component>`

/** A Plan select set, closed and open, and a settings card with an instance of it. */
const plans = () =>
  `<Frame name="Board" w="hug" h="hug" flex="row" gap={48} p={32} items="start" bg="#FFFFFF" rounded={${SCENE_RADIUS}}>
  <Select.Root name="Plan select" open="Open" modelValue="Plan" flex="row" gap={32} p={20} items="start" w={472} h={210}>${planVariant(false)}${planVariant(true)}</Select.Root>
</Frame>`

const row = (label: string, value: string) =>
  `<Frame name="${label}" w="fill" h="hug" flex="row" justify="between"><Text size={13} color="#71717A">${label}</Text><Text size={13} weight={500} color="#18181B">${value}</Text></Frame>`

/** A billing card with a plan select in it, above rows its open list covers. */
const settings = () =>
  `<Frame name="Settings" w={280} h="hug" flex="col" gap={12} p={24} bg="#FFFFFF" rounded={${SCENE_RADIUS}}>
  <Text size={16} weight={600} color="#18181B">Billing</Text>
  <Instance name="Plan" of="Open=Off" />
  <Frame name="Rule" w="fill" h={1} bg="#E4E4E7" />
  ${row('Seats', '5')}${row('Renews', 'March 1')}${row('Invoices to', 'team@example.com')}${row('Payment', 'Visa ending 4242')}
</Frame>`

/** A switch drawn as two variants, before it has a behaviour. */
const plainSwitch = () =>
  `<ComponentSet name="Switch" flex="row" gap={16} p={16}>
  <Component name="State=Off" w={44} h={24} rounded={12} bg="#D0D4DA"><Frame name="Knob" x={2} y={2} w={20} h={20} rounded={10} bg="#FFFFFF" /></Component>
  <Component name="State=On" w={44} h={24} rounded={12} bg="#3B6CF6"><Frame name="Knob" x={22} y={2} w={20} h={20} rounded={10} bg="#FFFFFF" /></Component>
</ComponentSet>`

/** Selects the first layer named `name`, at any depth, below the page's layer `root`. */
async function selectNamed(page: Page, root: string, name: string) {
  await page.evaluate(
    ({ under, called }) => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('No store')
      const top = store.graph
        .getChildren(store.state.currentPageId)
        .find((layer) => layer.name === under)
      const walk = (id: string): string | undefined => {
        for (const child of store.graph.getChildren(id)) {
          if (child.name === called) return child.id
          const found = walk(child.id)
          if (found) return found
        }
        return undefined
      }
      const id = top && (top.name === called ? top.id : walk(top.id))
      if (!id) throw new Error(`No ${called} in ${under}`)
      store.select([id])
    },
    { under: root, called: name }
  )
  await page.mouse.move(700, 120)
  await settle(page)
}

/** Opens the Behaviour section's picker on the selected component. */
async function openPicker(page: Page) {
  await page.getByTestId('properties-panel').locator('[data-property="add-behaviour"]').click()
  await settle(page)
}

/** The plan select and a settings card beside it, with the card centred. */
async function buildSettings(page: Page) {
  await buildScene(page, plans(), 1)
  await page.evaluate(async (source) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    await window.openPencil?.test?.automation?.('tool', {
      name: 'render',
      args: { jsx: source, x: 0, y: 400 }
    })
  }, settings())
  await settle(page)
  await page.evaluate((zoom) => {
    const store = window.openPencil?.getStore?.()
    const card = store?.graph
      .getChildren(store.state.currentPageId)
      .find((layer) => layer.name === 'Settings')
    if (!store || !card) throw new Error('No settings card')
    store.clearSelection()
    store.centerOn(card.x + card.width / 2, card.y + card.height / 2, zoom)
  }, ZOOM)
  await settle(page)
}

async function settingsPicture(page: Page) {
  return picture(page, await layerBox(page, ['Settings']), SCENE_RADIUS * ZOOM)
}

/** Every picture on this page, by name. */
export const SHOTS: Record<string, Shot> = {
  picker: {
    async take(page) {
      await buildScene(page, plainSwitch())
      await openPicker(page)
      const popover = await boxOf(page.locator('[data-reka-popper-content-wrapper]').last())
      const clip = {
        x: popover.x + 1,
        y: popover.y + 1,
        width: popover.width - 2,
        height: popover.height - 2
      }
      return picture(page, clip, 12)
    }
  },
  missing: {
    async take(page) {
      await buildScene(page, plainSwitch())
      await openPicker(page)
      await page.getByRole('option', { name: /^Switch/ }).click()
      await page.mouse.move(700, 120)
      await settle(page)
      const panel = page.getByTestId('properties-panel')
      const next = await boxOf(panel.getByText('Position', { exact: true }).first())
      const clip = await panelClip(page, 'Behaviour', {
        x: next.x,
        y: next.y - 24,
        width: 0,
        height: 0
      })
      return picture(page, clip, PANEL_RADIUS)
    }
  },
  ready: {
    async take(page) {
      await buildScene(page, toggle())
      await page.mouse.move(700, 120)
      const panel = page.getByTestId('properties-panel')
      await panel
        .getByText('Behaviour', { exact: true })
        .first()
        .evaluate((heading) => {
          // Near the top of the panel, with room above for the clip: the tabs stay out of it.
          heading.scrollIntoView({ block: 'start' })
          let scroller = heading.parentElement
          while (scroller && scroller.scrollHeight <= scroller.clientHeight) {
            scroller = scroller.parentElement
          }
          scroller?.scrollBy(0, -48)
        })
      await settle(page)
      const next = await boxOf(panel.getByText('Position', { exact: true }).first())
      const clip = await panelClip(page, 'Behaviour', {
        x: next.x,
        y: next.y - 24,
        width: 0,
        height: 0
      })
      return picture(page, clip, PANEL_RADIUS)
    }
  },
  'open-variant': {
    async take(page) {
      await buildScene(page, plans(), 1.1)
      await showPlain(page)
      return picture(page, await layerBox(page, ['Board']), SCENE_RADIUS * 1.1)
    }
  },
  role: {
    async take(page) {
      await buildScene(page, plans())
      await selectNamed(page, 'Board', 'Divider')
      const hint = await boxOf(page.getByText(/^Only items can be chosen/))
      const clip = await panelClip(page, 'Behaviour', hint)
      return picture(page, clip, PANEL_RADIUS)
    }
  },
  closed: {
    async take(page) {
      await buildSettings(page)
      await page.keyboard.press('ControlOrMeta+Alt+Enter')
      await page.getByRole('button', { name: /Leave preview/ }).waitFor()
      await page.mouse.move(1200, 120)
      await settle(page)
      return settingsPicture(page)
    }
  },
  open: {
    async take(page) {
      await buildSettings(page)
      await page.keyboard.press('ControlOrMeta+Alt+Enter')
      await page.getByRole('button', { name: /Leave preview/ }).waitFor()
      await settle(page)
      await page.locator('[data-island] [aria-haspopup]').first().click()
      await settle(page)
      return settingsPicture(page)
    }
  }
}
