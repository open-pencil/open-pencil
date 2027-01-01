/** What the worker is asked to read. */
export interface Opening {
  page: number
  /** Adds digests of what was read, to tell whether a change kept it. */
  check: boolean
  /** Keeps every layer to the end, rather than free each part's once it is converted. */
  keep: boolean
}

/** One line the module reports: a step's milliseconds or a count, with its memory in bytes. */
export interface Step {
  name: string
  value: number
  live: number
  peak: number
  heap: number
}

export interface Report {
  steps: Step[]
  error?: string
}
