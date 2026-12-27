import { parseFrontmatter, parseMarkdown } from 'comark'
import { isPlainObject } from 'es-toolkit/predicate'

import type { VariableScope } from '@open-pencil/scene-graph'
import { dimension, parseCSSEasing, parseCSSTime } from '@open-pencil/scene-graph/css'
import { easingBezier } from '@open-pencil/scene-graph/variables'

import { referencePath } from '#core/io/formats/design-tokens/decode'
import { fileSegment, tokenTree } from '#core/io/formats/design-tokens/paths'
import {
  readDesignTokens,
  type DesignTokenBundle,
  type DesignTokenReadIssue,
  type DesignTokenSourceFile
} from '#core/io/formats/design-tokens/read'
import { OPENPENCIL_EXTENSION, type DesignTokenFile } from '#core/io/formats/design-tokens/types'
import { codeText } from '#core/text/markdown/read'
import { isMarkdownElement } from '#core/text/markdown/tree'

import {
  DESIGN_MD_MODE,
  DESIGN_MD_SECTIONS,
  DIMENSION_SCOPES,
  hasTokenFields,
  MOTION_FIELDS,
  TYPOGRAPHY_FIELDS,
  type DesignSection
} from './sections'

/** The token tree a DESIGN.md holds, as one collection of one mode, and what was left out. */
export interface DesignMarkdownTokens {
  /** The design system's `name`, which names the collection. */
  name: string | undefined
  tokens: DesignTokenFile | null
  issues: DesignTokenReadIssue[]
}

/** The collection a DESIGN.md without a `name` imports into. */
const UNNAMED_COLLECTION = 'Design'

/** Keys that describe the file, not tokens. */
const META_KEYS: ReadonlySet<string> = new Set(['version', 'name', 'description', 'omitted'])

/** A YAML text as Comark's front matter reader reads it, as an object, or null if it is not one. */
export function readYAML(yaml: string): Record<string, unknown> | null {
  const { data } = parseFrontmatter(`---\n${yaml}\n---\n`)
  return isPlainObject(data) ? data : null
}

/**
 * The YAML of a DESIGN.md, merged: its front matter and its `yaml` code blocks, in order. A key
 * any of them already gave is left out, as each key may appear only once.
 */
async function designYAML(
  markdown: string,
  file: string,
  issues: DesignTokenReadIssue[]
): Promise<Record<string, unknown> | null> {
  const parsed = await parseMarkdown(markdown)
  const blocks = parsed.nodes.flatMap((node) => {
    if (!isMarkdownElement(node) || node[0] !== 'pre') return []
    const language = node[1].language
    return language === 'yaml' || language === 'yml' ? [codeText(node)] : []
  })
  const sources = [parsed.frontmatter, ...blocks.map(readYAML)]
  if (sources.some((source) => !isPlainObject(source))) return null
  const merged: Record<string, unknown> = {}
  for (const source of sources) {
    for (const [key, value] of Object.entries(source ?? {})) {
      if (Object.hasOwn(merged, key)) issues.push({ kind: 'duplicate-key', file, key })
      else
        Object.defineProperty(merged, key, {
          value,
          enumerable: true,
          writable: true,
          configurable: true
        })
    }
  }
  return merged
}

type Emit = (path: readonly string[], token: Record<string, unknown>) => void

/** The most entries a DESIGN.md's token groups are read for: YAML aliases can expand a short file without bound. */
const MAX_ENTRIES = 100_000

/** Thrown for YAML that refers to a group inside itself, or expands past `MAX_ENTRIES`. */
class UnreadableTokensError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UnreadableTokensError'
  }
}

/** How far a walk has gone: the groups it is inside, and the entries it may still visit. */
interface Walk {
  ancestors: Set<object>
  left: { entries: number }
}

/**
 * Leaves of a group, nested groups walked; `isLeaf` says which objects are values, not groups. A
 * group inside itself, which YAML aliases can make, or more than `MAX_ENTRIES` entries, stops it.
 */
function walk(
  group: unknown,
  path: readonly string[],
  isLeaf: (value: unknown) => boolean,
  visit: (path: readonly string[], value: unknown) => void,
  state: Walk = { ancestors: new Set(), left: { entries: MAX_ENTRIES } }
): void {
  if (!isPlainObject(group)) return
  if (state.ancestors.has(group)) throw new UnreadableTokensError('A token group contains itself')
  state.ancestors.add(group)
  for (const [key, value] of Object.entries(group)) {
    const at = [...path, key]
    // Every entry counts, groups too: aliases can repeat empty groups as well as tokens.
    if (--state.left.entries < 0) throw new UnreadableTokensError('Too many entries')
    if (isLeaf(value) || !isPlainObject(value)) visit(at, value)
    else walk(value, at, isLeaf, visit, state)
  }
  state.ancestors.delete(group)
}

/** A CSS length in `em`, as its number; null for anything else, or a number that does not read. */
function emValue(value: unknown): number | null {
  const parsed = typeof value === 'string' ? dimension(value.trim()) : null
  return parsed?.unit === 'em' ? parsed.number : null
}

/**
 * A DESIGN.md dimension as DTCG writes it: a bare number is pixels, and `em` outside typography
 * is relative to the root, as `rem` is; anything else, a reference included, is left as written.
 */
function dimensionToken(value: unknown): unknown {
  if (typeof value === 'number') return { value, unit: 'px' }
  const em = emValue(value)
  return em === null ? value : { value: em, unit: 'rem' }
}

/** A `{path}` reference, kept as written, since DTCG writes references the same way. */
function isReference(value: unknown): boolean {
  return referencePath(value) !== null
}

function typographyToken(
  value: Record<string, unknown>,
  where: string,
  file: string,
  issues: DesignTokenReadIssue[]
): Record<string, unknown> {
  for (const key of Object.keys(value))
    if (!['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing'].includes(key))
      issues.push({ kind: 'unread-key', file, key: `${where}.${key}` })
  // A unitless line height, or one in em, is a multiple of the font size, as DTCG writes it.
  const lineHeight =
    typeof value.lineHeight === 'number'
      ? value.lineHeight
      : (emValue(value.lineHeight) ?? dimensionToken(value.lineHeight))
  const fields = {
    fontFamily: value.fontFamily,
    fontSize: dimensionToken(value.fontSize),
    fontWeight: value.fontWeight,
    lineHeight,
    // Letter spacing in em stays as written: a share of the font size, kept as a percent.
    letterSpacing:
      emValue(value.letterSpacing) === null
        ? dimensionToken(value.letterSpacing)
        : value.letterSpacing
  }
  return {
    $type: 'typography',
    $value: Object.fromEntries(Object.entries(fields).filter(([, field]) => field !== undefined))
  }
}

/** A DESIGN.md time, `200ms`, as a DTCG duration; a reference stays. */
function duration(value: unknown): unknown {
  if (isReference(value)) return value
  const seconds = typeof value === 'string' ? parseCSSTime(value) : null
  return seconds === null ? value : { value: seconds, unit: 's' }
}

/** A CSS easing as DTCG's four numbers; a reference, a spring, or anything else stays. */
function timingFunction(value: unknown): unknown {
  if (isReference(value) || typeof value !== 'string') return value
  const easing = parseCSSEasing(value)
  const bezier = easing && easingBezier(easing)
  return bezier ? [bezier.x1, bezier.y1, bezier.x2, bezier.y2] : value
}

const isTypography = (value: unknown) => hasTokenFields(value, TYPOGRAPHY_FIELDS)
const isMotion = (value: unknown) => hasTokenFields(value, MOTION_FIELDS)

/** The tokens of one DESIGN.md section, written as DTCG tokens at their paths. */
function sectionTokens(
  section: DesignSection,
  group: unknown,
  emit: Emit,
  file: string,
  issues: DesignTokenReadIssue[]
): void {
  const root = [section]
  if (section === 'colors')
    walk(
      group,
      root,
      () => false,
      (path, value) => emit(path, { $type: 'color', $value: value })
    )
  else if (section === 'rounded' || section === 'spacing') {
    const scopes: VariableScope[] = DIMENSION_SCOPES[section]
    walk(
      group,
      root,
      () => false,
      (path, value) =>
        // A bare number in spacing is a count or a ratio, such as a column count, not a length.
        emit(
          path,
          section === 'spacing' && typeof value === 'number'
            ? {
                $type: 'number',
                $value: value,
                $extensions: { [OPENPENCIL_EXTENSION]: { unit: 'none' } }
              }
            : {
                $type: 'dimension',
                $value: dimensionToken(value),
                $extensions: { [OPENPENCIL_EXTENSION]: { scopes } }
              }
        )
    )
  } else if (section === 'typography')
    walk(group, root, isTypography, (path, value) => {
      if (isPlainObject(value)) emit(path, typographyToken(value, path.join('.'), file, issues))
      else issues.push({ kind: 'unread-key', file, key: path.join('.') })
    })
  else
    walk(group, root, isMotion, (path, value) => {
      if (!isPlainObject(value)) {
        issues.push({ kind: 'unread-key', file, key: path.join('.') })
        return
      }
      for (const [key, field] of Object.entries(value)) {
        if (key === 'duration' || key === 'delay')
          emit([...path, key], { $type: 'duration', $value: duration(field) })
        else if (key === 'timingFunction')
          emit([...path, key], { $type: 'cubicBezier', $value: timingFunction(field) })
        else issues.push({ kind: 'unread-key', file, key: [...path, key].join('.') })
      }
    })
}

/**
 * The tokens of a DESIGN.md as one DTCG document: colors, rounded and spacing lengths, typography,
 * and motion, at the paths their `{section.token}` references name, in a collection named after
 * the design system. Rounded lengths are scoped to corner radius and spacing to gaps; components
 * and keys DESIGN.md does not define are left out and listed.
 */
export async function readDesignMarkdown(
  markdown: string,
  file = 'DESIGN.md'
): Promise<DesignMarkdownTokens> {
  const issues: DesignTokenReadIssue[] = []
  let data: Record<string, unknown> | null
  try {
    data = await designYAML(markdown, file, issues)
  } catch {
    data = null
  }
  if (!data) return { name: undefined, tokens: null, issues: [{ kind: 'invalid-file', file }] }
  const name = typeof data.name === 'string' && data.name.trim() ? data.name.trim() : undefined
  const emitted: Array<{ path: readonly string[]; token: unknown }> = []
  const emit: Emit = (path, token) => emitted.push({ path, token })
  try {
    for (const [key, value] of Object.entries(data)) {
      if (META_KEYS.has(key)) continue
      const section = DESIGN_MD_SECTIONS.find((candidate) => candidate === key)
      if (section) sectionTokens(section, value, emit, file, issues)
      else issues.push({ kind: 'unread-key', file, key })
    }
  } catch (error) {
    if (!(error instanceof UnreadableTokensError)) throw error
    return { name, tokens: null, issues: [{ kind: 'invalid-file', file }] }
  }
  const collection = name ?? UNNAMED_COLLECTION
  const tokens: DesignTokenFile = {
    // Under the file's own folder, so two DESIGN.md files of one name never replace each other;
    // the path only names the document in memory, so it is not shortened.
    path: `${fileSegment(file, { shorten: false })}/${fileSegment(collection, { shorten: false })}/${DESIGN_MD_MODE}.tokens.json`,
    content: {
      ...tokenTree(emitted),
      $extensions: {
        [OPENPENCIL_EXTENSION]: { collection, mode: DESIGN_MD_MODE, default: true }
      }
    }
  }
  return { name, tokens, issues }
}

/** Whether a picked file is Markdown, which token import reads as a DESIGN.md. */
export function isDesignMarkdownPath(path: string): boolean {
  return /\.(md|markdown)$/i.test(path)
}

/**
 * Reads picked token files as `readDesignTokens` does, with each Markdown file among them read as
 * a DESIGN.md.
 */
export async function readTokenSources(
  files: readonly DesignTokenSourceFile[]
): Promise<DesignTokenBundle> {
  const markdown = files.filter((file) => isDesignMarkdownPath(file.path))
  const read = await Promise.all(markdown.map((file) => readDesignMarkdown(file.text, file.path)))
  const bundle = readDesignTokens(
    files.filter((file) => !isDesignMarkdownPath(file.path)),
    read.flatMap((entry) => (entry.tokens ? [entry.tokens] : []))
  )
  return { ...bundle, issues: [...read.flatMap((entry) => entry.issues), ...bundle.issues] }
}
