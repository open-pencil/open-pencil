import * as v from 'valibot'

import { errorMessage } from '@open-pencil/std/errors'

import { defineTool } from '#core/tools/schema'

import { compileScript } from './wrap'

/**
 * What a script threw, as its `cause`, with the same message. The script is the agent's code, so
 * its failure is the call's, never a bug in OpenPencil, even when it throws from inside the API.
 */
export class ScriptError extends Error {
  override readonly name = 'ScriptError'

  constructor(cause: unknown) {
    super(scriptErrorMessage(cause), { cause })
  }
}

const NO_MESSAGE = 'The script threw a value that has no message'

/** Reading what a script threw runs its code too, such as a `toString` that throws. */
function scriptErrorMessage(cause: unknown): string {
  try {
    return String(errorMessage(cause)) || NO_MESSAGE
  } catch {
    return NO_MESSAGE
  }
}

/**
 * Callers read a result as JSON: MCP and the CLI print it, and the AI chat's model takes nothing
 * else. So a script gets back what printing shows: nodes, even inside objects, as their JSON,
 * `NaN` as null, and a `Map` as `{}`.
 */
function scriptResult(result: unknown): unknown {
  // `null` is a result, such as a lookup that found nothing; only nothing returned is not.
  if (result === undefined) return { ok: true, message: 'Code executed (no return value)' }
  // JSON has no text for these; their description is the closest.
  if (typeof result === 'function' || typeof result === 'symbol') return String(result)
  const json = JSON.stringify(result)
  return JSON.parse(json) as unknown
}

export const evalCode = defineTool({
  name: 'eval',
  description:
    'Run JavaScript with the Figma Plugin API as `figma`, for what other tools do not cover. As in Figma, `await figma.loadFontAsync(fontName)` for every font a text uses, and any new one, before editing its text, size, font, or layout. ' +
    'The `openpencil` global adds what Figma lacks: setBehaviour, getBehaviour, behaviourKinds, createSlot, getComments, getComment, addComment (comments have reply and resolve), statuses, getStatus, setStatus, getCodeLink, setCodeLink (where a main component’s code is), bindVariable(node, field, variable), unbindVariable(node, field), get/setLayoutDirection, get/setTextDirection, get/setFillOkHCL, get/setStrokeOkHCL, exposeInstanceSwap(instances, candidates, name), and getFontStatus().',
  execution: { kind: 'async', mutation: 'document' },
  capabilities: ['document:read', 'document:write', 'code:execute'],
  availability: 'eval',
  input: v.strictObject({
    code: v.pipe(v.string(), v.description('JavaScript code to execute'))
  }),

  execute: async (figma, { code }) => {
    // Printing the result runs script code too, such as a `toJSON` it defined.
    try {
      return scriptResult(await compileScript(code)(figma))
    } catch (error) {
      throw new ScriptError(error)
    }
  }
})
