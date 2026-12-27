import { groupBy, partition } from 'es-toolkit'

import type { DocumentKind } from '@open-pencil/scene-graph'

export interface PromptSuggestion {
  id: string
  /** The kind of document whose tools the request needs. */
  kind: DocumentKind
  /**
   * What the request is for: an empty chat offers the groups first, then a group's requests.
   * Requests without one are few enough to list at once.
   */
  group?: string
  /** The request works on what the page already holds, so a blank page does not offer it. */
  edits?: true
}

/**
 * Example requests an empty chat offers. Each was run through an agent before it was listed. Its
 * title and text are the `ai/suggestions` messages named after its ID, and its group's title the
 * one named after the group.
 */
export const PROMPT_SUGGESTIONS = [
  { id: 'landingPage', kind: 'design', group: 'screens' },
  { id: 'mobileApp', kind: 'design', group: 'screens' },
  { id: 'dashboard', kind: 'design', group: 'screens' },
  { id: 'buttonVariants', kind: 'design', group: 'components' },
  { id: 'workingControls', kind: 'design', group: 'components' },
  { id: 'themeModes', kind: 'design', group: 'components' },
  { id: 'logo', kind: 'design', group: 'graphics' },
  { id: 'iconSet', kind: 'design', group: 'graphics' },
  { id: 'poster', kind: 'design', group: 'graphics' },
  { id: 'motion', kind: 'design', group: 'graphics' },
  { id: 'wireframes', kind: 'design', group: 'planning' },
  { id: 'spec', kind: 'design', group: 'planning' },
  { id: 'reviewPage', kind: 'design', group: 'review', edits: true },
  { id: 'leaveComments', kind: 'design', group: 'review', edits: true },
  { id: 'darkVersion', kind: 'design', group: 'adapt', edits: true },
  { id: 'phoneVersion', kind: 'design', group: 'adapt', edits: true },
  { id: 'translate', kind: 'design', group: 'adapt', edits: true },
  { id: 'makeComponents', kind: 'design', group: 'handoff', edits: true },
  { id: 'colorVariables', kind: 'design', group: 'handoff', edits: true },
  { id: 'renameLayers', kind: 'design', group: 'handoff', edits: true },
  { id: 'writeCode', kind: 'design', group: 'handoff', edits: true },
  { id: 'flowchart', kind: 'board' },
  { id: 'brainstorm', kind: 'board' },
  { id: 'retrospective', kind: 'board' },
  { id: 'siteMap', kind: 'board' },
  { id: 'pitchDeck', kind: 'slides' },
  { id: 'lesson', kind: 'slides' },
  { id: 'quarterlyReport', kind: 'slides' }
] as const satisfies readonly PromptSuggestion[]

export type ListedPromptSuggestion = (typeof PROMPT_SUGGESTIONS)[number]
export type PromptSuggestionId = ListedPromptSuggestion['id']
export type PromptSuggestionGroupId = Extract<ListedPromptSuggestion, { group: string }>['group']

export interface PromptSuggestionGroup {
  /** Null for requests that belong to no group. */
  id: PromptSuggestionGroupId | null
  suggestions: ListedPromptSuggestion[]
}

/**
 * The requests that suit a document of this kind, by group: on a blank page those that start a
 * design, and on a page with layers those that work on them first.
 */
export function promptSuggestionGroupsFor(
  kind: DocumentKind,
  hasLayers: boolean
): PromptSuggestionGroup[] {
  const [edits, starts] = partition(
    PROMPT_SUGGESTIONS.filter((suggestion) => suggestion.kind === kind),
    (suggestion) => 'edits' in suggestion
  )
  const offered = hasLayers ? [...edits, ...starts] : starts
  const groupOf = (suggestion: ListedPromptSuggestion) =>
    'group' in suggestion ? suggestion.group : null
  return Object.values(groupBy(offered, (suggestion) => groupOf(suggestion) ?? '')).map(
    (suggestions) => ({ id: groupOf(suggestions[0]), suggestions })
  )
}
