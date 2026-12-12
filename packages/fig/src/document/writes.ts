/** A key's value before the first write a recorder saw, or that it had none. */
export type Prior<V> = { had: true; value: V } | { had: false }

/**
 * Replaces `methods` of `target` with ones that call `before` with their first argument, then
 * the methods they replaced, until the returned function puts those back. A recorder started
 * while another runs passes writes on to it, so both see them.
 */
function intercept(
  target: object,
  methods: readonly string[],
  before: (key: unknown) => void
): () => void {
  const previous = methods.map((name) => Object.getOwnPropertyDescriptor(target, name))
  for (const name of methods) {
    const replaced: unknown = Reflect.get(target, name)
    if (typeof replaced !== 'function') throw new Error(`No ${name} to record`)
    Object.defineProperty(target, name, {
      configurable: true,
      value: (key: unknown, ...rest: unknown[]) => {
        before(key)
        return Reflect.apply(replaced, target, [key, ...rest])
      }
    })
  }
  return () =>
    methods.forEach((name, index) => {
      const descriptor = previous[index]
      if (descriptor) Object.defineProperty(target, name, descriptor)
      else Reflect.deleteProperty(target, name)
    })
}

/**
 * Records the first write to each key of `map` until `stop`, so `undo` puts back what those
 * keys held: a page load writes a few entries of maps that hold the whole document.
 */
export function recordMapWrites<K, V>(map: Map<K, V>) {
  const prior = new Map<K, Prior<V>>()
  const stop = intercept(map, ['set', 'delete'], (key) => {
    const typed = key as K
    if (prior.has(typed)) return
    const value = map.get(typed)
    prior.set(typed, map.has(typed) && value !== undefined ? { had: true, value } : { had: false })
  })
  return {
    prior,
    stop,
    /** The keys the writes added, which the map did not hold before. */
    added: (): K[] => [...prior].flatMap(([key, before]) => (before.had ? [] : [key])),
    undo: () => {
      for (const [key, before] of prior)
        if (before.had) Map.prototype.set.call(map, key, before.value)
        else Map.prototype.delete.call(map, key)
    }
  }
}

/** `recordMapWrites` for a set. */
export function recordSetWrites<T>(set: Set<T>) {
  const prior = new Map<T, boolean>()
  const stop = intercept(set, ['add', 'delete'], (value) => {
    const typed = value as T
    if (!prior.has(typed)) prior.set(typed, set.has(typed))
  })
  return {
    stop,
    undo: () => {
      for (const [value, had] of prior)
        if (had) Set.prototype.add.call(set, value)
        else Set.prototype.delete.call(set, value)
    }
  }
}
