/**
 * What browser bundles take from the engine: where its module loads from, an engine of the
 * caller's own, and styling a document with it at once. Nothing here reaches the CSS runtime,
 * whose parser browser bundles must not take (`packages/dom-css/AGENTS.md`).
 */
export { createHTMLEngine, setHTMLEngineLocator } from '../load'
export { computeStylesSync } from './document'
