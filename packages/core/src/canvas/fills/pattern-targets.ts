export class PatternTargets {
  private readonly targetsBySource = new Map<string, Set<string>>()

  add(sourceId: string, targetId: string): void {
    const targets = this.targetsBySource.get(sourceId)
    if (targets) {
      targets.add(targetId)
    } else {
      this.targetsBySource.set(sourceId, new Set([targetId]))
    }
  }

  take(sourceId: string): string[] {
    const targets = this.targetsBySource.get(sourceId)
    if (!targets) {
      return []
    }
    this.targetsBySource.delete(sourceId)
    return [...targets]
  }

  clear(): void {
    this.targetsBySource.clear()
  }
}
