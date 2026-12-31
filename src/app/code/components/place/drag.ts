import * as v from 'valibot'

import {
  codeModuleExportSchema,
  type CodeModuleExport
} from '@open-pencil/scene-graph/code-components'

/** What a drag of the project's components from the Assets panel carries. */
const PROJECT_COMPONENTS_MIME = 'application/x-openpencil-project-components'

const draggedSchema = v.pipe(v.string(), v.parseJson(), v.array(codeModuleExportSchema))

export function dragProjectComponents(
  transfer: DataTransfer,
  components: readonly CodeModuleExport[]
): void {
  const dragged = components.map(({ module, export: name }) => ({ module, export: name }))
  transfer.setData(PROJECT_COMPONENTS_MIME, JSON.stringify(dragged))
  transfer.effectAllowed = 'copy'
}

export function hasProjectComponents(transfer: DataTransfer | null): boolean {
  return transfer?.types.includes(PROJECT_COMPONENTS_MIME) ?? false
}

/** The components a drop brought; none for a drag of anything else, or data that is not theirs. */
export function droppedProjectComponents(transfer: DataTransfer): CodeModuleExport[] {
  const dragged = v.safeParse(draggedSchema, transfer.getData(PROJECT_COMPONENTS_MIME))
  return dragged.success ? dragged.output : []
}
