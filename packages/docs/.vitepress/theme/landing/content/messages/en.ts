import type { LandingMessages } from './types'

export const en: LandingMessages = {
  hero: {
    title: 'Design without the lock‑in.',
    lede: 'An open-source design editor that opens your Figma files, runs on your machine, and lets you or your AI agent drive every layer.',
    open: 'Take the tour',
    download: 'Download',
    github: 'GitHub',
    productHunt: '#4 Product of the Day on Product Hunt'
  },
  connect: {
    title: 'Design from Claude, ChatGPT, or your coding agent',
    detail: 'Add this address as a connector, then ask for a design. Free, with no account.',
    guide: 'Setup guide'
  },
  loading: 'Loading editor',
  features: {
    figma: {
      title: 'Open what you already have',
      detail:
        'OpenPencil reads .fig files directly: pages, components, instances, variables, and auto layout arrive as editable layers, and you can save back to .fig. Sketch files open too, with their symbols and shared styles. Paste SVG or open HTML and CSS, and they become layers too, laid out as a browser lays them out.',
      hint: 'This is the app’s own tour, a real .fig file. Open a chapter in the layers and click around.'
    },
    design: {
      title: 'Design with real tools',
      detail:
        'Auto layout, constraints, fills, strokes, effects, and typography, with the controls where you expect them. Components take slots, so an instance keeps the design and brings its own content. Everything is undoable, and nothing waits on a server.',
      hint: 'Hover the selected cover and drag a corner to round it. The other players bring their own covers through the Artwork slot.'
    },
    board: {
      title: 'Plan on boards',
      detail:
        'Boards bring FigJam’s sticky notes, shapes, connectors, and sections, and open and save the .jam files Figma reads. Paste a Mermaid flowchart or open a draw.io diagram and it becomes shapes you can move, and agents sketch boards with the same tools.',
      hint: 'Drag a sticky note or a shape: its connectors follow. Pick a tool from the toolbar to add your own.'
    },
    interactive: {
      title: 'Components that work',
      detail:
        'Give a component a behaviour, such as a switch, slider, tabs, text field, select, popover, or dialog, and preview runs it as a real Reka UI control. Variants become its states, and the same components export to Storybook with controls you can click.',
      hint: 'This canvas is in preview: press play, drag the progress bar, toggle shuffle. Leave preview to edit.'
    },
    tokens: {
      title: 'Variables are design tokens',
      detail:
        'Colours, spacing, type, easings, and timings live in collections with modes and are edited as tokens. Exported code writes bound values as CSS custom properties, so the code uses the same names as the design.',
      hint: 'Each player reads the Theme collection in its own mode. Change a token’s value and both follow.'
    },
    shaders: {
      title: 'Fills that move',
      detail:
        'A shader is a fill like any other: pick one in the fill picker, stack effects, tune their sliders, or paste a preset from shaders.com. Add a shader as an effect and it filters the layer and everything inside it. Files keep a still of it, so they open anywhere, and preview plays it.',
      hint: 'This canvas is in preview, so the shaders move. Leave preview, select a square, and open its fill.'
    },
    slides: {
      title: 'Present and animate',
      detail:
        'Decks are documents too: Figma Slides files open, edit, and save, with speaker notes, transitions, builds, and a presenter’s window. Any frame takes a Motion timeline with keyframes and Figma’s presets, and it exports as CSS keyframes or as Motion code for React and Vue.',
      hint: 'Pick a slide in the filmstrip, then move or edit anything on it.'
    },
    linting: {
      title: 'Linting',
      detail:
        'OpenPencil checks the design as you work: contrast, text too small to read, default names, hidden and empty layers, stray groups. Problems are marked on the canvas, many come with a fix you apply in one click, and the same rules run in the CLI and for agents.',
      hint: 'Click a marker on the canvas, or apply a fix from the list.'
    },
    ai: {
      title: 'Design with AI, on your keys',
      detail:
        'Ask in plain language and the agent edits the document with the same tools you use, previewing its work on the canvas as it streams. Connect any provider with your own key, or bring the coding agent you already use.',
      hint: 'A recorded turn plays through the real agent loop. Watch the canvas build as it streams.'
    },
    collab: {
      title: 'Work together, with people and agents',
      detail:
        'Share a link and everyone edits the same document, peer to peer, with live cursors, follow mode, comments pinned to layers, and voice calls. AI agents join the same way: everyone in the room watches them build as they stream.',
      hint: 'Both screens are yours to use. Drag a layer on one and watch it move on the other, then ask the agent.'
    },
    code: {
      title: 'From design to code',
      detail:
        'Every selection is a Vue or React component, with variants as props and Reka UI or Radix behind the interactive ones, or HTML, Tailwind, and design JSX with variables written as tokens. Components export as Storybook stories, and design JSX stays linked to the canvas: edit it and the canvas follows.',
      hint: 'Switch to React, HTML, or design JSX, or select another layer.'
    },
    script: {
      title: 'Script everything',
      detail:
        'The openpencil CLI works on a file with no app running, or drives the app you have open. Inspect a document, query it with XPath, lint it, export it, or run Figma plugin code against it with eval. The MCP server gives agents the same reach over stdio or HTTP.',
      hint: 'Run a command and watch the canvas.'
    },
    sdk: {
      title: 'Build it into your own product',
      detail:
        'OpenPencil is a toolkit as much as an app: a framework-neutral engine, a headless Vue SDK, and separate packages for the scene graph and file formats. Embed a canvas in your product, render and check designs in CI, or build a different editor on the same engine. Every canvas on this page is that SDK running inside a documentation site.',
      hint: 'The code beside the canvas is all it takes to mount one.'
    }
  },
  agents: {
    heading: 'Works with',
    rest: 'and any MCP client'
  },
  commands: {
    cli: '{count} commands',
    mcp: '{count} MCP tools',
    mcpDetail:
      'Create, style, lay out, inspect, and export, each one also available to the built-in agent.'
  },
  ownership: {
    title: 'Your files stay yours',
    items: [
      {
        title: 'Local first',
        detail: 'Documents are files on your disk. No account, no server, no internet required.'
      },
      {
        title: 'Your storage',
        detail: 'Sync through your own S3-compatible bucket when you want it.'
      },
      {
        title: 'Open formats',
        detail:
          'Opens .fig, Sketch, and .pen files. Export to .fig, PDF, PPTX, SVG, HTML, and JSX. Leaving is always possible.'
      },
      {
        title: 'MIT licensed',
        detail: 'The editor, the rendering engine, the .fig codec, and the CLI.'
      }
    ]
  },
  roadmap: {
    title: 'Roadmap',
    more: 'Full roadmap',
    shipped: {
      label: 'Shipped',
      entries: [
        { title: 'OpenPencil Cloud, also self-hosted' },
        { title: 'FigJam-style boards' },
        { title: 'Web pages from a URL as layers' },
        { title: 'Agent Skills and subagents' },
        { title: 'Variable formulas' },
        { title: 'Variable fonts, Material Symbols, and SF Symbols' },
        { title: 'Glass, progressive blur, noise, and texture' },
        { title: 'Image adjustments' },
        { title: 'The Scale tool' },
        { title: 'A faster canvas, even on huge pages' },
        { title: 'Comments and voice calls in shared rooms' },
        { title: 'Interactive components and preview' },
        { title: 'Linting with one-click fixes' },
        { title: 'Slide decks, compatible with Figma Slides' },
        { title: 'Specs: Markdown documentation on the canvas' },
        { title: 'Motion timelines, as in Figma' },
        { title: 'Sketch files' },
        { title: 'Display P3 color' },
        { title: 'Mesh gradients and shader effects' },
        { title: 'Libraries on Cloud and from the community' },
        { title: 'ChatGPT, Claude, and Grok connected to Cloud' },
        { title: 'The editor and shared documents, embedded in your site' },
        { title: 'A canvas minimap' },
        { title: 'Lottie import and export' },
        { title: 'DESIGN.md design systems' },
        { title: 'Plan mode for the AI' },
        { title: 'Images and icons from Cloud or your ChatGPT plan' },
        { title: 'A component browser' },
        { title: 'Libraries as files' },
        { title: 'Relative sizes and calc()' },
        { title: 'Skew' },
        { title: 'Find and replace' }
      ]
    },
    now: {
      label: 'Now',
      entries: [
        {
          title: 'Figma fidelity',
          detail:
            'Toward full compatibility: .fig files that open, render, and save as they do in Figma.'
        },
        {
          title: 'A faster renderer',
          detail: 'Written in Rust, for the largest files.'
        },
        {
          title: 'Themes and a more modern look',
          detail: 'A refreshed interface, with themes to choose from.'
        },
        {
          title: 'Agents that work like designers',
          detail:
            'A space to collect references, draft alternatives side by side, compare, and refine.'
        },
        {
          title: 'Webhooks',
          detail: 'Workspace, document, comment, and version events, sent to your own services.'
        },
        {
          title: 'Design references for agents',
          detail: 'References and other context for agents, paid from Cloud credits.'
        },
        {
          title: 'Presentation templates',
          detail: 'Templates and themes for decks, and presenting live in a Cloud room.'
        },
        {
          title: 'Website import',
          detail: 'Pages from a URL drawn closer to the browser, at several window sizes.'
        }
      ]
    },
    next: {
      label: 'Next',
      leads: [],
      entries: [
        {
          title: 'Components from React and Vue',
          detail: 'Import, preview, and edit components straight from React and Vue projects.'
        },
        {
          title: 'Design versioning and Git',
          detail: 'Structured diffs of design changes, with branches and merges in Git.'
        },
        {
          title: 'Single sign-on',
          detail: 'OIDC and SSO for teams, with service accounts.'
        },
        {
          title: 'Projects and folders',
          detail:
            'Organize large projects, component libraries, and Cloud workspaces, with templates and search.'
        },
        {
          title: 'An iOS companion app',
          detail:
            'Open and present documents, follow a room, reply to comments, and get notifications.'
        }
      ]
    },
    later: {
      label: 'Later',
      entries: [
        {
          title: 'The editor on phones and tablets',
          detail: 'The editor itself on Android and iPadOS, and the companion app on Android.'
        },
        {
          title: 'Governed design systems',
          detail: 'Propose, review, publish, and migrate.'
        },
        {
          title: 'Advanced prototyping',
          detail: 'Flows between screens, state, and logic, until the prototype is your app.'
        },
        {
          title: 'Svelte support',
          detail: 'Svelte components, beside React and Vue.'
        },
        {
          title: '3D animation',
          detail: 'Layers that move and turn in 3D on the timeline.'
        }
      ]
    }
  },
  cloud: {
    badge: 'Now open',
    title: 'OpenPencil Cloud',
    lede: 'Your team’s design workspace, hosted for you. Everyone edits the same files live, shares them with a link, and designs with AI paid from the plan’s credits, with nothing to install or run. Start free with 300 MB, and export your files as .fig whenever you like.',
    signUp: 'Try OpenPencil Cloud',
    plans: 'See plans',
    community: 'Browse community files',
    features: [
      {
        title: 'Real-time team sync',
        detail: 'Every change reaches every teammate as it happens, on any device.'
      },
      {
        title: 'Share links and comments',
        detail: 'Send a link to review a design and discuss it right on the canvas.'
      },
      {
        title: 'Version history',
        detail: 'Named versions and autosaves to look at, restore, or copy.'
      },
      {
        title: 'AI from your plan',
        detail:
          'Agents that design with you, paid from your plan’s credits, with no API keys to manage.'
      },
      {
        title: 'Self-host it',
        detail: 'Run the same server on your own infrastructure, under the Apache License 2.0.'
      }
    ]
  },
  faq: {
    title: 'Questions',
    items: [
      {
        question: 'Can it replace Figma?',
        answer:
          'For designing interfaces, yes: frames, auto layout, components, variables, boards, slides, and motion work as they do in Figma, and .fig files open and save both ways, so you can move one project at a time; Sketch files open too. Components run as working controls, overlays open, and timelines play in preview; fuller prototype flows are on the roadmap.',
        more: 'Coming from Figma'
      },
      {
        question: 'Is it free?',
        answer:
          'The app is free and open source under the MIT license, with no account and no trial. OpenPencil Cloud is optional: it starts free with 300 MB, and paid plans add storage and AI credits.',
        more: 'See plans'
      },
      {
        question: 'Do I need an API key or AI credits?',
        answer:
          'Not if you already pay for an agent. Claude Code, Codex, Cursor, and other MCP clients drive OpenPencil on the subscription you have, and OpenPencil meters nothing. The built-in chat takes your own key from any provider, or credits from a Cloud plan.',
        more: 'Models and providers'
      },
      {
        question: 'Can I use it with Claude or ChatGPT instead of their own design tools?',
        answer:
          'Yes. Add the Cloud address as a connector and the assistant designs on a real canvas: what it makes are editable layers you can change by hand, keep as a file, and export to .fig, code, or PDF.',
        more: 'Connect an agent'
      },
      {
        question: 'Where do my files go?',
        answer:
          'Nowhere, unless you choose. Documents are files on your disk. An agent paired without an account edits the document open in your browser, and the server keeps no design. Files reach Cloud only when you save them there, and you can host that server yourself.',
        more: 'Privacy'
      },
      {
        question: 'Which agents does it work with?',
        answer:
          'Claude Code, Cursor, Windsurf, Codex, Gemini CLI, and any other MCP client, plus ChatGPT, Claude, and Grok through a connector. They get the same tools as the built-in agent.',
        more: 'Coding agents'
      },
      {
        question: 'How does a design reach my code?',
        answer:
          'Select a layer and copy it as a Vue or React component, HTML, Tailwind, or design JSX, with variables written as CSS custom properties. Components export as Storybook stories, and the CLI exports the same code in CI.',
        more: 'Exporting'
      },
      {
        question: 'Where does it run?',
        answer:
          'As a desktop app on macOS, Windows, and Linux, and in any current browser with nothing to install.',
        more: 'Download'
      },
      {
        question: 'How does it compare with Penpot, Paper, or pen.dev?',
        answer:
          'Each has a page of its own, written from what the tools do today, including where they are ahead.',
        more: 'Comparisons'
      }
    ]
  },
  closing: {
    title: 'Take your designs with you.',
    download: 'Download OpenPencil',
    docs: 'Read the docs',
    cloud: 'Try OpenPencil Cloud'
  },
  clipboard: {
    copy: 'Copy',
    copied: 'Copied'
  },
  stage: {
    activate: 'Try it live',
    terminal: {
      tree: 'Layer tree',
      restyle: 'Recolor the accent',
      addPlayer: 'Add a player',
      selection: 'Selection',
      export: 'Tailwind export'
    },
    ai: {
      recorded: 'Recorded turn',
      play: 'Play',
      replay: 'Replay',
      request: 'Add an Up next queue beside the player.',
      reasoning:
        'The player sits alone in the hero frame, which lays its children out in a row, so a card added there lands right beside it. I’ll bind the card’s background, radius, and text colors to the Theme variables the player uses, so it switches between dark and light with it, and list three tracks, each with a small cover, a title, and an artist.',
      reply:
        'Added an **Up next** card beside the player with three tracks. Its colors and radius come from the Theme variables, so it follows the player between dark and light.'
    },
    collab: {
      you: 'You',
      yourScreen: 'Your screen',
      theirScreen: 'Sam’s screen',
      askAgent: 'Ask the agent'
    },
    sdk: {
      install: 'Install'
    }
  },
  download: {
    title: 'Download OpenPencil',
    lede: 'The desktop app for macOS, Windows, and Linux. Free and open source, with nothing to sign up for.',
    version: 'Version {version}, released {date}',
    forPlatform: 'Download for {platform}',
    moreFiles: 'More downloads for {platform}',
    releaseNotes: 'Release notes',
    yourSystem: 'Your system',
    arch: {
      appleSilicon: 'Apple Silicon',
      intel: 'Intel',
      x64: 'x64',
      arm: 'ARM'
    },
    formats: {
      dmg: 'Disk image',
      exe: 'Installer',
      msi: 'For managed installs',
      appimage: 'Runs on most distributions',
      deb: 'Debian, Ubuntu',
      rpm: 'Fedora, openSUSE'
    },
    requirements: 'System requirements',
    allTitle: 'All downloads',
    checksums: 'SHA-256 checksums',
    onGitHub: 'Release on GitHub',
    unavailable:
      'The list of downloads could not be loaded. Every file is on the releases page on GitHub.',
    others: {
      title: 'Other ways to get it',
      homebrew: {
        title: 'Homebrew',
        detail:
          'The signed macOS app from the official cask. Homebrew reviews each update, so it can arrive a little later than here.'
      },
      web: {
        title: 'In the browser',
        detail: 'The same editor at cloud.openpencil.dev, with nothing to install.',
        action: 'Open the web app'
      },
      cli: {
        title: 'Command line',
        detail: 'Inspect, export, lint, and script .fig files without opening the app.'
      },
      source: {
        title: 'From source',
        detail: 'Build the app yourself with Bun and Rust.',
        action: 'Build instructions'
      }
    },
    nightly: {
      badge: 'Nightly',
      title: 'Try what’s next',
      lede: 'Nightlies are built every night from the newest code, so new features arrive as soon as they land.',
      caveats: [
        'A nightly has not been through release testing and can break; keep your work backed up.',
        'Already have the app? Choose Nightly under Settings → Updates → Update channel instead of downloading.',
        'A nightly updates to the next night’s build. To go back, choose Stable there.'
      ],
      onGitHub: 'Latest nightly on GitHub'
    }
  }
}
