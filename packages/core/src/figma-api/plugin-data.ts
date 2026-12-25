import * as v from 'valibot'

import type { PluginDataEntry } from '@open-pencil/scene-graph'

import { parseFigma } from './validation'

export const OPEN_PENCIL_PLUGIN_DATA_NAMESPACE = 'open-pencil'

export function isOpenPencilPluginData(entry: PluginDataEntry): boolean {
  return entry.pluginId === OPEN_PENCIL_PLUGIN_DATA_NAMESPACE
}

function encodedSharedKey(entry: PluginDataEntry, namespace: string): string | null {
  const prefix = `${namespace}/`
  if (entry.pluginId !== namespace || !entry.key.startsWith(prefix)) return null
  return entry.key.slice(prefix.length)
}

function isEncodedSharedPluginData(entry: PluginDataEntry): boolean {
  return encodedSharedKey(entry, entry.pluginId) !== null
}

function matchesSharedPluginData(entry: PluginDataEntry, namespace: string, key: string): boolean {
  const encodedKey = encodedSharedKey(entry, namespace)
  if (encodedKey !== null) return encodedKey === key
  if (isOpenPencilPluginData(entry)) return false
  return entry.pluginId === namespace && entry.key === key
}

function sharedPluginDataKey(entry: PluginDataEntry, namespace: string): string | null {
  const encodedKey = encodedSharedKey(entry, namespace)
  if (encodedKey !== null) return encodedKey
  if (isOpenPencilPluginData(entry)) return null
  return entry.pluginId === namespace ? entry.key : null
}

/** Figma's plugin data methods, which nodes, styles, variables and collections all have. */
export interface PluginDataMethods {
  getPluginData(key: string): string
  setPluginData(key: string, value: string): void
  getPluginDataKeys(): string[]
  getSharedPluginData(namespace: string, key: string): string
  setSharedPluginData(namespace: string, key: string, value: string): void
  getSharedPluginDataKeys(namespace: string): string[]
}

/** Declares the methods `installPluginDataMethods` gives a class that extends it. */
export abstract class PluginDataMembers implements PluginDataMethods {
  declare getPluginData: PluginDataMethods['getPluginData']
  declare setPluginData: PluginDataMethods['setPluginData']
  declare getPluginDataKeys: PluginDataMethods['getPluginDataKeys']
  declare getSharedPluginData: PluginDataMethods['getSharedPluginData']
  declare setSharedPluginData: PluginDataMethods['setSharedPluginData']
  declare getSharedPluginDataKeys: PluginDataMethods['getSharedPluginDataKeys']
}

/** Where an object keeps its plugin data. `method` names the call for a refusal. */
export interface PluginDataStore<T> {
  read(target: T, method: keyof PluginDataMethods): readonly PluginDataEntry[]
  write(target: T, entries: PluginDataEntry[], method: keyof PluginDataMethods): void
}

const NAMESPACE_CHARACTERS = /^[\w.]+$/

function assertNamespace(namespace: string, method: keyof PluginDataMethods): void {
  if (parseFigma(v.string(), namespace, method, 'namespace').length < 3)
    throw new Error(`in ${method}: The namespace must be at least 3 characters`)
}

/** `entries` without those `replaced` picks, and with `added` unless its value is empty. */
function withEntry(
  entries: readonly PluginDataEntry[],
  replaced: (entry: PluginDataEntry) => boolean,
  added: PluginDataEntry
): PluginDataEntry[] {
  const kept = entries.filter((entry) => !replaced(entry))
  return added.value === '' ? kept : [...kept, added]
}

export function installPluginDataMethods<T extends object>(
  prototype: T,
  store: PluginDataStore<T>
): void {
  const methods: {
    [K in keyof PluginDataMethods]: (
      this: T,
      ...args: Parameters<PluginDataMethods[K]>
    ) => ReturnType<PluginDataMethods[K]>
  } = {
    getPluginData(key) {
      const own = (entry: PluginDataEntry) => isOpenPencilPluginData(entry) && entry.key === key
      return store.read(this, 'getPluginData').find(own)?.value ?? ''
    },
    setPluginData(key, text) {
      const method = 'setPluginData'
      const value = parseFigma(v.string(), text, method, 'value')
      const entries = withEntry(
        store.read(this, method),
        (entry) => isOpenPencilPluginData(entry) && entry.key === key,
        { pluginId: OPEN_PENCIL_PLUGIN_DATA_NAMESPACE, key, value }
      )
      store.write(this, entries, method)
    },
    getPluginDataKeys() {
      return store
        .read(this, 'getPluginDataKeys')
        .filter((entry) => isOpenPencilPluginData(entry) && !isEncodedSharedPluginData(entry))
        .map((entry) => entry.key)
    },
    getSharedPluginData(namespace, key) {
      const method = 'getSharedPluginData'
      assertNamespace(namespace, method)
      const entry = store
        .read(this, method)
        .find((entry) => matchesSharedPluginData(entry, namespace, key))
      return entry?.value ?? ''
    },
    setSharedPluginData(namespace, key, text) {
      const method = 'setSharedPluginData'
      const value = parseFigma(v.string(), text, method, 'value')
      assertNamespace(namespace, method)
      if (!NAMESPACE_CHARACTERS.test(namespace))
        throw new Error(
          `in ${method}: The namespace can only consist of alphanumeric characters, _ or .`
        )
      const entries = withEntry(
        store.read(this, method),
        (entry) => matchesSharedPluginData(entry, namespace, key),
        { pluginId: namespace, key: `${namespace}/${key}`, value }
      )
      store.write(this, entries, method)
    },
    getSharedPluginDataKeys(namespace) {
      const method = 'getSharedPluginDataKeys'
      assertNamespace(namespace, method)
      return store.read(this, method).flatMap((entry) => {
        const key = sharedPluginDataKey(entry, namespace)
        return key === null ? [] : [key]
      })
    }
  }
  // Non-enumerable, as class methods are.
  Object.defineProperties(
    prototype,
    Object.fromEntries(Object.entries(methods).map(([name, value]) => [name, { value }]))
  )
}
