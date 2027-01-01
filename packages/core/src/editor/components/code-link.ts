import { readCodeLink, withCodeLink, type CodeLink } from '@open-pencil/scene-graph/code-components'

import { recordEdit } from '#core/editor/history/edit'
import type { EditorContext } from '#core/editor/types'

function codeLinkEditLabel(before: CodeLink | null, after: CodeLink | null): string {
  if (!after) return 'Remove code link'
  return before ? 'Edit code link' : 'Add code link'
}

export function createCodeLinkActions(ctx: EditorContext) {
  /**
   * Say where a main component's or component set's code is, or take that off with null, as one
   * undo step.
   */
  function setCodeLink(ownerId: string, link: CodeLink | null): void {
    const owner = ctx.graph.getNode(ownerId)
    if (!owner || (owner.type !== 'COMPONENT' && owner.type !== 'COMPONENT_SET')) return
    const after = withCodeLink(owner, link)
    const label = codeLinkEditLabel(readCodeLink(owner), link)
    recordEdit(ctx, { label, selection: 'keep' }, () =>
      ctx.graph.updateNode(ownerId, { pluginData: after })
    )
  }

  return { setCodeLink }
}
