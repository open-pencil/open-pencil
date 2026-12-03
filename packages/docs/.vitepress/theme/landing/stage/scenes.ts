import { BOARD_NAME, BOARD_SECTION } from '@open-pencil/demo-tools/board/names'
import { CHAPTERS, sectionName, type TourChapter } from '@open-pencil/demo-tools/chapters'
import { DECK_NAME, DECK_STAGE_SLIDE } from '@open-pencil/demo-tools/deck/names'
import type { SceneNode } from '@open-pencil/scene-graph'
import { slideRows } from '@open-pencil/scene-graph/slides'

import { fetchOfficialExample, fetchOfficialTour } from '@/app/cloud/community/tour'
import { followAppTheme } from '@/app/demo/theme'
import type { EditorStore } from '@/app/editor/active-store'
import { resolvedAppTheme } from '@/app/shell/theme'

/**
 * One download of the tour, from OpenPencil Cloud's gallery as the app opens it, for every stage
 * that shows a chapter of it.
 */
let tourBytes: Promise<Uint8Array> | null = null

function fetchTour(): Promise<Uint8Array> {
  if (tourBytes) return tourBytes
  const request = fetchOfficialTour().then((bytes) => {
    if (!bytes) throw new Error('The tour is unavailable')
    return bytes
  })
  // A failed download is tried again by the next stage rather than shared.
  request.catch(() => {
    if (tourBytes === request) tourBytes = null
  })
  tourBytes = request
  return request
}

/** Opens the tour like any `.fig` file, in the theme the docs site shows, as `/demo` does. */
async function openTour(store: EditorStore): Promise<void> {
  // A File copies the bytes, so every stage decodes its own.
  await store.openFigFile(new File([Uint8Array.from(await fetchTour())], 'Demo.fig'))
  followAppTheme(store, resolvedAppTheme)
}

function chapterSection(store: EditorStore, chapter: TourChapter): SceneNode {
  const name = sectionName(chapter)
  const section = store.graph
    .getChildren(store.state.currentPageId)
    .find((node) => node.name === name)
  if (!section) throw new Error(`The tour has no "${name}" chapter`)
  return section
}

/** The layer a chapter is about, by the name the tour gives it. */
export function chapterSubject(store: EditorStore, chapter: TourChapter): SceneNode {
  const section = chapterSection(store, chapter)
  const subject = store.graph.getChildren(section.id).find((node) => node.name === chapter.subject)
  if (!subject) throw new Error(`"${section.name}" has no "${chapter.subject}"`)
  return subject
}

// Room around a framed layer, above it for the preview's workspace pill, and below it for the
// toolbar of stages that show one.
const FRAME_MARGIN = 24
const PREVIEW_PILL_INSET = 56
const TOOLBAR_INSET = 64
/** Small subjects are enlarged to fill the canvas, up to this zoom. */
const MAX_FRAME_ZOOM = 2

/** What sits over the canvas of a stage, and so the room a framed layer leaves for it. */
interface FrameInsets {
  /** The preview's workspace pill sits above the canvas. */
  preview?: boolean
  /** The tools sit along the bottom of the canvas. */
  toolbar?: boolean
}

/**
 * Fill the canvas with `node`, past the 100% that fitting stops at, so the rest of the tour,
 * its prose and its tip cards, stays out of view; the landing says those things itself.
 */
function frameNode(store: EditorStore, node: SceneNode, insets: FrameInsets = {}): void {
  const { x, y } = store.graph.getAbsolutePosition(node.id)
  const { width, height } = store.getViewportSize()
  const top = insets.preview ? PREVIEW_PILL_INSET : 0
  const bottom = insets.toolbar ? TOOLBAR_INSET : 0
  const zoom = Math.min(
    (width - FRAME_MARGIN * 2) / node.width,
    (height - FRAME_MARGIN * 2 - top - bottom) / node.height,
    MAX_FRAME_ZOOM
  )
  store.centerOn(x + node.width / 2, y + node.height / 2 + (bottom - top) / 2 / zoom, zoom)
}

/**
 * Leave the stage only what it shows. The chapter's heading and tip card beside `subject` are
 * hidden, since the landing says those things in its own words and language, and so are the other
 * chapters, which a stage that grows its subject would otherwise bring into view. Instances draw
 * from their own layers, so hiding the chapters that hold their main components changes nothing
 * they show. Other stages drop the Lint chapter, whose planted error would otherwise put a marker
 * at their canvas edge; it holds no component the rest of the tour uses. Like the tour's theme,
 * none of this is an edit, so the stage opens with nothing to undo or save.
 */
function isolateChapter(store: EditorStore, tourChapter: TourChapter, subject: SceneNode): void {
  const { graph } = store
  const section = chapterSection(store, tourChapter)
  const around = graph.getChildren(section.id).filter((node) => node.id !== subject.id)
  const others = graph
    .getChildren(store.state.currentPageId)
    .filter((node) => node.id !== section.id)
  const lint = tourChapter === CHAPTERS.lint ? null : chapterSection(store, CHAPTERS.lint)
  graph.applyImportedStateDuring(() => {
    for (const node of [...around, ...others]) graph.updateNode(node.id, { visible: false })
    if (lint) graph.deleteNode(lint.id)
  })
}

/** The layer each stage framed, so a stage can return to it after changing the document. */
const framed = new WeakMap<EditorStore, { id: string; insets: FrameInsets }>()

/**
 * Frame `node` and remember it as what the stage shows. A stage that builds on the document,
 * such as a recorded AI turn or a terminal command, comes back here rather than fitting the
 * whole tour into view.
 */
export function frameStage(store: EditorStore, node: SceneNode, insets: FrameInsets = {}): void {
  framed.set(store, { id: node.id, insets })
  frameNode(store, node, insets)
}

/** Frame what the stage showed again, at its size now. */
export function reframeStage(store: EditorStore): void {
  const stage = framed.get(store)
  const node = stage ? store.graph.getNode(stage.id) : undefined
  if (stage && node) frameNode(store, node, stage.insets)
}

/** Opens the tour on one chapter's subject, with nothing else in view. */
async function chapter(
  store: EditorStore,
  tourChapter: TourChapter,
  options: FrameInsets & { select?: (subject: SceneNode) => string | undefined } = {}
): Promise<void> {
  await openTour(store)
  const subject = chapterSubject(store, tourChapter)
  isolateChapter(store, tourChapter, subject)
  frameStage(store, subject, { preview: options.preview, toolbar: options.toolbar })
  const selected = options.select?.(subject)
  if (selected) store.select([selected])
  if (options.preview) store.startPlay()
}

/** The first layer named `name` among `roots` and their layers, searching breadth first. */
function layerNamed(store: EditorStore, roots: readonly string[], name: string): string | null {
  const pending = [...roots]
  // The loop also reaches the layers it appends.
  for (const id of pending) {
    const node = store.graph.getNode(id)
    if (!node) continue
    if (node.name === name) return node.id
    for (const childId of node.childIds) pending.push(childId)
  }
  return null
}

/** The first layer under `node` with `name`. */
function descendant(store: EditorStore, node: SceneNode, name: string): string | undefined {
  return layerNamed(store, node.childIds, name) ?? undefined
}

/** The first layer on the current page with `name`. */
export function findByName(store: EditorStore, name: string): string | null {
  const page = store.graph.getChildren(store.state.currentPageId).map((node) => node.id)
  return layerNamed(store, page, name)
}

/**
 * Opens the layer tree down to `depth`, where 0 is the page's top-level layers. The tree opens
 * the ancestors of whatever is selected and keeps them open, so selecting the layers at that
 * depth and then nothing leaves them showing, with no selection on the canvas.
 */
function revealLayers(store: EditorStore, depth: number): void {
  let level = store.graph.getChildren(store.state.currentPageId).map((node) => node.id)
  for (let current = 0; current < depth; current++) {
    level = level.flatMap((id) => store.graph.getNode(id)?.childIds ?? [])
  }
  store.select(level)
  store.clearSelection()
}

/** The whole tour in the layer tree, its chapters open, and the first one on the canvas. */
async function figma(store: EditorStore): Promise<void> {
  await openTour(store)
  frameNode(store, chapterSection(store, CHAPTERS.hello))
  revealLayers(store, 1)
}

/**
 * The gallery's sprint board, opened as any `.jam` file is, so the stage is a board with
 * FigJam's tools, its planning section filling the canvas above the toolbar.
 */
async function board(store: EditorStore): Promise<void> {
  const bytes = await fetchOfficialExample(BOARD_NAME)
  if (!bytes) throw new Error(`The gallery has no "${BOARD_NAME}"`)
  await store.openFigFile(new File([Uint8Array.from(bytes)], `${BOARD_NAME}.jam`))
  const section = findByName(store, BOARD_SECTION)
  const node = section ? store.graph.getNode(section) : undefined
  if (!node) throw new Error(`"${BOARD_NAME}" has no "${BOARD_SECTION}"`)
  frameStage(store, node, { toolbar: true })
}

/**
 * The gallery's launch deck, opened as any `.deck` file is, so the stage is a deck with its
 * filmstrip, on its cover.
 */
async function deck(store: EditorStore): Promise<void> {
  const bytes = await fetchOfficialExample(DECK_NAME)
  if (!bytes) throw new Error(`The gallery has no "${DECK_NAME}"`)
  await store.openFigFile(new File([Uint8Array.from(bytes)], `${DECK_NAME}.deck`))
  // By its place in the deck: a layer on a slide can share a slide's name.
  const node = slideRows(store.graph, store.state.currentPageId)
    .flat()
    .find((slide) => slide.name === DECK_STAGE_SLIDE)
  if (!node) throw new Error(`"${DECK_NAME}" has no "${DECK_STAGE_SLIDE}" slide`)
  store.focusSlide(node.id)
  store.select([node.id])
  frameStage(store, node)
}

export type SceneBuilder = (store: EditorStore) => Promise<void>

export const SCENES = {
  figma,
  board,
  deck,
  // The main player's cover selected: a rectangle large enough to show its corner handles on
  // hover, in a row of instances that each bring their own cover through the artwork slot.
  slots: (store) =>
    chapter(store, CHAPTERS.slots, {
      toolbar: true,
      select: (players) => {
        const main = store.graph.getNode(players.childIds[0] ?? '')
        return main ? descendant(store, main, 'Cover') : undefined
      }
    }),
  // The players as they are, for scripts that restyle and extend them.
  players: (store) => chapter(store, CHAPTERS.slots),
  // The hero in preview: its background moves and the player is a working control.
  hero: (store) =>
    chapter(store, CHAPTERS.hello, {
      preview: true,
      select: (s) => descendant(store, s, 'Player')
    }),
  // The hero still, beside which the recorded AI turn adds a card.
  heroStill: (store) => chapter(store, CHAPTERS.hello),
  modes: (store) => chapter(store, CHAPTERS.modes),
  controls: (store) => chapter(store, CHAPTERS.controls, { toolbar: true }),
  shaders: (store) =>
    chapter(store, CHAPTERS.shaders, {
      preview: true,
      select: (s) => descendant(store, s, 'Shader')
    }),
  // The sign-in card selected, so the Lint tab lists its planted problems alone.
  lint: (store) => chapter(store, CHAPTERS.lint, { select: (card) => card.id }),
  code: (store) => chapter(store, CHAPTERS.code, { select: (s) => s.id })
} satisfies Record<string, SceneBuilder>
