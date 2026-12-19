import type { EditorState } from '@open-pencil/core'
import type { TitleIcons } from '@open-pencil/core/canvas'
import type { ViewportTransform } from '@open-pencil/core/geometry'
import type { ColorProfile } from '@open-pencil/scene-graph'
import type { Rect } from '@open-pencil/scene-graph/primitives'

/**
 * Options for {@link useCanvas}.
 */
export type CanvasRenderLayer = 'full' | 'scene' | 'overlays'

export interface UseCanvasOptions {
  shouldSuspendRender?: () => boolean
  /** The SVG each frame and component title button draws, such as an icon set's. */
  titleIcons?: TitleIcons
  /**
   * Selects which render layer this canvas owns.
   */
  layer?: CanvasRenderLayer
  /**
   * Forces ruler visibility on or off for this canvas.
   *
   * When omitted, the composable falls back to viewport and URL-param logic.
   */
  showRulers?: boolean
  /**
   * Screen rectangles of UI floating over this canvas, in canvas CSS pixels, read every frame.
   * Overlays that pin to the viewport edge, such as issue edge pins, keep clear of them.
   */
  getOverlayObstacles?: () => readonly Rect[]
  /**
   * Keeps the drawing buffer after presenting frames.
   *
   * Useful for screenshot or pixel-readback workflows, but may increase memory
   * usage depending on the browser and GPU backend.
   */
  preserveDrawingBuffer?: boolean
  /**
   * Called once the rendering surface is ready.
   */
  onReady?: () => void
  /**
   * Called instead of `onReady` when the surface cannot start, as when CanvasKit fails to
   * load. Without it the failure is left unhandled.
   */
  onFailed?: (error: unknown) => void
  /**
   * Reports the color space the canvas actually presents, including fallbacks, or null
   * when no surface could be configured.
   */
  onPresentation?: (colorSpace: ColorProfile | null) => void
  /**
   * Supplies the view state rendered by this canvas. Defaults to `editor.state`.
   *
   * Multiple canvas surfaces can use independent view state while sharing one
   * document graph, history, and editor event bus.
   */
  getRenderState?: () => EditorState
  /**
   * Called after each frame this canvas draws, with the pan and zoom it was drawn at. DOM laid
   * over the canvas, such as preview islands, follows these to stay in step with the drawing
   * instead of running ahead of it while the canvas is still catching up.
   */
  onFrame?: (view: ViewportTransform) => void
  /**
   * Receives this canvas surface's CSS viewport size after creation and resize.
   */
  onViewportResize?: (width: number, height: number) => void
  /**
   * Receives how far this canvas moved in the browser viewport when it was resized, as when a
   * panel beside it hides. Pan the view by as much the other way to keep the drawing still on
   * screen. Not called by default; on a page that scrolls, a move measured here includes scroll.
   */
  onViewportMove?: (dx: number, dy: number) => void
}
