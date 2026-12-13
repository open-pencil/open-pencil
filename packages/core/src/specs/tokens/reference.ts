import type { ComarkPlugin, MarkdownExitPlugin } from 'comark/core'

import type { SceneGraph, Variable } from '@open-pencil/scene-graph'
import { lookupVariable } from '@open-pencil/scene-graph/variables'

import { DESIGN_MD_SECTIONS } from '#core/io/formats/design-md/sections'

/**
 * A token reference as DESIGN.md and W3C design tokens write one: `{colors.primary}`, a path of
 * two or more names joined by dots, with no space inside the braces.
 */
const REFERENCE = /^\{([\w-]+(?:\.[\w-]+)+)\}/

/** The tag and attribute a reference is read as, the element `:token{…}` is read as. */
export const SPEC_TOKEN_TAG = 'token'
export const SPEC_TOKEN_REFERENCE = 'ref'

/** Reads `{colors.primary}` in prose as a token element holding the reference as written. */
const referenceRule: MarkdownExitPlugin = (md) => {
  md.inline.ruler.before('comark_inline_props', 'open-pencil-token-reference', (state, silent) => {
    if (state.src[state.pos] !== '{') return false
    const match = REFERENCE.exec(state.src.slice(state.pos, state.posMax))
    if (!match) return false
    if (!silent) {
      const token = state.push('mdc_inline_component', SPEC_TOKEN_TAG, 0)
      token.attrSet(SPEC_TOKEN_REFERENCE, match[1])
    }
    state.pos += match[0].length
    return true
  })
}

/** The Comark plugin that reads token references, after the attributes plugin it goes before. */
export function tokenReferences(): ComarkPlugin {
  return { name: 'open-pencil-token-references', markdownItPlugins: [referenceRule] }
}

/** A reference as written: `{colors.primary}`. */
export function referenceText(reference: string): string {
  return `{${reference}}`
}

/**
 * The variable a reference names: the one whose name is its path, `colors/primary` for
 * `{colors.primary}`, or, as DESIGN.md writes a variable named outside its sections under the
 * section its type goes in, the one named by the path after a section, `Brand/Accent` for
 * `{colors.Brand.Accent}`, tried only when no variable has the whole path. Null when none, or
 * several, answer to it, and for a typography token, which is a text style, never a variable.
 */
export function referencedVariable(graph: SceneGraph, reference: string): Variable | null {
  const segments = reference.split('.')
  const names = [segments.join('/')]
  const [first] = segments
  if (first === 'typography') return null
  if (DESIGN_MD_SECTIONS.some((section) => section === first))
    names.push(segments.slice(1).join('/'))
  for (const name of names) {
    const found = lookupVariable(graph, name)
    if (found.kind === 'found') return found.value
    // A path several variables answer to names none of them; only a missing one falls back.
    if (found.kind !== 'missing') return null
  }
  return null
}

/**
 * The reference a DESIGN.md spec writes a variable's token as: its name as a path when it opens
 * with a DESIGN.md section, as the variables a DESIGN.md defines are named, or null for a variable
 * named otherwise, which stays a `:token`.
 */
export function variableReference(variable: Variable): string | null {
  const segments = variable.name.split('/')
  const [first] = segments
  const valid = segments.length > 1 && segments.every((segment) => /^[\w-]+$/.test(segment))
  return valid && DESIGN_MD_SECTIONS.some((section) => section === first)
    ? segments.join('.')
    : null
}
