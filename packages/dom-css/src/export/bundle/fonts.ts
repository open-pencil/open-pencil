import type { DesignDocument, DesignNode } from '#dom-css/types'
import type { CSSFontFaceRule } from '@acemir/cssom'

import { normalizeFontFamily } from '@open-pencil/scene-graph/font-style'

/** A font face the exported text uses. */
export interface WebFontFaceRequest {
  family: string
  weight: number
  style?: 'normal' | 'italic'
}

/** A font file to ship next to the page, described as an `@font-face` rule. */
export interface WebFontFaceAsset {
  family: string
  weight: string | number | [number, number]
  style: string
  display?: string
  stretch?: string
  unicodeRange?: string[]
  format: 'woff2' | 'woff' | 'opentype' | 'truetype'
  path: string
  content: Uint8Array
}

/** Finds font files for the requested faces; paths start with `assetBasePath`. */
export type WebFontFaceResolver = (
  fonts: WebFontFaceRequest[],
  assetBasePath: string
) => Promise<WebFontFaceAsset[]>

function collectFontRequests(node: DesignNode, fonts: Map<string, WebFontFaceRequest>): void {
  if (node.type === 'text') return
  const source = node.sourceSceneNode
  if (source?.type === 'TEXT') {
    const family = normalizeFontFamily(source.fontFamily)
    const style = source.italic ? 'italic' : 'normal'
    const key = `${family}|${source.fontWeight}|${style}`
    fonts.set(key, { family, weight: source.fontWeight, style })
  }
  for (const child of node.children) collectFontRequests(child, fonts)
}

function serializeFontWeight(weight: string | number | [number, number]): string {
  return Array.isArray(weight) ? weight.join(' ') : String(weight)
}

function fontSourceValue(asset: WebFontFaceAsset, from: string): string {
  // Relative to the stylesheet's folder, which the asset's path may start with.
  const path =
    from && asset.path.startsWith(`${from}/`) ? asset.path.slice(from.length + 1) : asset.path
  const url = new URL(path, 'file:///')
  const escapedPath = url.pathname.slice(1)
  return ['url(', JSON.stringify(escapedPath), ') format(', JSON.stringify(asset.format), ')'].join(
    ''
  )
}

interface FontFaceCSSOptions {
  /** The folder the stylesheet is in, which font paths are written relative to. */
  from: string
  /** `font-display` for every face, rather than each face's own. */
  display?: string
}

function fontFaceCSS(
  FontFaceRule: typeof CSSFontFaceRule,
  asset: WebFontFaceAsset,
  options: FontFaceCSSOptions
): string {
  const rule = new FontFaceRule()
  rule.style.setProperty('font-family', JSON.stringify(asset.family))
  rule.style.setProperty('src', fontSourceValue(asset, options.from))
  rule.style.setProperty('font-weight', serializeFontWeight(asset.weight))
  rule.style.setProperty('font-style', asset.style)
  rule.style.setProperty('font-display', options.display ?? asset.display ?? 'swap')
  if (asset.stretch) rule.style.setProperty('font-stretch', asset.stretch)
  if (asset.unicodeRange && asset.unicodeRange.length > 0) {
    rule.style.setProperty('unicode-range', asset.unicodeRange.join(','))
  }
  return rule.cssText
}

/** Every font face a document's text uses, once each. */
export function designFontRequests(document: DesignDocument): WebFontFaceRequest[] {
  const requests = new Map<string, WebFontFaceRequest>()
  for (const child of document.children) collectFontRequests(child, requests)
  return [...requests.values()]
}

/** `@font-face` rules for font files, as a stylesheet in the folder `options.from`. */
export async function fontFaceStylesheet(
  assets: readonly WebFontFaceAsset[],
  options: FontFaceCSSOptions
): Promise<string> {
  if (assets.length === 0) return ''
  // Loaded only when fonts ship as files; the CSS object model is not bundled for browsers.
  const cssom = await import('@acemir/cssom')
  return assets.map((asset) => fontFaceCSS(cssom.CSSFontFaceRule, asset, options)).join('')
}
