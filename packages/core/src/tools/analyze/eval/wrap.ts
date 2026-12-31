import { type Node, parse } from 'acorn'

import { recordScriptUndo } from '#core/editor/history/script'
import type { FigmaAPI } from '#core/figma-api'
import { loadSVGStyles } from '#core/io/formats/svg/styles/engine'
import { OpenPencilAPI } from '#core/openpencil-api'

/**
 * Wrap eval code so the last bare expression is returned (REPL-style).
 *
 * Uses acorn to parse the code as a proper JS AST:
 * - Already starts with `return` -> used verbatim (inside async function body)
 * - Last statement is an ExpressionStatement -> replace it with `return (expr)`
 * - Otherwise -> wrap in async IIFE so side-effects still execute
 */
export function wrapEvalCode(code: string): string {
  const trimmed = code.trim()
  if (trimmed.startsWith('return')) return trimmed

  let body: Node[]
  try {
    body = parse(trimmed, {
      ecmaVersion: 'latest',
      sourceType: 'module',
      allowAwaitOutsideFunction: true,
      allowReturnOutsideFunction: true
    }).body
  } catch {
    return `return (async () => { ${trimmed} })()`
  }

  if (body.length === 0) return trimmed

  const last = body[body.length - 1]
  if (last.type === 'ExpressionStatement') {
    const before = trimmed.slice(0, last.start)
    const expr = trimmed.slice(last.start, last.end).replace(/;$/, '')
    return `${before}return (${expr})`
  }

  return `return (async () => { ${trimmed} })()`
}

type AsyncFunctionConstructor = new (...args: string[]) => (...args: unknown[]) => Promise<unknown>

/**
 * Compile a script for a document: it sees the `figma` global, the Figma Plugin API, and the
 * `openpencil` global, what OpenPencil adds to it, both over the same document. The engine SVG
 * stylesheets need is loaded first, since `figma.createNodeFromSvg` returns at once, as Figma's
 * does, with no chance to load it. Scripts are strict, as Figma's own plugins bundled as modules
 * are, so setting a member a node does not have, or cannot change, throws rather than passing by.
 */
export function compileScript(code: string): (figma: FigmaAPI) => Promise<unknown> {
  const AsyncFunction = Object.getPrototypeOf(async () => undefined)
    .constructor as AsyncFunctionConstructor
  const run = new AsyncFunction('figma', 'openpencil', `'use strict';${wrapEvalCode(code)}`)
  // Recording costs a copy of each layer edited, so only a script that can undo pays for it.
  const undoes = code.includes('triggerUndo')
  return async (figma) => {
    await loadSVGStyles()
    const stopRecording = undoes ? recordScriptUndo(figma, figma.currentPageId) : undefined
    try {
      return await run(figma, new OpenPencilAPI(figma))
    } finally {
      stopRecording?.()
    }
  }
}
