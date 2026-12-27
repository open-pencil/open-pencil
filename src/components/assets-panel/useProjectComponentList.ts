import { groupBy } from 'es-toolkit'
import { basename } from 'pathe'
import { computed, ref } from 'vue'

import type { ProjectComponent } from '@open-pencil/code-components/schema'
import { codeComponentName, codeModuleExportKey } from '@open-pencil/scene-graph/code-components'
import { useLocale } from '@open-pencil/vue/i18n'

import { codeComponentsDevServer } from '@/app/code/components/dev-server'
import { dragProjectComponents } from '@/app/code/components/place/drag'
import { addProjectComponents } from '@/app/code/components/place/report'
import { useProjectComponents } from '@/app/code/components/project/list'
import { useEditorStore } from '@/app/editor/active-store'

import { projectRows, type ProjectRowModule } from './rows'

/** One of the project's components as the panel lists it. */
export interface ListedProjectComponent extends ProjectComponent {
  name: string
  key: string
}

/**
 * The components of the project whose dev server the settings name, as rows under the server's
 * address, those a module exports together folded under its file. A click places one in the
 * view, a drag where it is dropped; several are selected with their checkboxes, or with Cmd or
 * Ctrl and Shift, and placed together.
 */
export function useProjectComponentList(query: () => string) {
  const editor = useEditorStore()
  const { locale } = useLocale()
  const components = useProjectComponents()

  const searching = computed(() => query().trim() !== '')
  const shown = computed(() => {
    const normalized = query().trim().toLowerCase()
    return components.value
      .map((component) => ({
        ...component,
        name: codeComponentName(component),
        key: codeModuleExportKey(component)
      }))
      .filter((component) => component.name.toLowerCase().includes(normalized))
  })

  /** How many components each module exports, whatever the search shows of them. */
  const exported = computed(() => groupBy(components.value, (component) => component.module))
  /** The modules unfolded by hand; a search unfolds each it finds something in. */
  const unfolded = ref(new Set<string>())
  const modules = computed((): ProjectRowModule<ListedProjectComponent>[] =>
    Object.entries(groupBy(shown.value, (component) => component.module))
      .map(([module, listed]) => {
        const folder = exported.value[module].length > 1
        return {
          module,
          label: folder ? basename(module) : listed[0].name,
          folder,
          open: searching.value || unfolded.value.has(module),
          components: listed.toSorted((a, b) => a.name.localeCompare(b.name, locale.value))
        }
      })
      .sort(
        (a, b) =>
          a.label.localeCompare(b.label, locale.value) ||
          a.module.localeCompare(b.module, locale.value)
      )
  )
  function toggleModule(module: string) {
    if (!unfolded.value.delete(module)) unfolded.value.add(module)
  }

  /** The server as the group is headed: its host, as the address bar shows it. */
  const server = computed(() => new URL(codeComponentsDevServer.value).host)
  const rows = computed(() => projectRows(server.value, modules.value))
  /** The components in view, in their order, which a Shift-click selects a range of. */
  const inView = computed(() =>
    rows.value.flatMap((row) => (row.kind === 'component' ? [row.component] : []))
  )

  const selectedKeys = ref(new Set<string>())
  /** Those selected that the project still offers, in the order they are listed. */
  const selected = computed(() =>
    modules.value.flatMap((each) =>
      each.components.filter((component) => selectedKeys.value.has(component.key))
    )
  )
  /** Where a Shift-click range starts: the component last clicked without Shift. */
  const anchor = ref<string | null>(null)

  function toggle(key: string) {
    anchor.value = key
    if (!selectedKeys.value.delete(key)) selectedKeys.value.add(key)
  }

  function selectTo(key: string) {
    const from = inView.value.findIndex((component) => component.key === anchor.value)
    const to = inView.value.findIndex((component) => component.key === key)
    if (from === -1) toggle(key)
    else {
      const range = inView.value.slice(Math.min(from, to), Math.max(from, to) + 1)
      for (const component of range) selectedKeys.value.add(component.key)
    }
  }

  /** The components being placed, by key. */
  const placing = ref(new Set<string>())

  async function place(listed: readonly ListedProjectComponent[]) {
    if (placing.value.size > 0) return
    placing.value = new Set(listed.map((component) => component.key))
    try {
      await addProjectComponents(editor, listed)
    } finally {
      placing.value = new Set()
    }
  }

  function pick(event: MouseEvent, component: ListedProjectComponent) {
    if (event.metaKey || event.ctrlKey) toggle(component.key)
    else if (event.shiftKey) selectTo(component.key)
    else {
      anchor.value = component.key
      void place([component])
    }
  }

  async function placeSelected() {
    await place(selected.value)
    selectedKeys.value.clear()
  }

  /** A drag of a selected component brings the whole selection, and of another only itself. */
  function onDragStart(event: DragEvent, component: ListedProjectComponent) {
    if (!event.dataTransfer) return
    const dragged = selectedKeys.value.has(component.key) ? selected.value : [component]
    dragProjectComponents(event.dataTransfer, dragged)
  }

  return {
    rows,
    /** How many of the project's components the search shows. */
    count: computed(() => shown.value.length),
    selected,
    isSelected: (key: string) => selectedKeys.value.has(key),
    isPlacing: (key: string) => placing.value.has(key),
    placingAny: computed(() => placing.value.size > 0),
    toggle,
    toggleModule,
    pick,
    placeSelected,
    clearSelection: () => selectedKeys.value.clear(),
    onDragStart
  }
}

export type ProjectComponentList = ReturnType<typeof useProjectComponentList>
