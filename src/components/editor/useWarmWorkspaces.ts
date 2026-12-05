import { computed, defineComponent, h, shallowRef, watch, type Component, type PropType } from 'vue'

import { allTabs, type Tab } from '@/app/tabs'
import { warmTabs } from '@/app/tabs/warm/preference'

import EditorWorkspace from './EditorWorkspace.vue'

interface WarmWorkspace {
  tabId: string
  /** The workspace's key: its tab, and a version of the document it previews, if any. */
  key: string
}

/**
 * The document tabs whose editor `KeepAlive` keeps while another tab is in front: the one shown
 * and the ones shown most recently before it, as many as `warmTabs` asks. Each workspace is a component named after its key, so
 * one leaves the cache as soon as its tab closes or its key changes, never later.
 */
export function useWarmWorkspaces(shown: () => { tab: Tab; key: string } | null) {
  const warm = shallowRef<readonly WarmWorkspace[]>([])
  const components = new Map<string, Component>()

  watch(
    () => shown()?.key,
    () => {
      const current = shown()
      if (!current) return
      const others = warm.value.filter((entry) => entry.tabId !== current.tab.id)
      warm.value = [...others, { tabId: current.tab.id, key: current.key }].slice(
        -warmTabs.value - 1
      )
    },
    { immediate: true }
  )

  // Fewer tabs asked for in Settings unmount the editors left longest ago at once.
  watch(warmTabs, (limit) => {
    if (warm.value.length > limit + 1) warm.value = warm.value.slice(-limit - 1)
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
