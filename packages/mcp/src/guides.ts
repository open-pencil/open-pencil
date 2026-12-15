import { CODEGEN_PROMPT } from '@open-pencil/core/tools'
import { JSX_REFERENCE } from '@open-pencil/design-jsx'

/** Guidance an agent reads before a kind of work, from a tool that answers it as `{ [field]: text }`. */
export type MCPGuide = {
  name: string
  description: string
  field: string
  text: string
}

/**
 * The guides an MCP client calls for, each a tool that needs no editor: the local server and a Cloud
 * server list the same ones, so an agent with nothing installed still writes JSX that `render`
 * accepts.
 */
export const MCP_GUIDES: readonly MCPGuide[] = [
  {
    name: 'get_authoring_reference',
    description:
      'Get the design JSX reference: layout, paint, text, variables, components, controls, and the elements and props render accepts. Call before writing JSX for render.',
    field: 'reference',
    text: JSX_REFERENCE
  },
  {
    name: 'get_codegen_prompt',
    description: 'Get design-to-code generation guidelines. Call before generating frontend code.',
    field: 'prompt',
    text: CODEGEN_PROMPT
  }
]
