import { uniq } from 'es-toolkit'

import {
  AI_PROVIDERS,
  type AIProviderID,
  type ModelOption,
  providerKind
} from '@open-pencil/core/constants'
import { appendAll } from '@open-pencil/std/arrays'

import { agentCapabilities, isAgentProvider } from '@/app/ai/models/agent'
import { modelProviderName } from '@/app/ai/models/provider-name'
import type { AIModelCapability, AIModelProfileId, AIModelRole } from '@/app/ai/models/types'

/** Roles onboarding asks about; review and fast stay in the advanced settings. */
export const ONBOARDING_GOALS = ['design', 'vision'] as const
export type OnboardingGoal = (typeof ONBOARDING_GOALS)[number]

/** Coding agents that run on this computer and bring their own subscription and model. */
export const ONBOARDING_AGENTS = [
  'acp:claude-code',
  'acp:codex',
  'acp:antigravity',
  'acp:gemini-cli',
  'acp:cursor',
  'acp:grok-build',
  'acp:opencode',
  'acp:atomcode',
  'harness:pi'
] as const
/** Subscriptions OpenPencil's own agent signs in to; the sign-in needs the desktop app. */
export const ONBOARDING_SUBSCRIPTIONS = ['chatgpt'] as const
/** API accounts, in the order onboarding prefers them when several are available. */
export const ONBOARDING_API_PROVIDERS = ['anthropic', 'openai', 'google', 'openrouter'] as const
/** Further API accounts the catalog supports, offered behind "More providers". */
export const ONBOARDING_MORE_API_PROVIDERS = ['deepseek', 'zai', 'minimax', 'opencode-go'] as const
/** A local model server or a company proxy that speaks the OpenAI API. */
export const ONBOARDING_SERVER_PROVIDER = 'openai-compatible'
/** One account for models from several vendors, recommended when no API account exists yet. */
export const ONBOARDING_METERED_PROVIDER = 'openrouter'

export type OnboardingAccess =
  | (typeof ONBOARDING_AGENTS)[number]
  | (typeof ONBOARDING_SUBSCRIPTIONS)[number]
  | (typeof ONBOARDING_API_PROVIDERS)[number]
  | (typeof ONBOARDING_MORE_API_PROVIDERS)[number]
  | typeof ONBOARDING_SERVER_PROVIDER

const ONBOARDING_ACCESS = new Set<string>([
  ...ONBOARDING_AGENTS,
  ...ONBOARDING_SUBSCRIPTIONS,
  ...ONBOARDING_API_PROVIDERS,
  ...ONBOARDING_MORE_API_PROVIDERS,
  ONBOARDING_SERVER_PROVIDER
])

export function isOnboardingAccess(providerID: string): providerID is OnboardingAccess {
  return ONBOARDING_ACCESS.has(providerID)
}

export type OnboardingSpending = 'existing' | 'metered'

export interface OnboardingAnswers {
  goals: OnboardingGoal[]
  access: OnboardingAccess[]
  /** `metered` lets setup add OpenRouter for goals nothing selected covers. */
  spending: OnboardingSpending
  /** The person says their server's model can read images. */
  serverVision?: boolean
}

export interface PlannedModel {
  providerID: AIProviderID
  /** Catalog model ID; empty when the connection supplies its own model (server, agent). */
  modelID: string
  name: string
  capabilities: AIModelCapability[]
  /** Set when the plan keeps a model that is already configured. */
  profileId?: AIModelProfileId
}

/** A model for a role, the design model (`'design'`), or nothing. */
export type PlannedRole = PlannedModel | 'design' | null

export interface OnboardingPlan {
  /** `null` keeps the design model that is configured now. */
  design: PlannedModel | null
  vision: PlannedRole
  review: PlannedRole
  fast: PlannedRole
  /** Providers to connect before the plan can be applied, in the order they are used. */
  connections: OnboardingAccess[]
}

/** The models currently assigned to each role. */
export interface CurrentOnboardingModels {
  /** False for a fresh install, whose empty roles are not choices to keep. */
  configured: boolean
  design: PlannedModel | null
  vision: PlannedRole
  review: PlannedRole
  fast: PlannedRole
}

/** Whether each coding agent said it reads images; one that has not said takes none. */
export type AgentImageInput = Partial<Record<AIProviderID, boolean>>

export interface PlanOptions {
  /** Agents run as local processes, so only a desktop app that may spawn them offers them. */
  agentsAvailable: boolean
  /**
   * Subscription sign-in returns to a local port, so only the desktop app offers it, including
   * packages that cannot spawn agents. Defaults to `agentsAvailable`.
   */
  subscriptionsAvailable?: boolean
  current?: CurrentOnboardingModels
  agentImages?: AgentImageInput
}

const NO_CURRENT: CurrentOnboardingModels = {
  configured: false,
  design: null,
  vision: null,
  review: null,
  fast: null
}

/** ACP agents and Pi, which run on this computer and choose their own model. */
export function isOnboardingAgent(providerID: string): boolean {
  return providerKind(providerID) !== 'api'
}

/** A provider that answers no browser requests, which only the desktop app can reach. */
export function isDesktopOnlyProvider(providerID: string): boolean {
  return AI_PROVIDERS.some((provider) => provider.id === providerID && provider.desktopOnly)
}

/**
 * Whether this app can use an access: agents, subscriptions, and providers that answer no browser
 * requests each need the desktop app.
 */
function accessAvailable(providerID: string, options: PlanOptions): boolean {
  if (isOnboardingAgent(providerID)) return options.agentsAvailable
  if (
    (ONBOARDING_SUBSCRIPTIONS as readonly string[]).includes(providerID) ||
    isDesktopOnlyProvider(providerID)
  ) {
    return options.subscriptionsAvailable ?? options.agentsAvailable
  }
  return true
}

/**
 * What is configured now, without the models this app cannot run: an agent where no host process
 * may start, or a subscription in the browser. Chat refuses those, so setup treats their roles as
 * unconfigured and plans them again rather than keep them.
 */
export function usableCurrentModels(
  current: CurrentOnboardingModels,
  options: Omit<PlanOptions, 'current'>
): CurrentOnboardingModels {
  const unusable = (role: PlannedRole) =>
    !!role && role !== 'design' && !accessAvailable(role.providerID, options)
  // Review and fast keep a configured none, so an unusable model there falls back to following
  // the design model, the planner's own default, which it replaces when design cannot take it.
  const reviewOrFast = (role: PlannedRole): PlannedRole => (unusable(role) ? 'design' : role)
  return {
    configured: current.configured,
    design: unusable(current.design) ? null : current.design,
    vision: unusable(current.vision) ? null : current.vision,
    review: reviewOrFast(current.review),
    fast: reviewOrFast(current.fast)
  }
}

function catalogModels(providerID: AIProviderID): ModelOption[] {
  return AI_PROVIDERS.find((definition) => definition.id === providerID)?.models ?? []
}

function fromCatalog(providerID: AIProviderID, model: ModelOption): PlannedModel {
  return {
    providerID,
    modelID: model.id,
    name: model.name,
    capabilities: model.capabilities ? [...model.capabilities] : ['tools']
  }
}

/** An agent's capabilities: image input when it said it reads images and its prompts carry them. */
function agentModelCapabilities(
  providerID: AIProviderID,
  agentImages: AgentImageInput
): AIModelCapability[] {
  return agentCapabilities(providerID, agentImages[providerID] ? ['tools', 'vision'] : ['tools'])
}

/**
 * A configured agent model with image input added when its agent reads images, so images can go
 * to the agent that designs instead of an API model; setup turns it on in the profile.
 */
function withAgentImages(model: PlannedModel, agentImages: AgentImageInput): PlannedModel {
  if (!isAgentProvider(model.providerID) || hasVision(model)) return model
  const capabilities = agentModelCapabilities(model.providerID, agentImages)
  return capabilities.includes('vision') ? { ...model, capabilities } : model
}

function plannedModel(
  providerID: OnboardingAccess,
  serverVision = false,
  agentImages: AgentImageInput = {}
): PlannedModel {
  if (providerID === ONBOARDING_SERVER_PROVIDER) {
    return {
      providerID,
      modelID: '',
      name: modelProviderName(providerID),
      capabilities: serverVision ? ['tools', 'vision'] : ['tools']
    }
  }
  if (isOnboardingAgent(providerID)) {
    return {
      providerID,
      modelID: '',
      name: modelProviderName(providerID),
      capabilities: agentModelCapabilities(providerID, agentImages)
    }
  }
  const defaultID = AI_PROVIDERS.find((definition) => definition.id === providerID)?.defaultModel
  const model = catalogModels(providerID).find((candidate) => candidate.id === defaultID)
  return model
    ? fromCatalog(providerID, model)
    : { providerID, modelID: '', name: modelProviderName(providerID), capabilities: ['tools'] }
}

/** The provider's model tagged as fast, for low-cost background work. */
/**
 * The model the provider recommends for `role` (`ProviderRoleModels` in Core), if it names one
 * its catalog lists.
 */
function recommendedModel(
  providerID: AIProviderID,
  role: Exclude<AIModelRole, 'design'>
): PlannedModel | null {
  const id = AI_PROVIDERS.find((definition) => definition.id === providerID)?.roles?.[role]
  const model = id ? catalogModels(providerID).find((candidate) => candidate.id === id) : null
  return model ? fromCatalog(providerID, model) : null
}

/** The provider's catalog model tagged Fast that calls tools, for one that recommends none. */
function taggedFastModel(providerID: AIProviderID): PlannedModel | null {
  const model = catalogModels(providerID).find(
    (candidate) => candidate.tag === 'Fast' && candidate.capabilities?.includes('tools')
  )
  return model ? fromCatalog(providerID, model) : null
}

function hasVision(model: PlannedModel): boolean {
  return model.capabilities.includes('vision')
}

function availableAccess(answers: OnboardingAnswers, options: PlanOptions): OnboardingAccess[] {
  return answers.access.filter((access) => accessAvailable(access, options))
}

/** A configured model stays while its access is still selected or onboarding cannot offer it. */
function keepable(model: PlannedModel | null, access: OnboardingAccess[]): model is PlannedModel {
  if (!model) return false
  return !isOnboardingAccess(model.providerID) || access.includes(model.providerID)
}

/** Whether a role may follow the design model; vision needs one that accepts images. */
export function canFollowDesign(role: AIModelRole, design: PlannedModel | null): boolean {
  if (!design) return false
  return role !== 'vision' || hasVision(design)
}

function planDesign(
  answers: OnboardingAnswers,
  access: OnboardingAccess[],
  current: PlannedModel | null,
  agentImages: AgentImageInput
) {
  if (keepable(current, access)) return current
  const preferred: OnboardingAccess[] = [
    ...ONBOARDING_AGENTS,
    ...ONBOARDING_SUBSCRIPTIONS,
    ...ONBOARDING_API_PROVIDERS,
    ...ONBOARDING_MORE_API_PROVIDERS,
    ONBOARDING_SERVER_PROVIDER
  ]
  const existing = preferred.find((providerID) => access.includes(providerID))
  if (existing) return plannedModel(existing, answers.serverVision, agentImages)
  return answers.spending === 'metered' ? plannedModel(ONBOARDING_METERED_PROVIDER) : null
}

function planVision(
  answers: OnboardingAnswers,
  design: PlannedModel | null,
  access: OnboardingAccess[],
  current: PlannedRole,
  agentImages: AgentImageInput
): PlannedRole {
  if (current !== null && current !== 'design' && keepable(current, access)) return current
  // Images already going to a design model that reads them keep going there.
  if (current === 'design' && canFollowDesign('vision', design)) return 'design'
  // The design model's provider may recommend another of its models for images.
  const recommended = design ? recommendedModel(design.providerID, 'vision') : null
  if (recommended && hasVision(recommended) && recommended.modelID !== design?.modelID) {
    return recommended
  }
  if (canFollowDesign('vision', design)) return 'design'
  // A local server that reads images is preferred over a paid account, and a subscription
  // already paid for over one billed by use; an agent that reads images comes after them all.
  const candidates: OnboardingAccess[] = [
    ONBOARDING_SERVER_PROVIDER,
    ...ONBOARDING_SUBSCRIPTIONS,
    ...ONBOARDING_API_PROVIDERS,
    ...ONBOARDING_MORE_API_PROVIDERS,
    ...ONBOARDING_AGENTS
  ]
  const existing = candidates
    .filter((providerID) => access.includes(providerID))
    .map((providerID) => plannedModel(providerID, answers.serverVision, agentImages))
    .find(hasVision)
  if (existing) return existing
  const metered = plannedModel(ONBOARDING_METERED_PROVIDER)
  if (answers.spending === 'metered' && hasVision(metered)) return metered
  // Nothing new covers visual review, so a configured vision model stays as it is; inheriting
  // from a design model that cannot accept images is not possible.
  return current === 'design' ? null : current
}

/**
 * Review and fast work are never asked about, so a configured choice stays, including none,
 * unless it follows a design model it can no longer follow.
 */
function keepRole(
  current: CurrentOnboardingModels,
  role: 'review' | 'fast',
  design: PlannedModel | null
) {
  if (!current.configured) return false
  return current[role] !== 'design' || canFollowDesign(role, design)
}

/** Review follows the design model, or uses the model chosen for vision when there is none. */
function planReview(
  design: PlannedModel | null,
  vision: PlannedRole,
  current: CurrentOnboardingModels
): PlannedRole {
  if (keepRole(current, 'review', design)) return current.review
  // A provider may recommend a stronger, or image-reading, model for reviews.
  const recommended = design ? recommendedModel(design.providerID, 'review') : null
  if (recommended && recommended.modelID !== design?.modelID) return recommended
  if (canFollowDesign('review', design)) return 'design'
  return vision !== 'design' && vision?.capabilities.includes('tools') ? vision : null
}

/**
 * Fast work uses the model the provider recommends for it, even when that is the design model,
 * since Fast tasks run only with a model of their own; otherwise a model tagged Fast, otherwise
 * the design model itself; with an agent designing, Fast follows it and so stays off.
 */
function planFast(
  design: PlannedModel | null,
  vision: PlannedRole,
  current: CurrentOnboardingModels
): PlannedRole {
  if (keepRole(current, 'fast', design)) return current.fast
  const apiVision = vision === 'design' ? null : vision
  const base = canFollowDesign('fast', design) ? design : apiVision
  const recommended = base ? recommendedModel(base.providerID, 'fast') : null
  if (recommended?.capabilities.includes('tools')) return recommended
  const fast = base ? taggedFastModel(base.providerID) : null
  if (fast) return fast
  // An agent designs with a model of its own choosing that Fast tasks can't call, so they stay
  // off by following it, as before. An API model is given to Fast itself, since following
  // Design would turn Fast tasks off.
  if (base === design && design && isOnboardingAgent(design.providerID)) return 'design'
  return base
}

function roleModels(plan: Omit<OnboardingPlan, 'connections'>): PlannedModel[] {
  return [plan.design, plan.vision, plan.review, plan.fast].filter(
    (model): model is PlannedModel => model !== null && model !== 'design'
  )
}

/**
 * Proposes a model for each role, preferring what is already configured and then access the
 * person already has. Agents choose their own model and take images only when they said they read
 * them, so otherwise visual review falls back to an API model. Roles the person did not ask about
 * keep their configuration.
 */
export function planOnboarding(answers: OnboardingAnswers, options: PlanOptions): OnboardingPlan {
  const access = availableAccess(answers, options)
  const current = usableCurrentModels(options.current ?? NO_CURRENT, options)
  const agentImages = options.agentImages ?? {}
  const planned = answers.goals.includes('design')
    ? planDesign(answers, access, current.design, agentImages)
    : current.design
  // Only visual review needs an agent designing to take images.
  const design =
    planned && answers.goals.includes('vision') ? withAgentImages(planned, agentImages) : planned
  const vision = answers.goals.includes('vision')
    ? planVision(answers, design, access, current.vision, agentImages)
    : current.vision
  const roles = {
    design,
    vision,
    review: planReview(design, vision, current),
    fast: planFast(design, vision, current)
  }
  // Everything selected is connected, after what the planned models need: the person said they
  // have it, its card is where they sign in or enter a key, and once connected its models can
  // take any role in review. An account a configured model already uses is not asked for again;
  // an agent is still shown, as only its card tells whether it is installed and signed in.
  const configured = new Set(
    roleModels(current)
      .filter((model) => model.profileId)
      .map((model) => model.providerID)
  )
  const selected = access.filter(
    (providerID) => isOnboardingAgent(providerID) || !configured.has(providerID)
  )
  return { ...roles, connections: uniq([...planConnections(roles), ...selected]) }
}

/** Providers the planned models need connected, skipping models that are already configured. */
export function planConnections(roles: Omit<OnboardingPlan, 'connections'>): OnboardingAccess[] {
  const providers = roleModels(roles)
    .filter((model) => !model.profileId)
    .map((model) => model.providerID)
    .filter(isOnboardingAccess)
  return uniq(providers)
}

/** Whether every role the person asked about has a model. */
export function coversGoals(plan: OnboardingPlan, goals: OnboardingGoal[]): boolean {
  return goals.every((goal) => plan[goal] !== null)
}

/** Requested goals that the access the person selected cannot cover without OpenRouter. */
export function uncoveredGoals(answers: OnboardingAnswers, options: PlanOptions): OnboardingGoal[] {
  const plan = planOnboarding({ ...answers, spending: 'existing' }, options)
  return answers.goals.filter((goal) => plan[goal] === null)
}

export const SAME_AS_DESIGN = '__design__'
export const NO_MODEL = '__none__'

/** A stable key for a role choice, used as the value of the role's picker. */
export function roleChoiceKey(choice: PlannedRole): string {
  if (choice === 'design') return SAME_AS_DESIGN
  if (choice === null) return NO_MODEL
  return choice.profileId ?? `${choice.providerID}::${choice.modelID}`
}

/**
 * Choices for a role: configured models, every suitable catalog model of a connected provider,
 * and an agent or server when it has the role's capability. Roles other than design also offer
 * the design model, when they can follow it, or nothing.
 */
export function roleOptions(
  role: AIModelRole,
  plan: OnboardingPlan,
  configured: PlannedModel[],
  agentImages: AgentImageInput = {}
): PlannedRole[] {
  const needs: AIModelCapability = role === 'vision' ? 'vision' : 'tools'
  // Planned models come first so a provider whose catalog lists no capabilities still offers one.
  const candidates: PlannedModel[] = [...configured, ...roleModels(plan)].map((model) =>
    withAgentImages(model, agentImages)
  )
  for (const providerID of plan.connections) {
    if (isOnboardingAgent(providerID) || providerID === ONBOARDING_SERVER_PROVIDER) {
      const planned = roleModels(plan).find((model) => model.providerID === providerID)
      candidates.push(
        planned
          ? withAgentImages(planned, agentImages)
          : plannedModel(providerID, false, agentImages)
      )
    } else {
      appendAll(
        candidates,
        catalogModels(providerID)
          .filter((model) => model.capabilities)
          .map((model) => fromCatalog(providerID, model))
      )
    }
  }
  const suitable = candidates.filter((model) => model.capabilities.includes(needs))
  const unique = new Map(suitable.map((model) => [roleChoiceKey(model), model]))
  const models = [...unique.values()]
  if (role === 'design') return models
  return [...(canFollowDesign(role, plan.design) ? (['design'] as const) : []), null, ...models]
}
