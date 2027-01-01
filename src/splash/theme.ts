import {
  applyPageTheme,
  readStoredTheme,
  readThemeCanvas,
  resolveAppTheme
} from '@/app/settings/theme'

// The splash's stylesheet builds with this script, and each page inlines both.
import './style.css'

// Runs inline in each page's head, before anything paints (`vite/boot-splash`), so the splash and
// the page start in the theme the page will take.
const theme = resolveAppTheme(readStoredTheme(), matchMedia('(prefers-color-scheme: dark)').matches)
applyPageTheme(theme)
// A theme of the person's own starts on its own canvas; the stylesheet has the built-in ones.
const canvas = readThemeCanvas(theme)
if (canvas) document.documentElement.style.setProperty('--loader-bg', canvas)
