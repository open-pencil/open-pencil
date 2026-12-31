import type { TreeNode } from 'agentfmt'
import { defineCommand } from 'citty'

import type { PageTreeResult, TreeEntry } from '@open-pencil/core/tools'

import { pageOptions } from '#cli/app/target'
import { fmtTree, entity, formatType } from '#cli/format'
import { loadToolResult } from '#cli/tool-data'

function toAgentfmtTree(node: TreeEntry): TreeNode {
  return {
    header: entity(formatType(node.type), node.name, node.id),
    ...(node.children ? { children: node.children.map(toAgentfmtTree) } : {})
  }
}

export default defineCommand({
  meta: { name: 'tree', description: 'Print the node tree' },
  args: {
    file: {
      type: 'positional',
      description: 'Document file path (omit to connect to running app)',
      required: false
    },
    depth: {
      type: 'string',
      description: 'Levels of layers to print, 1 for the top level only (default: unlimited)'
    },
    ...pageOptions('current page'),
    json: { type: 'boolean', description: 'Output as JSON' }
  },
  async run({ args }) {
    const data = await loadToolResult<PageTreeResult>(
      args.file,
      'get_page_tree',
      { depth: args.depth ? Number(args.depth) : undefined },
      args
    )

    if (args.json) {
      console.log(JSON.stringify(data, null, 2))
      return
    }

    const root = {
      header: entity('page', data.page, data.pageId),
      children: data.children.map(toAgentfmtTree)
    }

    console.log('')
    console.log(fmtTree(root))
    console.log('')
  }
})
