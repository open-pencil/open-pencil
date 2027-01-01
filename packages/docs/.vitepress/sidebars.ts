import type { DefaultTheme } from 'vitepress'

import type { NavLabels, ProgrammableLabels, SidebarLabels } from './labels.ts'

/** The Developers section's own pages, by the tool they cover. */
export const programmableSidebar = (
  prefix: string,
  labels: ProgrammableLabels
): DefaultTheme.SidebarItem[] => [
  { text: labels.overview, link: `${prefix}/developers/` },
  {
    text: labels.cli,
    items: [
      { text: labels.commandReference, link: '/reference/cli' },
      { text: labels.inspecting, link: `${prefix}/developers/cli/inspecting` },
      { text: labels.exporting, link: `${prefix}/developers/cli/exporting` },
      { text: labels.analyzing, link: `${prefix}/developers/cli/analyzing` },
      { text: labels.comparing, link: '/developers/cli/comparing' },
      { text: labels.appControl, link: '/developers/cli/app-control' },
      { text: labels.scripting, link: `${prefix}/developers/cli/scripting` }
    ]
  },
  {
    text: 'Converting Files',
    items: [
      { text: 'Overview', link: '/developers/cli/convert/' },
      { text: 'Figma to PDF, SVG, PNG', link: '/developers/cli/convert/fig-to-pdf' },
      { text: 'Figma to PowerPoint', link: '/developers/cli/convert/fig-to-pptx' },
      { text: 'Figma to HTML, React, Vue', link: '/developers/cli/convert/fig-to-html' },
      { text: 'Figma to Lottie', link: '/developers/cli/convert/fig-to-lottie' },
      { text: 'HTML to Figma', link: '/developers/cli/convert/html-to-fig' },
      { text: 'Sketch to Figma', link: '/developers/cli/convert/sketch-to-fig' },
      { text: 'pen.dev to Figma', link: '/developers/cli/convert/pen-to-fig' },
      { text: 'draw.io to Figma', link: '/developers/cli/convert/drawio-to-fig' },
      { text: 'Mermaid to draw.io', link: '/developers/cli/convert/mermaid-to-drawio' }
    ]
  },
  {
    text: labels.aiAgents,
    items: [
      { text: labels.mcpServer, link: '/developers/mcp-server' },
      { text: labels.jsxRenderer, link: `${prefix}/developers/jsx-renderer` },
      { text: 'Design Authoring Reference', link: '/reference/design-authoring' }
    ]
  },
  {
    text: labels.libraries,
    items: [
      { text: 'Vue SDK', link: `${prefix}/developers/sdk/` },
      { text: 'Native JavaScript APIs', link: '/developers/native-api' },
      { text: 'Designs in Markdown', link: '/developers/comark/' }
    ]
  }
]

/** Reference pages for people using the editor; the rest of the reference is for developers. */
export const USER_REFERENCE_PAGES = [
  '/reference/keyboard-shortcuts',
  '/reference/figma-compatibility'
]

const userReferenceNames = USER_REFERENCE_PAGES.map((page) =>
  page.slice('/reference/'.length)
).join('|')

/** The header item a page belongs to, as `activeMatch` patterns for a locale's `prefix`. */
export const sectionMatch = (prefix: string) => ({
  docs: `^${prefix}/(getting-started|overview/|user-guide/|reference/(${userReferenceNames}))`,
  developers: `^${prefix}/(developers/|development/|reference/(?!${userReferenceNames}))`
})

/**
 * The Docs section, grouped by what the reader wants to do: the guide, what OpenPencil is, and
 * the reference for using the editor. Pages without a translation link to the English page.
 */
export const docsSidebar = (
  prefix: string,
  referenceLabel: string,
  labels: SidebarLabels,
  prog: ProgrammableLabels
): DefaultTheme.SidebarItem[] => [
  {
    text: labels.getStarted,
    items: [
      { text: labels.gettingStarted, link: `${prefix}/getting-started` },
      { text: labels.responsiveCard, link: `${prefix}/user-guide/responsive-card` },
      { text: labels.comingFromFigma, link: `${prefix}/user-guide/coming-from-figma` },
      { text: labels.comingFromPenDev, link: `${prefix}/user-guide/coming-from-pen-dev` },
      { text: labels.canvasNav, link: `${prefix}/user-guide/canvas-navigation` },
      { text: labels.selection, link: `${prefix}/user-guide/selection-and-manipulation` },
      { text: labels.layers, link: `${prefix}/user-guide/layers-and-pages` },
      { text: labels.files, link: `${prefix}/user-guide/files` }
    ]
  },
  {
    text: labels.draw,
    items: [
      { text: labels.shapes, link: `${prefix}/user-guide/drawing-shapes` },
      { text: labels.pen, link: `${prefix}/user-guide/pen-tool` },
      { text: labels.vectorEditing, link: `${prefix}/user-guide/vector-edit` },
      { text: labels.text, link: `${prefix}/user-guide/text-editing` },
      { text: labels.specs, link: `${prefix}/user-guide/specs` },
      { text: labels.icons, link: `${prefix}/user-guide/icons` },
      { text: labels.photos, link: `${prefix}/user-guide/photos` },
      { text: labels.motion, link: `${prefix}/user-guide/motion` }
    ]
  },
  {
    text: labels.designSystem,
    items: [
      { text: labels.autoLayout, link: `${prefix}/user-guide/auto-layout` },
      { text: labels.components, link: `${prefix}/user-guide/components` },
      { text: labels.behaviours, link: `${prefix}/user-guide/behaviours` },
      // Rewritten when libraries became files; its translations go until they are redone.
      { text: labels.componentLibraries, link: '/user-guide/component-libraries' },
      { text: labels.variables, link: `${prefix}/user-guide/variables` }
    ]
  },
  {
    text: labels.designWithAI,
    items: [
      { text: prog.aiChat, link: `${prefix}/user-guide/ai-chat` },
      { text: labels.codingAgents, link: `${prefix}/user-guide/coding-agents` },
      { text: labels.modelsAndProviders, link: `${prefix}/user-guide/models-and-providers` }
    ]
  },
  {
    text: labels.checkAndShare,
    items: [
      { text: labels.checkingDesigns, link: `${prefix}/user-guide/checking-designs` },
      { text: labels.statuses, link: `${prefix}/user-guide/statuses` },
      { text: labels.exporting, link: `${prefix}/user-guide/exporting` },
      { text: labels.slides, link: `${prefix}/user-guide/slides` },
      { text: prog.collaboration, link: `${prefix}/user-guide/collaboration` },
      { text: labels.cloudStorage, link: '/user-guide/cloud-storage' }
    ]
  },
  {
    text: labels.about,
    items: [
      { text: labels.features, link: `${prefix}/overview/features` },
      {
        text: labels.comparison,
        link: `${prefix}/overview/comparison/`,
        collapsed: true,
        // Product names read the same in every locale.
        items: [
          ['Figma', 'figma'],
          ['Penpot', 'penpot'],
          ['pen.dev', 'pen-dev'],
          ['Lunacy', 'lunacy'],
          ['Paper', 'paper']
        ].map(([product, page]) => ({
          text: product,
          link: `${prefix}/overview/comparison/${page}`
        }))
      },
      { text: labels.privacy, link: `${prefix}/overview/privacy` }
    ]
  },
  {
    text: referenceLabel,
    items: [
      { text: labels.keyboardShortcuts, link: '/reference/keyboard-shortcuts' },
      { text: labels.figmaMatrix, link: `${prefix}/reference/figma-compatibility` }
    ]
  }
]

/** The Developers section: automation, the reference for code, and contributing. */
export const developersSidebar = (
  prefix: string,
  nav: Pick<NavLabels, 'reference' | 'development'>,
  labels: SidebarLabels,
  prog: ProgrammableLabels
): DefaultTheme.SidebarItem[] => [
  ...programmableSidebar(prefix, prog),
  {
    text: nav.reference,
    items: [
      { text: 'Node Types', link: '/reference/node-types' },
      { text: 'Scene Graph', link: '/reference/scene-graph' },
      ...(!prefix ? [{ text: 'DOM/CSS Mapping', link: '/reference/dom-css-mapping' }] : []),
      { text: 'File Format', link: '/reference/file-format' },
      { text: prog.urlScheme, link: `${prefix}/developers/url-scheme` }
    ]
  },
  ...developmentSidebar('', nav.development, labels, prog.internals)
]

export const developmentSidebar = (
  prefix: string,
  label: string,
  labels: SidebarLabels,
  internalsLabel: string
): DefaultTheme.SidebarItem[] => [
  {
    text: label,
    items: [
      { text: 'Contributing', link: `${prefix}/development/contributing` },
      { text: 'Testing', link: `${prefix}/development/testing` },
      { text: labels.architecture, link: `${prefix}/development/architecture` },
      { text: '.fig Reader Architecture', link: '/development/fig-reader' },
      { text: labels.techStack, link: `${prefix}/development/tech-stack` },
      { text: 'Testing a Model Provider', link: '/development/testing-model-providers' },
      { text: 'Roadmap', link: '/development/roadmap' }
    ]
  },
  {
    // How parts of the editor work inside, for whoever changes them; English only.
    text: internalsLabel,
    collapsed: true,
    items: [
      { text: 'AI Chat Replies', link: '/development/ai-chat' },
      { text: 'Behaviours and Preview', link: '/development/behaviours-and-preview' },
      { text: 'Cloud Architecture', link: '/development/cloud' },
      { text: 'Demo Tour', link: '/development/demo-tour' },
      { text: 'Document Identity', link: '/development/document-identity' },
      { text: 'Navigation Performance', link: '/development/navigation-performance' },
      { text: 'Page Memory', link: '/development/page-memory' },
      { text: 'Renderer Lifecycle', link: '/development/renderer-lifecycle' },
      { text: 'Renderer Profiler', link: '/development/renderer-profiler' },
      { text: 'Vector Conversion', link: '/development/vector-conversion' }
    ]
  }
]

/** OpenPencil Cloud, in English only: using it, running a server, and the hosted service's legal documents. */
export const cloudSidebar = (): DefaultTheme.SidebarItem[] => [
  {
    text: 'Using Cloud',
    items: [
      { text: 'Overview', link: '/cloud/' },
      { text: 'Connect a Server', link: '/cloud/connect' },
      { text: 'Your Account', link: '/cloud/account' },
      { text: 'Connected Apps', link: '/cloud/apps' },
      { text: 'Documents', link: '/cloud/documents' },
      { text: 'Sharing and Teams', link: '/cloud/sharing' },
      { text: 'Webhooks', link: '/cloud/webhooks' },
      { text: 'AI on Cloud', link: '/cloud/ai' },
      { text: 'Support', link: '/cloud/support' }
    ]
  },
  {
    text: 'Self-hosting',
    items: [
      { text: 'Install and Configure', link: '/cloud/self-hosting/' },
      { text: 'Access and Features', link: '/cloud/self-hosting/features' },
      { text: 'Cloudflare Workers', link: '/cloud/self-hosting/cloudflare' },
      { text: 'Storage and Email', link: '/cloud/self-hosting/storage-and-email' },
      { text: 'AI Services', link: '/cloud/self-hosting/ai-services' },
      { text: 'Operations', link: '/cloud/self-hosting/operations' }
    ]
  },
  {
    // The hosted service's own documents: a Cloud server someone else runs has its own.
    text: 'Hosted Service Legal',
    items: [
      { text: 'Terms of Service', link: '/cloud/legal/terms' },
      { text: 'Privacy Policy', link: '/cloud/legal/privacy' },
      { text: 'Subprocessors', link: '/cloud/legal/subprocessors' }
    ]
  }
]
