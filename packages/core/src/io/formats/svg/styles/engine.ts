import type { HTMLEngine } from '@open-pencil/html-engine'
import { createHTMLEngine } from '@open-pencil/html-engine/styles'

import { hasStylesheet, withStylesheetStyles } from './sheets'

/** The engine SVG import styles stylesheets with, once loaded: one of its own, laid out at once. */
let engine: HTMLEngine | null = null
let loading: Promise<void> | null = null

/** The engine that applies SVG stylesheets, or null until `loadSVGStyles` has loaded it. */
export function svgStyleEngine(): HTMLEngine | null {
  return engine
}

/**
 * Loads the engine that applies SVG `<style>` sheets, once, so later imports apply them, the
 * synchronous ones too, such as `figma.createNodeFromSvg`. An engine that fails to load leaves
 * stylesheets unapplied, as before, and is tried again by the next caller.
 */
export function loadSVGStyles(): Promise<void> {
  if (engine) return Promise.resolve()
  loading ??= load()
  return loading
}

async function load(): Promise<void> {
  try {
    engine = await createHTMLEngine()
  } catch {
    loading = null
  }
}

/**
 * SVG markup with its stylesheets applied once their engine is loaded (`loadSVGStyles`), and as it
 * is until then (`withStylesheetStyles`).
 */
export function withLoadedStylesheets(markup: string): string {
  return engine ? withStylesheetStyles(markup, engine) : markup
}

/** Loads the engine when SVG markup has stylesheets for it to apply (`loadSVGStyles`). */
export async function prepareSVGStyles(markup: string): Promise<void> {
  if (hasStylesheet(markup)) await loadSVGStyles()
}
