import { useLocalStorage } from '@vueuse/core'
import { isEqual } from 'es-toolkit'
import { computed, ref, watch } from 'vue'

import type { PageTreeItem } from '@open-pencil/core'
import { useLocale } from '@open-pencil/vue/i18n'
import { useFlatReorderDrag } from '@open-pencil/vue/shared/drag'

import { useActiveEditorStoreRef, type EditorStore } from '@/app/editor/active-store'
import { recentDocumentIdOf } from '@/app/recent-files'

export function usePageTree(store: EditorStore) {
  const activeStore = useActiveEditorStoreRef()
  const storageKey = computed(() => {
    void store.state.sceneVersion
    const id = recentDocumentIdOf(store.getDocumentFilePath(), store.getStorageBinding())
    return `open-pencil:collapsed-page-folders:${id ?? store.getRecoveryId()}`
  })
  const collapsed = useLocalStorage(storageKey, new Set<string>(), { writeDefaults: false })
  const query = ref('')
  const selected = ref(new Set<string>())
  const tree = computed<PageTreeItem[]>((previous) => {
    void store.state.sceneVersion
    const next = store.getPageTree()
    // Edits on the canvas need not re-render every page row.
    return previous && isEqual(previous, next) ? previous : next
  })
  const byId = computed(() => new Map(tree.value.map((item) => [item.id, item])))
  const { locale } = useLocale()
  const search = computed(() => query.value.trim().toLocaleLowerCase(locale.value))
  const visible = computed(() => {
    if (search.value) {
      // Reveal each matching path without writing through to the remembered disclosures.
      const matches = new Set<string>()
      for (const item of tree.value.toReversed()) {
        if (
          matches.has(item.id) ||
          item.name.toLocaleLowerCase(locale.value).includes(search.value)
        ) {
          matches.add(item.id)
          if (item.parentId) matches.add(item.parentId)
        }
      }
      return tree.value.filter((item) => matches.has(item.id))
    }
    let hiddenBelow = Infinity
    return tree.value.filter((item) => {
      if (item.depth > hiddenBelow) return false
      hiddenBelow = collapsed.value.has(item.id) ? item.depth : Infinity
      return true
    })
  })

  watch(storageKey, () => {
    query.value = ''
    selected.value.clear()
  })
  watch(visible, (rows) => {
    const shown = new Set(rows.map((row) => row.id))
    for (const id of selected.value) if (!shown.has(id)) selected.value.delete(id)
  })

  function reveal(id: string | null) {
    query.value = ''
    while (id) {
      collapsed.value.delete(id)
      id = byId.value.get(id)?.parentId ?? null
    }
  }

  function toggleFolder(id: string) {
    if (search.value || collapsed.value.has(id)) reveal(id)
    else collapsed.value.add(id)
  }

  function canMove(source: string, target: string) {
    if (!byId.value.has(source) || !byId.value.has(target)) return false
    let ancestor: string | null = target
    while (ancestor) {
      if (source === ancestor) return false
      ancestor = byId.value.get(ancestor)?.parentId ?? null
    }
    return true
  }

  function move(source: string, target: string, side: 'before' | 'after' | 'inside') {
    // The SDK drag monitor also receives drops in other tabs with matching page IDs.
    if (activeStore.value?.state !== store.state) return
    const from = byId.value.get(source)
    const to = byId.value.get(target)
    if (!from || !to || !canMove(source, target)) return
    const parentId = side === 'inside' ? target : to.parentId
    let index =
      side === 'inside'
        ? tree.value.filter((item) => item.parentId === target).length
        : to.index + Number(side === 'after')
    if (from.parentId === parentId && from.index < index) index--
    store.movePageItem(source, parentId, index)
    reveal(parentId)
    selected.value.clear()
  }

  const drag = useFlatReorderDrag<PageTreeItem>({
    items: () => visible.value,
    operations: (source, target) =>
      canMove(source, target)
        ? {
            'reorder-before': true,
            'reorder-after': true,
            combine: byId.value.get(target)?.kind === 'folder'
          }
        : {},
    onPlace: move,
    onCombine: (source, target) => move(source, target, 'inside')
  })

  return { tree, byId, visible, query, search, collapsed, selected, reveal, toggleFolder, drag }
}
