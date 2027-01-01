/** What the worker is asked to read. */
export interface Opening {
  page: number
  /** Adds digests of what was read, to tell whether a change kept it. */
  check: boolean
  /** Keeps every layer to the end, rather than free each part's once it is converted. */
  keep: boolean
  /** Packs the layers and sends them in pieces of this many; none where it is 0. */
  packed: number
}

/** One line the module reports: a step's milliseconds or a count, with its memory in bytes. */
export interface Step {
  name: string
  value: number
  live: number
  peak: number
  heap: number
}

/** A piece of the packed layers, sent before the report. */
export interface Piece {
  piece: Uint8Array<ArrayBuffer>
}

export interface Report {
  steps: Step[]
  error?: string
}
