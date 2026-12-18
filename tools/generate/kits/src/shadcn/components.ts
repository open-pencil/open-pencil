/** The shadcn CLI that installs the kit; its registry serves the components as of the build. */
export const SHADCN_CLI = 'shadcn@4.23.1'

/** Where the documentation of shadcn/ui's Radix components is, one Markdown page each. */
export const SHADCN_DOCS = 'https://ui.shadcn.com/docs/components/radix'

/** The shadcn/ui components the kit draws, which the CLI installs with what they use. */
export const SHADCN_COMPONENTS = [
  'accordion',
  'alert',
  'avatar',
  'badge',
  'breadcrumb',
  'button',
  'button-group',
  'card',
  'checkbox',
  'collapsible',
  'dialog',
  'dropdown-menu',
  'empty',
  'field',
  'hover-card',
  'input',
  'input-group',
  'item',
  'kbd',
  'label',
  'pagination',
  'popover',
  'progress',
  'radio-group',
  'select',
  'separator',
  'sheet',
  'skeleton',
  'slider',
  // Toasts, which some examples show when clicked.
  'sonner',
  'spinner',
  'switch',
  'table',
  'tabs',
  'textarea',
  'toggle',
  'toggle-group',
  // Its provider wraps the page, as an app wraps itself, for the examples that show tooltips.
  'tooltip'
]

/**
 * The shadcn/ui blocks the kit draws, whole screens built from its components, chosen so no two
 * install a file of the same name, with the components each installs that its page composes.
 */
export const SHADCN_BLOCKS: Record<string, string[]> = {
  'login-03': ['login-form'],
  'signup-01': ['signup-form'],
  'sidebar-07': ['app-sidebar']
}

/** The components the kit draws a page for, in the order the pages come in, each set by its story. */
export const SHADCN_PAGES = [
  'button',
  'badge',
  'input',
  'textarea',
  'label',
  'checkbox',
  'switch',
  'toggle',
  'radio-group',
  'toggle-group',
  'slider',
  'progress',
  'accordion',
  'tabs',
  'collapsible',
  'tooltip',
  'popover',
  'hover-card',
  'dropdown-menu',
  'select',
  'dialog',
  'sheet',
  'avatar',
  'alert',
  'card',
  'item',
  'empty',
  'field',
  'input-group',
  'button-group',
  'breadcrumb',
  'pagination',
  'table',
  'spinner',
  'kbd',
  'separator',
  'skeleton'
]
