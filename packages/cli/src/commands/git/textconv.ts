import { defineCommand } from 'citty'

import { documentText } from '@open-pencil/core/tools'

import { loadDocument, populateWholeDocument } from '#cli/headless'

export default defineCommand({
  meta: { description: "Print a document as text for Git's diff (diff.<driver>.textconv)" },
  args: {
    file: { type: 'positional', description: 'Document file path', required: true }
  },
  async run({ args }) {
    const graph = await loadDocument(args.file)
    populateWholeDocument(graph)
    process.stdout.write(documentText(graph))
  }
})
