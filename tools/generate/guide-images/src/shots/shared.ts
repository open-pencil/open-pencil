import type { Locator, Page } from '@playwright/test'

import type { Rect } from '@open-pencil/scene-graph/primitives'

import { boxOf, buildScene, layerBox, showPlain, within, type Keyboard } from '../app.ts'
import type { CloudSession } from '../cloud.ts'
import { inside, type Callout, type Picture } from '../compose.ts'
import { SCENE_RADIUS } from '../scenes.ts'

interface ShotOptions {
  /** The keyboard whose shortcuts the picture shows; the Mac's unless it says. */
  keyboard?: Keyboard
  /** The window, when the picture needs another size than a laptop's. */
  window?: { width: number; height: number }
}

/** A picture of the editor, or, with `cloud`, of the local Cloud server, signed in as Alex. */
export type Shot = ShotOptions &
  (
    | { cloud?: false; take: (page: Page) => Promise<Picture> }
    | { cloud: true; take: (page: Page, cloud: CloudSession) => Promise<Picture> }
  )

export const PANEL_RADIUS = 10
/** Cards shown in pairs, at a size where two fit side by side. */
export const PAIR_ZOOM = 0.86

export async function picture(
  page: Page,
  clip: Rect,
  radius: number,
  extra: Partial<Picture> = {}
): Promise<Picture> {
  // Playwright cuts a clip at the window's edge, which would stretch the picture.
  const window = page.viewportSize()
  if (!window || clip.y < 0 || clip.y + clip.height > window.height) {
    throw new Error('The picture does not fit the window')
  }
  const png = await page.screenshot({ clip })
  return { png, width: clip.width, height: clip.height, radius, ...extra }
}

export async function plainFrame(
  page: Page,
  jsx: string,
  name: string,
  zoom: number
): Promise<Picture> {
  await buildScene(page, jsx, zoom)
  await showPlain(page)
  return picture(page, await layerBox(page, [name]), SCENE_RADIUS * zoom)
}

export const panelText = (page: Page, text: string) => page.getByText(text, { exact: true }).last()

/** The Design panel from a heading down to `bottom`. */
export async function panelClip(page: Page, heading: string, bottom: Rect): Promise<Rect> {
  // Inside the border the panel shares with the canvas, and the scrollbar's edge.
  const panel = await boxOf(page.getByTestId('properties-panel'))
  const y = (await boxOf(panelText(page, heading))).y - 7
  return { x: panel.x + 2, y, width: panel.width - 4, height: bottom.y + bottom.height + 8 - y }
}

/** A callout on a control's near edge; `down` moves it off the middle, past a neighbor. */
export async function callout(
  clip: Rect,
  number: number,
  side: Callout['side'],
  control: Locator,
  down = 0.5
): Promise<Callout> {
  const edge = within(await boxOf(control), side === 'left' ? 0 : 1, down)
  return { number, side, at: inside(clip, edge) }
}

/** The whole window. */
export function windowPicture(page: Page) {
  const size = page.viewportSize()
  if (!size) throw new Error('The window has no size')
  return picture(page, { x: 0, y: 0, ...size }, 0)
}

/** What floats over the editor, a dialog or a popover, without its own border, which the card draws. */
export async function floatingPicture(page: Page, floating: Locator, radius = 14) {
  const box = await boxOf(floating)
  const clip = { x: box.x + 1, y: box.y + 1, width: box.width - 2, height: box.height - 2 }
  return picture(page, clip, radius)
}

/** The popover opened last. */
export const popoverPicture = (page: Page) =>
  floatingPicture(page, page.locator('[data-reka-popper-content-wrapper]').last(), 12)

/** The open menu, without its own border, which the card draws. */
export function menuPicture(page: Page): Promise<Picture> {
  return floatingPicture(page, page.getByRole('menu').last(), PANEL_RADIUS)
}
