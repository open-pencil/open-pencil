import type {
  CharacterStyleOverride,
  SceneGraph,
  SceneNode,
  Variable,
  VariableLiteral
} from '@open-pencil/scene-graph'
import { colorToHex, colorToHex8 } from '@open-pencil/scene-graph/color'
import type { Color } from '@open-pencil/scene-graph/primitives'
import { isDesignSystemSpec, specBlockLayers } from '@open-pencil/scene-graph/specs'
import {
  lookupVariable,
  resolveVariableForNode,
  variableText
} from '@open-pencil/scene-graph/variables'

import type { Segment } from '#core/text/markdown/read'

import {
  referencedVariable,
  referenceText,
  SPEC_TOKEN_REFERENCE,
  variableReference
} from './reference'

type Style = CharacterStyleOverride

/**
 * The binding a token's characters carry: the variable they show, or, for a reference no
 * variable answers to, the reference as written, so the token is written back unchanged.
 */
export const SPEC_TOKEN_FIELD = 'characters'

/** The variable or reference a stretch of a spec's text shows as a token; null for plain words. */
export function tokenOf(style: Style): string | null {
  return style.boundVariables?.[SPEC_TOKEN_FIELD] ?? null
}

/**
 * What a token whose value is empty draws: a word joiner, which shows nothing and takes no room,
 * so the token keeps characters of its own and an edit of its block keeps it.
 */
export const EMPTY_TOKEN = '\u2060'

/** The swatch a colour token shows before its value. */
export const TOKEN_SWATCH = '●'

/** A variable's value as a token shows it: a colour's hex, with alpha when not opaque. */
export interface TokenValue {
  text: string
  color: Color | null
}

function tokenValue(graph: SceneGraph, variable: Variable, nodeId: string): TokenValue {
  return tokenValueOf(variable, resolveVariableForNode(graph, nodeId, variable.id))
}

/** How a token or a `::tokens` table shows `value`, a value of `variable`. */
export function tokenValueOf(variable: Variable, value: VariableLiteral | undefined): TokenValue {
  if (variable.type === 'COLOR' && typeof value === 'object' && 'r' in value) {
    return { text: value.a < 1 ? colorToHex8(value) : colorToHex(value), color: value }
  }
  const text = variableText(typeof value === 'object' ? undefined : value) ?? variable.name
  return { text, color: null }
}

/**
 * The variable a token names, or the token as written when none does: `:token{name}` names a
 * variable by name, and `{colors.primary}` by its path, written back with its braces.
 */
function namedVariable(
  graph: SceneGraph,
  attributes: Record<string, unknown>
): { variable: Variable } | { written: string } | null {
  const reference = attributes[SPEC_TOKEN_REFERENCE]
  if (typeof reference === 'string' && reference) {
    const variable = referencedVariable(graph, reference)
    return variable ? { variable } : { written: referenceText(reference) }
  }
  const name = typeof attributes.name === 'string' ? attributes.name : ''
  if (!name) return null
  const found = lookupVariable(graph, name)
  return found.kind === 'found' ? { variable: found.value } : { written: name }
}

/**
 * How a spec's `nodeId` reads `:token{name}` and `{colors.primary}`: the variable's value in the
 * mode the spec is in, a colour after a swatch in that colour, its characters bound to the
 * variable. A reference no variable answers to, or several do, shows as written.
 */
export function specTokenSegments(
  graph: SceneGraph,
  nodeId: string
): (attributes: Record<string, unknown>, style: Style) => Segment[] {
  return (attributes, style) => {
    const named = namedVariable(graph, attributes)
    if (!named) return []
    if ('written' in named) {
      const { written } = named
      return [
        { text: written, style: { ...style, boundVariables: { [SPEC_TOKEN_FIELD]: written } } }
      ]
    }
    const { variable } = named
    const bound = { ...style, boundVariables: { [SPEC_TOKEN_FIELD]: variable.id } }
    const { text, color } = tokenValue(graph, variable, nodeId)
    if (!color) return [{ text: text || EMPTY_TOKEN, style: bound }]
    const swatch: Style = {
      ...bound,
      fills: [{ type: 'SOLID', color: { ...color, a: 1 }, opacity: color.a, visible: true }]
    }
    return [
      { text: TOKEN_SWATCH, style: swatch },
      { text: `\u2009${text}`, style: bound }
    ]
  }
}

/** How a token is written back: the reference it is written with, and the characters it draws. */
export interface SpecTokenWriting {
  name: string
  /** One occurrence's characters, a colour's swatch included, which tell occurrences apart. */
  shows: string
  /** The path it is written with as `{colors.primary}`, in place of `:token{name}`. */
  reference?: string
}

/** The characters one occurrence of a token draws, as `specTokenSegments` draws them. */
function tokenShows(value: TokenValue): string {
  return value.color ? `${TOKEN_SWATCH}\u2009${value.text}` : value.text || EMPTY_TOKEN
}

/**
 * The reference a token is written back with: the variable's name, or its collection's name and
 * its name where another variable shares the name, or its ID where neither names it any more, so
 * the token reads back as the same variable. A reference no variable answered to stays as
 * written. `nodeId` is the spec, whose mode the token draws its value in.
 */
export function specTokenRef(
  graph: SceneGraph,
  nodeId: string
): (token: string) => SpecTokenWriting {
  // A DESIGN.md writes its tokens as it writes references: `{colors.primary}`.
  const spec = graph.getNode(nodeId)
  const designSystem = spec ? isDesignSystemSpec(spec) : false
  return (token) => {
    const variable = graph.variables.get(token)
    if (!variable) {
      const reference = token.startsWith('{') && token.endsWith('}') ? token.slice(1, -1) : ''
      return reference ? { name: token, shows: token, reference } : { name: token, shows: token }
    }
    const name = variableTokenName(graph, variable)
    const shows = tokenShows(tokenValue(graph, variable, nodeId))
    const reference = designSystem ? uniqueReference(graph, variable) : null
    return reference ? { name, shows, reference } : { name, shows }
  }
}

/**
 * The name a token writes a variable by: its name, or its collection's name and its name where
 * another variable shares the name, or its ID where neither names it any more, so the token reads
 * back as the same variable.
 */
export function variableTokenName(graph: SceneGraph, variable: Variable): string {
  const collection = graph.variableCollections.get(variable.collectionId)
  const names = collection
    ? [variable.name, `${collection.name}/${variable.name}`]
    : [variable.name]
  const resolves = (name: string) => {
    const found = lookupVariable(graph, name)
    return found.kind === 'found' && found.value.id === variable.id
  }
  return names.find(resolves) ?? variable.id
}

/**
 * The `{colors.primary}` reference a variable is written as, when it reads back as that variable
 * alone; null where another variable shares the path, which a token then names by its name.
 */
export function uniqueReference(graph: SceneGraph, variable: Variable): string | null {
  const reference = variableReference(variable)
  return reference && referencedVariable(graph, reference)?.id === variable.id ? reference : null
}

/** A variable a spec shows as a token, with its value in the spec's mode. */
export type SpecTokenVariable = Pick<Variable, 'id' | 'name'> & TokenValue

/** The variables `spec`'s tokens show, each once, in the order the spec first shows them. */
export function specTokenVariables(graph: SceneGraph, spec: SceneNode): SpecTokenVariable[] {
  const shown = new Map<string, SpecTokenVariable>()
  for (const { layer } of specBlockLayers(graph, spec)) {
    if (layer.type !== 'TEXT') continue
    for (const run of layer.styleRuns) {
      const token = tokenOf(run.style)
      const variable = token ? graph.variables.get(token) : undefined
      if (!variable || shown.has(variable.id)) continue
      shown.set(variable.id, {
        id: variable.id,
        name: variable.name,
        ...tokenValue(graph, variable, spec.id)
      })
    }
  }
  return [...shown.values()]
}
