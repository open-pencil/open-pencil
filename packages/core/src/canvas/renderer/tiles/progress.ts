/**
 * How far the visible tiles have come, for a host that waits for them: each tile rendered counts,
 * and so does each frame that records layers no frame recorded since the last pass began.
 */
export class RecordingProgress {
  count = 0
  private readonly nodesThisPass = new Set<string>()
  private readonly decodedPreviews = new Set<string>()
  private fontGeneration: number | null = null

  advance(): void {
    this.count++
  }

  recordNode(nodeId: string): void {
    this.nodesThisPass.add(nodeId)
  }

  recordedNodes(): number {
    return this.nodesThisPass.size
  }

  startPass(): void {
    this.nodesThisPass.clear()
  }

  /** Fonts that arrived since the last pass record every layer anew. */
  useFonts(fontGeneration: number): void {
    if (fontGeneration === this.fontGeneration) return
    this.fontGeneration = fontGeneration
    this.startPass()
  }

  /** Previews decoded for the first time record their layers anew; decoding one again does not. */
  decodePreviews(previewKeys: ReadonlySet<string>): void {
    const firstDecodes = [...previewKeys].filter((key) => !this.decodedPreviews.has(key))
    if (firstDecodes.length === 0) return
    for (const key of firstDecodes) this.decodedPreviews.add(key)
    this.startPass()
  }

  /** Everything is recorded from scratch. */
  reset(): void {
    this.decodedPreviews.clear()
    this.startPass()
  }
}
