<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import AppSkeleton from '@/components/ui/feedback/AppSkeleton.vue'
import AppDropdownMenuRoot from '@/components/ui/menu/AppDropdownMenuRoot.vue'
import { menu } from '@/components/ui/menu/menu'
import { DESKTOP_DOWNLOAD_URL, HAS_MGLABS_DOWNLOADS } from '@/constants'
import homeLocationMenuTheme from '@/theme/home/location-menu'

import type { HomeCloudAccount, HomeLocation } from '../cloud/types'

const homeLocationMenu = tv(homeLocationMenuTheme)

/**
 * The home tab's locations on a phone, where the sidebar does not fit: the current one as a
 * button, and the same places as the sidebar in a menu.
 */
const {
  active,
  account = null,
  workspaces = [],
  sharedCount = 0,
  storage = null,
  cloud = true,
  checking = false
} = defineProps<{
  active: HomeLocation
  /** The build has Cloud, so its sign-in and workspaces have a place. */
  cloud?: boolean
  /** Cloud has yet to say whether this app is signed in, so neither its places nor sign-in show. */
  checking?: boolean
  account?: HomeCloudAccount | null
  workspaces?: { id: string; name: string; documentCount?: number; attention?: boolean }[]
  sharedCount?: number
  storage?: { label: string; detail: string } | null
}>()

const emit = defineEmits<{
  select: [location: HomeLocation]
  connect: []
  newWorkspace: []
}>()

const ui = homeLocationMenu()
const menuUI = menu()
const collaboration = useMessages('collaboration')
const t = useMessages('cloud/editor')
const current = computed(() => {
  if (active.kind === 'recent') return t.value.homeRecent
  if (active.kind === 'shared') return t.value.homeSharedWithYou
  if (active.kind === 'trash') return t.value.homeTrash
  if (active.kind === 'storage') return storage?.label ?? t.value.homeStorage
  return workspaces.find((workspace) => workspace.id === active.id)?.name ?? t.value.workspace
})
const isActive = (location: HomeLocation) =>
  active.kind === location.kind && active.id === location.id
</script>

<template>
  <AppDropdownMenuRoot>
    <DropdownMenuTrigger :class="ui.trigger()">
      <icon-lucide-clock v-if="active.kind === 'recent'" :class="ui.icon()" />
      <icon-lucide-users v-else-if="active.kind === 'shared'" :class="ui.icon()" />
      <icon-lucide-trash-2 v-else-if="active.kind === 'trash'" :class="ui.icon()" />
      <icon-lucide-database v-else-if="active.kind === 'storage'" :class="ui.icon()" />
      <icon-lucide-layers v-else :class="ui.icon()" />
      <span :class="ui.label()">{{ current }}</span>
      <icon-lucide-chevrons-up-down :class="ui.chevron()" />
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent
        side="bottom"
        align="start"
        :side-offset="4"
        :class="[menuUI.content(), ui.content()]"
      >
        <DropdownMenuItem
          :class="menuUI.item({ justify: 'start' })"
          @select="emit('select', { kind: 'recent', id: 'recent' })"
        >
          <icon-lucide-clock :class="menuUI.icon()" />
          <span :class="ui.itemLabel()">{{ t.homeRecent }}</span>
          <icon-lucide-check
            v-if="isActive({ kind: 'recent', id: 'recent' })"
            :class="ui.check()"
          />
        </DropdownMenuItem>

        <DropdownMenuSeparator v-if="cloud" :class="menuUI.separator()" />
        <DropdownMenuGroup v-if="cloud">
          <DropdownMenuLabel :class="menuUI.label()">
            {{ account ? t.homeCloudOnHost({ host: account.host }) : t.productName }}
          </DropdownMenuLabel>
          <template v-if="account">
            <DropdownMenuItem
              v-for="workspace in workspaces"
              :key="workspace.id"
              :class="menuUI.item({ justify: 'start' })"
              @select="emit('select', { kind: 'workspace', id: workspace.id })"
            >
              <icon-lucide-layers :class="menuUI.icon()" />
              <span :class="ui.itemLabel()">{{ workspace.name }}</span>
              <icon-lucide-check
                v-if="isActive({ kind: 'workspace', id: workspace.id })"
                :class="ui.check()"
              />
              <icon-lucide-git-compare-arrows
                v-else-if="workspace.attention"
                :class="ui.attention()"
                role="img"
                :aria-label="t.homeNeedsAttention"
              />
              <span v-else :class="ui.count()">{{ workspace.documentCount }}</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              :class="menuUI.item({ justify: 'start' })"
              @select="emit('select', { kind: 'shared', id: 'shared' })"
            >
              <icon-lucide-users :class="menuUI.icon()" />
              <span :class="ui.itemLabel()">{{ t.homeSharedWithYou }}</span>
              <icon-lucide-check
                v-if="isActive({ kind: 'shared', id: 'shared' })"
                :class="ui.check()"
              />
              <span v-else-if="sharedCount" :class="ui.count()">{{ sharedCount }}</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              :class="menuUI.item({ justify: 'start' })"
              @select="emit('select', { kind: 'trash', id: 'trash' })"
            >
              <icon-lucide-trash-2 :class="menuUI.icon()" />
              <span :class="ui.itemLabel()">{{ t.homeTrash }}</span>
              <icon-lucide-check
                v-if="isActive({ kind: 'trash', id: 'trash' })"
                :class="ui.check()"
              />
            </DropdownMenuItem>
            <DropdownMenuItem
              :class="menuUI.item({ justify: 'start' })"
              @select="emit('newWorkspace')"
            >
              <icon-lucide-plus :class="menuUI.icon()" />
              <span :class="ui.itemLabel()">{{ t.homeNewWorkspace }}</span>
            </DropdownMenuItem>
          </template>
          <DropdownMenuItem
            v-else-if="checking"
            disabled
            :class="menuUI.item({ justify: 'start' })"
            role="status"
            :aria-label="t.checkingServer"
          >
            <AppSkeleton class="size-3.5 shrink-0" />
            <AppSkeleton class="w-28" />
          </DropdownMenuItem>
          <DropdownMenuItem
            v-else
            :class="menuUI.item({ justify: 'start' })"
            @select="emit('connect')"
          >
            <icon-lucide-log-in :class="menuUI.icon()" />
            {{ t.homeSignIn }}
          </DropdownMenuItem>
        </DropdownMenuGroup>

        <template v-if="storage">
          <DropdownMenuSeparator :class="menuUI.separator()" />
          <DropdownMenuItem
            :class="menuUI.item({ justify: 'start' })"
            @select="emit('select', { kind: 'storage', id: 'storage' })"
          >
            <icon-lucide-database :class="menuUI.icon()" />
            <span :class="ui.itemLabel()">{{ storage.label }}</span>
            <icon-lucide-check
              v-if="isActive({ kind: 'storage', id: 'storage' })"
              :class="ui.check()"
            />
            <span v-else :class="ui.count()">{{ storage.detail }}</span>
          </DropdownMenuItem>
        </template>
        <template v-if="HAS_MGLABS_DOWNLOADS">
          <DropdownMenuSeparator :class="menuUI.separator()" />
          <DropdownMenuItem as-child :class="menuUI.item({ justify: 'start' })">
            <a :href="DESKTOP_DOWNLOAD_URL" target="_blank" rel="noopener">
              <icon-lucide-download :class="menuUI.icon()" />
              {{ collaboration.downloadDesktopApp }} OpenPencil
            </a>
          </DropdownMenuItem>
        </template>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </AppDropdownMenuRoot>
</template>
