import * as v from 'valibot'

import { MAX_SPEC_SOURCE_LENGTH } from '@open-pencil/scene-graph/specs'

import { OpenPencilAPI } from '#core/openpencil-api'
import { defineTool, layoutLength, layoutPosition, toolFailure } from '#core/tools/schema'

const markdownSchema = v.pipe(
  v.string(),
  v.maxLength(MAX_SPEC_SOURCE_LENGTH),
  v.description(
    'Comark Markdown: headings, paragraphs, lists, task lists, quotes, code, rules, and ' +
      '`::instance{component="Button" variant="Primary"}` + newline + `::` for a component ' +
      'instance, whose attributes are the props design JSX <Instance> takes'
  )
)

const specIdSchema = v.pipe(v.string(), v.description('Spec ID'))

export const createSpec = defineTool({
  name: 'create_spec',
  description:
    'Place a spec: a Markdown document on the canvas, drawn as one layer per block, that people ' +
    'edit in place and that exports as .md. Use it for design documentation, decisions, and ' +
    'handoff notes next to the designs they describe. Returns the spec ID.',
  execution: { kind: 'async', mutation: 'document' },
  // Placement first and Markdown last, as models write them, so a streamed spec draws in place.
  input: v.strictObject({
    parent: v.optional(v.pipe(v.string(), v.description('Parent ID; the current page if omitted'))),
    x: v.optional(layoutPosition('X in the parent; right of its content if omitted')),
    y: v.optional(layoutPosition('Y in the parent; level with its content if omitted')),
    width: v.optional(layoutLength('Width; 720 if omitted')),
    design_system: v.optional(
      v.pipe(
        v.boolean(),
        v.description(
          'A DESIGN.md: the Markdown opens with front matter whose colors, typography, rounded, ' +
            'spacing, and motion are imported into the variables and text styles and rewritten ' +
            'as they change; with empty markdown, one is made from the document, its tokens ' +
            'listed as {colors.primary} references that show their values, and its components ' +
            'as instances'
        )
      )
    ),
    markdown: markdownSchema
  }),
  execute: async (figma, { markdown, design_system: designSystem, ...options }) => {
    try {
      const spec = await new OpenPencilAPI(figma).createSpec(markdown, { ...options, designSystem })
      return { id: spec.id }
    } catch (error) {
      return toolFailure(error)
    }
  }
})

export const getSpec = defineTool({
  name: 'get_spec',
  description:
    "Read a spec's Markdown, with the edits people made in its blocks. Read it before edit_spec.",
  execution: { kind: 'async', mutation: 'none' },
  input: v.strictObject({ id: specIdSchema }),
  execute: async (figma, { id }) => {
    try {
      return { markdown: await new OpenPencilAPI(figma).getSpecMarkdown(id) }
    } catch (error) {
      return toolFailure(error)
    }
  }
})

export const setSpec = defineTool({
  name: 'set_spec',
  description:
    "Replace a spec's whole Markdown. Blocks that stay the same keep their layers; prefer " +
    'edit_spec for a change to part of it.',
  execution: { kind: 'async', mutation: 'document' },
  input: v.strictObject({ id: specIdSchema, markdown: markdownSchema }),
  execute: async (figma, { id, markdown }) => {
    try {
      await new OpenPencilAPI(figma).setSpecMarkdown(id, markdown)
      return { ok: true }
    } catch (error) {
      return toolFailure(error)
    }
  }
})

export const editSpec = defineTool({
  name: 'edit_spec',
  description:
    "Edit a spec's Markdown as a file edit does: old_string, which must occur exactly once, " +
    'becomes new_string. Returns the new Markdown.',
  execution: { kind: 'async', mutation: 'document' },
  input: v.strictObject({
    id: specIdSchema,
    old_string: v.pipe(v.string(), v.description('Exact text to replace, from get_spec')),
    new_string: v.pipe(v.string(), v.description('Text to put in its place'))
  }),
  execute: async (figma, { id, old_string, new_string }) => {
    try {
      const markdown = await new OpenPencilAPI(figma).editSpecMarkdown(id, old_string, new_string)
      return { markdown }
    } catch (error) {
      return toolFailure(error)
    }
  }
})
