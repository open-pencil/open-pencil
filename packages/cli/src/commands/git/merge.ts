import { defineCommand } from 'citty'

import { ALL_TOOLS, mergeDocuments } from '@open-pencil/core/tools'
import { isRecord } from '@open-pencil/std/records'

import { dim, fail, ok, warn } from '#cli/format'
import { editDocument, loadDocument, populateWholeDocument, writeFigDocument } from '#cli/headless'
import { openHeadlessFigma } from '#cli/tool-data'

export default defineCommand({
  meta: {
    description: 'Merge two versions of a document layer by layer (merge.<driver>.driver)'
  },
  args: {
    base: { type: 'positional', description: 'Common ancestor (%O)', required: true },
    ours: {
      type: 'positional',
      description: 'Our version, which gets the result (%A)',
      required: true
    },
    theirs: { type: 'positional', description: 'Their version (%B)', required: true },
    path: {
      type: 'positional',
      description: 'Path in the repository, for messages (%P)',
      required: false
    }
  },
  async run({ args }) {
    const name = args.path ?? args.ours
    const [base, theirs] = await Promise.all([
      loadDocument(args.base, name),
      loadDocument(args.theirs, name)
    ])
    populateWholeDocument(base)
    populateWholeDocument(theirs)
    const { graph, figma } = await openHeadlessFigma(args.ours, {}, name)
    const { patch, conflicts } = mergeDocuments(base, graph, theirs)
    for (const conflict of conflicts) {
      console.error(
        warn(
          `${name}: ${conflict.path}${conflict.id ? ` #${conflict.id}` : ''}: ${conflict.reason}`
        )
      )
    }
    // Git keeps our version where the merge stops, so a conflict leaves ours to settle by hand.
    if (conflicts.length > 0) {
      console.error(fail(`${name}: ${conflicts.length} conflicting edits; kept our version`))
      process.exit(1)
    }
    if (!patch) {
      console.error(dim(`${name}: nothing of theirs to merge`))
      return
    }
    const tool = ALL_TOOLS.find((candidate) => candidate.name === 'apply_patch')
    if (!tool) throw new Error('apply_patch is missing')
    const result = await editDocument(graph, () =>
      tool.execute(figma, { patch, dryRun: false, force: false })
    )
    if (isRecord(result) && typeof result.error === 'string') {
      console.error(fail(`${name}: their edits do not apply to ours: ${result.error}`))
      console.error(JSON.stringify(result.results, null, 2))
      process.exit(1)
    }
    await writeFigDocument(graph, args.ours)
    console.error(ok(`${name}: merged their edits`))
  }
})
