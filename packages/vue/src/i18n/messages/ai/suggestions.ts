/**
 * Example requests an empty chat offers. Each `…Prompt` is sent to the model as written, so a
 * translation is a request a person would type in that language, with names and details that
 * read naturally there.
 */
export const suggestionMessageDefaults = {
  heading: 'Example requests',
  allExamples: 'All examples',
  screensGroup: 'Screens',
  componentsGroup: 'Components',
  graphicsGroup: 'Graphics',
  planningGroup: 'Planning',
  reviewGroup: 'Review',
  adaptGroup: 'Adapt',
  handoffGroup: 'Handoff',
  landingPageTitle: 'Landing page',
  landingPagePrompt:
    'Design a landing page for a specialty coffee subscription: a hero, three benefits with icons, two pricing plans, and a footer. Warm colors and bold sans-serif headlines.',
  mobileAppTitle: 'Mobile app screens',
  mobileAppPrompt:
    'Design three mobile screens for a habit tracker: today’s habits, a weekly progress chart, and an add-habit form. Dark theme with one accent color.',
  dashboardTitle: 'Dashboard',
  dashboardPrompt:
    'Design an analytics dashboard for an online store: KPI cards for revenue and orders, a sales line chart, and a table of top products.',
  workingControlsTitle: 'Working controls',
  workingControlsPrompt:
    'Build a settings card with working controls I can try in preview: a notifications switch, a volume slider, and a “Send me a weekly summary” checkbox.',
  themeModesTitle: 'Light and dark modes',
  themeModesPrompt:
    'Create color and spacing variables with light and dark modes, then build a card and a button that use them, shown in both modes.',
  buttonVariantsTitle: 'Component with variants',
  buttonVariantsPrompt:
    'Create a button component with primary, secondary, and ghost variants, each in default, hover, and disabled states.',
  logoTitle: 'Logo',
  logoPrompt:
    'Draw a minimal vector logo for a bakery called Crumb: a simple mark next to the wordmark, in three color versions.',
  motionTitle: 'Animation',
  motionPrompt:
    'Design an onboarding card and animate it: the illustration fades in, then the title and the button slide up one after the other.',
  posterTitle: 'Poster',
  posterPrompt:
    'Make a 1080 × 1350 poster for a jazz night at the Blue Room on March 14, with bold typography and a rich gradient background.',
  specTitle: 'Spec',
  specPrompt:
    'Write a spec for a sign-up flow: goals, the screens involved, edge cases, and open questions.',
  iconSetTitle: 'Icon set',
  iconSetPrompt:
    'Draw a set of six line icons for a weather app: sun, cloud, rain, snow, wind, and storm, in one consistent style.',
  wireframesTitle: 'Wireframes',
  wireframesPrompt:
    'Sketch low-fidelity wireframes for a recipe app: home feed, recipe page, and shopping list.',
  reviewPageTitle: 'Find and fix inconsistencies',
  reviewPagePrompt:
    'Check this page for inconsistent spacing, colors, and text sizes, and fix what you find.',
  darkVersionTitle: 'Dark version',
  darkVersionPrompt: 'Make a dark version of this page next to the original.',
  phoneVersionTitle: 'Phone version',
  phoneVersionPrompt: 'Adapt this page to a 390 px wide phone screen, next to the original.',
  makeComponentsTitle: 'Reusable components',
  makeComponentsPrompt:
    'Find the repeated elements on this page and turn them into reusable components.',
  writeCodeTitle: 'Design to code',
  writeCodePrompt: 'Write this page as a React component with Tailwind classes.',
  translateTitle: 'Translate the design',
  translatePrompt:
    'Translate all the text on this page into Spanish and fix anything that no longer fits.',
  renameLayersTitle: 'Name the layers',
  renameLayersPrompt: 'Give the layers on this page clear, consistent names.',
  leaveCommentsTitle: 'Design feedback',
  leaveCommentsPrompt:
    'Review this page like a senior designer and leave comments on what to improve.',
  colorVariablesTitle: 'Colors to variables',
  colorVariablesPrompt:
    'Turn the colors used on this page into variables and bind the layers to them.',
  flowchartTitle: 'Flowchart',
  flowchartPrompt:
    'Draw a flowchart of an online checkout: cart, shipping, payment, review, and confirmation, with a failed payment looping back to payment.',
  brainstormTitle: 'Brainstorm',
  brainstormPrompt:
    'Set up a brainstorm board on how to improve onboarding: a few themed groups of sticky notes with starter ideas.',
  retrospectiveTitle: 'Retrospective',
  retrospectivePrompt:
    'Set up a sprint retrospective board with columns for what went well, what didn’t, and action items.',
  siteMapTitle: 'Site map',
  siteMapPrompt: 'Map the site structure of a small online bookstore as a tree diagram.',
  pitchDeckTitle: 'Pitch deck',
  pitchDeckPrompt:
    'Make a 6-slide pitch deck for a bike-sharing startup: problem, solution, market, business model, traction, and the ask.',
  lessonTitle: 'Lesson',
  lessonPrompt:
    'Make a 5-slide lesson on how photosynthesis works, with a simple diagram on each slide.',
  quarterlyReportTitle: 'Quarterly report',
  quarterlyReportPrompt:
    'Make a quarterly report deck: highlights, a revenue chart, key wins, and next steps.'
}
