<script setup lang="ts">
import {
  ContextMenuContent,
  ContextMenuPortal,
  DropdownMenuContent,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from 'reka-ui'
import { computed } from 'vue'

import { commentThreadNumbers, listCommentThreads } from '@open-pencil/scene-graph/comments'
import { useMessages } from '@open-pencil/vue/i18n'

import { useComments } from '@/app/comments/use'
import { useEditorStore } from '@/app/editor/active-store'
import ZoomDropdown from '@/components/editor/ZoomDropdown.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import AppContextMenuRoot from '@/components/ui/menu/AppContextMenuRoot.vue'
import AppContextMenuTrigger from '@/components/ui/menu/AppContextMenuTrigger.vue'
import AppDropdownMenuCheckboxItem from '@/components/ui/menu/AppDropdownMenuCheckboxItem.vue'
import AppDropdownMenuRadioItem from '@/components/ui/menu/AppDropdownMenuRadioItem.vue'
import AppDropdownMenuRoot from '@/components/ui/menu/AppDropdownMenuRoot.vue'
import { useMenuUI } from '@/components/ui/menu/menu'
import MenuScrollArea from '@/components/ui/menu/MenuScrollArea.vue'
import PanelHeader from '@/components/ui/panel/PanelHeader.vue'

import CommentActionsMenu from './CommentActionsMenu.vue'
import CommentListItem from './CommentListItem.vue'
import { comments as commentsTheme } from './ui'

/** The comments list that takes over the right sidebar while the Comment tool is active. */
const store = useEditorStore()
const comments = useComments()
const messages = useMessages('comments')
const menuCls = useMenuUI({ content: 'min-w-52' })
const ui = commentsTheme()
const { listQuery, listShowResolved, listOnlyPage, listSort, listOnlyMine } = comments

const numbers = computed(() => commentThreadNumbers(comments.threads.value))
const listed = computed(() =>
  listCommentThreads(comments.threads.value, {
    query: listQuery.value,
    showResolved: listShowResolved.value,
    onlyPage: listOnlyPage.value,
    pageId: store.state.currentPageId,
    onlyMine: listOnlyMine.value,
    author: comments.author.value,
    sort: listSort.value
  })
)

const filtered = computed(
  () => listQuery.value.trim() !== '' || listOnlyMine.value || listOnlyPage.value
)

function pageName(pageId: string, fallback?: string) {
  return store.graph.getNode(pageId)?.name ?? fallback ?? ''
}

function setSort(value: unknown) {
  if (value === 'newest' || value === 'oldest') listSort.value = value
}
</script>

<template>
  <section :class="ui.panel()" :aria-label="messages.comments" data-slot="comments-panel">
    <PanelHeader>
      <template #icon><icon-lucide-messages-square class="size-3.5" /></template>
      {{ messages.comments }}
      <template #actions>
        <ZoomDropdown />
        <AppDropdownMenuRoot :modal="false">
          <DropdownMenuTrigger as-child>
            <IconButton :label="messages.filterAndSort" :active="filtered">
              <icon-lucide-list-filter class="size-3.5" />
            </IconButton>
          </DropdownMenuTrigger>
          <DropdownMenuPortal>
            <DropdownMenuContent :class="menuCls.content" align="end" :side-offset="4">
              <MenuScrollArea>
                <DropdownMenuRadioGroup :model-value="listSort" @update:model-value="setSort">
                  <AppDropdownMenuRadioItem value="newest">
                    {{ messages.newestFirst }}
                  </AppDropdownMenuRadioItem>
                  <AppDropdownMenuRadioItem value="oldest">
                    {{ messages.oldestFirst }}
                  </AppDropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator :class="menuCls.separator" />
                <AppDropdownMenuCheckboxItem v-model="listShowResolved">
                  {{ messages.showResolved }}
                </AppDropdownMenuCheckboxItem>
                <AppDropdownMenuCheckboxItem v-model="listOnlyMine">
                  {{ messages.onlyMine }}
                </AppDropdownMenuCheckboxItem>
                <AppDropdownMenuCheckboxItem v-model="listOnlyPage">
                  {{ messages.onlyPage }}
                </AppDropdownMenuCheckboxItem>
              </MenuScrollArea>
            </DropdownMenuContent>
          </DropdownMenuPortal>
        </AppDropdownMenuRoot>
      </template>
    </PanelHeader>

    <div :class="ui.panelSearch()">
      <AppInput
        v-model="listQuery"
        type="search"
        size="sm"
        :aria-label="messages.searchComments"
        :placeholder="messages.searchComments"
      >
        <template #leading><icon-lucide-search class="size-3.5" /></template>
      </AppInput>
    </div>

    <AppPlaceholder
      v-if="listed.length === 0"
      size="compact"
      :label="filtered ? messages.noMatches : messages.empty"
    />
    <ul v-else :class="ui.list()" :aria-label="messages.comments">
      <AppContextMenuRoot v-for="thread in listed" :key="thread.id" :modal="false">
        <AppContextMenuTrigger as-child>
          <CommentListItem
            :thread="thread"
            :number="numbers.get(thread.id) ?? 0"
            :page-name="pageName(thread.pageId, thread.pageName)"
            :active="comments.activeThreadId.value === thread.id"
            :unread="comments.isUnread(thread.id)"
            @select="comments.focusThread(thread.id)"
          >
            <template #actions>
              <AppDropdownMenuRoot :modal="false">
                <DropdownMenuTrigger as-child>
                  <IconButton :label="messages.moreActions">
                    <icon-lucide-ellipsis class="size-3.5" />
                  </IconButton>
                </DropdownMenuTrigger>
                <DropdownMenuPortal>
                  <DropdownMenuContent :class="menuCls.content" align="end" :side-offset="4">
                    <MenuScrollArea>
                      <CommentActionsMenu :thread="thread" kind="dropdown" show-go-to />
                    </MenuScrollArea>
                  </DropdownMenuContent>
                </DropdownMenuPortal>
              </AppDropdownMenuRoot>
              <IconButton
                :label="thread.resolved ? messages.reopen : messages.resolve"
                :active="thread.resolved"
                data-command="comment-resolve"
                @click="comments.setResolved(thread.id, !thread.resolved)"
              >
                <icon-lucide-circle-check-big v-if="thread.resolved" class="size-3.5" />
                <icon-lucide-circle-check v-else class="size-3.5" />
              </IconButton>
            </template>
          </CommentListItem>
        </AppContextMenuTrigger>
        <ContextMenuPortal>
          <ContextMenuContent :class="menuCls.content">
            <MenuScrollArea>
              <CommentActionsMenu :thread="thread" kind="context" show-go-to />
            </MenuScrollArea>
          </ContextMenuContent>
        </ContextMenuPortal>
      </AppContextMenuRoot>
    </ul>
  </section>
</template>
