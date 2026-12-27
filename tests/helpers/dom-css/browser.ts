import type * as BrowserRuntimeModule from '#dom-css/runtime/browser'
import type { Page } from '@playwright/test'
import { groupBy, pick } from 'es-toolkit'

import type * as LayersModule from '@open-pencil/core/io/formats/html/layers'
import type { CSSComputeOptions, DesignDocument, DesignNode } from '@open-pencil/dom-css'
import type * as DOMCSSBrowserModule from '@open-pencil/dom-css/browser'
import type * as ExportModule from '@open-pencil/dom-css/export'
import type { SceneGraph, SceneNode, Variable } from '@open-pencil/scene-graph'
import type * as SceneGraphModule from '@open-pencil/scene-graph'
import type { Rect } from '@open-pencil/scene-graph/primitives'

import { test } from '#tests/e2e/fixtures'
import { pageModule } from '#tests/helpers/runner/browser/handle'

const BROWSER_RUNTIME_MODULE = '/packages/dom-css/src/runtime/browser.ts'
const DOM_CSS_BROWSER_MODULE = '@open-pencil/dom-css/browser'

async function ensureAppPage(page: Page) {
  const baseURL = test.info().project.use.baseURL
  if (!baseURL) throw new Error('App tests require a configured baseURL')
  const origin = new URL(baseURL).origin
  if (new URL(page.url()).origin !== origin) {
    await page.goto(origin)
  }
}

/**
 * The token stylesheet for a small theme, written in the page so values and conditions are
 * checked by the browser's own CSS parser: valid ones kept, ones that close their rule left out.
 */
export async function browserTokenStylesheet(page: Page) {
  await ensureAppPage(page)
  const exportModule = await pageModule<typeof ExportModule>(page, '@open-pencil/dom-css/export')
  const graphModule = await pageModule<typeof SceneGraphModule>(page, '@open-pencil/scene-graph')
  return exportModule.evaluate(
    async ({ tokenStylesheet }, { graphModule: { SceneGraph } }) => {
      const graph = new SceneGraph()
      graph.addCollection({
        id: 'theme',
        name: 'Theme',
        modes: [
          { modeId: 'light', name: 'Light' },
          { modeId: 'dark', name: 'Dark' },
          { modeId: 'evil', name: 'Evil', condition: '.x } body { display: none' }
        ],
        defaultModeId: 'light',
        variableIds: []
      })
      const add = (
        id: string,
        name: string,
        type: Variable['type'],
        values: Variable['valuesByMode'],
        extra = {}
      ) =>
        graph.addVariable({
          id,
          name,
          type,
          collectionId: 'theme',
          valuesByMode: values,
          description: '',
          hiddenFromPublishing: false,
          ...extra
        })
      add('surface', 'Surface', 'COLOR', {
        light: { r: 1, g: 1, b: 1, a: 1 },
        dark: { r: 0, g: 0, b: 0, a: 1 },
        evil: { r: 1, g: 0, b: 0, a: 1 }
      })
      add(
        'gutter',
        'Gutter',
        'FLOAT',
        { light: 24, dark: 24, evil: 24 },
        {
          scopes: ['GAP'],
          expressions: { light: { css: 'clamp(1rem, 4vw, 2rem)', resolved: 24 } }
        }
      )
      add(
        'gap',
        'Gap',
        'FLOAT',
        { light: 8, dark: 8, evil: 8 },
        {
          expressions: { light: { css: '1px; } body { display: none', resolved: 8 } }
        }
      )
      const { css, issues } = await tokenStylesheet(graph, { format: 'css' })
      return { css, issues: issues.map((issue: { message: string }) => issue.message) }
    },
    { graphModule }
  )
}

export async function setStyledContent(page: Page, css: string, body: string) {
  await page.setContent(`
    <style>${css}</style>
    ${body}
  `)
}

export async function browserRuntimeComputeStyles(
  page: Page,
  document: DesignDocument,
  cssText: string,
  compute: CSSComputeOptions = {}
) {
  await ensureAppPage(page)

  const runtimeModule = await pageModule<typeof BrowserRuntimeModule>(page, BROWSER_RUNTIME_MODULE)
  return runtimeModule.evaluate(
    async ({ createBrowserCSSRuntime }, { designDocument, css, computeOptions }) => {
      const runtime = createBrowserCSSRuntime({ document: window.document })
      return runtime.computeStyles(designDocument, css, computeOptions)
    },
    {
      designDocument: document,
      css: cssText,
      computeOptions: compute
    }
  )
}

/** Where a browser import starts: HTML, or a card of Tailwind `classes` around a heading. */
type BrowserImportSource = { html: string } | { classes: readonly string[] }

/**
 * The first layer on the page a public browser import builds from `source`, and the image
 * hashes whose bytes it stored, read in the page through `@open-pencil/dom-css/browser`.
 */
async function importedFirstLayer(page: Page, source: BrowserImportSource, cssText: string) {
  await ensureAppPage(page)
  await page.setContent('<main></main>')

  const browserModule = await pageModule<typeof DOMCSSBrowserModule>(page, DOM_CSS_BROWSER_MODULE)
  return browserModule.evaluate(
    async ({ browserHTMLToSceneGraph, browserJSXToSceneGraph, jsx }, { from, css }) => {
      const graph: SceneGraph =
        'html' in from
          ? await browserHTMLToSceneGraph(from.html, { cssText: css })
          : await browserJSXToSceneGraph(
              jsx('article', {
                class: from.classes.join(' '),
                children: jsx('h1', { children: 'OpenPencil' })
              }),
              { cssText: css }
            )
      const pageNode = graph.getPages()[0]
      const layer = pageNode ? graph.getChildren(pageNode.id)[0] : undefined
      return layer ? { layer, storedImages: [...graph.images.keys()] } : null
    },
    { from: source, css: cssText }
  )
}

/** The card frame's size and layout. */
function cardLayout(layer: SceneNode) {
  return pick(layer, ['height', 'itemSpacing', 'layoutMode', 'paddingLeft', 'type', 'width'])
}

export async function publicBrowserHTMLSceneGraph(page: Page, html: string, cssText = '') {
  const imported = await importedFirstLayer(page, { html }, cssText)
  return imported ? cardLayout(imported.layer) : null
}

export async function publicBrowserSceneGraph(page: Page, classes: string[], cssText: string) {
  const imported = await importedFirstLayer(page, { classes }, cssText)
  return imported ? cardLayout(imported.layer) : null
}

export async function publicBrowserImageNode(page: Page, html: string, cssText: string) {
  const imported = await importedFirstLayer(page, { html }, cssText)
  if (!imported) return null
  const { layer: image, storedImages } = imported
  const fill = image.fills[0]
  return {
    fillType: fill?.type,
    hasImageBytes: fill?.imageHash ? storedImages.includes(fill.imageHash) : false,
    height: image.height,
    imageScaleMode: fill?.imageScaleMode,
    type: image.type,
    width: image.width
  }
}

export async function publicBrowserTextNode(page: Page, html: string, cssText: string) {
  await ensureAppPage(page)
  await page.setContent('<main></main>')

  const browserModule = await pageModule<typeof DOMCSSBrowserModule>(page, DOM_CSS_BROWSER_MODULE)
  return browserModule.evaluate(
    async ({ browserHTMLToSceneGraph }, { sourceHTML, css }) => {
      const graph = await browserHTMLToSceneGraph(sourceHTML, { cssText: css })
      return [...graph.getAllNodes()].find((node: SceneNode) => node.type === 'TEXT')
    },
    { sourceHTML: html, css: cssText }
  )
}

export async function computedStyleProperties(
  page: Page,
  selector: string,
  properties: readonly string[]
) {
  return page.locator(selector).evaluate((element, styleProperties) => {
    const computed = getComputedStyle(element)
    return Object.fromEntries(
      styleProperties.map((property) => [property, computed.getPropertyValue(property)])
    )
  }, properties)
}

const CORE_HTML_LAYERS_MODULE = '@open-pencil/core/io/formats/html/layers'

/** A layer of imported HTML, as the probes below report it. */
export interface ImportedLayerSummary {
  name: string
  type: SceneNode['type']
  text: string
  /** Where the layer sits on the page. */
  x: number
  y: number
  width: number
  height: number
  /** How many fills and strokes it shows. */
  paints: number
}

interface BrowserImport {
  /** The box the browser laid out for each element with an id. */
  captured: Record<string, Rect>
  /** The words of each block with an id that holds only text, which its text layer holds. */
  texts: Record<string, string>
  /** The widest of the lines each element with an id wrapped its text to. */
  widestLines: Record<string, number>
  /** Every layer in tree order, with its box on the page before any rotation. */
  layers: (ImportedLayerSummary & { x: number; y: number; layoutMode: SceneNode['layoutMode'] })[]
}

/**
 * Imports HTML as the app does: styled and laid out by the browser, then built into layers by
 * Core.
 */
async function importInBrowser(
  page: Page,
  html: string,
  viewport: { width: number; height: number }
): Promise<BrowserImport> {
  await ensureAppPage(page)
  const browserModule = await pageModule<typeof DOMCSSBrowserModule>(page, DOM_CSS_BROWSER_MODULE)
  const layersModule = await pageModule<typeof LayersModule>(page, CORE_HTML_LAYERS_MODULE)
  return browserModule.evaluate(
    async (
      { browserHTMLToDesignDocument },
      { source, size, layersModule: { sceneGraphFromStyledHTML } }
    ) => {
      const styled: DesignDocument = await browserHTMLToDesignDocument(source, {
        compute: { layout: true, viewport: size }
      })
      const graph: SceneGraph = await sceneGraphFromStyledHTML(styled)
      const captured: Record<string, Rect> = {}
      const texts: Record<string, string> = {}
      const widestLines: Record<string, number> = {}
      const walk = (nodes: DesignNode[]) => {
        for (const node of nodes) {
          if (node.type !== 'element') continue
          if (node.attrs.id && node.layout) captured[node.attrs.id] = node.layout.box
          if (node.attrs.id && node.layout?.lines && node.layout.lines.length > 1) {
            widestLines[node.attrs.id] = node.layout.lines.reduce(
              (widest, line) => Math.max(widest, line.width),
              0
            )
          }
          const words = node.children.map((child) => (child.type === 'text' ? child.text : null))
          // A block's text layer takes the box of its lines; an inline element's box is shorter.
          if (node.attrs.id && node.layout?.lines?.length && !words.includes(null)) {
            texts[node.attrs.id] = words.join('').replace(/\s+/g, ' ').trim()
          }
          walk(node.children)
        }
      }
      walk(styled.children)
      const layers = graph.flattenTree(graph.getPages()[0].id).map(({ node }) => {
        const position = graph.getAbsolutePosition(node.id)
        // A layer's position is its rotated corner; the box before rotation shares its center,
        // as a browser's layout box does with its transformed box.
        const turn = (node.rotation * Math.PI) / 180
        const center = {
          x: position.x + (node.width / 2) * Math.cos(turn) - (node.height / 2) * Math.sin(turn),
          y: position.y + (node.width / 2) * Math.sin(turn) + (node.height / 2) * Math.cos(turn)
        }
        return {
          name: node.name,
          type: node.type,
          text: node.text,
          x: center.x - node.width / 2,
          y: center.y - node.height / 2,
          width: node.width,
          height: node.height,
          paints: [...node.fills, ...node.strokes].filter((paint) => paint.visible).length,
          layoutMode: node.layoutMode
        }
      })
      return { captured, texts, widestLines, layers }
    },
    {
      source: html,
      size: viewport,
      layersModule
    }
  )
}

/** An element with an id: its captured box, and the box of the layer named for it. */
export interface ImportedLayer {
  id: string
  type: SceneNode['type']
  captured: Rect
  layer: Rect
  layoutMode: SceneNode['layoutMode']
  /** For text that wrapped, the widest of its lines. */
  widestLine?: number
}

/** Imports HTML as the app does, and pairs each element with an id with the layer built for it. */
export async function browserImportedLayers(
  page: Page,
  html: string,
  viewport: { width: number; height: number }
): Promise<ImportedLayer[]> {
  const { captured, texts, widestLines, layers } = await importInBrowser(page, html, viewport)
  // A layer is named for its element's id, except a text layer the element itself became, which
  // is named for its words; elements with the same words pair with their layers in order.
  const named = new Set(layers.map((layer) => layer.name))
  const byText = groupBy(
    Object.entries(texts).filter(([id]) => !named.has(id)),
    ([, words]) => words
  )
  return layers.flatMap(({ name, type, text, x, y, width, height, layoutMode }) => {
    const byWords = type === 'TEXT' ? byText[text.trim()]?.shift()?.[0] : undefined
    const id = name in captured ? name : byWords
    if (!id) return []
    const layer = { x, y, width, height }
    return [{ id, type, captured: captured[id], layer, layoutMode, widestLine: widestLines[id] }]
  })
}

/**
 * Imports HTML as the app does and lists every layer, in tree order: its name, type, text, and
 * size. For content no id names, such as generated `::before` and `::after` boxes.
 */
export async function browserImportedLayerSummaries(
  page: Page,
  html: string,
  viewport: { width: number; height: number }
): Promise<ImportedLayerSummary[]> {
  const { layers } = await importInBrowser(page, html, viewport)
  return layers.map(({ name, type, text, x, y, width, height, paints }) => ({
    name,
    type,
    text,
    x,
    y,
    width,
    height,
    paints
  }))
}
