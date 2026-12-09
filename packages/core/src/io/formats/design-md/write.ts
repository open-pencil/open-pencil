import { parseFrontmatter } from 'comark'
import { renderFrontmatter } from 'comark/render'
import { mapValues, mergeWith, omit, pick } from 'es-toolkit/object'
import { isPlainObject } from 'es-toolkit/predicate'
import * as v from 'valibot'

import {
  TOKEN_UNITS,
  VARIABLE_SCOPES,
  type ColorProfile,
  type SceneGraph
} from '@open-pencil/scene-graph'
import { colorToHex8, colorToProfileCSS } from '@open-pencil/scene-graph/color'
import { getSharedStyles } from '@open-pencil/scene-graph/shared-styles'
import { joinSpecBlocks } from '@open-pencil/scene-graph/specs'
import { tokenNumberInUnit } from '@open-pencil/scene-graph/variables'

import { decodeColor, referencePath } from '#core/io/formats/design-tokens/decode'
import { exportDesignTokens, STYLES_FILE } from '#core/io/formats/design-tokens/export'
import { tokenTree } from '#core/io/formats/design-tokens/paths'
import { documentTokens, type ReadToken } from '#core/io/formats/design-tokens/read'
import { designTokenIssueMessage, OPENPENCIL_EXTENSION } from '#core/io/formats/design-tokens/types'
import { trimNumber } from '#core/io/formats/design-tokens/values'
import { parseSpecBlocks, type ParsedSpecBlock } from '#core/specs/parse'
import { codeText } from '#core/text/markdown/read'

import { readYAML } from './read'
import {
  DESIGN_MD_SECTIONS,
  DESIGN_MD_VERSION,
  MOTION_FIELDS,
  TYPOGRAPHY_FIELDS,
  type DesignSection
} from './sections'

export interface DesignMarkdownOptions {
  /** The design system's name, written as `name`. */
  name?: string
  /**
   * Markdown to write the tokens into: its prose follows them, and the keys of its front matter
   * that are not tokens, such as `description` or `components`, are kept.
   */
  markdown?: string
}

/** A variable, style, or collection a DESIGN.md left out or wrote only in part, and why. */
export interface DesignMarkdownIssue {
  name: string
  message: string
}

export interface DesignMarkdownExport {
  markdown: string
  /** The tokens written. */
  tokenCount: number
  issues: DesignMarkdownIssue[]
}

const modeExtensionSchema = v.object({
  default: v.optional(v.boolean()),
  collection: v.optional(v.string())
})
const ownFieldsSchema = v.object({
  scopes: v.optional(v.array(v.picklist(VARIABLE_SCOPES))),
  unit: v.optional(v.picklist(TOKEN_UNITS))
})
const dimensionSchema = v.object({ value: v.number(), unit: v.string() })

/** A token placed in DESIGN.md: its section, path in it, and the token it came from. */
interface Placed {
  path: string[]
  token: ReadToken
  entry: ExportedToken
}

/** OpenPencil's own fields of a token: the scopes and unit of the variable it came from. */
function ownFields(token: ReadToken) {
  const own = v.safeParse(ownFieldsSchema, token.extensions[OPENPENCIL_EXTENSION])
  return own.success ? own.output : {}
}

/**
 * A DTCG dimension as DESIGN.md writes it: `16px`, or `1.5rem` for a variable kept in rem, which
 * DTCG export writes in pixels for Figma.
 */
function dimensionText(value: unknown, token?: ReadToken): unknown {
  const parsed = v.safeParse(dimensionSchema, value)
  if (!parsed.success) return value
  const { value: amount, unit } = parsed.output
  if (unit === 'px' && token && ownFields(token).unit === 'rem')
    return `${trimNumber(tokenNumberInUnit(amount, 'rem'))}rem`
  return `${trimNumber(amount)}${unit}`
}

/** A DTCG duration as DESIGN.md writes it, in milliseconds. */
function durationText(value: unknown): unknown {
  const parsed = v.safeParse(dimensionSchema, value)
  if (!parsed.success) return value
  const { value: amount, unit } = parsed.output
  return `${trimNumber(unit === 's' ? amount * 1000 : amount)}ms`
}

function colorText(value: unknown, profile: ColorProfile): unknown {
  const color = decodeColor(value, profile)
  if (!color) return value
  // Hex is what DESIGN.md recommends; a wide-gamut document keeps its colors in Display P3.
  return profile === 'srgb' ? colorToHex8(color) : colorToProfileCSS(color, profile, profile)
}

const ownTextSchema = v.object({
  text: v.object({ letterSpacing: v.object({ value: v.number(), unit: v.string() }) })
})

/**
 * A text style's letter spacing in em when the style keeps it as a percent of the font size, as
 * Figma does: `-2%` is `-0.02em`, which follows the size as the style does, where pixels would not.
 */
function percentLetterSpacing(token: ReadToken | undefined): string | undefined {
  const own = token && v.safeParse(ownTextSchema, token.extensions[OPENPENCIL_EXTENSION])
  if (!own?.success) return undefined
  const { value, unit } = own.output.text.letterSpacing
  return unit === 'PERCENT' ? `${trimNumber(value / 100)}em` : undefined
}

/** The section a token belongs in, or undefined for a type DESIGN.md has none for. */
function sectionOf(token: ReadToken): DesignSection | undefined {
  switch (token.type) {
    case 'color':
      return 'colors'
    case 'typography':
      return 'typography'
    case 'duration':
    case 'cubicBezier':
      return 'motion'
    case 'dimension': {
      const scopes = ownFields(token).scopes ?? []
      return scopes.length > 0 && scopes.every((scope) => scope === 'CORNER_RADIUS')
        ? 'rounded'
        : 'spacing'
    }
    // A plain number has a place only in spacing, as a count or a ratio, such as a column count:
    // not a boolean, which DTCG writes as a number, nor a number with a unit, such as a percent.
    case 'number': {
      const counts =
        token.extensions['com.figma.type'] !== 'boolean' &&
        (ownFields(token).unit ?? 'none') === 'none'
      return token.path[0] === 'spacing' && counts ? 'spacing' : undefined
    }
    default:
      return undefined
  }
}

/**
 * Where a token goes: its path under its section, the section's own name dropped from the front,
 * so `colors/primary` read from a DESIGN.md is written back as `colors.primary`. A motion token is
 * a field of a motion entry: its last segment when that names one, or the field its type fills.
 */
function designPath(section: DesignSection, token: ReadToken): string[] {
  const segments = token.path.filter((segment) => segment !== '$root')
  const rest = segments[0] === section && segments.length > 1 ? segments.slice(1) : segments
  if (section !== 'motion') return [section, ...rest]
  const last = rest.at(-1) ?? ''
  if (MOTION_FIELDS.has(last) && rest.length > 1) return [section, ...rest]
  return [section, ...rest, token.type === 'cubicBezier' ? 'timingFunction' : 'duration']
}

/** A token of a DTCG export, with the collection it came from; none for a style. */
interface ExportedToken {
  token: ReadToken
  collection: string | undefined
}

/** The default mode file of each collection, and the styles file, from a DTCG export. */
function defaultModeTokens(files: ReturnType<typeof exportDesignTokens>['files']): ExportedToken[] {
  return files.flatMap((file) => {
    if (file.path === STYLES_FILE)
      return documentTokens(file.content).map((token) => ({ token, collection: undefined }))
    const extensions = isPlainObject(file.content.$extensions) ? file.content.$extensions : {}
    const mode = v.safeParse(modeExtensionSchema, extensions[OPENPENCIL_EXTENSION])
    if (!mode.success || !mode.output.default) return []
    const collection = mode.output.collection
    return documentTokens(file.content).map((token) => ({ token, collection }))
  })
}

/** A token's key among every collection's: its collection and its path. */
function tokenKey(collection: string | undefined, path: readonly string[]): string {
  return `${collection ?? ''}\u0000${path.join('.')}`
}

const figmaAliasSchema = v.object({ targetVariableSetName: v.optional(v.string()) })

/**
 * The tokens a reference may name, in order: one in the referring token's own collection, then
 * one in the collection Figma's alias data names, then any one other collection holds alone.
 */
function referenceKeys(
  entry: ExportedToken,
  path: readonly string[],
  collectionsOf: ReadonlyMap<string, ReadonlyArray<string | undefined>>
): string[] {
  const alias = v.safeParse(figmaAliasSchema, entry.token.extensions['com.figma.aliasData'])
  const holders = collectionsOf.get(path.join('.')) ?? []
  const named = alias.success ? alias.output.targetVariableSetName : undefined
  const keys = [tokenKey(entry.collection, path)]
  if (named) keys.push(tokenKey(named, path))
  if (holders.length === 1) keys.push(tokenKey(holders[0], path))
  return keys
}

/** What a DESIGN.md token was written from: a variable, or a text style by its node. */
export type DesignTokenSource = { kind: 'variable'; id: string } | { kind: 'style'; nodeId: string }

/**
 * Finds the variable or text style an exported token came from, by its collection and name; the
 * document's variables and styles are indexed once, as large design systems hold thousands. They
 * are indexed in the order export writes them, the first of a name winning, as the first token at
 * a path does: where two collections share a name, the token shown is the one recorded.
 */
function tokenSources(graph: SceneGraph) {
  const variables = new Map<string, string>()
  for (const collection of graph.getLiveCollections())
    for (const id of collection.variableIds) {
      const variable = graph.variables.get(id)
      const key = `${collection.name}\u0000${variable?.name}`
      if (variable && !variables.has(key)) variables.set(key, id)
    }
  const styles = new Map<string, string>()
  for (const style of getSharedStyles(graph, 'text'))
    if (!styles.has(style.name)) styles.set(style.name, style.nodeId)
  return ({ token, collection }: ExportedToken): DesignTokenSource | undefined => {
    if (collection === undefined) {
      const nodeId = styles.get(token.name)
      return nodeId ? { kind: 'style', nodeId } : undefined
    }
    const id = variables.get(`${collection}\u0000${token.name}`)
    return id ? { kind: 'variable', id } : undefined
  }
}

/**
 * The document's variables in their collections' default modes, and its text styles, as the
 * token sections of a DESIGN.md front matter: colors, rounded and spacing lengths (a length
 * scoped to corner radius alone is rounded), typography, and motion. A reference to a token
 * DESIGN.md holds stays a `{section.token}` reference; one to a token it has no place for is
 * written as that token's value. Numbers, strings, booleans, shadows, and other modes are left out.
 */
export function designMarkdownTokens(graph: SceneGraph): {
  sections: Partial<Record<DesignSection, Record<string, unknown>>>
  /** The variable or text style each token was written from, by its dotted path. */
  sources: Map<string, DesignTokenSource>
  tokenCount: number
  issues: DesignMarkdownIssue[]
} {
  const exported = exportDesignTokens(graph)
  const issues = exported.issues.map((issue): DesignMarkdownIssue => ({
    name: 'style' in issue ? issue.style : issue.token,
    message: designTokenIssueMessage(issue)
  }))
  const entries = defaultModeTokens(exported.files)
  const byKey = new Map(
    entries.map((entry) => [tokenKey(entry.collection, entry.token.path), entry])
  )
  const collectionsOf = new Map<string, Array<string | undefined>>()
  for (const { token, collection } of entries) {
    const path = token.path.join('.')
    collectionsOf.set(path, [...(collectionsOf.get(path) ?? []), collection])
  }
  const sectioned = entries.flatMap((entry) => {
    const section = sectionOf(entry.token)
    if (section) return [{ entry, path: designPath(section, entry.token) }]
    const { name, type } = entry.token
    issues.push({ name, message: `${name}: DESIGN.md has no place for a ${type ?? 'token'}` })
    return []
  })
  // DESIGN.md has no token that is also a group, and one path holds one token.
  const groups = new Set(
    sectioned.flatMap(({ path }) =>
      path.slice(1, -1).map((_, end) => path.slice(0, end + 2).join('.'))
    )
  )
  const placed: Placed[] = []
  const placedPaths = new Map<string, string[]>()
  const sources = new Map<string, DesignTokenSource>()
  const sourceOf = tokenSources(graph)
  const taken = new Set<string>()
  for (const { entry, path } of sectioned) {
    const { name } = entry.token
    const at = path.join('.')
    if (groups.has(at) || taken.has(at)) {
      issues.push({ name, message: `${name}: another token is written at ${at} in DESIGN.md` })
      continue
    }
    taken.add(at)
    placed.push({ path, token: entry.token, entry })
    placedPaths.set(tokenKey(entry.collection, entry.token.path), path)
    const source = sourceOf(entry)
    if (source) sources.set(at, source)
  }
  for (const collection of graph.getLiveCollections())
    if (collection.modes.length > 1)
      issues.push({
        name: collection.name,
        message: `${collection.name}: only its default mode is written; DESIGN.md has no modes`
      })

  const profile = graph.documentColorSpace
  /** A value as DESIGN.md writes it, a reference followed to a value where it has no place. */
  const written = (
    value: unknown,
    type: string | undefined,
    from: ExportedToken,
    seen = new Set<string>()
  ): unknown => {
    const token = from.token
    const reference = referencePath(value)
    if (reference) {
      const keys = referenceKeys(from, reference, collectionsOf)
      const target = keys.map((key) => placedPaths.get(key)).find(Boolean)
      if (target) return `{${target.join('.')}}`
      const key = keys.find((candidate) => byKey.has(candidate))
      const next = key ? byKey.get(key) : undefined
      if (!key || !next || seen.has(key)) return value
      return written(next.token.value, next.token.type, next, new Set(seen).add(key))
    }
    switch (type) {
      case 'color':
        return colorText(value, profile)
      case 'dimension':
        return dimensionText(value, token)
      case 'duration':
        return durationText(value)
      case 'cubicBezier':
        return Array.isArray(value) ? `cubic-bezier(${value.join(', ')})` : value
      case 'typography': {
        if (!isPlainObject(value)) return value
        const fields: Record<string, unknown> = {
          fontFamily: written(value.fontFamily, 'fontFamily', from, seen),
          fontSize: written(value.fontSize, 'dimension', from, seen),
          fontWeight: written(value.fontWeight, 'fontWeight', from, seen),
          lineHeight: written(value.lineHeight, 'number', from, seen),
          letterSpacing:
            percentLetterSpacing(token) ?? written(value.letterSpacing, 'dimension', from, seen)
        }
        return Object.fromEntries(Object.entries(fields).filter(([, field]) => field !== undefined))
      }
      default:
        return value
    }
  }

  const tree = tokenTree(
    placed.map(({ path, token, entry }) => ({
      path,
      token: written(token.value, token.type, entry)
    }))
  )
  const sections: Partial<Record<DesignSection, Record<string, unknown>>> = {}
  for (const section of DESIGN_MD_SECTIONS) {
    const group = tree[section]
    if (isPlainObject(group)) sections[section] = group
  }
  return { sections, sources, tokenCount: placed.length, issues }
}

/** Keys DESIGN.md files open with, written first. */
const LEADING_KEYS = ['version', 'name', 'description'] as const

/** Whether a block is a `yaml` code block that holds token sections. */
export function holdsTokens(block: ParsedSpecBlock): boolean {
  const data = blockYAML(block)
  return DESIGN_MD_SECTIONS.some((section) => data !== null && Object.hasOwn(data, section))
}

/** What a `yaml` code block holds, or null for any other block. */
function blockYAML({ kind, node }: ParsedSpecBlock): Record<string, unknown> | null {
  if (kind !== 'code' || !node) return null
  const { language } = node[1]
  return language === 'yaml' || language === 'yml' ? readYAML(codeText(node)) : null
}

/**
 * `target` with the entries of `source` it has no value for, at any depth: where both hold a value
 * that is not a group, `target`'s stays. `target` is changed in place.
 */
export function fillEmpty(
  target: Record<string, unknown>,
  source: Record<string, unknown>
): Record<string, unknown> {
  return mergeWith(target, source, (kept, entry) =>
    kept === undefined || (isPlainObject(kept) && isPlainObject(entry)) ? undefined : kept
  )
}

/**
 * Front matter `given` with the entries of the body's token-holding `yaml` blocks it does not
 * have, at any depth, as one DESIGN.md takes them: those blocks go when their tokens move into the
 * front matter, and their tokens and other keys, such as `components`, go with them, not away.
 */
export function withBlockKeys(
  given: Record<string, unknown>,
  blocks: readonly ParsedSpecBlock[]
): Record<string, unknown> {
  const merged = structuredClone(given)
  for (const block of blocks.filter(holdsTokens)) fillEmpty(merged, blockYAML(block) ?? {})
  return merged
}

/** The typography fields DESIGN.md defines that no text style holds, kept as a file wrote them. */
const KEPT_TYPOGRAPHY_FIELDS = ['fontFeature', 'fontVariation'] as const

/**
 * Written typography with the fields no text style holds, such as `fontFeature`, kept from the
 * typography `given` had at the same paths, so writing the document's tokens does not drop them.
 */
function keptTypography(written: unknown, given: unknown): unknown {
  if (!isPlainObject(written) || !isPlainObject(given)) return written
  const kept = pick(given, [...KEPT_TYPOGRAPHY_FIELDS])
  const isToken = Object.keys(written).some((key) => TYPOGRAPHY_FIELDS.has(key))
  if (isToken) return { ...written, ...kept }
  return mapValues(written, (value, key) => keptTypography(value, given[key]))
}

/**
 * A DESIGN.md front matter with `sections`, the document's tokens, in place of those `given`
 * holds: `version`, `name`, and `description` first, then the tokens, then keys that are not
 * tokens, such as `components`, as `given` had them.
 */
export function designFrontmatter(
  sections: Partial<Record<DesignSection, Record<string, unknown>>>,
  given: Record<string, unknown>,
  name = typeof given.name === 'string' ? given.name : undefined
): Record<string, unknown> {
  const leading: Record<string, unknown> = { version: given.version ?? DESIGN_MD_VERSION }
  if (name) leading.name = name
  if (given.description !== undefined) leading.description = given.description
  const tokens = { ...sections }
  if (tokens.typography) {
    const typography = keptTypography(tokens.typography, given.typography)
    if (isPlainObject(typography)) tokens.typography = typography
  }
  return { ...leading, ...tokens, ...omit(given, [...LEADING_KEYS, ...DESIGN_MD_SECTIONS]) }
}

/**
 * The document's tokens as a DESIGN.md: its front matter written by Comark, and the Markdown
 * `options.markdown` gives after it. That Markdown's own front matter keeps its other keys, such
 * as `description` or `components`; its token sections, and `yaml` blocks of its body that hold
 * any, are replaced by the document's.
 */
export async function writeDesignMarkdown(
  graph: SceneGraph,
  options: DesignMarkdownOptions = {}
): Promise<DesignMarkdownExport> {
  const { sections, tokenCount, issues } = designMarkdownTokens(graph)
  const { data, content } = parseFrontmatter(options.markdown ?? '')
  // Blocks are kept as written; only those holding tokens, now in the front matter, go.
  const blocks = await parseSpecBlocks(content)
  const given = withBlockKeys(isPlainObject(data) ? data : {}, blocks)
  const frontmatter = designFrontmatter(sections, given, options.name)
  const name = typeof frontmatter.name === 'string' ? frontmatter.name : undefined
  const body = joinSpecBlocks(blocks.filter((block) => !holdsTokens(block))).trim()
  // Comark fences front matter only above a body, so a file of tokens alone gets a title.
  const markdown = renderFrontmatter(frontmatter, body || `# ${name ?? 'Design system'}`)
  return { markdown: `${markdown}\n`, tokenCount, issues }
}
