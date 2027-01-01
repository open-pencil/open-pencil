import * as v from 'valibot'

import { codeLinkSchema } from '@open-pencil/scene-graph/code-components'

import { OpenPencilAPI } from '#core/openpencil-api'
import { defineTool, toolFailure } from '#core/tools/schema'

export const setCodeLink = defineTool({
  name: 'set_code_link',
  description:
    'Say where the code of a main component or component set is: the file by its path from the ' +
    'repository’s root, such as src/ui/Button.tsx, the name the file exports it by when not by ' +
    'default, and optionally the repository’s address. null takes the link off. A variant sets ' +
    'its set’s. get_node, list_components and export_component_map return it as codeLink.',
  execution: { kind: 'sync', mutation: 'document' },
  input: v.strictObject({
    id: v.pipe(v.string(), v.description('Main component, component set, or variant ID')),
    link: v.pipe(
      v.nullable(codeLinkSchema),
      v.description('The file path, export name and repository, or null to take the link off')
    )
  }),
  execute: (figma, { id, link }) => {
    try {
      const api = new OpenPencilAPI(figma)
      api.setCodeLink(id, link)
      return { id, codeLink: api.getCodeLink(id) }
    } catch (error) {
      return toolFailure(error)
    }
  }
})
