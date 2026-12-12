import { params } from '@nanostores/i18n'

/** The built-in chat's Plan mode: its place in the mode menu, and the card under a plan. */
export const planMessageDefaults = {
  mode: 'Mode',
  modeBuild: 'Build',
  modeBuildHint: 'Makes the changes you ask for',
  modePlan: 'Plan',
  modePlanHint: 'Writes a plan as a spec on the canvas and changes nothing else',
  cardTitle: 'Plan',
  build: 'Build',
  buildRequest: params('Build the plan in {plan}.'),
  specMissing: 'The plan’s spec was deleted.'
}
