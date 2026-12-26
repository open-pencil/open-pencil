import { BOARD_NAME, BOARD_SECTION } from '@open-pencil/demo-tools/board/names'
import { CHAPTERS, sectionName, type TourChapter } from '@open-pencil/demo-tools/chapters'
import { DECK_NAME, DECK_SECTIONS, DECK_STAGE_SLIDE } from '@open-pencil/demo-tools/deck/names'
import type { SceneNode } from '@open-pencil/scene-graph'
import { slideRows } from '@open-pencil/scene-graph/slides'

import { fetchOfficialExample, fetchOfficialTour } from '@/app/cloud/community/tour'
import { followAppTheme } from '@/app/demo/theme'
import type { EditorStore } from '@/app/editor/active-store'
import { resolvedAppTheme } from '@/app/shell/theme'

/**
 * Each gallery document downloads once, for every stage that shows it, and a stage starts the
 * download as it begins loading, beside the engine, rather than once its canvas is ready.
 */
const downloads = new Map<string, Promise<Uint8Array>>()

function download(name: string, fetch: () => Promise<Uint8Array | null>): Promise<Uint8Array> {
  const pending = downloads.get(name)
  if (pending) return pending
  const request = fetch().then((bytes) => {
    if (!bytes) throw new Error(`The gallery has no "${name}"`)
    return bytes
  })
  // A failed download is tried again by the next stage rather than shared.
  request.catch(() => {
    if (downloads.get(name) === request) downloads.delete(name)
  })
  downloads.set(name, request)
  return request
}

const tour = () => download('tour', fetchOfficialTour)

function example(name: string): () => Promise<Uint8Array> {
  return () => download(name, () => fetchOfficialExample(name))
}

/** Opens the tour like any `.fig` file, in the theme the docs site shows, as `/demo` does. */
async function openTour(store: EditorStore, bytes: Uint8Array): Promise<void> {
  // A File copies the bytes, so every stage decodes its own.
  await store.openFigFile(new File([Uint8Array.from(bytes)], 'Demo.fig'))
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

/** How a chapter's stage opens: around the chapter's subject, with what it selects in it. */
interface ChapterOptions extends FrameInsets {
  select?: (store: EditorStore, subject: SceneNode) => string | undefined
}

/** A stage of the tour on one chapter's subject, with nothing else in view. */
function chapter(tourChapter: TourChapter, options: ChapterOptions = {}): Scene {
  return { source: tour, build: (store, bytes) => openChapter(store, bytes, tourChapter, options) }
}

async function openChapter(
  store: EditorStore,
  bytes: Uint8Array,
  tourChapter: TourChapter,
  options: ChapterOptions
): Promise<void> {
  await openTour(store, bytes)
  const subject = chapterSubject(store, tourChapter)
  isolateChapter(store, tourChapter, subject)
  frameStage(store, subject, { preview: options.preview, toolbar: options.toolbar })
  const selected = options.select?.(store, subject)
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
async function figma(store: EditorStore, bytes: Uint8Array): Promise<void> {
  await openTour(store, bytes)
  frameNode(store, chapterSection(store, CHAPTERS.hello))
  revealLayers(store, 1)
}

/**
 * The gallery's sprint board, opened as any `.jam` file is, so the stage is a board with
 * FigJam's tools, its planning section filling the canvas above the toolbar.
 */
async function board(store: EditorStore, bytes: Uint8Array): Promise<void> {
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
async function deck(store: EditorStore, bytes: Uint8Array): Promise<void> {
  await store.openFigFile(new File([Uint8Array.from(bytes)], `${DECK_NAME}.deck`))
  // By its place in the deck, since slides are named by their numbers, as Figma names them.
  const place = DECK_SECTIONS.flat().indexOf(DECK_STAGE_SLIDE)
  const node =
    place === -1 ? undefined : slideRows(store.graph, store.state.currentPageId).flat()[place]
  if (!node) throw new Error(`"${DECK_NAME}" has no "${DECK_STAGE_SLIDE}" slide`)
  store.focusSlide(node.id)
  store.select([node.id])
  frameStage(store, node)
}

/** Builds a stage's document in its store once the canvas is ready. */
export type SceneBuilder = (store: EditorStore) => Promise<void>

/** What a stage shows: the gallery document it opens, and how it opens and frames it. */
export interface Scene {
  /** Downloads the document, once for every stage that shows it. */
  source: () => Promise<Uint8Array>
  build: (store: EditorStore, bytes: Uint8Array) => Promise<void>
}

/** The builder that opens `scene` from its downloaded document. */
export function sceneBuilder(scene: Scene): SceneBuilder {
  return async (store) => scene.build(store, await scene.source())
}

export const SCENES = {
  figma: { source: tour, build: figma },
  board: { source: example(BOARD_NAME), build: board },
  deck: { source: example(DECK_NAME), build: deck },
  // The main player's cover selected: a rectangle large enough to show its corner handles on
  // hover, in a row of instances that each bring their own cover through the artwork slot.
  slots: chapter(CHAPTERS.slots, {
    toolbar: true,
    select: (store, players) => {
      const main = store.graph.getNode(players.childIds[0] ?? '')
      return main ? descendant(store, main, 'Cover') : undefined
    }
  }),
  // The players as they are, for scripts that restyle and extend them.
  players: chapter(CHAPTERS.slots),
  // The hero in preview: its background moves and the player is a working control.
  hero: chapter(CHAPTERS.hello, {
    preview: true,
    select: (store, s) => descendant(store, s, 'Player')
  }),
  // The hero still, beside which the recorded AI turn adds a card.
  heroStill: chapter(CHAPTERS.hello),
  modes: chapter(CHAPTERS.modes),
  controls: chapter(CHAPTERS.controls, { toolbar: true }),
  shaders: chapter(CHAPTERS.shaders, {
    preview: true,
    select: (store, s) => descendant(store, s, 'Shader')
  }),
  // The sign-in card selected, so the Lint tab lists its planted problems alone.
  lint: chapter(CHAPTERS.lint, { select: (_store, card) => card.id }),
  code: chapter(CHAPTERS.code, { select: (_store, s) => s.id })
} satisfies Record<string, Scene>
