import type { LocaleTranslations } from '#vue/i18n/messages'

import ai from './ai.json'
import aiAttachments from './ai/attachments.json'
import aiPlan from './ai/plan.json'
import aiSuggestions from './ai/suggestions.json'
import automation from './automation.json'
import cloudEditor from './cloud/editor.json'
import cloudEmbed from './cloud/embed.json'
import cloudPortal from './cloud/portal.json'
import cloudPortalApps from './cloud/portal/apps.json'
import cloudPortalCommunity from './cloud/portal/community.json'
import cloudPortalPerson from './cloud/portal/person.json'
import cloudPortalPlan from './cloud/portal/plan.json'
import cloudPortalRequests from './cloud/portal/requests.json'
import cloudPortalTokens from './cloud/portal/tokens.json'
import cloudWebhooks from './cloud/webhooks.json'
import cloudWidget from './cloud/widget.json'
import code from './code.json'
import collaboration from './collaboration.json'
import commands from './commands.json'
import comments from './comments.json'
import common from './common.json'
import credentials from './credentials.json'
import designCheck from './design-check.json'
import diagnostics from './diagnostics.json'
import editor from './editor.json'
import figjam from './figjam.json'
import files from './files.json'
import find from './find.json'
import fonts from './fonts.json'
import media from './media.json'
import menu from './menu.json'
import pages from './pages.json'
import panels from './panels.json'
import panelsBehaviours from './panels/behaviours.json'
import panelsDepth from './panels/depth.json'
import panelsLibraries from './panels/libraries.json'
import panelsLibrariesBrowser from './panels/libraries/browser.json'
import panelsLibrariesProjectComponents from './panels/libraries/project-components.json'
import panelsMotion from './panels/motion.json'
import panelsPickers from './panels/pickers.json'
import panelsStroke from './panels/stroke.json'
import panelsTypography from './panels/typography.json'
import permission from './permission.json'
import recovery from './recovery.json'
import rename from './rename.json'
import settings from './settings.json'
import shapes from './shapes.json'
import slides from './slides.json'
import statuses from './statuses.json'
import storage from './storage.json'
import tools from './tools.json'
import updates from './updates.json'
import variablesEasing from './variables/easing.json'
import variablesPanel from './variables/panel.json'
import variablesTypes from './variables/types.json'

export default {
  ai,
  'ai/attachments': aiAttachments,
  'ai/plan': aiPlan,
  'ai/suggestions': aiSuggestions,
  automation,
  'cloud/editor': cloudEditor,
  'cloud/embed': cloudEmbed,
  'cloud/portal': cloudPortal,
  'cloud/portal/apps': cloudPortalApps,
  'cloud/portal/community': cloudPortalCommunity,
  'cloud/portal/person': cloudPortalPerson,
  'cloud/portal/plan': cloudPortalPlan,
  'cloud/portal/requests': cloudPortalRequests,
  'cloud/portal/tokens': cloudPortalTokens,
  'cloud/webhooks': cloudWebhooks,
  'cloud/widget': cloudWidget,
  code,
  collaboration,
  commands,
  comments,
  common,
  credentials,
  'design-check': designCheck,
  diagnostics,
  editor,
  figjam,
  files,
  find,
  fonts,
  media,
  menu,
  pages,
  panels,
  'panels/behaviours': panelsBehaviours,
  'panels/libraries': panelsLibraries,
  'panels/libraries/browser': panelsLibrariesBrowser,
  'panels/libraries/project-components': panelsLibrariesProjectComponents,
  'panels/motion': panelsMotion,
  'panels/pickers': panelsPickers,
  'panels/stroke': panelsStroke,
  'panels/depth': panelsDepth,
  'panels/typography': panelsTypography,
  permission,
  recovery,
  rename,
  settings,
  shapes,
  slides,
  statuses,
  storage,
  tools,
  updates,
  'variables/easing': variablesEasing,
  'variables/panel': variablesPanel,
  'variables/types': variablesTypes
} satisfies LocaleTranslations
