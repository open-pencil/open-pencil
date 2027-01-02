import { partition } from 'es-toolkit'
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

/** Marks a private key stored apart from entries that would mean something else under its own name. */
const SCRIPT_KEY = 'script:'

/**
 * Whether a private key stored as it is would read as something else: a shared entry, one the
 * document keeps for itself (`reserved`), or a marked key. Any other `script:` key is a script's
 * own name for its data and stays as it is.
 */
function clashes(key: string, reserved: readonly string[]): boolean {
  return (
    key.startsWith(`${OPEN_PENCIL_PLUGIN_DATA_NAMESPACE}/`) ||
    reserved.includes(key) ||
    (key.startsWith(SCRIPT_KEY) && clashes(key.slice(SCRIPT_KEY.length), reserved))
  )
}

/** The key a script's private entry is stored under: its own, marked where that would clash. */
function storedPrivateKey(key: string, reserved: readonly string[]): string {
  return clashes(key, reserved) ? `${SCRIPT_KEY}${key}` : key
}

/** The key a script gave the private entry stored under `stored`. */
function privateKey(stored: string, reserved: readonly string[]): string {
  const marked = stored.startsWith(SCRIPT_KEY) && clashes(stored, reserved)
  return marked ? stored.slice(SCRIPT_KEY.length) : stored
}

/** Where an object keeps its plugin data. `method` names the call for a refusal. */
export interface PluginDataStore<T> {
  read(target: T, method: keyof PluginDataMethods): readonly PluginDataEntry[]
  write(
    target: T,
    entries: PluginDataEntry[],
    method: keyof PluginDataMethods,
    changed: boolean
  ): void
  /** Private keys the document writes itself on such an object and drops from what a script set. */
  reserved?: readonly string[]
}

const NAMESPACE_CHARACTERS = /^[\w.]+$/

function assertNamespace(namespace: string, method: keyof PluginDataMethods): void {
  if (parseFigma(v.string(), namespace, method, 'namespace').length < 3)
    throw new Error(`in ${method}: The namespace must be at least 3 characters`)
}

/** Reordering or encoding a legacy key alone does not change the value a copy inherits. */
function withEntry(
  entries: readonly PluginDataEntry[],
  replaced: (entry: PluginDataEntry) => boolean,
  added: PluginDataEntry
) {
  const [matches, kept] = partition(entries, replaced)
  if (added.value === '') return { entries: kept, changed: matches.length > 0 }
  const changed = matches.length === 0 || matches.some((entry) => entry.value !== added.value)
  return { entries: [...kept, added], changed }
}

export function installPluginDataMethods<T extends object>(
  prototype: T,
  store: PluginDataStore<T>
): void {
  const { reserved = [] } = store
  const methods: {
    [K in keyof PluginDataMethods]: (
      this: T,
      ...args: Parameters<PluginDataMethods[K]>
    ) => ReturnType<PluginDataMethods[K]>
  } = {
    getPluginData(key) {
      const stored = storedPrivateKey(key, reserved)
      const own = (entry: PluginDataEntry) => isOpenPencilPluginData(entry) && entry.key === stored
      return store.read(this, 'getPluginData').find(own)?.value ?? ''
    },
    setPluginData(key, text) {
      const method = 'setPluginData'
      const value = parseFigma(v.string(), text, method, 'value')
      const stored = storedPrivateKey(key, reserved)
      const { entries, changed } = withEntry(
        store.read(this, method),
        (entry) => isOpenPencilPluginData(entry) && entry.key === stored,
        { pluginId: OPEN_PENCIL_PLUGIN_DATA_NAMESPACE, key: stored, value }
      )
      store.write(this, entries, method, changed)
    },
    getPluginDataKeys() {
      return store
        .read(this, 'getPluginDataKeys')
        .filter((entry) => isOpenPencilPluginData(entry) && !isEncodedSharedPluginData(entry))
        .map(({ key }) => privateKey(key, reserved))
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
      const { entries, changed } = withEntry(
        store.read(this, method),
        (entry) => matchesSharedPluginData(entry, namespace, key),
        { pluginId: namespace, key: `${namespace}/${key}`, value }
      )
      store.write(this, entries, method, changed)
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
