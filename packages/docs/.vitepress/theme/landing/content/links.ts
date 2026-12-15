export const LINKS = {
  app: 'https://cloud.openpencil.dev/demo',
  /** The download page, in the visitor's locale. */
  downloadPage: '/download',
  /** Every release file on GitHub, where the download page falls back. */
  download: 'https://github.com/open-pencil/open-pencil/releases/latest',
  github: 'https://github.com/open-pencil/open-pencil',
  /** The launch post on Product Hunt, where OpenPencil was #4 Product of the Day. */
  productHunt: 'https://www.producthunt.com/posts/openpencil-2',
  docs: '/getting-started',
  roadmap: '/development/roadmap',
  /** The official Cloud's editor, where a visitor signs up. */
  cloud: 'https://cloud.openpencil.dev',
  /** Cloud's plans, on its billing service. */
  pricing: 'https://billing.openpencil.dev/pricing',
  /** Files anyone may open and copy, from the official Cloud's gallery. */
  community: 'https://cloud.openpencil.dev/community',
  /** The official Cloud's MCP endpoint, which an agent or a chat app adds as a connector. */
  mcp: 'https://cloud.openpencil.dev/mcp',
  /** How an agent pairs with the browser editor without an account. */
  mcpPairing: '/developers/mcp-server#agent-pairing',
  comparison: '/overview/comparison/',
  comingFromFigma: '/user-guide/coming-from-figma',
  providers: '/user-guide/models-and-providers',
  privacy: '/overview/privacy',
  codingAgents: '/user-guide/coding-agents',
  exporting: '/user-guide/exporting'
} as const
