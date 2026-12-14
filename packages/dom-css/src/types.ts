import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import type { Rect } from '@open-pencil/scene-graph/primitives'
import type { ShaderPreset } from '@open-pencil/scene-graph/shaders'

import type { CSSFontFaceRule } from './import/font-faces'
import type { DesignTokens } from './tokens/references'

export type DesignNode = DesignElement | DesignText

/**
 * A root custom property: as declared, such as `var(--primary)` for an alias, and what it computes
 * to where that is a color, a length in pixels, or a number.
 */
export interface DesignCustomProperty {
  declared: string
  color?: string
  length?: number
  number?: number
}

/** An element as another mode of a theme styles it. */
export interface DesignElementMode {
  computedStyle?: DesignStyleDeclaration
  references?: DesignStyleDeclaration
}

export interface DesignDocument {
  type: 'document'
  children: DesignNode[]
  stylesheets?: DesignStyleSheet[]
  /**
   * The `@font-face` rules of the page's stylesheets, linked and imported ones included, for a
   * host to load the faces its text is set in.
   */
  fontFaces?: CSSFontFaceRule[]
  /**
   * The color the page's canvas is painted: the root element's background, or the body's when the
   * root has none, as CSS paints it; none when neither has one, which a browser shows as white.
   */
  background?: string
  /**
   * The root element's custom properties, by name, when the runtime was asked for references.
   */
  customProperties?: Record<string, DesignCustomProperty>
  /** The root or body element whose background `background` is, with its styles in each mode. */
  canvas?: DesignElement
  /** The root's custom properties in each further mode `CSSComputeOptions.modes` names. */
  modes?: { customProperties?: Record<string, DesignCustomProperty> }[]
  sourceGraph?: SceneGraph
  /** Variable references the projection wrote, for Tailwind names and the token stylesheet. */
  tokens?: DesignTokens
  /** The `@keyframes` rules its layers' `animation` names, as a timeline plays their motion. */
  keyframes?: string[]
  /** Scripts the page runs, such as the one that plays slides' builds on clicks. */
  scripts?: string[]
  /**
   * A page that presents its content, such as a deck one slide at a time: its own styles, in
   * place of the stage a standalone page fits its layers in.
   */
  presentation?: { css: string }
}

/** How a Motion value eases from one keyframe to the next: straight, or a cubic Bézier. */
export type MotionEase =
  | 'linear'
  | [x1: number, y1: number, x2: number, y2: number]
  /**
   * A spring's easing, the oscillator `segmentSpring` gives over the stretch's progress, which an
   * export writes as a function Motion calls with progress, and a page plays as one.
   */
  | { spring: { natural: number; ratio: number } }

/**
 * A layer's motion as the Motion library plays it, by value: its keyframes, when each is
 * reached as a share of the timeline, and how each stretch eases. Moves, turns, and scales are
 * Motion's own `x`, `y`, `rotate`, `scaleX`, and `scaleY`; other values are CSS properties in
 * camel case.
 */
export interface LayerMotion {
  /** Seconds the timeline runs. */
  duration: number
  /** Whether it starts over when it ends. */
  loop: boolean
  /** Whether it starts by itself; one that does not waits at its start. */
  autoplay: boolean
  values: Record<string, { keyframes: (string | number)[]; times: number[]; ease: MotionEase[] }>
  /** The layer's own turn, in degrees, which Motion's transform must keep. */
  rotate: number
}

export interface DesignElement {
  type: 'element'
  tagName: string
  attrs: Record<string, string>
  children: DesignNode[]
  inlineStyle?: DesignStyleDeclaration
  computedStyle?: DesignStyleDeclaration
  /** Where the engine that computed the styles laid the element out, when it was asked to. */
  layout?: DesignLayout
  /**
   * Properties whose values come from the root's custom properties, as the winning declaration
   * writes them, when the runtime was asked for references.
   */
  references?: DesignStyleDeclaration
  /** Its computed styles and references in each further mode `CSSComputeOptions.modes` names. */
  modes?: DesignElementMode[]
  /** The picture an `<img>` shows, as the runtime that styled the page loaded it. */
  image?: DesignResource
  /** Its motion on its frame's timeline, for exports that play it with the Motion library. */
  motion?: LayerMotion
  /**
   * The pictures its `background-image` layers show, as the runtime that styled the page loaded
   * them, each by the address its computed `url()` names.
   */
  backgroundImages?: DesignResource[]
  /** The picture its `mask-image` shows, as the runtime that styled the page loaded it. */
  maskImage?: DesignResource
  sourceSceneNodeId?: string
  sourceSceneNode?: SceneNode
  /**
   * The shader the layer fills with, which plays behind its content: a framework draws it with
   * the `shaders` library, static HTML shows `frame`, its still frame as a data URL.
   */
  shader?: { preset: ShaderPreset; frame?: string }
  /** The Lottie file a `<canvas>` plays in place of its layer's layers, as a URL a player loads. */
  lottie?: string
  /**
   * A text layer's element, in which whitespace shows however its content is split into runs,
   * blocks, or animated pieces, so a serializer adds none inside it.
   */
  whitespaceSensitive?: boolean
}

/** A file a page loads, such as a stylesheet, a font, or a picture, as its host fetched it. */
export interface DesignResource {
  /** Where it came from, after redirects. */
  url: string
  bytes: Uint8Array
  /** Its media type without parameters, such as `image/svg+xml`, when the host knows it. */
  contentType?: string
}

/**
 * Fetches a file a page loads; null when it cannot. `signal` aborts when the request runs out of
 * time, and styling goes on without it.
 */
export type DesignResourceFetch = (
  url: string,
  signal: AbortSignal
) => Promise<DesignResource | null>

export interface DesignText {
  type: 'text'
  text: string
  /**
   * When the runtime recorded layout, the boxes of the text's words, one on each line they are on,
   * in CSS pixels from the top-left of the document, without the spaces at their ends.
   */
  lines?: Rect[]
  /** Where in `text` the first word of each of `lines` starts, in UTF-16 code units. */
  lineStarts?: number[]
}

export interface DesignStyleSheet {
  type: 'stylesheet'
  cssText: string
  href?: string
}

export type DesignStyleDeclaration = Record<string, string>

/**
 * An element as laid out, in CSS pixels from the top-left of the document, before transforms,
 * which move what is drawn but not the layout. `fragments` are an inline element's boxes, one per
 * line it spans, and `lines` are the line boxes of the text it holds directly or through its
 * inline descendants.
 */
export interface DesignLayout {
  box: Rect
  fragments?: Rect[]
  lines?: Rect[]
}

/** The viewport an engine lays the document out in; `height` resolves `vh` units. */
export interface DesignViewport {
  width: number
  height: number
}

export interface CSSComputeOptions {
  includeBrowserDefaults?: boolean
  /** Record where each element is laid out as well as its computed style. */
  layout?: boolean
  viewport?: DesignViewport
  /** Report which of the root's custom properties styles come from; the HTML engine does. */
  references?: boolean
  /** Attributes of the root element, such as the class a theme is switched with. */
  rootAttributes?: Record<string, string>
  /**
   * The root attributes of further modes of a theme, such as `{ class: 'dark' }`, to style the
   * same elements in; each element records what it computes to in them (`DesignElement.modes`).
   */
  modes?: Record<string, string>[]
}

export interface CSSRuntime {
  readonly kind: 'browser' | 'headless'
  parseHTML(html: string): DesignDocument
  serializeHTML(document: DesignDocument): string
  computeStyles(
    document: DesignDocument,
    cssText?: string,
    options?: CSSComputeOptions
  ): Promise<DesignDocument>
}
