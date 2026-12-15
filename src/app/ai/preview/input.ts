import { omit } from 'es-toolkit'
import { Allow, parseJSON } from 'partial-json'
import * as v from 'valibot'

import type {
  NewSpecPreview,
  RenderPlacementInput,
  SpecMarkdownPreview
} from '@open-pencil/core/design-jsx'
import { streamingSpecMarkdown } from '@open-pencil/core/specs'
import {
  createStreamingJSXParser,
  SPEC_ELEMENT,
  type JSXPreviewNode
} from '@open-pencil/design-jsx'

/** The tools whose streamed input the canvas previews before they run. */
export const PREVIEW_TOOLS = ['render', 'create_spec', 'set_spec'] as const
export type PreviewTool = (typeof PREVIEW_TOOLS)[number]

const coordinateSchema = v.optional(v.pipe(v.number(), v.finite()))
const renderPreviewInputSchema = v.object({
  jsx: v.string(),
  parent_id: v.optional(v.string()),
  replace_id: v.optional(v.string()),
  insert_index: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
  x: coordinateSchema,
  y: coordinateSchema
})
const createSpecPreviewInputSchema = v.object({
  markdown: v.string(),
  parent: v.optional(v.string()),
  x: coordinateSchema,
  y: coordinateSchema,
  width: v.optional(v.pipe(v.number(), v.finite(), v.minValue(1)))
})
const setSpecPreviewInputSchema = v.object({ id: v.string(), markdown: v.string() })

export type RenderPreviewInput = v.InferOutput<typeof renderPreviewInputSchema>

/**
 * What a call's input so far asks the canvas to show: design JSX and where it goes, or Markdown
 * for a new spec or in place of a spec's.
 */
export type PreviewRequest =
  | { kind: 'jsx'; tree: JSXPreviewNode; placement: RenderPlacementInput }
  | { kind: 'spec'; spec: NewSpecPreview | SpecMarkdownPreview }

/** Reads a call's whole input so far; null while it holds nothing to show yet. */
export type PreviewReader = (source: string) => PreviewRequest | null

/** Fields that name a layer: a prefix of an ID can name another layer, such as 0:5 of 0:50. */
const LAYER_ID_FIELDS = ['id', 'parent', 'parent_id', 'replace_id'] as const
const fieldsSchema = v.record(v.string(), v.unknown())

/** Whether every layer ID `input` holds is written to its closing quote in `source`. */
function layerIdsComplete(source: string, input: Record<string, unknown>): boolean {
  const named = LAYER_ID_FIELDS.filter((field) => input[field] !== undefined)
  if (named.length === 0) return true
  // Without partial strings, the parser leaves out a string still being written.
  const whole = v.safeParse(fieldsSchema, parseJSON(source, Allow.OBJ))
  return whole.success && named.every((field) => whole.output[field] === input[field])
}

function readPartial<TSchema extends v.GenericSchema>(
  schema: TSchema,
  source: string
): v.InferOutput<TSchema> | null {
  try {
    // Omit unfinished numbers rather than guessing coordinates (for example x: 1e).
    const value: unknown = parseJSON(source, Allow.STR | Allow.OBJ)
    const result = v.safeParse(schema, value)
    if (!result.success) return null
    const fields = v.safeParse(fieldsSchema, result.output)
    return fields.success && layerIdsComplete(source, fields.output) ? result.output : null
  } catch {
    return null
  }
}

export function readPreviewInput(source: string): RenderPreviewInput | null {
  return readPartial(renderPreviewInputSchema, source)
}

/**
 * The tree with each `<Spec>` still being written drawn as a spec tool draws streamed Markdown,
 * or null while one has no words yet.
 */
function withStreamingSpecs(node: JSXPreviewNode): JSXPreviewNode | null {
  let props = node.props
  const { markdown } = props
  if (node.type === SPEC_ELEMENT && node.streaming === 'markdown' && typeof markdown === 'string') {
    const shown = streamedMarkdown(markdown)
    if (shown === null) return null
    props = { ...props, markdown: shown }
  }
  const children = node.children.flatMap<JSXPreviewNode | string>((child) => {
    if (typeof child === 'string') return [child]
    const shown = withStreamingSpecs(child)
    return shown ? [shown] : []
  })
  return { ...node, props, children }
}

/** Parses streamed JSX as it grows, holding the last tree while an element is incomplete. */
function jsxReader(): PreviewReader {
  const parser = createStreamingJSXParser()
  let jsx = ''
  return (source) => {
    const input = readPreviewInput(source)
    if (!input) return null
    // Partial JSON decoders may revise an incomplete escape; reset only when not append-only.
    if (!input.jsx.startsWith(jsx)) {
      parser.reset()
      jsx = ''
    }
    const snapshot = parser.append(input.jsx.slice(jsx.length))
    jsx = input.jsx
    const tree = snapshot.tree && withStreamingSpecs(snapshot.tree)
    if (!tree) return null
    return { kind: 'jsx', tree, placement: omit(input, ['jsx']) }
  }
}

/** The spec's Markdown as written so far, ready to draw, or null before it has any words. */
function streamedMarkdown(markdown: string): string | null {
  const shown = streamingSpecMarkdown(markdown)
  return shown.trim() ? shown : null
}

const readers: Record<PreviewTool, () => PreviewReader> = {
  render: jsxReader,
  create_spec: () => (source) => {
    const input = readPartial(createSpecPreviewInputSchema, source)
    const markdown = input && streamedMarkdown(input.markdown)
    return input && markdown ? { kind: 'spec', spec: { ...input, markdown } } : null
  },
  set_spec: () => (source) => {
    const input = readPartial(setSpecPreviewInputSchema, source)
    const markdown = input && streamedMarkdown(input.markdown)
    return input && markdown ? { kind: 'spec', spec: { id: input.id, markdown } } : null
  }
}

/** A reader for one call of `tool`; it keeps what it parsed, so make one per call. */
export function createPreviewReader(tool: PreviewTool): PreviewReader {
  return readers[tool]()
}
