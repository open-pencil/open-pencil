import { expect, test } from 'bun:test'

import { toolModelMessageSchema } from 'ai'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { SceneGraph } from '@open-pencil/scene-graph'
import { errorMessage } from '@open-pencil/std/errors'

import { evalCode, ScriptError } from '#core/tools/analyze/eval'

function run(code: string) {
  return evalCode.execute(new FigmaAPI(new SceneGraph()), { code })
}

test('returns what a script returns as the JSON it prints as', async () => {
  const result = await run(
    'return { page: figma.createPage(), width: NaN, list: [1, undefined], byId: new Map([["a", 1]]) }'
  )

  expect(result).toMatchObject({ width: null, list: [1, null], byId: {} })
  expect(result).toHaveProperty('page.type', 'PAGE')
})

test('a script result makes a tool message the AI SDK accepts in the next prompt', async () => {
  // The AI adapter sends results other than images to the model as JSON.
  const output = await run('return figma.root.children')
  const message = {
    role: 'tool',
    content: [
      {
        type: 'tool-result',
        toolCallId: 'call',
        toolName: 'eval',
        output: { type: 'json', value: output }
      }
    ]
  }
  expect(toolModelMessageSchema.safeParse(message).success).toBe(true)
})

test('reports a script with no result, keeps a null one, and describes a function', async () => {
  expect(await run('const x = 1')).toEqual({ ok: true, message: 'Code executed (no return value)' })
  expect(await run('return figma.getNodeById("missing")')).toBeNull()
  expect(await run('return () => 1')).toBe('() => 1')
})

test('fails with what the script threw, as a script error with the same message', async () => {
  const error: unknown = await Promise.resolve()
    .then(() => run('return figma.getNodeById("missing").fills'))
    .catch((e: unknown) => e)

  expect(error).toBeInstanceOf(ScriptError)
  if (!(error instanceof ScriptError)) return
  expect(error.cause).toBeInstanceOf(TypeError)
  expect(error.message).toBe(errorMessage(error.cause))
})

test('a script that does not parse fails as a script error too', async () => {
  await expect(run('return {')).rejects.toBeInstanceOf(ScriptError)
})

test('a script that fails while its result is printed fails as a script error', async () => {
  await expect(run('return { toJSON() { throw new TypeError("no") } }')).rejects.toBeInstanceOf(
    ScriptError
  )
})

test('a script that throws a value with no message still fails as a script error', async () => {
  await expect(run('throw Object.create(null)')).rejects.toBeInstanceOf(ScriptError)
  await expect(
    run('throw Object.assign(new Error(), { message: Object.create(null) })')
  ).rejects.toBeInstanceOf(ScriptError)
})

test('a script error with an empty message still says the script failed', async () => {
  await expect(run('throw new TypeError()')).rejects.toThrow(
    'The script threw a value that has no message'
  )
})
