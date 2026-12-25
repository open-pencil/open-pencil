import { defineCommand } from 'citty'

import { flushPendingLayout } from '@open-pencil/core/figma-api'
import { compileScript } from '@open-pencil/core/tools'
import { errorMessage } from '@open-pencil/std/errors'

import { isAppMode, requireFile, rpc } from '#cli/app/client'
import { appPageTargetRPCArgs, pageOptions } from '#cli/app/target'
import { printError } from '#cli/format'
import { documentWriteOptions, editDocument, editDocumentFile } from '#cli/headless'
import { openHeadlessFigma } from '#cli/tool-data'

function printResult(value: unknown, json: boolean) {
  if (json || !process.stdout.isTTY) {
    console.log(JSON.stringify(value, null, 2))
  } else {
    console.log(value)
  }
}

function serializeResult(value: unknown): unknown {
  if (value === undefined || value === null) return value
  if (typeof value === 'object' && 'toJSON' in value && typeof value.toJSON === 'function') {
    return value.toJSON()
  }
  if (Array.isArray(value)) return value.map(serializeResult)
  return value
}

export default defineCommand({
  meta: { name: 'eval', description: 'Execute JavaScript with Figma plugin API' },
  args: {
    file: {
      type: 'positional',
      description: 'Document file path (omit to connect to running app)',
      required: false
    },
    code: { type: 'string', alias: 'c', description: 'JavaScript code to execute' },
    stdin: { type: 'boolean', description: 'Read code from stdin' },
    ...documentWriteOptions,
    ...pageOptions('current page'),
    json: { type: 'boolean', description: 'Output as JSON' },
    quiet: { type: 'boolean', alias: 'q', description: 'Suppress output' }
  },
  async run({ args }) {
    let code = args.code

    if (args.stdin) {
      const chunks: Buffer[] = []
      for await (const chunk of process.stdin) chunks.push(chunk as Buffer)
      code = Buffer.concat(chunks).toString('utf-8')
    }

    if (!code) {
      printError('Provide code via --code or --stdin')
      process.exit(1)
    }

    if (isAppMode(args.file)) {
      const result = await rpc('eval', { code, ...(await appPageTargetRPCArgs(args)) })
      if (!args.quiet && result !== undefined && result !== null) {
        printResult(result, !!args.json)
      }
      return
    }

    const file = requireFile(args.file)
    const outPath = args.output || (args.write ? file : undefined)
    await editDocumentFile(file, outPath, async (save) => {
      const { graph, figma } = await openHeadlessFigma(file, args)

      let result: unknown
      try {
        result = await editDocument(graph, () => compileScript(code)(figma))
      } catch (err) {
        printError(errorMessage(err))
        process.exit(1)
      }

      if (!args.quiet && result !== undefined) {
        printResult(serializeResult(result), !!args.json)
      }

      if (outPath) {
        // A script's edits that nothing read yet are laid out before saving, as Figma saves them.
        flushPendingLayout(graph)
        await save(graph)
        if (!args.quiet) {
          console.error(`Written to ${outPath}`)
        }
      }
    })
  }
})
