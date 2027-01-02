import {
  // eslint-disable-next-line @open-pencil/structure/no-mixed-case-acronym-identifiers -- Upstream export spelling.
  toJsonSchema as toJSONSchema,
  // eslint-disable-next-line @open-pencil/structure/no-mixed-case-acronym-identifiers -- Upstream export spelling.
  type toStandardJsonSchema as toStandardJSONSchema
} from '@valibot/to-json-schema'
/**
 * Tool definition schema.
 *
 * Native Valibot inputs and execution capabilities are owned by each tool.
 * Adapters consume these contracts rather than maintaining transport-specific schemas.
 */
import { omit } from 'es-toolkit/object'
import * as v from 'valibot'

import type { DocumentKind, SceneNode } from '@open-pencil/scene-graph'
import {
  MAX_FONT_SIZE,
  MAX_LAYOUT_ANGLE,
  MAX_SKEW,
  MAX_LAYOUT_LENGTH,
  MAX_LAYOUT_SPACING
} from '@open-pencil/scene-graph/layout'
import { errorMessage } from '@open-pencil/std/errors'
import { MINUTE_MS } from '@open-pencil/std/timing'

import type { FigmaAPI, FigmaNodeProxy } from '#core/figma-api'
import type { FigmaFontNameInput } from '#core/figma-api/fonts/names'
import { graphOf } from '#core/figma-api/graph'

/** The number each `toolNumber` input takes, by the union that also takes a numeric string. */
const toolNumberSchemas = new WeakMap<v.GenericSchema, v.GenericSchema>()

export type ToolCapability =
  | 'document:read'
  | 'document:write'
  | 'filesystem:read'
  | 'filesystem:write'
  | 'network:access'
  | 'code:execute'
  | 'settings:read'
  | 'settings:write'

export type ToolExecution =
  | { kind: 'sync'; mutation: 'none' | 'view' | 'properties' | 'document' }
  | {
      kind: 'async'
      mutation: 'none' | 'view' | 'document'
      /**
       * How long a call from outside the app, as over MCP or the CLI, may run, in milliseconds,
       * for a tool that waits on a model or a page longer than calls usually take.
       */
      deadline?: number
    }

export type ToolInterface = 'mcp' | 'ai' | 'webmcp'
export type ToolExposure = Partial<Record<ToolInterface, boolean>>

interface ToolMetadata {
  name: string
  description: string
  execution: ToolExecution
  /** Interface inclusion defaults to true; execution support and user permissions remain separate. */
  exposure: ToolExposure
  inputExposure: Readonly<Partial<Record<string, ToolExposure>>>
  capabilities: readonly ToolCapability[]
  availability: 'default' | 'eval'
  /**
   * The documents the tool is for, such as decks for the slide tools, or null for every one.
   * An agent sees it only while such a document is open, so it costs no context elsewhere.
   */
  documentKinds: readonly DocumentKind[] | null
}

export interface ToolDef extends ToolMetadata {
  input: v.StrictObjectSchema<v.ObjectEntries, undefined>
  /** Derived from execution metadata, never declared independently by a tool. */
  readonly mutates: boolean
  /**
   * Loads the fonts the call's text edits need, as a Figma plugin loads them before it edits
   * text; rejects when one cannot load. Every executor awaits it before `execute`, so a
   * synchronous tool still edits in one step.
   */
  loadFonts: (figma: FigmaAPI, args: Record<string, unknown>) => Promise<void>
  execute: (figma: FigmaAPI, args: Record<string, unknown>) => unknown
}

type ToolDefinitionMetadata = Omit<
  ToolMetadata,
  'exposure' | 'inputExposure' | 'capabilities' | 'availability' | 'documentKinds'
> &
  Partial<Pick<ToolMetadata, 'exposure' | 'capabilities' | 'availability' | 'documentKinds'>>

export function defineTool<P extends v.ObjectEntries, R>(
  def: ToolDefinitionMetadata & {
    input: v.StrictObjectSchema<P, undefined>
    inputExposure?: Partial<Record<keyof P & string, ToolExposure>>
    execution: ToolExecution & (R extends PromiseLike<unknown> ? { kind: 'async' } : unknown)
    /**
     * What a call reads asynchronously before it runs, so its `execute` stays synchronous, such
     * as Markdown, which Comark reads; it runs before the fonts are collected.
     */
    prepare?: (
      figma: FigmaAPI,
      args: v.InferOutput<v.StrictObjectSchema<P, undefined>>
    ) => Promise<void>
    /** The fonts a call's text edits need loaded first; text edits refuse unloaded fonts. */
    fonts?: (
      figma: FigmaAPI,
      args: v.InferOutput<v.StrictObjectSchema<P, undefined>>
    ) => FigmaFontNameInput[]
    execute: (figma: FigmaAPI, args: v.InferOutput<v.StrictObjectSchema<P, undefined>>) => R
  }
): ToolDef {
  const { fonts } = def
  return {
    ...def,
    exposure: def.exposure ?? {},
    inputExposure: def.inputExposure ?? {},
    capabilities: def.capabilities ?? [
      toolChangesDocument(def) ? 'document:write' : 'document:read'
    ],
    availability: def.availability ?? 'default',
    documentKinds: def.documentKinds ?? null,
    get mutates() {
      return def.execution.mutation !== 'none'
    },
    async loadFonts(figma, args) {
      if (!fonts && !def.prepare) return
      // Wrong arguments are for `execute` to report.
      const parsed = v.safeParse(def.input, args)
      if (!parsed.success) return
      await def.prepare?.(figma, parsed.output)
      for (const font of fonts?.(figma, parsed.output) ?? []) await figma.loadFontAsync(font)
    },
    execute: (figma, args) => def.execute(figma, parseToolArgs(def.name, def.input, args))
  }
}

/**
 * Every tool run goes through here, so a wrong call from AI chat, the CLI, or WebMCP names the
 * tool and lists each problem with its argument, as `v.summarize` formats them. MCP clients get
 * the MCP SDK's own report, which validates the same schema before the handler runs. Inputs are
 * strict objects, so a misspelled or mis-nested argument fails here instead of being dropped.
 */
export function parseToolArgs<S extends v.GenericSchema>(
  name: string,
  schema: S,
  args: unknown
): v.InferOutput<S> {
  const result = v.safeParse(schema, args)
  if (result.success) return result.output
  throw new Error(`Invalid arguments for ${name}:\n${v.summarize(result.issues)}`)
}

/** The `deadline` of a tool that waits on a model or renders a web page. */
export const SLOW_TOOL_DEADLINE_MS = 5 * MINUTE_MS

/** How long a call from outside the app may run when the tool sets its own limit. */
export function toolDeadline(def: Pick<ToolDef, 'execution'>): number | undefined {
  return def.execution.kind === 'async' ? def.execution.deadline : undefined
}

export function toolChangesDocument(def: Pick<ToolDef, 'execution'>): boolean {
  return def.execution.mutation === 'properties' || def.execution.mutation === 'document'
}

export function isToolExposed(def: Pick<ToolDef, 'exposure'>, target: ToolInterface): boolean {
  return def.exposure[target] !== false
}

/** Whether a tool is for any of these open documents: one for every document always is. */
export function isToolForDocuments(
  def: Pick<ToolDef, 'documentKinds'>,
  open: Iterable<DocumentKind>
): boolean {
  if (!def.documentKinds) return true
  const kinds = new Set(open)
  return def.documentKinds.some((kind) => kinds.has(kind))
}

export function toolInputFor(
  def: Pick<ToolDef, 'input' | 'inputExposure'>,
  target: ToolInterface
): v.StrictObjectSchema<v.ObjectEntries, undefined> {
  const hidden = Object.keys(def.inputExposure).filter(
    (name) => def.inputExposure[name]?.[target] === false
  )
  return hidden.length === 0 ? def.input : v.strictObject(omit(def.input.entries, hidden))
}

export function isAtomicTool(def: ToolDef): boolean {
  return def.execution.kind === 'sync' && def.execution.mutation === 'properties'
}

export class NodeNotFoundError extends Error {
  constructor(id: string) {
    super(`Node not found: ${id}`)
    this.name = 'NodeNotFoundError'
  }
}

export function requireNode(figma: FigmaAPI, id: string): ReturnType<FigmaAPI['getNodeById']> {
  const node = figma.getNodeById(id)
  if (!node) throw new NodeNotFoundError(id)
  return node
}

export function requireNodes(figma: FigmaAPI, ids: ReadonlyArray<string>): FigmaNodeProxy[] | null {
  const nodes: FigmaNodeProxy[] = []
  for (const id of ids) {
    const node = figma.getNodeById(id)
    if (!node) return null
    nodes.push(node)
  }
  return nodes
}

/** A tool's answer when the operation it wraps throws: the error's message for the caller. */
export function toolFailure(error: unknown): { error: string } {
  return { error: errorMessage(error) }
}

export function nodeNotFound(id: string): { error: string } {
  return { error: `Node "${id}" not found` }
}

export function getRawNodeOrError(
  figma: FigmaAPI,
  id: string
): { node: SceneNode } | { error: string } {
  const node = graphOf(figma).getNode(id)
  return node ? { node } : nodeNotFound(id)
}

export function nodeToResult(node: FigmaNodeProxy, maxDepth?: number): Record<string, unknown> {
  return node.toJSON(maxDepth)
}

export function nodeSummary(node: FigmaNodeProxy): { id: string; name: string; type: string } {
  return { id: node.id, name: node.name, type: node.type }
}

/** A node's ID, under a name that says so; a description would only repeat it. */
export const nodeIdInputSchema = v.string()
export const nodeInputSchema = v.strictObject({ id: nodeIdInputSchema })
export const nodeComparisonInputSchema = v.strictObject({
  from: v.pipe(v.string(), v.description('Source node ID')),
  to: v.pipe(v.string(), v.description('Target node ID'))
})

export function nodeTraversalInput(depthDescription: string) {
  return v.strictObject({
    id: nodeIdInputSchema,
    depth: v.optional(toolNumber(v.pipe(v.number(), v.description(depthDescription))))
  })
}

/**
 * A numeric argument bounded to `min`..`max`, with the range stated in its description so an
 * agent reads the same bound the schema enforces.
 */
function boundedNumber(description: string, min: number, max: number) {
  return toolNumber(
    v.pipe(
      v.number(),
      v.minValue(min),
      v.maxValue(max),
      v.description(`${description} (${min} to ${max})`)
    )
  )
}

/**
 * A position in layout pixels, which may lie outside its parent. Values beyond the bounds are
 * refused rather than stored: layout, export, and rendering cannot use a coordinate that large.
 */
export function layoutPosition(description: string) {
  return boundedNumber(description, -MAX_LAYOUT_LENGTH, MAX_LAYOUT_LENGTH)
}

/** A size or radius in layout pixels, at least `min` and at most `MAX_LAYOUT_LENGTH`. */
export function layoutLength(description: string, min = 0) {
  return boundedNumber(description, min, MAX_LAYOUT_LENGTH)
}

/** A gap or padding, which layout adds up directly. */
export function layoutSpacing(description: string) {
  return boundedNumber(description, 0, MAX_LAYOUT_SPACING)
}

/** Whether a layer fills its auto layout, which Figma writes as 1, or keeps its size with 0. */
export function layoutGrow() {
  return toolNumber(
    v.pipe(
      v.number(),
      v.integer(),
      v.minValue(0),
      v.maxValue(1),
      v.description('0 keeps the size, 1 grows to fill the parent')
    )
  )
}

/** A rotation in degrees, bounded so a typed value cannot overflow layout's arithmetic. */
export function layoutAngle(description: string) {
  return boundedNumber(description, -MAX_LAYOUT_ANGLE, MAX_LAYOUT_ANGLE)
}

/** A skew in degrees, short of drawing the layer edge on. */
export function layoutSkew(description: string) {
  return boundedNumber(description, -MAX_SKEW, MAX_SKEW)
}

/** A font size in pixels, which text layout shapes and measures at. */
export function layoutFontSize(description: string) {
  return boundedNumber(description, 1, MAX_FONT_SIZE)
}

export const positionInputs = {
  x: layoutPosition('X position in the parent, or on the page'),
  y: layoutPosition('Y position in the parent, or on the page')
}

/** Reuse a native number schema for both numeric and numeric-string agent inputs. */
export function toolNumber(schema: v.GenericSchema<number, number> = v.number()) {
  const finite = v.pipe(schema, v.finite())
  const input = v.union([
    finite,
    v.pipe(
      v.string(),
      v.regex(/\S/, 'Expected a nonblank numeric string'),
      v.description(v.getDescription(schema) ?? 'Numeric value'),
      v.transform(Number),
      finite
    )
  ])
  toolNumberSchemas.set(input, finite)
  return input
}

/**
 * The number a `toolNumber` input takes, without the numeric string it also accepts, for
 * describing the input to clients in less space; `undefined` for any other schema.
 */
export function toolNumberSchema(schema: v.GenericSchema): v.GenericSchema | undefined {
  return toolNumberSchemas.get(schema)
}

type JSONSchemaConfig = NonNullable<Parameters<typeof toJSONSchema>[1]>
export type JSONSchemaTarget = NonNullable<JSONSchemaConfig['target']>

const JSON_SCHEMA_TARGETS: readonly string[] = [
  'draft-07',
  'draft-2020-12',
  'openapi-3.0'
] satisfies JSONSchemaTarget[]

function isJSONSchemaTarget(target: string): target is JSONSchemaTarget {
  return JSON_SCHEMA_TARGETS.includes(target)
}

/** A Standard JSON Schema target `toJSONSchema` converts to; throws on any other. */
export function jsonSchemaTarget(target: string): JSONSchemaTarget {
  if (!isJSONSchemaTarget(target)) throw new Error(`Unsupported JSON Schema target: ${target}`)
  return target
}

/**
 * A tool input as JSON Schema. JSON numbers are always finite, so `toolNumber`'s `finite` check,
 * which JSON Schema cannot express, is left to runtime validation.
 */
export function toolJSONSchema(schema: v.GenericSchema, config: JSONSchemaConfig = {}) {
  return toJSONSchema(schema, {
    ...config,
    ignoreActions: ['finite', ...(config.ignoreActions ?? [])]
  })
}

/** A tool input as a Standard JSON Schema, converted as `toolJSONSchema` converts it. */
export function toolStandardJSONSchema<T extends v.GenericSchema>(
  schema: T
): ReturnType<typeof toStandardJSONSchema<T>> {
  const convert =
    (typeMode: 'input' | 'output') =>
    (options: { target: string; libraryOptions?: Record<string, unknown> }) => {
      const { ...json } = toolJSONSchema(schema, {
        ...options.libraryOptions,
        typeMode,
        target: jsonSchemaTarget(options.target)
      })
      return json
    }
  return {
    '~standard': {
      ...schema['~standard'],
      jsonSchema: { input: convert('input'), output: convert('output') }
    }
  }
}
