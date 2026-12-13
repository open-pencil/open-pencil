import { sumBy } from 'es-toolkit'
import { filename } from 'pathe/utils'

import type { Fill } from '@open-pencil/scene-graph'
import {
  computeImageHash,
  IMPORTABLE_RASTER_TYPES,
  isSVGFile
} from '@open-pencil/scene-graph/images'
import {
  createLottiePaint,
  isLottieFileName,
  lottieDuration,
  withLottiePaints
} from '@open-pencil/scene-graph/lottie'
import { DEFAULT_MOTION_TIMELINE } from '@open-pencil/scene-graph/motion'
import { stillFramePaint } from '@open-pencil/scene-graph/paints'
import { maxOf } from '@open-pencil/std/arrays'

import { drawLottiePoster } from '#core/canvas/lottie/poster'
import { TRANSPARENT } from '#core/constants'
import { parentLocalPoint, resolvePasteTarget } from '#core/editor/clipboard/paste/target'
import type { EditorContext } from '#core/editor/types'
import { readLottieSource, type LottieSource } from '#core/io/formats/lottie/source'
import {
  createSVGNodesFromImport,
  isSVGMarkup,
  prepareSVGImport,
  svgImportFonts,
  type SVGImportData
} from '#core/io/formats/svg'
import { prepareSVGStyles } from '#core/io/formats/svg/styles/engine'
import { computeAllLayouts } from '#core/layout'

const IMAGE_MAX_DIMENSION = 4096
const ASSET_GAP = 20

interface PreparedRasterAsset {
  kind: 'raster'
  bytes: Uint8Array
  name: string
  width: number
  height: number
}

interface PreparedSVGAsset {
  kind: 'svg'
  data: SVGImportData
  /** A dropped file's name; pasted markup is named as Figma names it. */
  name?: string
  width: number
  height: number
}

interface PreparedLottieAsset {
  kind: 'lottie'
  /** The file as it was given, which the layer keeps and plays. */
  bytes: Uint8Array
  source: LottieSource
  name: string
  width: number
  height: number
}

type PreparedAsset = PreparedRasterAsset | PreparedSVGAsset | PreparedLottieAsset

type PushCreatedNodesUndo = (
  created: string[],
  previousSelection: Set<string>,
  label?: string
) => void

export function createClipboardAssetActions(
  ctx: EditorContext,
  pushCreatedNodesUndo: PushCreatedNodesUndo
) {
  function storeImage(bytes: Uint8Array): string {
    const hash = computeImageHash(bytes)
    ctx.graph.images.set(hash, bytes)
    return hash
  }

  function decodeImageDimensions(bytes: Uint8Array): { width: number; height: number } | null {
    const ck = ctx.getCk()
    if (!ck) return null
    const skImg = ck.MakeImageFromEncoded(bytes)
    if (!skImg) return null
    let width = skImg.width()
    let height = skImg.height()
    skImg.delete()
    if (width > IMAGE_MAX_DIMENSION || height > IMAGE_MAX_DIMENSION) {
      const ratio = Math.min(IMAGE_MAX_DIMENSION / width, IMAGE_MAX_DIMENSION / height)
      width = Math.round(width * ratio)
      height = Math.round(height * ratio)
    }
    return { width, height }
  }

  async function prepareAsset(file: File): Promise<PreparedAsset | null> {
    if (isSVGFile(file)) {
      const markup = await file.text()
      await prepareSVGStyles(markup)
      const data = prepareSVGImport(markup)
      return data
        ? {
            kind: 'svg',
            data,
            name: filename(file.name) || undefined,
            width: data.width,
            height: data.height
          }
        : null
    }
    if (isLottieFileName(file.name)) {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const source = readLottieSource(bytes)
      return source
        ? {
            kind: 'lottie',
            bytes,
            source,
            name: file.name,
            width: source.width,
            height: source.height
          }
        : null
    }
    if (!IMPORTABLE_RASTER_TYPES.has(file.type)) return null
    const bytes = new Uint8Array(await file.arrayBuffer())
    const dimensions = decodeImageDimensions(bytes)
    return dimensions ? { kind: 'raster', bytes, name: file.name, ...dimensions } : null
  }

  function createRasterNode(
    asset: PreparedRasterAsset,
    parentId: string,
    x: number,
    y: number
  ): string {
    const hash = storeImage(asset.bytes)
    const fill: Fill = {
      type: 'IMAGE',
      imageHash: hash,
      imageScaleMode: 'FILL',
      color: TRANSPARENT,
      opacity: 1,
      visible: true
    }
    return ctx.graph.createNode('RECTANGLE', parentId, {
      name: filename(asset.name) ?? asset.name,
      x,
      y,
      width: asset.width,
      height: asset.height,
      fills: [fill]
    }).id
  }

  /**
   * A layer the animation's size that plays it: an image fill of its first frame, which stands in
   * for it where it does not play, and the entry naming the stored file that plays in its place.
   */
  function createLottieNode(
    asset: PreparedLottieAsset,
    parentId: string,
    x: number,
    y: number
  ): string {
    const { source } = asset
    const ck = ctx.getCk()
    const poster = ck ? drawLottiePoster(ck, source) : null
    const animation = {
      source: storeImage(asset.bytes),
      name: asset.name,
      width: source.width,
      height: source.height,
      frameRate: source.frameRate,
      inPoint: source.inPoint,
      outPoint: source.outPoint
    }
    // Without a poster the frame's image is drawn later; the layer plays all the same.
    const image = poster ? storeImage(poster) : null
    const { paint, lottie } = image
      ? { paint: stillFramePaint(image), lottie: { ...animation, image } }
      : createLottiePaint(animation)
    // A layer placed on the page plays on a timeline of its own, which lasts as long as it does.
    const onPage = ctx.graph.getNode(parentId)?.type === 'CANVAS'
    const node = ctx.graph.createNode('RECTANGLE', parentId, {
      name: filename(asset.name) ?? asset.name,
      x,
      y,
      width: asset.width,
      height: asset.height,
      fills: [paint],
      ...(onPage && {
        timeline: { ...DEFAULT_MOTION_TIMELINE, duration: lottieDuration(lottie) }
      })
    })
    ctx.graph.updateNode(node.id, { pluginData: withLottiePaints(node, [paint], [lottie]) })
    return node.id
  }

  function createAssetNode(
    asset: PreparedAsset,
    parentId: string,
    x: number,
    y: number
  ): string | undefined {
    if (asset.kind === 'raster') return createRasterNode(asset, parentId, x, y)
    if (asset.kind === 'lottie') return createLottieNode(asset, parentId, x, y)
    return createSVGNodesFromImport(ctx.graph, parentId, asset.data, { name: asset.name, x, y })?.id
  }

  function placeAssets(prepared: PreparedAsset[], cx: number, cy: number, label: string): boolean {
    if (prepared.length === 0) return false

    const previousSelection = new Set(ctx.state.selectedIds)
    const parentId = resolvePasteTarget(ctx)
    const center = parentLocalPoint(ctx, parentId, cx, cy)
    const totalWidth = sumBy(prepared, (asset) => asset.width) + ASSET_GAP * (prepared.length - 1)
    const maxHeight = maxOf(prepared.map((asset) => asset.height))
    let x = center.x - totalWidth / 2
    const y = center.y - maxHeight / 2
    const created: string[] = []

    try {
      for (const asset of prepared) {
        const id = createAssetNode(asset, parentId, x, y)
        if (id) created.push(id)
        x += asset.width + ASSET_GAP
      }
    } catch (error) {
      for (const id of created.reverse()) ctx.graph.deleteNode(id)
      throw error
    }

    if (created.length === 0) return false
    computeAllLayouts(ctx.graph, ctx.state.currentPageId)
    ctx.setSelectedIds(new Set(created))
    pushCreatedNodesUndo(created, previousSelection, label)
    ctx.requestRender()
    return true
  }

  /** Load the fonts of imported SVG text, so it is measured and placed with them. */
  async function loadSVGFonts(assets: PreparedAsset[]) {
    const fonts = assets.flatMap((asset) =>
      asset.kind === 'svg' ? svgImportFonts(asset.data) : []
    )
    await Promise.all(
      fonts.map((font) => ctx.loadFont(font.family, font.style, font.characters).catch(() => null))
    )
  }

  /**
   * Places pictures, SVG files, and Lottie animations around a point; false when none of them
   * could be read.
   */
  async function placeFiles(files: File[], cx: number, cy: number): Promise<boolean> {
    const prepared = (await Promise.all(files.map(prepareAsset))).filter(
      (asset): asset is PreparedAsset => asset !== null
    )
    await loadSVGFonts(prepared)
    return placeAssets(prepared, cx, cy, 'Place files')
  }

  /** Paste SVG markup as layers, as Figma does; false when the text is not SVG. */
  async function pasteSVG(markup: string, cx: number, cy: number): Promise<boolean> {
    if (!isSVGMarkup(markup)) return false
    await prepareSVGStyles(markup)
    const data = prepareSVGImport(markup)
    if (!data) return false
    const asset: PreparedAsset = { kind: 'svg', data, width: data.width, height: data.height }
    await loadSVGFonts([asset])
    return placeAssets([asset], cx, cy, 'Paste SVG')
  }

  /**
   * Paste a Mermaid flowchart as FigJam shapes, sections, and connectors, laid out and centred on
   * the point; false when the text is not one.
   */
  async function pasteMermaid(text: string, cx: number, cy: number): Promise<boolean> {
    const { detectMermaidDiagram, parseFlowchart } = await import('@open-pencil/mermaid')
    if (!detectMermaidDiagram(text)) return false
    const chart = parseFlowchart(text)
    const { addFlowchart } = await import('#core/io/formats/mermaid')
    const previousSelection = new Set(ctx.state.selectedIds)
    const parentId = resolvePasteTarget(ctx)
    const { ids: created } = await addFlowchart(ctx.graph, parentId, chart, {
      center: parentLocalPoint(ctx, parentId, cx, cy)
    })
    if (created.length === 0) return false
    ctx.setSelectedIds(new Set(created))
    pushCreatedNodesUndo(created, previousSelection, 'Paste Mermaid')
    ctx.requestRender()
    return true
  }

  function placeImageFiles(files: File[], cx: number, cy: number) {
    return placeFiles(
      files.filter((file) => IMPORTABLE_RASTER_TYPES.has(file.type)),
      cx,
      cy
    )
  }

  return { storeImage, placeFiles, placeImageFiles, pasteSVG, pasteMermaid }
}
