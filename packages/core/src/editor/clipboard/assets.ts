import { sumBy } from 'es-toolkit'
import { filename } from 'pathe/utils'

import type { Fill } from '@open-pencil/scene-graph'
import {
  computeImageHash,
  IMPORTABLE_RASTER_TYPES,
  isSVGFile
} from '@open-pencil/scene-graph/images'
import { maxOf } from '@open-pencil/std/arrays'

import { TRANSPARENT } from '#core/constants'
import { parentLocalPoint, resolvePasteTarget } from '#core/editor/clipboard/paste/target'
import { acceptsChildren } from '#core/editor/components/slots'
import type { EditorContext } from '#core/editor/types'
import { canvasRootId } from '#core/editor/views/stage'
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

type PreparedAsset = PreparedRasterAsset | PreparedSVGAsset

type PushCreatedNodesUndo = (
  created: string[],
  previousSelection: Set<string>,
  label?: string,
  canvasRootId?: string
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

  function assetDestination() {
    return {
      parentId: resolvePasteTarget(ctx),
      pageId: ctx.state.currentPageId,
      rootId: canvasRootId(ctx.graph, ctx.state),
      selection: new Set(ctx.state.selectedIds)
    }
  }

  function placeAssets(
    prepared: PreparedAsset[],
    cx: number,
    cy: number,
    label: string,
    { parentId, pageId, rootId, selection } = assetDestination()
  ): boolean {
    if (prepared.length === 0) return false

    const selectCreated =
      canvasRootId(ctx.graph, ctx.state) === rootId &&
      (parentId === rootId || ctx.graph.isDescendant(parentId, rootId))
    const previousSelection = selectCreated ? new Set(ctx.state.selectedIds) : selection
    const center = parentLocalPoint(ctx, parentId, cx, cy)
    const totalWidth = sumBy(prepared, (asset) => asset.width) + ASSET_GAP * (prepared.length - 1)
    const maxHeight = maxOf(prepared.map((asset) => asset.height))
    let x = center.x - totalWidth / 2
    const y = center.y - maxHeight / 2
    const created: string[] = []

    try {
      for (const asset of prepared) {
        const id =
          asset.kind === 'raster'
            ? createRasterNode(asset, parentId, x, y)
            : createSVGNodesFromImport(ctx.graph, parentId, asset.data, {
                name: asset.name,
                x,
                y
              })?.id
        if (id) created.push(id)
        x += asset.width + ASSET_GAP
      }
    } catch (error) {
      for (const id of created.reverse()) ctx.graph.deleteNode(id)
      throw error
    }

    if (created.length === 0) return false
    computeAllLayouts(ctx.graph, pageId)
    if (selectCreated) ctx.setSelectedIds(new Set(created))
    pushCreatedNodesUndo(created, previousSelection, label, rootId)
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

  /** Places pictures and SVG files around a point; false when none of them could be read. */
  async function placeFiles(files: File[], cx: number, cy: number): Promise<boolean> {
    const graph = ctx.graph
    const destination = assetDestination()
    const prepared = (await Promise.all(files.map(prepareAsset))).filter(
      (asset): asset is PreparedAsset => asset !== null
    )
    if (prepared.length === 0) return false
    await loadSVGFonts(prepared)
    // The coordinates belong to the page where the files were picked or dropped.
    if (
      graph !== ctx.graph ||
      graph.pageOf(destination.parentId) !== destination.pageId ||
      !acceptsChildren(ctx, destination.parentId)
    ) {
      throw new Error('The location where the files were placed is gone')
    }
    return placeAssets(prepared, cx, cy, 'Place files', destination)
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
