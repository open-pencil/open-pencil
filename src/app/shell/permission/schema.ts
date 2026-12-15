import * as v from 'valibot'

/**
 * A tool call as an agent asks to run it, in ACP's terms: what it does (`kind`), the title the
 * agent gave it, the files it touches, what the agent said it is for, and its raw input.
 */
export const toolCallSchema = v.object({
  title: v.nullish(v.string()),
  kind: v.nullish(v.string()),
  locations: v.nullish(v.array(v.object({ path: v.string() }))),
  content: v.nullish(v.array(v.unknown())),
  rawInput: v.optional(v.unknown())
})
