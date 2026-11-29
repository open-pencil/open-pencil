function addTo(sets: Map<string, Set<string>>, key: string, value: string): void {
  const values = sets.get(key)
  if (values) {
    values.add(value)
  } else {
    sets.set(key, new Set([value]))
  }
}

export class PatternTargets {
  private readonly targetsBySourceId = new Map<string, Set<string>>()
  private readonly sourceIdsByCopy = new Map<string, Set<string>>()

  add(sourceId: string, targetId: string): void {
    addTo(this.targetsBySourceId, sourceId, targetId)
  }

  addCopy(copyId: string, sourceId: string): void {
    addTo(this.sourceIdsByCopy, copyId, sourceId)
  }

  take(nodeId: string): string[] {
    const targets = new Set<string>()
    for (const sourceId of [nodeId, ...(this.sourceIdsByCopy.get(nodeId) ?? [])]) {
      for (const targetId of this.targetsBySourceId.get(sourceId) ?? []) {
        targets.add(targetId)
      }
      this.targetsBySourceId.delete(sourceId)
    }
    return [...targets]
  }

  clear(): void {
    this.targetsBySourceId.clear()
    this.sourceIdsByCopy.clear()
  }
}
