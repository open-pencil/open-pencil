import { params } from '@nanostores/i18n'

export const codeMessageDefaults = {
  source: 'Code source',
  sourceDesignJSX: 'Design JSX',
  sourceHTML: 'HTML',
  sourceVue: 'Vue',
  sourceReact: 'React',
  sourceMarkdown: 'Markdown',
  styling: 'Styling',
  stylingCSS: 'CSS',
  stylingTailwind: 'Tailwind',
  stylingTailwindVariants: 'tv()',
  editorDesignLabel: 'Design JSX',
  editorHTMLCSSLabel: 'HTML and CSS',
  updating: 'Updating…',
  updatedLive: 'Updated live',
  previewFailed: 'Preview failed',
  generatedReadOnly: 'Generated, read only',
  reset: 'Reset',
  copyJSXReference: 'Copy JSX prop reference to clipboard',
  jsxUpToDate: 'Up to date',
  canvasChangedExpression: params('The canvas now has {value}; the expression stays as written.'),
  canvasChangedOrder: 'The canvas now orders these layers differently; the code stays as written.',
  noSelection: 'Select a layer to see its code',
  noSelectionDesignJSX: 'Or write Design JSX to add new layers to the page.',
  noSelectionComponents: params('{framework} components are generated for the selected layers.'),
  writeJSX: 'Write JSX'
} as const
