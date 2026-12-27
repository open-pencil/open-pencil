import type { PageKey } from '#core/canvas/renderer/page-key'
import type { RotationPreview } from '#core/geometry'

import { stageIssueMarkers, type IssueMarkerStageOptions, type StagedIssueMarker } from './layout'
import type { DesignIssueMarker } from './types'

interface StageKey {
  page: PageKey
  markers: readonly DesignIssueMarker[]
  suppressed: string
  preview: RotationPreview | null | undefined
}

/**
 * The staged issue markers a canvas keeps between frames. Staging walks every marked layer's
 * ancestors, so it is done once per change to the document, the markers, or what hides them,
 * and each frame only places the stage in its viewport.
 */
export class IssueMarkerStage {
  private staged: StagedIssueMarker[] = []
  private key: StageKey | null = null

  update(
    page: PageKey,
    markers: readonly DesignIssueMarker[],
    options: IssueMarkerStageOptions
  ): readonly StagedIssueMarker[] {
    const key: StageKey = {
      page,
      markers,
      suppressed: options.suppressedIds ? [...options.suppressedIds].sort().join('\n') : '',
      preview: options.preview
    }
    if (!this.key || !sameKey(this.key, key)) {
      this.staged = stageIssueMarkers(page.graph, markers, options)
      this.key = key
    }
    return this.staged
  }

  clear(): void {
    this.staged = []
    this.key = null
  }
}

function sameKey(a: StageKey, b: StageKey): boolean {
  return (
    a.page === b.page &&
    a.markers === b.markers &&
    a.suppressed === b.suppressed &&
    a.preview === b.preview
  )
}
