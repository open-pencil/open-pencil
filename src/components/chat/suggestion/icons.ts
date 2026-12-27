import type { Component } from 'vue'
import IconAppWindow from '~icons/lucide/app-window'
import IconBlocks from '~icons/lucide/blocks'
import IconBookOpen from '~icons/lucide/book-open'
import IconChartColumn from '~icons/lucide/chart-column'
import IconClapperboard from '~icons/lucide/clapperboard'
import IconCloudSun from '~icons/lucide/cloud-sun'
import IconCode from '~icons/lucide/code'
import IconComponent from '~icons/lucide/component'
import IconFileText from '~icons/lucide/file-text'
import IconImage from '~icons/lucide/image'
import IconLanguages from '~icons/lucide/languages'
import IconLayoutDashboard from '~icons/lucide/layout-dashboard'
import IconLightbulb from '~icons/lucide/lightbulb'
import IconMessageSquareText from '~icons/lucide/message-square-text'
import IconMoon from '~icons/lucide/moon'
import IconNetwork from '~icons/lucide/network'
import IconPalette from '~icons/lucide/palette'
import IconPenTool from '~icons/lucide/pen-tool'
import IconPencilRuler from '~icons/lucide/pencil-ruler'
import IconPresentation from '~icons/lucide/presentation'
import IconScanSearch from '~icons/lucide/scan-search'
import IconSend from '~icons/lucide/send'
import IconShapes from '~icons/lucide/shapes'
import IconSlidersHorizontal from '~icons/lucide/sliders-horizontal'
import IconSmartphone from '~icons/lucide/smartphone'
import IconSunMoon from '~icons/lucide/sun-moon'
import IconSwatchBook from '~icons/lucide/swatch-book'
import IconTabletSmartphone from '~icons/lucide/tablet-smartphone'
import IconTags from '~icons/lucide/tags'
import IconUsers from '~icons/lucide/users'
import IconWorkflow from '~icons/lucide/workflow'

import type { PromptSuggestionGroupId, PromptSuggestionId } from '@/app/ai/chat/suggestions/list'

/** The icon that stands for each example request. */
export const SUGGESTION_ICONS: Record<PromptSuggestionId, Component> = {
  landingPage: IconAppWindow,
  mobileApp: IconSmartphone,
  dashboard: IconLayoutDashboard,
  workingControls: IconSlidersHorizontal,
  themeModes: IconSunMoon,
  buttonVariants: IconComponent,
  logo: IconPenTool,
  motion: IconClapperboard,
  poster: IconImage,
  spec: IconFileText,
  iconSet: IconCloudSun,
  wireframes: IconPencilRuler,
  reviewPage: IconScanSearch,
  darkVersion: IconMoon,
  phoneVersion: IconTabletSmartphone,
  makeComponents: IconBlocks,
  writeCode: IconCode,
  translate: IconLanguages,
  renameLayers: IconTags,
  leaveComments: IconMessageSquareText,
  colorVariables: IconPalette,
  flowchart: IconWorkflow,
  brainstorm: IconLightbulb,
  retrospective: IconUsers,
  siteMap: IconNetwork,
  pitchDeck: IconPresentation,
  lesson: IconBookOpen,
  quarterlyReport: IconChartColumn
}

/** The icon on each group's chip. */
export const SUGGESTION_GROUP_ICONS: Record<PromptSuggestionGroupId, Component> = {
  screens: IconAppWindow,
  components: IconComponent,
  graphics: IconShapes,
  planning: IconPencilRuler,
  review: IconScanSearch,
  adapt: IconSwatchBook,
  handoff: IconSend
}
