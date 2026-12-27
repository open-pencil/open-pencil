import type { DesignDocument, DesignNode } from '#dom-css/types'
import { escapeAttribute } from 'entities'

import { html as markup } from '@open-pencil/emit'

import { serializeHTML, tailwindClasses } from '../html'
import { assetFiles, type ExportHTMLFile } from './files'
import { designFontRequests, fontFaceStylesheet, type WebFontFaceResolver } from './fonts'
import { stageBounds, stagedNodes } from './stage'
import { compileTailwindClasses, styleClasses, supportedClasses, tokenCSS } from './styles'

export interface ExportHTMLBundleOptions {
  html?: 'fragment' | 'standalone'
  style?: 'inline' | 'tailwind'
  assets?: 'inline' | 'external'
  /** Resolves font files to include with external assets; `none` includes no fonts. */
  fonts?: 'none' | WebFontFaceResolver
  assetBasePath?: string
}

export interface ExportHTMLBundle {
  entrypoint: string
  files: ExportHTMLFile[]
}

type BundleOptions = Required<ExportHTMLBundleOptions>

const RESET_CSS =
  '*,*::before,*::after{box-sizing:border-box}html,body{margin:0;padding:0}body{font-family:system-ui,sans-serif;background:#fff}'

function styleTag(css: string): string {
  return css ? markup.styleElement(css) : ''
}

/**
 * The scripts the page runs, such as the one that plays slides' builds on clicks: export's own
 * functions, which read the page and hold nothing from the design.
 */
function scriptTags(document: DesignDocument): string {
  return (document.scripts ?? []).map((script) => `<script>${script}</script>`).join('')
}

/** A standalone page: its stylesheet, linked or inline, and its layers on their stage. */
function page(head: string, body: string, document: DesignDocument): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${head}</head><body><main data-open-pencil-html="standalone" class="op-stage">${body}</main>${scriptTags(document)}</body></html>`
}

/** The page's layers with their styles as classes, and the CSS those classes need. */
async function styledLayers(
  document: DesignDocument,
  nodes: readonly DesignNode[],
  style: BundleOptions['style']
): Promise<{ nodes: DesignNode[]; css: string }> {
  if (style === 'tailwind') {
    const styled = tailwindClasses(nodes, document.tokens?.themeVariables() ?? [])
    const tokens = await tokenCSS(document, 'tailwind')
    return { nodes: styled.nodes, css: await compileTailwindClasses(styled.classNames, tokens) }
  }
  const styled = styleClasses(nodes)
  return { nodes: styled.nodes, css: `${await tokenCSS(document, 'css')}${styled.rules.join('')}` }
}

/** `@font-face` rules for the faces the page's text uses, with their files, when it ships fonts. */
async function fontFaces(
  document: DesignDocument,
  options: BundleOptions
): Promise<{ css: string; files: ExportHTMLFile[] }> {
  if (options.fonts === 'none') return { css: '', files: [] }
  const fonts = await options.fonts(designFontRequests(document), `${options.assetBasePath}/fonts`)
  // The stylesheet is a file in the assets folder, which its font URLs are relative to.
  return { css: await fontFaceStylesheet(fonts, { from: options.assetBasePath }), files: fonts }
}

async function exportStandaloneHTML(
  document: DesignDocument,
  options: BundleOptions
): Promise<ExportHTMLBundle> {
  const stage = stageBounds(document)
  // A presentation lays out its own page; other layers are fitted into a stage of their bounds.
  const placed = document.presentation ? document.children : stagedNodes(document, stage)
  const stageCSS =
    document.presentation?.css ??
    `.op-stage{position:relative;width:${stage.width}px;height:${stage.height}px;overflow:hidden;background:transparent}`
  const stylesheet = (layers: string) =>
    `${RESET_CSS}${stageCSS}${document.keyframes?.join('') ?? ''}${layers}`

  if (options.assets === 'inline') {
    const styled = await styledLayers(document, placed, options.style)
    const body = serializeHTML({ ...document, children: styled.nodes })
    const content = page(styleTag(stylesheet(styled.css)), body, document)
    return { entrypoint: 'index.html', files: [{ path: 'index.html', content }] }
  }

  // Pictures and animations move into files on the tree, before its styles become classes, which
  // name what they draw.
  const assets = assetFiles(options.assetBasePath)
  const styled = await styledLayers(document, placed.map(assets.extract), options.style)
  const css = assets.extractCSS(stylesheet(styled.css), options.assetBasePath)
  const body = serializeHTML({ ...document, children: styled.nodes })
  const fonts = await fontFaces(document, options)
  const cssPath = `${options.assetBasePath}/openpencil.css`
  const link = `<link rel="stylesheet" href="${escapeAttribute(cssPath)}">`
  return {
    entrypoint: 'index.html',
    files: [
      { path: 'index.html', content: page(link, body, document) },
      { path: cssPath, content: `${fonts.css}${assets.inlineImages()}${css}` },
      ...fonts.files,
      ...assets.files
    ]
  }
}

export async function exportHTMLBundle(
  document: DesignDocument,
  options: ExportHTMLBundleOptions = {}
): Promise<ExportHTMLBundle> {
  const resolved: BundleOptions = {
    html: options.html ?? 'fragment',
    style: options.style ?? 'inline',
    assets: options.assets ?? 'inline',
    fonts: options.fonts ?? 'none',
    assetBasePath: options.assetBasePath ?? 'assets'
  }

  if (resolved.html === 'standalone') return exportStandaloneHTML(document, resolved)

  // A fragment has no stylesheet of its own, so its layers' keyframes and smoothed corners come
  // with it; Tailwind writes the corners as utilities.
  const { nodes, css } =
    resolved.style === 'tailwind'
      ? { ...tailwindClasses(document.children, document.tokens?.themeVariables() ?? []), css: '' }
      : supportedClasses(document.children)
  const html = serializeHTML({ ...document, children: nodes })
  const content = `${styleTag(`${document.keyframes?.join('') ?? ''}${css}`)}${html}${scriptTags(document)}`
  return { entrypoint: 'index.html', files: [{ path: 'index.html', content }] }
}
