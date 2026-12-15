import { computed, defineComponent, h, shallowRef, watch, type Component, type PropType } from 'vue'

import { memoryPressure } from '@/app/shell/memory/pressure'
import { allTabs, type Tab } from '@/app/tabs'
import { warmTabs } from '@/app/tabs/warm/preference'

import EditorWorkspace from './EditorWorkspace.vue'

interface WarmWorkspace {
  tabId: string
  /** The workspace's key: its tab, and a version of the document it previews, if any. */
  key: string
}

/**
 * The document tabs whose editor `KeepAlive` keeps: the one in front, and as many shown before it
 * as `warmTabs` asks, Home or a New file tab in front included. Each workspace is a component named
 * after its key, so one leaves the cache as soon as its tab closes or its key changes, never later.
 */
export function useWarmWorkspaces(shown: () => { tab: Tab; key: string } | null) {
  const warm = shallowRef<readonly WarmWorkspace[]>([])
  const components = new Map<string, Component>()

  /**
   * Keeps the editors shown last: the one in front, if a document is, and `warmTabs` more, or none
   * more while the system is short of memory.
   */
  function trim(entries: readonly WarmWorkspace[]): readonly WarmWorkspace[] {
    const others = memoryPressure.value === 'normal' ? warmTabs.value : 0
    const kept = others + (shown() ? 1 : 0)
    return entries.length > kept ? entries.slice(entries.length - kept) : entries
  }

  watch(
    () => shown()?.key,
    () => {
      const current = shown()
      const others = warm.value.filter((entry) => entry.tabId !== current?.tab.id)
      warm.value = trim(current ? [...others, { tabId: current.tab.id, key: current.key }] : others)
    },
    { immediate: true }
  )

  // Fewer tabs asked for in Settings, or memory running short, unmount the editors left longest
  // ago at once; more come back as their tabs are shown again.
  watch([warmTabs, memoryPressure], () => {
    const kept = trim(warm.value)
    if (kept !== warm.value) warm.value = kept
  })

  // A closed tab's editor goes with it.
  watch(
    () => allTabs.value.map((tab) => tab.id),
    (open) => {
      const kept = warm.value.filter((entry) => open.includes(entry.tabId))
      if (kept.length !== warm.value.length) warm.value = kept
    }
  )

  // Components of keys no longer warm are made again if their tab comes back.
  watch(warm, (entries) => {
    const keys = new Set(entries.map((entry) => entry.key))
    for (const key of components.keys()) if (!keys.has(key)) components.delete(key)
  })

  function nameOf(key: string): string {
    return `EditorWorkspace:${key}`
  }

  /** The workspace component for `key`, the same one each time while it stays warm. */
  function workspaceFor(key: string): Component {
    const existing = components.get(key)
    if (existing) return existing
    const created = defineComponent({
      name: nameOf(key),
      props: { tab: { type: Object as PropType<Tab>, required: true } },
      setup: (props) => () => h(EditorWorkspace, { tab: props.tab })
    })
    components.set(key, created)
    return created
  }

  return {
    workspaceFor,
    /** The names `KeepAlive` keeps; a name leaving the list unmounts its editor. */
    include: computed(() => warm.value.map((entry) => nameOf(entry.key)))
  }
}
