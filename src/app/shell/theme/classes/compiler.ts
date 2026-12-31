/**
 * Builds the CSS for classes a theme names that the app may not have been built with: Tailwind's
 * compiler with the app's tokens, utilities, and variants, which load with the first theme that
 * restyles a component, since most sessions never use one.
 */
export async function loadThemeClassCompiler(): Promise<(classes: Iterable<string>) => string> {
  const [{ compile }, theme, utilities, tokens] = await Promise.all([
    import('tailwindcss'),
    import('tailwindcss/theme.css?raw'),
    import('tailwindcss/utilities.css?raw'),
    import('@open-pencil/theme/tokens.css?raw')
  ])
  const stylesheets: Readonly<Record<string, string | undefined>> = {
    'tailwindcss/theme.css': theme.default,
    'tailwindcss/utilities.css': utilities.default,
    tokens: tokens.default
  }
  // The app's stylesheet already defines the theme's values, custom properties, and keyframes;
  // referenced, they only shape the utilities built here. Enter and exit animations come from
  // `tw-animate-css` in the app's own stylesheet, which a theme can name but not add to.
  const compiler = await compile(
    [
      '@layer theme, base, components, utilities;',
      '@reference "tailwindcss/theme.css";',
      '@reference "tokens";',
      '@import "tailwindcss/utilities.css" layer(utilities);'
    ].join('\n'),
    {
      loadStylesheet: async (id, base) => {
        const content = stylesheets[id]
        if (content === undefined) throw new Error(`A theme cannot import ${id}`)
        return { path: id, base, content }
      }
    }
  )
  return (classes) => compiler.build([...classes])
}
