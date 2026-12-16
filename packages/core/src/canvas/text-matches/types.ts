/** A range of a text layer's characters, marked on the canvas. */
export interface TextRangeMark {
  nodeId: string
  pageId: string
  start: number
  end: number
}

/** The ranges Find marks, and the one it is on; compared by identity, so each is kept as it is. */
export interface TextMatchOverlay {
  matches: readonly TextRangeMark[]
  current: TextRangeMark | null
}
