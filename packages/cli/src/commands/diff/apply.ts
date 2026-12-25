import { defineCommand } from 'citty'

import { pageOptions } from '#cli/app/target'
import { dim, entity, fail, fmtList, ok, printError, warn } from '#cli/format'
import { documentWriteOptions, editDocumentFile } from '#cli/headless'
import { readTextSource } from '#cli/input'
import { runToolData } from '#cli/tool-data'

interface PatchResult {
  path: string
  id: string | null
  status: string
  changes?: string[]
  error?: string
}

interface ApplyResult {
  error?: string
  dryRun?: boolean
  applied?: number
  failed?: number
  results?: PatchResult[]
}

function patchDetails(row: PatchResult) {
  if (row.error) return [fail(row.error)]
  if (row.changes) return { changes: row.changes.join(', ') }
  return undefined
}

function printApplyResult(result: ApplyResult, dryRun: boolean): void {
  if (result.error) printError(result.error)
  const rows = result.results ?? []
  if (rows.length > 0) {
    console.log(
      fmtList(
        rows.map((row) => ({
          header: entity(row.status, row.path, row.id ?? undefined),
          details: patchDetails(row)
        }))
      )
    )
  }
  if (result.error) return
  const failed = result.failed ?? 0
  const line = `${result.applied ?? 0} ${dryRun ? 'would apply' : 'applied'}, ${failed} failed`
  console.log(failed > 0 ? fail(line) : ok(line))
}

export default defineCommand({
  meta: { name: 'apply', description: 'Apply a patch from diff create or diff show' },
  args: {
    patch: { type: 'positional', description: 'Patch file path, or - for stdin', required: true },
    file: {
      type: 'positional',
      description: 'Document file path (omit to connect to running app)',
      required: false
    },
    'dry-run': { type: 'boolean', description: 'Validate and list changes without applying' },
    force: { type: 'boolean', description: 'Apply even when current values differ from the patch' },
    ...documentWriteOptions,
    ...pageOptions('current page'),
    json: { type: 'boolean', description: 'Output as JSON' }
  },
  async run({ args }) {
    const dryRun = !!args['dry-run']
    const patch = await readTextSource(args.patch)
    const outPath = args.output || (args.write ? args.file : undefined)
    const failed = await editDocumentFile(args.file, dryRun ? undefined : outPath, async (save) => {
      const { result, graph } = await runToolData(
        args.file,
        'apply_patch',
        { patch, dryRun, force: !!args.force },
        args
      )
      const report = result as ApplyResult
      if (args.json) console.log(JSON.stringify(report, null, 2))
      else printApplyResult(report, dryRun)

      if (report.error || (report.failed ?? 0) > 0) return true
      if (!graph || dryRun) return false
      if (outPath) {
        await save(graph)
        if (!args.json) console.error(dim(`Written to ${outPath}`))
      } else if (!args.json) {
        console.error(warn('Not saved; pass --write or --output to save the document'))
      }
      return false
    })
    if (failed) process.exit(1)
  }
})
