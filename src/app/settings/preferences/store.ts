import { useLocalStorage } from '@vueuse/core'
import { uniq } from 'es-toolkit'
import * as v from 'valibot'
import { toRaw } from 'vue'

import { DEFAULT_SNAPPING_PREFERENCES, type SnappingPreferences } from '@open-pencil/core'
import { COMMENT_SORTS, type CommentSort } from '@open-pencil/scene-graph/comments'
import { TOOLBAR_ALIGNS, TOOLBAR_SIDES } from '@open-pencil/vue/primitives/Toolbar'

import { DEFAULT_AGENT_STEPS, resolveAgentStepLimit } from '@/app/ai/reply/step-limit'
import { WEB_PAGE_SIZES, type WebPageSize } from '@/app/document/io/url/viewport'
import { DEFAULT_FRAME_HEADER, type FrameHeaderLayout } from '@/app/editor/frame-header/layout'
import { frameHeaderSchema } from '@/app/editor/frame-header/schema'
import { DEFAULT_TOOLBAR_DOCK, type ToolbarDock } from '@/app/editor/toolbar/dock'
import { DEFAULT_TOOLBAR_LAYOUT, type ToolbarLayout } from '@/app/editor/toolbar/layout'
import { toolbarLayoutSchema } from '@/app/editor/toolbar/schema'
import { DEFAULT_RECENT_FILES_LIMIT } from '@/app/recent-files/limit'
import { recentFilesLimitSchema } from '@/app/recent-files/schema'
import { DEFAULT_ACCENT } from '@/app/shell/accent/palette'
import { accentPreferenceSchema, type AccentPreference } from '@/app/shell/accent/schema'
import type { ThemeDefinition } from '@/app/shell/theme/define'
import { customThemesSchema } from '@/app/shell/theme/schema'
import {
  UPDATE_CHANNEL_PREFERENCES,
  type UpdateChannelPreference
} from '@/app/shell/updater/channel'
import { DEFAULT_WARM_TABS } from '@/app/tabs/warm/limit'
import { warmTabsSchema } from '@/app/tabs/warm/schema'

export const INTERFACE_SCALES = [100, 110, 125, 150] as const
export type InterfaceScale = (typeof INTERFACE_SCALES)[number]

export const ANIMATION_PREFERENCES = ['system', 'off'] as const
export type AnimationPreference = (typeof ANIMATION_PREFERENCES)[number]
/**
 * How a Linux desktop window is framed: `compact` makes the tab bar its title bar, with the app's
 * own window buttons; `system` leaves the window manager's title bar above it.
 */
export const WINDOW_FRAMES = ['system', 'compact'] as const
export type WindowFrame = (typeof WINDOW_FRAMES)[number]

export const REASONING_DISPLAYS = ['collapsed', 'while-thinking', 'expanded'] as const
export type ReasoningDisplay = (typeof REASONING_DISPLAYS)[number]

export const CHANGE_PREVIEW_SIZES = ['off', 'small', 'medium', 'large'] as const
/** How large the before/after images kept for each AI edit are; `off` keeps only the JSX diff. */
export type ChangePreviewSize = (typeof CHANGE_PREVIEW_SIZES)[number]

export const TOKEN_USAGE_DISPLAYS = ['hover', 'always', 'hidden'] as const
/** When a reply shows the tokens it used: while hovered, always, or never. */
export type TokenUsageDisplay = (typeof TOKEN_USAGE_DISPLAYS)[number]

/** Multipliers for how far each wheel or pinch event zooms the canvas; 1 is Figma's rate. */
export const ZOOM_SPEEDS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2] as const
export type ZoomSpeed = (typeof ZOOM_SPEEDS)[number]

export const DESIGN_CHECK_PRESETS = ['recommended', 'strict', 'accessibility'] as const
export type DesignCheckPreset = (typeof DESIGN_CHECK_PRESETS)[number]

export interface DesignCheckPreferences {
  /** Marks layers with errors and warnings on the canvas. */
  showOnCanvas: boolean
  preset: DesignCheckPreset
  /** Rules turned off on top of the preset. */
  disabledRules: string[]
}

export interface CommentPreferences {
  /** Pins on the canvas outside the Comment tool; View → Comments, Shift+C. */
  showOnCanvas: boolean
  /** The comments list and the canvas also show resolved threads. */
  showResolved: boolean
  /** The comments list shows only the current page's threads. */
  onlyPage: boolean
  /** The comments list shows only threads you started or replied to. */
  onlyMine: boolean
  sort: CommentSort
}

/** Whether the person was asked to share usage stats, and what they answered. */
export const USAGE_STATS_CONSENTS = ['unset', 'granted', 'denied'] as const
export type UsageStatsConsent = (typeof USAGE_STATS_CONSENTS)[number]

export interface SharingPreferences {
  /** The daily anonymous ping, on unless turned off. */
  dailyPing: boolean
  /** Opt-in usage stats; nothing is sent until this is `granted`. */
  usageStats: UsageStatsConsent
}

/** Whether guided AI setup was offered and finished or skipped. */
export const AI_SETUP_STATES = ['pending', 'done'] as const
export type AISetupState = (typeof AI_SETUP_STATES)[number]

/**
 * When the donation question may show again, as a time in milliseconds; `null` before it was ever
 * due. Builds before campaigns kept it; the campaigns carry it over once and clear it.
 */
export interface DonationPreferences {
  promptAfter: number | null
}

/** What one campaign was answered with, as times in milliseconds, kept on the device. */
export interface CampaignRecordPreferences {
  /** When the person chose Not now or closed it. */
  dismissedAt?: number
  /** When the person followed its action. */
  actedAt?: number
}

/** The campaign clock: when the install first ran, its last prompt, and each campaign's answers. */
export interface CampaignPreferences {
  installedAt: number | null
  lastPromptAt: number | null
  records: Record<string, CampaignRecordPreferences>
}

/** Which events send a system notification while OpenPencil is out of view. */
export interface NotificationPreferences {
  /** An agent waits on a permission request. */
  agentNeedsInput: boolean
  /** An AI reply finished. */
  agentFinished: boolean
  /** An AI reply ended with an error. */
  agentFailed: boolean
  /** Someone names the person in a comment on a Cloud document. */
  commentMention: boolean
  /** Someone replies in a Cloud comment thread the person wrote in. */
  commentReply: boolean
  /** An automatic save of an open document failed. */
  saveFailed: boolean
  /** An open Cloud document was changed in two places and waits for a choice. */
  cloudConflict: boolean
  /** An open Cloud document became view only because its owner's storage is full. */
  cloudStorageFull: boolean
  /** An open Cloud document became view only because a newer version of OpenPencil edits it. */
  cloudEditorOutdated: boolean
}

/** How the person's Design instructions meet OpenPencil's: added after them, or in their place. */
export const DESIGN_PROMPT_MODES = ['add', 'replace'] as const
export type DesignPromptMode = (typeof DESIGN_PROMPT_MODES)[number]

/**
 * The prompts the person wrote in place of OpenPencil's; null keeps the built-in one. The Design
 * prompt is plain Markdown, which adds to the built-in instructions or replaces them; the others
 * are Knap templates (`src/app/ai/prompts/`).
 */
export interface PromptPreferences {
  review: string | null
  title: string | null
  summary: string | null
  design: { mode: DesignPromptMode; text: string }
}

/** Desktop update checks. The menu item is separate from the silent launch check. */
export interface UpdatePreferences {
  /** Silent check a few seconds after the desktop app opens. */
  checkOnStartup: boolean
  /** Stable releases or nightly builds; `build` follows the installed build. */
  channel: UpdateChannelPreference
}

export interface AppPreferences {
  appearance: {
    animations: AnimationPreference
    accent: AccentPreference
    /** The theme each appearance uses, by id: built in, bundled, or one of `customThemes`. */
    themes: { light: string; dark: string }
    /** Themes the person made or imported, kept on this device. */
    customThemes: ThemeDefinition[]
    interfaceScale: InterfaceScale
    /** Whether a right-to-left language mirrors the interface; left-to-right languages ignore it. */
    mirrorInterface: boolean
    /** Read only on Linux: macOS and Windows always use the tab bar as the title bar. */
    windowFrame: WindowFrame
  }
  chat: {
    reasoningDisplay: ReasoningDisplay
    maxAgentSteps: number
    changePreviewSize: ChangePreviewSize
    /** Whether the view follows our AI agents while they work. */
    followAgents: boolean
    /** Whether a conversation is compacted when its context window fills up. */
    compactAutomatically: boolean
    tokenUsage: TokenUsageDisplay
    /** Whether an empty chat offers example requests. */
    promptSuggestions: boolean
  }
  files: {
    recentLimit: number
    /** Whether a document opened from or saved to a .fig file writes its edits back to that file. */
    autosave: boolean
  }
  tabs: {
    /** How many document tabs other than the one in front keep their editor mounted. */
    warmEditors: number
  }
  import: {
    /** Inline SVG in imported HTML that draws an Iconify icon becomes that icon. */
    nameIcons: boolean
    /** The window size File → Open from URL… last laid a web page out in. */
    webPageSize: WebPageSize
    /** Whether the desktop app runs a web page's scripts before importing it. */
    runPageScripts: boolean
  }
  version: 1
  recovery: {
    enabled: boolean
  }
  editing: {
    snapping: SnappingPreferences
  }
  navigation: {
    zoomSpeed: ZoomSpeed
    /** An overview of the page in the canvas's corner; View → Minimap. */
    showMinimap: boolean
  }
  designCheck: DesignCheckPreferences
  comments: CommentPreferences
  toolbar: ToolbarLayout
  /** Where the desktop toolbar floats over the canvas. */
  toolbarDock: ToolbarDock
  /** What the title above each frame and component shows: its marks and its buttons. */
  frameHeader: FrameHeaderLayout
  onboarding: {
    aiSetup: AISetupState
  }
  sharing: SharingPreferences
  donation: DonationPreferences
  campaigns: CampaignPreferences
  notifications: NotificationPreferences
  updates: UpdatePreferences
  prompts: PromptPreferences
}

export const DEFAULT_APP_PREFERENCES: Readonly<AppPreferences> = {
  appearance: {
    animations: 'system',
    accent: { ...DEFAULT_ACCENT },
    themes: { light: 'light', dark: 'dark' },
    customThemes: [],
    interfaceScale: 100,
    mirrorInterface: true,
    windowFrame: 'compact'
  },
  chat: {
    reasoningDisplay: 'collapsed',
    maxAgentSteps: DEFAULT_AGENT_STEPS,
    changePreviewSize: 'medium',
    followAgents: true,
    compactAutomatically: true,
    tokenUsage: 'hover',
    promptSuggestions: true
  },
  files: { recentLimit: DEFAULT_RECENT_FILES_LIMIT, autosave: false },
  tabs: { warmEditors: DEFAULT_WARM_TABS },
  import: { nameIcons: true, webPageSize: 'desktop', runPageScripts: true },
  version: 1,
  recovery: { enabled: true },
  editing: {
    snapping: { ...DEFAULT_SNAPPING_PREFERENCES }
  },
  navigation: { zoomSpeed: 1, showMinimap: true },
  designCheck: { showOnCanvas: false, preset: 'recommended', disabledRules: [] },
  comments: {
    showOnCanvas: true,
    showResolved: false,
    onlyPage: false,
    onlyMine: false,
    sort: 'newest'
  },
  toolbar: structuredClone(DEFAULT_TOOLBAR_LAYOUT),
  toolbarDock: { ...DEFAULT_TOOLBAR_DOCK },
  frameHeader: structuredClone(DEFAULT_FRAME_HEADER),
  onboarding: { aiSetup: 'pending' },
  sharing: { dailyPing: true, usageStats: 'unset' },
  donation: { promptAfter: null },
  campaigns: { installedAt: null, lastPromptAt: null, records: {} },
  notifications: {
    agentNeedsInput: true,
    agentFinished: false,
    agentFailed: false,
    commentMention: true,
    commentReply: false,
    saveFailed: true,
    cloudConflict: true,
    cloudStorageFull: true,
    cloudEditorOutdated: true
  },
  updates: { checkOnStartup: true, channel: 'build' },
  prompts: { review: null, title: null, summary: null, design: { mode: 'add', text: '' } }
}

const STORAGE_KEY = 'open-pencil:preferences:v1'

/** An object whose fields each fall back to their default, and that is all defaults when absent. */
function section<TEntries extends v.ObjectEntries>(entries: TEntries) {
  const schema = v.object(entries)
  return v.fallback(schema, () => v.parse(schema, {}))
}

const defaults = DEFAULT_APP_PREFERENCES
/** A moment as milliseconds since the epoch. */
const timeSchema = v.pipe(v.number(), v.integer(), v.minValue(0))
const snapping = defaults.editing.snapping

/** Stored preferences, read field by field so one bad value keeps the rest. */
const appPreferencesSchema = section({
  appearance: section({
    interfaceScale: v.fallback(v.picklist(INTERFACE_SCALES), defaults.appearance.interfaceScale),
    mirrorInterface: v.fallback(v.boolean(), defaults.appearance.mirrorInterface),
    animations: v.fallback(v.picklist(ANIMATION_PREFERENCES), defaults.appearance.animations),
    windowFrame: v.fallback(v.picklist(WINDOW_FRAMES), defaults.appearance.windowFrame),
    accent: v.fallback(accentPreferenceSchema, () => ({ ...DEFAULT_ACCENT })),
    themes: section({
      light: v.fallback(v.string(), defaults.appearance.themes.light),
      dark: v.fallback(v.string(), defaults.appearance.themes.dark)
    }),
    customThemes: v.fallback(customThemesSchema, () => [])
  }),
  chat: section({
    reasoningDisplay: v.fallback(v.picklist(REASONING_DISPLAYS), defaults.chat.reasoningDisplay),
    maxAgentSteps: v.fallback(
      v.pipe(v.unknown(), v.transform(resolveAgentStepLimit)),
      defaults.chat.maxAgentSteps
    ),
    changePreviewSize: v.fallback(
      v.picklist(CHANGE_PREVIEW_SIZES),
      defaults.chat.changePreviewSize
    ),
    followAgents: v.fallback(v.boolean(), defaults.chat.followAgents),
    compactAutomatically: v.fallback(v.boolean(), defaults.chat.compactAutomatically),
    tokenUsage: v.fallback(v.picklist(TOKEN_USAGE_DISPLAYS), defaults.chat.tokenUsage),
    promptSuggestions: v.fallback(v.boolean(), defaults.chat.promptSuggestions)
  }),
  files: section({
    recentLimit: v.fallback(recentFilesLimitSchema, defaults.files.recentLimit),
    autosave: v.fallback(v.boolean(), defaults.files.autosave)
  }),
  tabs: section({
    warmEditors: v.fallback(warmTabsSchema, defaults.tabs.warmEditors)
  }),
  import: section({
    nameIcons: v.fallback(v.boolean(), defaults.import.nameIcons),
    webPageSize: v.fallback(v.picklist(WEB_PAGE_SIZES), defaults.import.webPageSize),
    runPageScripts: v.fallback(v.boolean(), defaults.import.runPageScripts)
  }),
  version: v.fallback(v.literal(1), 1),
  recovery: section({ enabled: v.fallback(v.boolean(), defaults.recovery.enabled) }),
  editing: section({
    snapping: section({
      geometry: v.fallback(v.boolean(), snapping.geometry),
      objects: v.fallback(v.boolean(), snapping.objects),
      pixelGrid: v.fallback(v.boolean(), snapping.pixelGrid)
    })
  }),
  navigation: section({
    zoomSpeed: v.fallback(v.picklist(ZOOM_SPEEDS), defaults.navigation.zoomSpeed),
    showMinimap: v.fallback(v.boolean(), defaults.navigation.showMinimap)
  }),
  designCheck: section({
    showOnCanvas: v.fallback(v.boolean(), defaults.designCheck.showOnCanvas),
    preset: v.fallback(v.picklist(DESIGN_CHECK_PRESETS), defaults.designCheck.preset),
    disabledRules: v.fallback(
      v.pipe(
        v.array(v.unknown()),
        v.transform((rules) => uniq(rules.filter((rule) => typeof rule === 'string')))
      ),
      () => []
    )
  }),
  comments: section({
    showOnCanvas: v.fallback(v.boolean(), defaults.comments.showOnCanvas),
    showResolved: v.fallback(v.boolean(), defaults.comments.showResolved),
    onlyPage: v.fallback(v.boolean(), defaults.comments.onlyPage),
    onlyMine: v.fallback(v.boolean(), defaults.comments.onlyMine),
    sort: v.fallback(v.picklist(COMMENT_SORTS), defaults.comments.sort)
  }),
  toolbar: toolbarLayoutSchema,
  toolbarDock: section({
    side: v.fallback(v.picklist(TOOLBAR_SIDES), defaults.toolbarDock.side),
    align: v.fallback(v.picklist(TOOLBAR_ALIGNS), defaults.toolbarDock.align)
  }),
  frameHeader: frameHeaderSchema,
  onboarding: section({
    aiSetup: v.fallback(v.picklist(AI_SETUP_STATES), defaults.onboarding.aiSetup)
  }),
  sharing: section({
    dailyPing: v.fallback(v.boolean(), defaults.sharing.dailyPing),
    usageStats: v.fallback(v.picklist(USAGE_STATS_CONSENTS), defaults.sharing.usageStats)
  }),
  donation: section({
    promptAfter: v.fallback(
      v.nullable(v.pipe(v.number(), v.integer(), v.minValue(0))),
      defaults.donation.promptAfter
    )
  }),
  campaigns: section({
    installedAt: v.fallback(v.nullable(timeSchema), defaults.campaigns.installedAt),
    lastPromptAt: v.fallback(v.nullable(timeSchema), defaults.campaigns.lastPromptAt),
    records: v.fallback(
      v.record(
        v.string(),
        v.object({ dismissedAt: v.optional(timeSchema), actedAt: v.optional(timeSchema) })
      ),
      () => ({})
    )
  }),
  notifications: section({
    agentNeedsInput: v.fallback(v.boolean(), defaults.notifications.agentNeedsInput),
    agentFinished: v.fallback(v.boolean(), defaults.notifications.agentFinished),
    agentFailed: v.fallback(v.boolean(), defaults.notifications.agentFailed),
    commentMention: v.fallback(v.boolean(), defaults.notifications.commentMention),
    commentReply: v.fallback(v.boolean(), defaults.notifications.commentReply),
    saveFailed: v.fallback(v.boolean(), defaults.notifications.saveFailed),
    cloudConflict: v.fallback(v.boolean(), defaults.notifications.cloudConflict),
    cloudStorageFull: v.fallback(v.boolean(), defaults.notifications.cloudStorageFull),
    cloudEditorOutdated: v.fallback(v.boolean(), defaults.notifications.cloudEditorOutdated)
  }),
  updates: section({
    checkOnStartup: v.fallback(v.boolean(), defaults.updates.checkOnStartup),
    channel: v.fallback(v.picklist(UPDATE_CHANNEL_PREFERENCES), defaults.updates.channel)
  }),
  prompts: section({
    review: v.fallback(v.nullable(v.string()), null),
    title: v.fallback(v.nullable(v.string()), null),
    summary: v.fallback(v.nullable(v.string()), null),
    design: section({
      mode: v.fallback(v.picklist(DESIGN_PROMPT_MODES), defaults.prompts.design.mode),
      text: v.fallback(v.string(), defaults.prompts.design.text)
    })
  })
})

/** Reads stored preferences, keeping every valid field and defaulting the rest. */
export function parseAppPreferences(value: unknown): AppPreferences {
  return v.parse(appPreferencesSchema, value)
}

/**
 * Every read goes through the parser, a write from another tab included: VueUse merges defaults
 * only at startup, and an older build's tab can store preferences without newer fields.
 */
export const appPreferences = useLocalStorage<AppPreferences>(
  STORAGE_KEY,
  structuredClone(DEFAULT_APP_PREFERENCES),
  {
    serializer: {
      read: (text) => {
        const parsed = v.safeParse(v.pipe(v.string(), v.parseJson()), text)
        return parseAppPreferences(parsed.success ? parsed.output : undefined)
      },
      write: (value) => JSON.stringify(value)
    }
  }
)

/**
 * The preferences as stored, for updates to spread. Reading `appPreferences` wraps every section
 * in a reactive proxy; spread into the next value, those would be stored too and make the
 * preferences impossible to clone or save.
 */
/** The preferences as stored, to change one field of without touching the rest. */
export function storedPreferences(): AppPreferences {
  return toRaw(appPreferences.value)
}

export function updateRecoveryEnabled(enabled: boolean): void {
  appPreferences.value = {
    ...storedPreferences(),
    recovery: { ...storedPreferences().recovery, enabled }
  }
}

export function updateFileAutosave(autosave: boolean): void {
  appPreferences.value = {
    ...storedPreferences(),
    files: { ...storedPreferences().files, autosave }
  }
}

export function updateAISetupState(aiSetup: AISetupState): void {
  appPreferences.value = { ...storedPreferences(), onboarding: { aiSetup } }
}

export function updateSharingPreferences(changes: Partial<SharingPreferences>): void {
  appPreferences.value = {
    ...storedPreferences(),
    sharing: { ...storedPreferences().sharing, ...changes }
  }
}

export function updateDonationPreferences(changes: Partial<DonationPreferences>): void {
  appPreferences.value = {
    ...storedPreferences(),
    donation: { ...storedPreferences().donation, ...changes }
  }
}

export function updateCampaignPreferences(changes: Partial<CampaignPreferences>): void {
  appPreferences.value = {
    ...storedPreferences(),
    campaigns: { ...storedPreferences().campaigns, ...changes }
  }
}

export function updateNotificationPreferences(changes: Partial<NotificationPreferences>): void {
  appPreferences.value = {
    ...storedPreferences(),
    notifications: { ...storedPreferences().notifications, ...changes }
  }
}

export function updateNavigationPreferences(changes: Partial<AppPreferences['navigation']>): void {
  appPreferences.value = {
    ...storedPreferences(),
    navigation: { ...storedPreferences().navigation, ...changes }
  }
}

export function updateImportPreferences(changes: Partial<AppPreferences['import']>): void {
  appPreferences.value = {
    ...storedPreferences(),
    import: { ...storedPreferences().import, ...changes }
  }
}

export function updateNameImportedIcons(nameIcons: boolean): void {
  updateImportPreferences({ nameIcons })
}

export function updateSnappingPreferences(changes: Partial<SnappingPreferences>): void {
  appPreferences.value = {
    ...storedPreferences(),
    editing: {
      ...storedPreferences().editing,
      snapping: {
        ...storedPreferences().editing.snapping,
        ...changes
      }
    }
  }
}

export function updateDesignCheckPreferences(changes: Partial<DesignCheckPreferences>): void {
  appPreferences.value = {
    ...storedPreferences(),
    designCheck: { ...storedPreferences().designCheck, ...changes }
  }
}

export function updateCommentPreferences(changes: Partial<CommentPreferences>): void {
  appPreferences.value = {
    ...storedPreferences(),
    comments: { ...storedPreferences().comments, ...changes }
  }
}

export function updateToolbarLayout(toolbar: ToolbarLayout): void {
  appPreferences.value = { ...storedPreferences(), toolbar }
}

export function updateToolbarDock(changes: Partial<ToolbarDock>): void {
  appPreferences.value = {
    ...storedPreferences(),
    toolbarDock: { ...storedPreferences().toolbarDock, ...changes }
  }
}

export function updateFrameHeader(frameHeader: FrameHeaderLayout): void {
  appPreferences.value = { ...storedPreferences(), frameHeader }
}

export function updateStartupUpdateCheck(checkOnStartup: boolean): void {
  appPreferences.value = {
    ...storedPreferences(),
    updates: { ...storedPreferences().updates, checkOnStartup }
  }
}

export function updateUpdateChannel(channel: UpdateChannelPreference): void {
  appPreferences.value = {
    ...appPreferences.value,
    updates: { ...appPreferences.value.updates, channel }
  }
}

export function updatePromptPreferences(changes: Partial<PromptPreferences>): void {
  // Raw, so the stored value holds plain objects rather than reactive views of them.
  const current = toRaw(appPreferences.value)
  appPreferences.value = {
    ...current,
    prompts: { ...current.prompts, design: { ...current.prompts.design }, ...changes }
  }
}
