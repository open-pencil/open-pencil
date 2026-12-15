import type { Canvas, Surface } from '@open-pencil/canvaskit'
import type { Effect, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { createDefaultNode } from '@open-pencil/scene-graph/node-defaults'

import { TRANSPARENT } from '#core/constants'

import { applyClippedBlur } from './effects'
import { renderGlassLight, renderGlassRefraction } from './glass/render'
import { navigating } from './renderer/navigation'
import type { RenderLayer } from './renderer/pipeline'
import type { SkiaRenderer } from './renderer/skia'
import { makeTileSurface } from './renderer/tiles/surface-pool'

/**
 * Device scales the warm-up draws at. WebGL builds a program for each kind of step and each blur
 * kernel width the first time it draws one, which stalls that frame; drawing these scales once
 * builds the ones zooming in and out reaches, wide blurs being shrunk to the same kernels.
 */
const WARM_UP_SCALES = [0.25, 0.5, 1, 2, 4] as const
const WARM_UP_SIZE = 128

/** The effects whose programs the warm-up builds: progressive blurs, and glass. */
export type WarmEffect = 'progressive' | 'glass'

/** The effects on the page whose programs `warm` does not hold yet. */
function coldPageEffects(
  graph: SceneGraph,
  pageId: string,
  warm: ReadonlySet<WarmEffect>
): Set<WarmEffect> {
  const cold = new Set<WarmEffect>()
  const stack = [...graph.getChildren(pageId)]
  while (stack.length > 0) {
    const node = stack.pop()
    if (!node) continue
    for (const effect of node.effects) {
      if (!effect.visible) continue
      if (effect.progressive && !warm.has('progressive')) cold.add('progressive')
      if (effect.type === 'GLASS' && !warm.has('glass')) cold.add('glass')
    }
    if (cold.size === 2) break
    for (const child of graph.getChildren(node.id)) stack.push(child)
  }
  return cold
}

/**
 * A layer for the warm-up to draw. Programs do not depend on size, so it is small: a glass
 * outline's geometry map covers the whole layer at each scale.
 */
function warmUpLayer(type: SceneNode['type'], effects: Effect[], size = 96): SceneNode {
  // One id per kind, so the renderer's caches keep a single entry for each.
  return createDefaultNode(() => `effect-warm-up:${type}`, type, {
    width: size,
    height: size,
    effects
  })
}

function blurEffect(type: Effect['type'], radius: number, progressive: boolean): Effect {
  return {
    type,
    color: { ...TRANSPARENT },
    offset: { x: 0, y: 0 },
    radius,
    spread: 0,
    visible: true,
    ...(progressive
      ? {
          progressive: {
            startRadius: 0,
            startOffset: { x: 0.5, y: 0 },
            endOffset: { x: 0.5, y: 1 }
          }
        }
      : {})
  }
}

/** Draws each of `effects` once at every warm-up scale. */
function drawWarmUp(r: SkiaRenderer, canvas: Canvas, effects: ReadonlySet<WarmEffect>): void {
  const background = warmUpLayer('RECTANGLE', [blurEffect('BACKGROUND_BLUR', 40, true)])
  const layer = blurEffect('LAYER_BLUR', 40, true)
  const glass: Effect = {
    ...blurEffect('GLASS', 4, false),
    glass: { refraction: 0.8, depth: 20, lightAngle: -45, lightIntensity: 0.5, dispersion: 0.5 }
  }
  const glassBox = warmUpLayer('RECTANGLE', [glass], 16)
  const glassStar = warmUpLayer('STAR', [glass], 16)
  for (const scale of WARM_UP_SCALES) {
    canvas.save()
    canvas.scale(scale, scale)
    if (effects.has('progressive')) {
      applyClippedBlur(r, canvas, background, background.effects[0])
      r.effectLayerPaint.setImageFilter(r.getCachedLayerBlur(layer, 96, 96, null))
      canvas.saveLayer(r.effectLayerPaint, r.ck.LTRBRect(0, 0, 96, 96))
      r.effectLayerPaint.setImageFilter(null)
      canvas.drawRect(r.ck.LTRBRect(0, 0, 96, 96), r.auxFill)
      canvas.restore()
    }
    if (effects.has('glass')) {
      for (const node of [glassBox, glassStar]) {
        renderGlassRefraction(r, canvas, node, glass, null)
        renderGlassLight(r, canvas, node, glass, null)
      }
    }
    canvas.restore()
  }
}

/**
 * Draws a progressive background blur and a progressive layer blur, or glass over a rectangle and
 * a star, off screen at several scales, so the first zoom over such layers does not stall while
 * WebGL builds their programs. Once per canvas that draws the scene for each, after a page that
 * uses it settles; a page with only glass leaves the blurs to a page that has them.
 */
export function warmUpEffectPrograms(
  r: SkiaRenderer,
  graph: SceneGraph,
  renderLayer: RenderLayer,
  sceneVersion: number,
  editing = false
): void {
  // Only once what is visible is drawn, with the view at rest and no edit under way: building
  // the programs would stall a drag, and the frame after the edit ends tries again.
  if (renderLayer === 'overlays' || editing) return
  if (r.warmEffects.size === 2 || r.tiledSceneBackgroundPending) return
  const pageId = r.pageId
  if (!pageId || navigating(r.navigationPhase) || r.effectWarmUpFailedPage === pageId) return
  // A page found without effects left to warm is scanned again only once the document changes.
  const scan = r.effectWarmUpScan
  if (scan?.pageId === pageId && scan.sceneVersion === sceneVersion) return
  r.effectWarmUpScan = { pageId, sceneVersion }
  const cold = coldPageEffects(graph, pageId, r.warmEffects)
  if (cold.size === 0) return
  // Without the surface, or if making it or a draw fails, the page is not tried again, so a
  // failure is not retried every idle frame; another page that needs warming tries again, and
  // the programs are built when the canvas first draws them either way.
  let surface: Surface | null = null
  try {
    surface = makeTileSurface(r, WARM_UP_SIZE)
    if (!surface) {
      r.effectWarmUpFailedPage = pageId
      return
    }
    drawWarmUp(r, surface.getCanvas(), cold)
    surface.flush()
    for (const effect of cold) r.warmEffects.add(effect)
  } catch {
    // Optional work: a failure must not interrupt the frame that ran it.
    r.effectLayerPaint.setImageFilter(null)
    r.effectWarmUpFailedPage = pageId
  } finally {
    surface?.dispose()
  }
}
