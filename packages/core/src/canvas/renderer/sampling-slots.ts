import { ResourceCache } from '#core/cache/resource'
import { samplesAlikeAt, type SamplingDetailRange } from '#core/canvas/images/sampling'

export interface SampledPicture {
  readonly picture: { delete(): void }
  readonly samplingDetail: SamplingDetailRange
}

const MAX_SAMPLING_REGIMES = 4

function overlaps(a: SamplingDetailRange, b: SamplingDetailRange): boolean {
  return a.min < b.max && b.min < a.max
}

export class SamplingSlots<T extends SampledPicture> {
  private readonly entries = new ResourceCache<T, T>({
    maxEntries: MAX_SAMPLING_REGIMES,
    dispose: (entry) => entry.picture.delete()
  })

  at(detail: number): T | undefined {
    for (const entry of this.entries.values()) {
      if (samplesAlikeAt(entry.samplingDetail, detail)) {
        return this.entries.get(entry)
      }
    }
    return undefined
  }

  put(entry: T): void {
    this.entries.deleteWhere((other) => overlaps(other.samplingDetail, entry.samplingDetail))
    this.entries.set(entry, entry)
  }

  drop(entry: T): void {
    this.entries.delete(entry)
  }

  release(): void {
    this.entries.clear()
  }

  get latest(): T | undefined {
    return this.entries.peekNewest()
  }

  get size(): number {
    return this.entries.size
  }
}

export function samplingSlotsFor<T extends SampledPicture>(
  slots: Map<string, SamplingSlots<T>>,
  key: string
): SamplingSlots<T> {
  const existing = slots.get(key)
  if (existing) {
    return existing
  }
  const created = new SamplingSlots<T>()
  slots.set(key, created)
  return created
}
