<script setup lang="ts">
import { ContextMenuContent, ContextMenuItem, ContextMenuPortal } from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed, nextTick, ref, useTemplateRef, type ComponentPublicInstance } from 'vue'

import type { PageTreeItem } from '@open-pencil/core'
import { useInlineRename } from '@open-pencil/vue/editor/inline-rename'
import { useMessages } from '@open-pencil/vue/i18n'
import { isPageDivider, usePageList } from '@open-pencil/vue/primitives/PageList'

import { useEditorStore } from '@/app/editor/active-store'
import { presenceByPage } from '@/app/presence/registry'
import { appPreferences } from '@/app/settings/preferences/store'
import PageIssueBadge from '@/components/design-check/PageIssueBadge.vue'
import PageRenameRow from '@/components/pages/PageRenameRow.vue'
import { usePageTree } from '@/components/pages/usePageTree'
import PagePresenceHover from '@/components/presence/PagePresenceHover.vue'
import PresenceMarkers from '@/components/presence/PresenceMarkers.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import AppContextMenuRoot from '@/components/ui/menu/AppContextMenuRoot.vue'
import AppContextMenuTrigger from '@/components/ui/menu/AppContextMenuTrigger.vue'
import { useMenuUI } from '@/components/ui/menu/menu'
import MenuScrollArea from '@/components/ui/menu/MenuScrollArea.vue'
import pageListTheme from '@/theme/page-list'

const store = useEditorStore()
const { pages, currentPageId, switchPage, renamePage, deletePage, addPage } = usePageList()
const { tree, byId, visible, query, search, collapsed, selected, reveal, toggleFolder, drag } =
  usePageTree(store)
const dividers = computed(
  () => new Set(pages.value.filter((page) => isPageDivider(page)).map((page) => page.id))
)
const rename = useInlineRename<string>((id, name) => {
  if (byId.value.get(id)?.kind === 'folder') store.renamePageFolder(id, name)
  else renamePage(id, name)
})
const common = useMessages('common')
const panels = useMessages('panels')
const pageMessages = useMessages('pages')
const menuCls = useMenuUI({
  content: 'min-w-36',
  item: 'justify-start gap-2'
})
const pageListStyles = tv(pageListTheme)
const baseStyles = pageListStyles()

const pagePresence = computed(() => {
  const pagesWithPresence = presenceByPage(store)
  const markers = new Map(pagesWithPresence)
  for (const [pageId, entries] of pagesWithPresence) {
    let parent = byId.value.get(pageId)?.parentId
    while (parent) {
      markers.set(parent, [...(markers.get(parent) ?? []), ...entries])
      parent = byId.value.get(parent)?.parentId
    }
  }
  return markers
})
const pageCounts = computed(() => {
  const counts = new Map<string, number>()
  for (const item of tree.value.toReversed()) {
    if (!item.parentId) continue
    const count = item.kind === 'page' ? 1 : (counts.get(item.id) ?? 0)
    counts.set(item.parentId, (counts.get(item.parentId) ?? 0) + count)
  }
  return counts
})
function pageIssues(pageId: string) {
  if (!appPreferences.value.designCheck.showOnCanvas) return null
  return store.designCheck.pages.counts.value.get(pageId) ?? null
}

const searching = ref(false)
const searchInput = useTemplateRef('searchInput')
async function toggleSearch() {
  searching.value = !searching.value
  query.value = ''
  await nextTick()
  searchInput.value?.focus()
}

function choosePage(pg: PageTreeItem, event: MouseEvent) {
  if (event.metaKey || event.ctrlKey) {
    if (selected.value.has(pg.id)) selected.value.delete(pg.id)
    else selected.value.add(pg.id)
    return
  }
  selected.value.clear()
  if (search.value) reveal(pg.parentId)
  void switchPage(pg.id)
}

function createFolder(parentId: string | null, group = false) {
  const members = group ? tree.value.filter((item) => selected.value.has(item.id)) : []
  const first = members[0]
  const parent = first ? first.parentId : parentId
  reveal(parent)
  const name = pageMessages.value.newFolder
  const id = store.createPageFolder(
    name,
    parent,
    first?.index,
    members.map((item) => item.id)
  )
  selected.value.clear()
  if (id) rename.start(id, name)
}

function createPage(parentId: string | null) {
  reveal(parentId)
  selected.value.clear()
  if (parentId) store.addPageInFolder(parentId)
  else addPage()
}

function setupRow(value: Element | ComponentPublicInstance | null, pg: PageTreeItem) {
  drag.setupItem(value instanceof HTMLElement ? value : null, () => pg)
}

function pageDropPosition(pg: PageTreeItem) {
  if (drag.instructionTargetId.value !== pg.id) return undefined
  switch (drag.instruction.value?.operation) {
    case 'reorder-before':
      return 'before'
    case 'reorder-after':
      return 'after'
    case 'combine':
      return 'inside'
  }
}

function pageStyles(pg: PageTreeItem) {
  return pageListStyles({
    active: pg.id === currentPageId.value,
    dragging: drag.draggingId.value === pg.id,
    dropPosition: pageDropPosition(pg)
  })
}
</script>

<template>
  <div data-test-id="pages-panel" :class="baseStyles.panel()">
    <div :class="baseStyles.header()">
      <span data-test-id="pages-header" :class="baseStyles.title()">{{ panels.pages }}</span>
      <IconButton
        :label="pageMessages.searchPages"
        toggle
        :active="searching"
        @click="toggleSearch"
      >
        <icon-lucide-search class="size-3.5" />
      </IconButton>
      <IconButton
        :label="selected.size ? pageMessages.groupPages : pageMessages.newFolder"
        @click="createFolder(null, selected.size > 0)"
      >
        <icon-lucide-folder-plus class="size-3.5" />
      </IconButton>
      <IconButton :label="panels.addPage" data-test-id="pages-add" @click="createPage(null)">
        <icon-lucide-plus class="size-3.5" />
      </IconButton>
    </div>
    <div v-if="searching" :class="baseStyles.search()">
      <AppInput
        ref="searchInput"
        v-model="query"
        type="search"
        size="xs"
        tone="panel"
        :placeholder="pageMessages.searchPages"
        :aria-label="pageMessages.searchPages"
        @keydown.esc.stop="toggleSearch"
      />
    </div>
    <div :class="baseStyles.body()">
      <div data-test-id="pages-scroll" :class="baseStyles.viewport()">
        <AppPlaceholder
          v-if="!visible.length"
          size="compact"
          :fill="false"
          :label="common.noResults"
        />
        <AppContextMenuRoot v-for="pg in visible" :key="pg.id" :modal="false">
          <AppContextMenuTrigger as-child>
            <div
              data-test-id="pages-row"
              :ref="(value) => setupRow(value, pg)"
              :class="pageStyles(pg).row()"
              :style="{ paddingInlineStart: pg.depth + 'rem' }"
              :data-page-id="pg.kind === 'page' ? pg.id : undefined"
              :data-folder-id="pg.kind === 'folder' ? pg.id : undefined"
              :data-parent-id="pg.parentId"
              :data-active="pg.id === currentPageId || undefined"
              :data-dragging="drag.draggingId.value === pg.id || undefined"
              :data-drop-position="pageDropPosition(pg)"
            >
              <div
                v-if="pageDropPosition(pg) === 'before'"
                data-test-id="pages-drop-indicator"
                :class="pageStyles(pg).dropIndicator()"
              />
              <PageRenameRow
                v-if="rename.editingId.value === pg.id"
                :page-id="pg.id"
                :name="pg.name"
                :folder="pg.kind === 'folder'"
                :rename="rename"
                :ui="{
                  row: pageStyles(pg).renameRow(),
                  icon: pageStyles(pg).icon(),
                  input: pageStyles(pg).renameInput()
                }"
              />
              <button
                v-else-if="pg.kind === 'folder'"
                :class="pageStyles(pg).item()"
                :aria-expanded="!!search || !collapsed.has(pg.id)"
                @click="toggleFolder(pg.id)"
                @dblclick="rename.start(pg.id, pg.name)"
              >
                <icon-lucide-chevron-down
                  v-if="search || !collapsed.has(pg.id)"
                  :class="baseStyles.icon()"
                />
                <icon-lucide-chevron-right
                  v-else
                  data-direction="reading"
                  :class="baseStyles.icon()"
                />
                <icon-lucide-folder :class="baseStyles.icon()" />
                <span :class="baseStyles.label()">{{ pg.name }}</span>
                <span :class="baseStyles.trailing()">
                  <PresenceMarkers
                    v-if="!search && collapsed.has(pg.id)"
                    :entries="pagePresence.get(pg.id) ?? []"
                  />
                  <span aria-hidden="true">{{ pageCounts.get(pg.id) ?? 0 }}</span>
                </span>
              </button>
              <div
                v-else-if="dividers.has(pg.id)"
                data-test-id="pages-divider"
                :class="pageStyles(pg).divider()"
                @dblclick="rename.start(pg.id, pg.name)"
              >
                <div :class="pageStyles(pg).dividerLine()" />
              </div>
              <PagePresenceHover v-else :page-id="pg.id">
                <button
                  data-test-id="pages-item"
                  :class="pageStyles(pg).item()"
                  :aria-pressed="selected.has(pg.id)"
                  @click="choosePage(pg, $event)"
                  @dblclick="rename.start(pg.id, pg.name)"
                >
                  <icon-lucide-file :class="pageStyles(pg).icon()" />
                  <span :class="pageStyles(pg).label()">{{ pg.name }}</span>
                  <span :class="pageStyles(pg).trailing()">
                    <PresenceMarkers :entries="pagePresence.get(pg.id) ?? []" />
                    <PageIssueBadge :counts="pageIssues(pg.id)" />
                  </span>
                </button>
              </PagePresenceHover>
              <div
                v-if="pageDropPosition(pg) === 'after'"
                data-test-id="pages-drop-indicator"
                :class="pageStyles(pg).dropIndicator()"
              />
            </div>
          </AppContextMenuTrigger>
          <ContextMenuPortal>
            <ContextMenuContent :class="menuCls.content" :side-offset="2" align="start">
              <MenuScrollArea>
                <ContextMenuItem
                  data-test-id="pages-context-rename"
                  :class="menuCls.item"
                  @select="rename.start(pg.id, pg.name)"
                >
                  <icon-lucide-pencil :class="menuCls.icon" />
                  <span>{{ pageMessages.rename }}</span>
                </ContextMenuItem>
                <ContextMenuItem
                  v-if="pg.kind === 'page'"
                  data-test-id="pages-context-delete"
                  :class="menuCls.item"
                  :disabled="pages.length <= 1"
                  @select="deletePage(pg.id)"
                >
                  <icon-lucide-trash-2 :class="menuCls.icon" />
                  <span>{{ pageMessages.delete }}</span>
                </ContextMenuItem>
                <template v-else>
                  <ContextMenuItem :class="menuCls.item" @select="createPage(pg.id)">
                    <icon-lucide-file-plus :class="menuCls.icon" />{{ pageMessages.newPage }}
                  </ContextMenuItem>
                  <ContextMenuItem :class="menuCls.item" @select="createFolder(pg.id)">
                    <icon-lucide-folder-plus :class="menuCls.icon" />{{ pageMessages.newFolder }}
                  </ContextMenuItem>
                  <ContextMenuItem :class="menuCls.item" @select="store.removePageFolder(pg.id)">
                    <icon-lucide-folder-minus :class="menuCls.icon" />{{
                      pageMessages.removeFolder
                    }}
                  </ContextMenuItem>
                </template>
              </MenuScrollArea>
            </ContextMenuContent>
          </ContextMenuPortal>
        </AppContextMenuRoot>
      </div>
    </div>
  </div>
</template>
