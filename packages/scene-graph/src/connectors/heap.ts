/**
 * A binary min-heap ordered by `before`, with items neither orders popped in the order they were
 * pushed, as a scan of a list for its first cheapest item would pop them.
 */
export class MinHeap<T> {
  private items: { item: T; order: number }[] = []
  private pushed = 0

  constructor(private readonly before: (a: T, b: T) => boolean) {}

  get size(): number {
    return this.items.length
  }

  push(item: T): void {
    this.items.push({ item, order: this.pushed++ })
    let index = this.items.length - 1
    while (index > 0) {
      const parent = (index - 1) >> 1
      if (!this.precedes(index, parent)) break
      this.swap(index, parent)
      index = parent
    }
  }

  pop(): T | undefined {
    if (this.items.length === 0) return undefined
    const top = this.items[0]
    const last = this.items.pop()
    if (!last || this.items.length === 0) return top.item
    this.items[0] = last
    let index = 0
    for (;;) {
      const left = index * 2 + 1
      const right = left + 1
      let first = index
      if (left < this.items.length && this.precedes(left, first)) first = left
      if (right < this.items.length && this.precedes(right, first)) first = right
      if (first === index) break
      this.swap(index, first)
      index = first
    }
    return top.item
  }

  private precedes(i: number, j: number): boolean {
    const a = this.items[i]
    const b = this.items[j]
    if (this.before(a.item, b.item)) return true
    if (this.before(b.item, a.item)) return false
    return a.order < b.order
  }

  private swap(i: number, j: number): void {
    const item = this.items[i]
    this.items[i] = this.items[j]
    this.items[j] = item
  }
}
