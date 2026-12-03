import {
  attachImages,
  backgroundImageURLs,
  parseFontFaceRules,
  parseHTMLDocument,
  parseStylesheetImports,
  type CSSFontFaceRule,
  type CSSComputeOptions,
  type CSSRuntime,
  type DesignElement,
  type DesignResource,
  type DesignResourceFetch
} from '@open-pencil/dom-css'
import { serializeHTML } from '@open-pencil/dom-css/export'

import type { HTMLEngine } from './engine'
import { loadHTMLEngine } from './load'
import { DEFAULT_VIEWPORT, documentHTML, styledDocument } from './styles/document'

/** A font a page's `@font-face` rule loads: the face the rule declares, and the file as TrueType or OpenType. */
export interface HTMLEngineFontFace {
  family: string
  weight: number
  italic: boolean
  url: string
  bytes: Uint8Array
  /**
   * Where its rule comes among the page's `@font-face` rules, which their files load in no
   * particular order: of the files a face is split into, the first rule's comes first.
   */
  order: number
}

export interface HTMLEngineRuntimeOptions {
  /** The engine to lay documents out with, with the fonts they may use registered. */
  engine?: () => Promise<HTMLEngine>
  /** The document's URL, which its relative URLs resolve against. */
  baseURL?: string
  /**
   * Answers the stylesheets, fonts, and images the document asks for. A stylesheet is read for
   * its `@font-face` rules when it comes with a CSS content type.
   */
  fetch?: DesignResourceFetch
  /**
   * Receives each font the page's `@font-face` rules load, as the engine lays text out in it, so
   * a host can draw that text in the same font. The layout waits for it.
   */
  onFontFace?: (face: HTMLEngineFontFace) => void | Promise<void>
}

function isStylesheet(resource: DesignResource): boolean {
  return resource.contentType?.split(';')[0]?.trim().toLowerCase() === 'text/css'
}

/**
 * A fetch that also reads the page's `@font-face` rules, from its own CSS and every stylesheet it
 * fetches, and passes each font they load to `onFontFace` as the engine receives it.
 */
function fontFaceFetch(
  engine: HTMLEngine,
  cssText: string,
  options: HTMLEngineRuntimeOptions
): DesignResourceFetch | undefined {
  const { fetch, onFontFace } = options
  if (!fetch || !onFontFace) return fetch
  const rules = new Map<string, CSSFontFaceRule[]>()
  // Each rule's place among the page's, in the order the page's CSS has them.
  const order = new Map<CSSFontFaceRule, number>()
  // What CSS imports is a stylesheet whatever its name or the type it is served as.
  const stylesheets = new Set<string>()
  // The engine fetches a file once per rule that names it; each face is passed on once.
  const delivered = new Set<string>()
  const learn = (css: string, base: string | undefined) => {
    for (const rule of parseFontFaceRules(css, base)) {
      order.set(rule, order.size)
      for (const source of rule.sources) rules.set(source, [...(rules.get(source) ?? []), rule])
    }
    for (const url of parseStylesheetImports(css, base)) stylesheets.add(url)
  }
  learn(cssText, options.baseURL)
  return async (url, signal) => {
    const resource = await fetch(url, signal)
    if (!resource) return null
    if (isStylesheet(resource) || stylesheets.has(url) || stylesheets.has(resource.url)) {
      learn(new TextDecoder().decode(resource.bytes), resource.url)
    }
    // One file can serve several rules, such as a family and an alias of it.
    const served = rules.get(url) ?? rules.get(resource.url) ?? []
    const bytes = served.length > 0 ? engine.decodeFont(resource.bytes) : null
    for (const rule of served) {
      const face = `${url}|${rule.family}|${rule.weight}|${rule.italic}`
      if (!bytes || delivered.has(face)) continue
      delivered.add(face)
      await onFontFace({
        family: rule.family,
        weight: rule.weight,
        italic: rule.italic,
        url,
        bytes,
        order: order.get(rule) ?? order.size
      })
    }
    return resource
  }
}

/** A fetch that also keeps what it answered, by the URL asked for and the one it came from. */
function keepingFetch(
  fetch: DesignResourceFetch | undefined,
  answered: Map<string, DesignResource>
): DesignResourceFetch | undefined {
  if (!fetch) return undefined
  return async (url, signal) => {
    const resource = await fetch(url, signal)
    if (resource) answered.set(url, resource).set(resource.url, resource)
    return resource
  }
}

/** A fetch that answers from what the engine already loaded before it asks `fetch`. */
function loadedFirst(
  answered: ReadonlyMap<string, DesignResource>,
  fetch: DesignResourceFetch | undefined
): DesignResourceFetch | undefined {
  if (!fetch) return undefined
  return async (url, signal) => answered.get(url) ?? fetch(url, signal)
}

/**
 * A `<video>`'s poster, which a browser shows until the video plays, by its address resolved
 * against the page's. The engine lays videos out without loading it, so it is read as a
 * background picture is.
 */
function posterOf(
  element: DesignElement,
  baseURL: string | undefined
): [DesignElement, string] | undefined {
  const { poster } = element.attrs
  if (element.tagName.toLowerCase() !== 'video' || !poster || !URL.canParse(poster, baseURL)) {
    return undefined
  }
  return [element, new URL(poster, baseURL).href]
}

/** What an `<img>` loaded, by its `src` resolved against the page's address. */
function imageOf(
  element: DesignElement,
  answered: ReadonlyMap<string, DesignResource>,
  baseURL: string | undefined
): DesignResource | undefined {
  const { src } = element.attrs
  if (element.tagName.toLowerCase() !== 'img' || !src || !URL.canParse(src, baseURL)) {
    return undefined
  }
  return answered.get(new URL(src, baseURL).href)
}

export function createHTMLEngineRuntime(options: HTMLEngineRuntimeOptions = {}): CSSRuntime {
  const engine = options.engine ?? loadHTMLEngine
  return {
    kind: 'headless',
    parseHTML: parseHTMLDocument,
    serializeHTML,
    async computeStyles(document, cssText = '', compute: CSSComputeOptions = {}) {
      const laidOut = await engine()
      // The pictures the engine loads to lay images out go with their elements, so the layers
      // they become show them without fetching them again.
      const answered = new Map<string, DesignResource>()
      const fetch = keepingFetch(options.fetch, answered)
      const body = serializeHTML(document)
      const pageFetch = fontFaceFetch(laidOut, cssText, { ...options, fetch })
      const capture = await laidOut.layout(documentHTML(body, cssText), {
        rootAttributes: compute.rootAttributes,
        baseURL: options.baseURL,
        viewport: compute.viewport ?? DEFAULT_VIEWPORT,
        fetch: pageFetch,
        references: compute.references,
        modes: compute.modes
      })
      const { styled, pairs, generated } = styledDocument(document, capture, compute)
      for (const [element] of pairs) {
        const image = imageOf(element, answered, options.baseURL)
        if (image) element.image = image
      }
      // Background pictures the engine loaded are kept; any it did not are read as images are.
      // Generated content draws them too.
      const backgrounds = [...pairs.map(([element]) => element), ...generated].filter(
        (element) => backgroundImageURLs(element).length > 0
      )
      const posters = pairs.flatMap(([element]) => {
        const poster = posterOf(element, options.baseURL)
        return poster ? [poster] : []
      })
      await attachImages(posters, loadedFirst(answered, options.fetch), backgrounds)
      return styled
    }
  }
}
