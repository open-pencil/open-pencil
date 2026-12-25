import type { LandingMessages } from './types'

export const de: LandingMessages = {
  hero: {
    title: 'Design ohne Lock‑in.',
    lede: 'Ein Open-Source-Design-Editor, der deine Figma-Dateien öffnet, auf deinem Rechner läuft und jede Ebene von dir oder deinem KI-Agenten steuern lässt.',
    open: 'Tour starten',
    download: 'Herunterladen',
    github: 'GitHub',
    productHunt: '#4 Produkt des Tages auf Product Hunt'
  },
  connect: {
    title: 'Designe aus Claude, ChatGPT oder deinem Coding-Agenten',
    detail:
      'Füge diese Adresse als Connector hinzu und bitte um ein Design. Kostenlos, ohne Konto.',
    guide: 'Einrichtung'
  },
  loading: 'Editor wird geladen',
  features: {
    figma: {
      title: 'Öffne, was du schon hast',
      detail:
        'OpenPencil liest .fig-Dateien direkt: Seiten, Komponenten, Instanzen, Variablen und Auto-Layout kommen als bearbeitbare Ebenen an, und du kannst wieder als .fig speichern. Auch Sketch-Dateien lassen sich öffnen, mit ihren Symbolen und gemeinsamen Stilen. Füge SVG ein oder öffne HTML und CSS, und auch daraus werden Ebenen, angeordnet wie im Browser.',
      hint: 'Das ist die Tour der App selbst, eine echte .fig-Datei. Öffne ein Kapitel in den Ebenen und klick dich durch.'
    },
    design: {
      title: 'Gestalten mit echten Werkzeugen',
      detail:
        'Auto-Layout, Constraints, Füllungen, Konturen, Effekte und Typografie, mit den Reglern dort, wo du sie erwartest. Komponenten haben Slots: Eine Instanz behält das Design und bringt ihren eigenen Inhalt mit. Alles lässt sich rückgängig machen, und nichts wartet auf einen Server.',
      hint: 'Fahre über das ausgewählte Cover und zieh an einer Ecke, um sie abzurunden. Die anderen Player bringen ihr eigenes Cover über den Artwork-Slot mit.'
    },
    board: {
      title: 'Planen auf Boards',
      detail:
        'Boards bringen die Haftnotizen, Formen, Verbinder und Abschnitte von FigJam und öffnen und speichern die .jam-Dateien, die Figma liest. Füge ein Mermaid-Flussdiagramm ein oder öffne ein draw.io-Diagramm, und es wird zu Formen, die du verschieben kannst; Agenten skizzieren Boards mit denselben Werkzeugen.',
      hint: 'Zieh eine Haftnotiz oder eine Form: Ihre Verbinder folgen. Wähle ein Werkzeug in der Werkzeugleiste, um eigene hinzuzufügen.'
    },
    interactive: {
      title: 'Komponenten, die funktionieren',
      detail:
        'Gib einer Komponente ein Verhalten, etwa Schalter, Schieberegler, Tabs, Textfeld, Auswahlliste, Popover oder Dialog, und die Vorschau führt sie als echtes Reka-UI-Steuerelement aus. Varianten werden zu ihren Zuständen, und dieselben Komponenten lassen sich mit klickbaren Steuerelementen nach Storybook exportieren.',
      hint: 'Diese Leinwand ist in der Vorschau: Drück auf Play, zieh den Fortschrittsbalken, schalte Zufallswiedergabe um. Verlasse die Vorschau zum Bearbeiten.'
    },
    tokens: {
      title: 'Variablen sind Design-Tokens',
      detail:
        'Farben, Abstände, Schrift, Easings und Dauern liegen in Sammlungen mit Modi und werden als Tokens bearbeitet. Exportierter Code schreibt gebundene Werte als CSS-Custom-Properties, sodass der Code dieselben Namen verwendet wie das Design.',
      hint: 'Jeder Player liest die Theme-Sammlung in seinem eigenen Modus. Ändere den Wert eines Tokens, und beide folgen.'
    },
    shaders: {
      title: 'Füllungen, die sich bewegen',
      detail:
        'Ein Shader ist eine Füllung wie jede andere: Wähle ihn in der Füllungsauswahl, stapel Effekte, stell ihre Regler ein oder füge ein Preset von shaders.com ein. Als Effekt hinzugefügt, filtert ein Shader die Ebene und alles darin. Dateien behalten ein Standbild davon, damit sie überall öffnen, und die Vorschau spielt ihn ab.',
      hint: 'Diese Leinwand ist in der Vorschau, deshalb bewegen sich die Shader. Verlasse die Vorschau, wähle ein Quadrat und öffne seine Füllung.'
    },
    slides: {
      title: 'Präsentieren und animieren',
      detail:
        'Auch Präsentationen sind Dokumente: Figma-Slides-Dateien lassen sich öffnen, bearbeiten und speichern, mit Sprechernotizen, Übergängen, Builds und einem Referentenfenster. Jeder Frame bekommt eine Motion-Zeitleiste mit Keyframes und Figmas Presets, exportiert als CSS-Keyframes oder als Motion-Code für React und Vue.',
      hint: 'Wähle eine Folie im Filmstreifen und verschiebe oder bearbeite dann alles darauf.'
    },
    linting: {
      title: 'Linting',
      detail:
        'OpenPencil prüft das Design, während du arbeitest: Kontrast, zu kleine Schrift, Standardnamen, versteckte und leere Ebenen, überflüssige Gruppen. Probleme werden auf der Arbeitsfläche markiert, viele lassen sich mit einem Klick beheben, und dieselben Regeln laufen in der CLI und für Agenten.',
      hint: 'Klicke auf eine Markierung auf der Arbeitsfläche oder wende eine Korrektur aus der Liste an.'
    },
    ai: {
      title: 'Gestalten mit KI, mit deinen Schlüsseln',
      detail:
        'Beschreibe in normaler Sprache, was du willst: Der Agent bearbeitet das Dokument mit denselben Werkzeugen wie du und zeigt seine Arbeit schon während des Streamings auf der Arbeitsfläche. Verbinde einen beliebigen Anbieter mit deinem eigenen Schlüssel oder nutze den Coding-Agenten, den du ohnehin verwendest.',
      hint: 'Ein aufgezeichneter Durchgang läuft durch die echte Agentenschleife. Sieh zu, wie die Arbeitsfläche beim Streamen entsteht.'
    },
    collab: {
      title: 'Gemeinsam arbeiten, mit Menschen und Agenten',
      detail:
        'Teile einen Link, und alle bearbeiten dasselbe Dokument, Peer-to-Peer, mit Live-Cursorn, Folgemodus, an Ebenen gehefteten Kommentaren und Sprachanrufen. KI-Agenten kommen genauso dazu: Alle im Raum sehen zu, wie sie bauen, während sie streamen.',
      hint: 'Beide Bildschirme gehören dir. Zieh auf einem eine Ebene und sieh zu, wie sie sich auf dem anderen bewegt; dann frag den Agenten.'
    },
    code: {
      title: 'Vom Design zum Code',
      detail:
        'Jede Auswahl ist eine Vue- oder React-Komponente mit Varianten als Props und Reka UI oder Radix hinter den interaktiven, oder HTML, Tailwind und Design-JSX mit Variablen als Tokens. Komponenten werden als Storybook-Stories exportiert, und Design-JSX bleibt mit der Leinwand verbunden: Bearbeite es, und die Leinwand folgt.',
      hint: 'Wechsle zu React, HTML oder Design-JSX oder wähle eine andere Ebene.'
    },
    script: {
      title: 'Alles per Skript',
      detail:
        'Die openpencil-CLI arbeitet mit einer Datei, ohne dass die App läuft, oder steuert die geöffnete App. Untersuche ein Dokument, frage es mit XPath ab, prüfe es mit dem Linter, exportiere es oder führe mit eval Figma-Plugin-Code darauf aus. Der MCP-Server gibt Agenten dieselben Möglichkeiten über stdio oder HTTP.',
      hint: 'Führe einen Befehl aus und beobachte die Arbeitsfläche.'
    },
    sdk: {
      title: 'Bau es in dein eigenes Produkt ein',
      detail:
        'OpenPencil ist ebenso Werkzeugkasten wie App: eine Framework-unabhängige Engine, ein Headless-Vue-SDK und eigene Pakete für Szenengraph und Dateiformate. Bette eine Arbeitsfläche in dein Produkt ein, rendere und prüfe Designs in der CI oder baue einen anderen Editor auf derselben Engine. Jede Arbeitsfläche auf dieser Seite ist dieses SDK, eingebettet in eine Dokumentationsseite.',
      hint: 'Der Code neben der Arbeitsfläche ist alles, was man zum Einbinden braucht.'
    }
  },
  agents: {
    heading: 'Funktioniert mit',
    rest: 'und jedem MCP-Client'
  },
  commands: {
    cli: '{count} Befehle',
    mcp: '{count} MCP-Tools',
    mcpDetail:
      'Erstellen, gestalten, anordnen, untersuchen und exportieren. Jedes davon steht auch dem integrierten Agenten zur Verfügung.'
  },
  ownership: {
    title: 'Deine Dateien bleiben deine',
    items: [
      {
        title: 'Lokal zuerst',
        detail:
          'Dokumente sind Dateien auf deiner Festplatte. Kein Konto, kein Server, kein Internet nötig.'
      },
      {
        title: 'Dein Speicher',
        detail: 'Synchronisiere bei Bedarf über deinen eigenen S3-kompatiblen Bucket.'
      },
      {
        title: 'Offene Formate',
        detail:
          'Öffnet .fig-, Sketch- und .pen-Dateien. Export nach .fig, PDF, PPTX, SVG, HTML und JSX. Ein Wechsel ist jederzeit möglich.'
      },
      {
        title: 'MIT-lizenziert',
        detail: 'Der Editor, die Rendering-Engine, der .fig-Codec und die CLI.'
      }
    ]
  },
  roadmap: {
    title: 'Roadmap',
    more: 'Vollständige Roadmap',
    shipped: {
      label: 'Erschienen',
      entries: [
        { title: 'OpenPencil Cloud, auch selbst gehostet' },
        { title: 'Boards wie in FigJam' },
        { title: 'Webseiten per URL als Ebenen' },
        { title: 'Agent Skills und Subagenten' },
        { title: 'Variablen mit Formeln' },
        { title: 'Variable Schriften, Material Symbols und SF Symbols' },
        { title: 'Glas, progressive Unschärfe, Rauschen und Textur' },
        { title: 'Bildanpassungen' },
        { title: 'Das Skalierungswerkzeug' },
        { title: 'Eine schnellere Arbeitsfläche, auch auf riesigen Seiten' },
        { title: 'Kommentare und Sprachanrufe in geteilten Räumen' },
        { title: 'Interaktive Komponenten und Vorschau' },
        { title: 'Linting mit Korrekturen per Klick' },
        { title: 'Präsentationen, kompatibel mit Figma Slides' },
        { title: 'Specs: Markdown-Dokumentation auf der Arbeitsfläche' },
        { title: 'Motion-Zeitleisten wie in Figma' },
        { title: 'Sketch-Dateien' },
        { title: 'Display-P3-Farben' },
        { title: 'Mesh-Verläufe und Shader-Effekte' },
        { title: 'Bibliotheken in der Cloud und aus der Community' },
        { title: 'ChatGPT, Claude und Grok mit der Cloud verbunden' },
        { title: 'Editor und geteilte Dokumente, eingebettet in deine Website' },
        { title: 'Eine Minimap der Arbeitsfläche' },
        { title: 'Lottie-Import und -Export' },
        { title: 'Design-Systeme aus DESIGN.md' },
        { title: 'Planmodus für die KI' },
        { title: 'Bilder und Icons aus der Cloud oder deinem ChatGPT-Abo' },
        { title: 'Ein Komponenten-Browser' },
        { title: 'Bibliotheken als Dateien' },
        { title: 'Relative Größen und calc()' },
        { title: 'Neigung' },
        { title: 'Suchen und ersetzen' }
      ]
    },
    now: {
      label: 'Jetzt',
      entries: [
        {
          title: 'Figma-Treue',
          detail:
            'Auf dem Weg zur vollen Kompatibilität: .fig-Dateien öffnen, rendern und speichern wie in Figma.'
        },
        {
          title: 'Ein schnellerer Renderer',
          detail: 'In Rust geschrieben, für die größten Dateien.'
        },
        {
          title: 'Themes und ein moderneres Aussehen',
          detail: 'Eine überarbeitete Oberfläche, mit Themes zur Auswahl.'
        },
        {
          title: 'Agenten, die wie Designer arbeiten',
          detail:
            'Ein Ort, um Referenzen zu sammeln, Varianten nebeneinander zu entwerfen, zu vergleichen und zu verfeinern.'
        },
        {
          title: 'Webhooks',
          detail:
            'Ereignisse zu Arbeitsbereichen, Dokumenten, Kommentaren und Versionen, an deine eigenen Dienste.'
        },
        {
          title: 'Referenzen für Agenten',
          detail: 'Referenzen und weiterer Kontext für Agenten, bezahlt mit Cloud-Guthaben.'
        },
        {
          title: 'Vorlagen für Präsentationen',
          detail:
            'Vorlagen und Themes für Präsentationen, und live in einem Cloud-Raum präsentieren.'
        },
        {
          title: 'Websites importieren',
          detail: 'Seiten aus einer URL näher am Browser, in mehreren Fenstergrößen.'
        }
      ]
    },
    next: {
      label: 'Als Nächstes',
      leads: [],
      entries: [
        {
          title: 'Komponenten aus React und Vue',
          detail:
            'Komponenten direkt aus React- und Vue-Projekten importieren, ansehen und bearbeiten.'
        },
        {
          title: 'Design-Versionen und Git',
          detail: 'Strukturierte Diffs von Designänderungen, mit Branches und Merges in Git.'
        },
        {
          title: 'Single Sign-on',
          detail: 'OIDC und SSO für Teams, mit Dienstkonten.'
        },
        {
          title: 'Projekte und Ordner',
          detail:
            'Große Projekte, Komponentenbibliotheken und Cloud-Arbeitsbereiche ordnen, mit Vorlagen und Suche.'
        },
        {
          title: 'Eine Begleit-App für iOS',
          detail:
            'Dokumente öffnen und präsentieren, einem Raum folgen, auf Kommentare antworten und Benachrichtigungen erhalten.'
        }
      ]
    },
    later: {
      label: 'Später',
      entries: [
        {
          title: 'Der Editor auf Smartphones und Tablets',
          detail: 'Der Editor selbst auf Android und iPadOS, dazu die Begleit-App für Android.'
        },
        {
          title: 'Verwaltete Design-Systeme',
          detail: 'Vorschlagen, prüfen, veröffentlichen und migrieren.'
        },
        {
          title: 'Erweitertes Prototyping',
          detail: 'Abläufe zwischen Screens, Zustand und Logik, bis der Prototyp deine App ist.'
        },
        {
          title: 'Svelte-Unterstützung',
          detail: 'Svelte-Komponenten, neben React und Vue.'
        },
        {
          title: '3D-Animation',
          detail: 'Ebenen, die sich auf der Zeitleiste in 3D bewegen und drehen.'
        }
      ]
    }
  },
  cloud: {
    badge: 'Jetzt verfügbar',
    title: 'OpenPencil Cloud',
    lede: 'Der Design-Arbeitsbereich deines Teams, für dich gehostet. Alle bearbeiten dieselben Dateien live, teilen sie per Link und gestalten mit KI, bezahlt aus den Credits des Plans, ohne etwas zu installieren oder zu betreiben. Starte kostenlos mit 300 MB und exportiere deine Dateien jederzeit als .fig.',
    signUp: 'OpenPencil Cloud ausprobieren',
    plans: 'Pläne ansehen',
    community: 'Community-Dateien ansehen',
    features: [
      {
        title: 'Team-Sync in Echtzeit',
        detail: 'Jede Änderung erreicht jedes Teammitglied sofort, auf jedem Gerät.'
      },
      {
        title: 'Links teilen und kommentieren',
        detail:
          'Schick einen Link zur Prüfung eines Designs und diskutiere direkt auf der Arbeitsfläche.'
      },
      {
        title: 'Versionsverlauf',
        detail:
          'Benannte Versionen und automatische Sicherungen ansehen, wiederherstellen oder kopieren.'
      },
      {
        title: 'KI aus deinem Plan',
        detail:
          'Agenten, die mit dir gestalten, bezahlt aus den Credits deines Plans, ohne API-Schlüssel.'
      },
      {
        title: 'Selbst hosten',
        detail:
          'Betreibe denselben Server auf deiner eigenen Infrastruktur, unter der Apache License 2.0.'
      }
    ]
  },
  faq: {
    title: 'Fragen',
    items: [
      {
        question: 'Kann es Figma ersetzen?',
        answer:
          'Für das Gestalten von Oberflächen: ja. Frames, Auto-Layout, Komponenten, Variablen, Boards, Präsentationen und Motion funktionieren wie in Figma, und .fig-Dateien öffnen und speichern in beide Richtungen, sodass du ein Projekt nach dem anderen umziehen kannst; auch Sketch-Dateien lassen sich öffnen. Komponenten laufen als funktionierende Steuerelemente, Overlays öffnen sich und Zeitleisten spielen in der Vorschau; umfassendere Prototyp-Abläufe stehen auf der Roadmap.',
        more: 'Von Figma umsteigen'
      },
      {
        question: 'Ist es kostenlos?',
        answer:
          'Die App ist kostenlos und Open Source unter der MIT-Lizenz, ohne Konto und ohne Testphase. OpenPencil Cloud ist optional: Sie startet kostenlos mit 300 MB, und bezahlte Pläne bringen mehr Speicher und KI-Guthaben.',
        more: 'Pläne ansehen'
      },
      {
        question: 'Brauche ich einen API-Schlüssel oder KI-Guthaben?',
        answer:
          'Nicht, wenn du schon für einen Agenten bezahlst. Claude Code, Codex, Cursor und andere MCP-Clients steuern OpenPencil mit dem Abo, das du hast, und OpenPencil berechnet nichts. Der eingebaute Chat nimmt deinen eigenen Schlüssel von einem beliebigen Anbieter oder Guthaben aus einem Cloud-Plan.',
        more: 'Modelle und Anbieter'
      },
      {
        question:
          'Kann ich es mit Claude oder ChatGPT statt ihrer eigenen Design-Werkzeuge nutzen?',
        answer:
          'Ja. Füge die Cloud-Adresse als Connector hinzu, und der Assistent gestaltet auf einer echten Arbeitsfläche: Was er erstellt, sind bearbeitbare Ebenen, die du von Hand ändern, als Datei behalten und nach .fig, Code oder PDF exportieren kannst.',
        more: 'Agenten verbinden'
      },
      {
        question: 'Wo landen meine Dateien?',
        answer:
          'Nirgendwo, außer du entscheidest es. Dokumente sind Dateien auf deinem Datenträger. Ein ohne Konto gekoppelter Agent bearbeitet das Dokument, das in deinem Browser offen ist, und der Server behält kein Design. Dateien kommen nur in die Cloud, wenn du sie dort speicherst, und diesen Server kannst du selbst betreiben.',
        more: 'Datenschutz'
      },
      {
        question: 'Mit welchen Agenten funktioniert es?',
        answer:
          'Claude Code, Cursor, Windsurf, Codex, Gemini CLI und jeder andere MCP-Client, dazu ChatGPT, Claude und Grok über einen Connector. Sie bekommen dieselben Werkzeuge wie der eingebaute Agent.',
        more: 'Coding-Agenten'
      },
      {
        question: 'Wie kommt ein Design in meinen Code?',
        answer:
          'Wähle eine Ebene und kopiere sie als Vue- oder React-Komponente, als HTML, Tailwind oder Design-JSX, mit Variablen als CSS-Custom-Properties. Komponenten werden als Storybook-Stories exportiert, und die CLI exportiert denselben Code in der CI.',
        more: 'Exportieren'
      },
      {
        question: 'Wo läuft es?',
        answer:
          'Als Desktop-App unter macOS, Windows und Linux und in jedem aktuellen Browser, ohne Installation.',
        more: 'Herunterladen'
      },
      {
        question: 'Wie schneidet es im Vergleich zu Penpot, Paper oder pen.dev ab?',
        answer:
          'Zu jedem gibt es eine eigene Seite, geschrieben nach dem, was die Werkzeuge heute können, auch dort, wo sie vorn liegen.',
        more: 'Vergleiche'
      }
    ]
  },
  closing: {
    title: 'Nimm deine Designs mit.',
    download: 'OpenPencil herunterladen',
    docs: 'Dokumentation lesen',
    cloud: 'OpenPencil Cloud ausprobieren'
  },
  clipboard: {
    copy: 'Kopieren',
    copied: 'Kopiert'
  },
  stage: {
    activate: 'Live ausprobieren',
    terminal: {
      tree: 'Ebenenbaum',
      restyle: 'Akzent umfärben',
      addPlayer: 'Player hinzufügen',
      selection: 'Auswahl',
      export: 'Tailwind-Export'
    },
    ai: {
      recorded: 'Aufgezeichneter Durchgang',
      play: 'Abspielen',
      replay: 'Erneut abspielen',
      request: 'Füge neben dem Player eine Warteschlange „Up next“ hinzu.',
      reasoning:
        'Der Player steht allein im Hero-Rahmen, der seine Kinder in einer Reihe anordnet, also landet eine dort hinzugefügte Karte direkt daneben. Ich binde Hintergrund, Radius und Textfarben der Karte an die Theme-Variablen, die auch der Player nutzt, damit sie mit ihm zwischen Dunkel und Hell wechselt, und liste drei Titel auf, jeweils mit kleinem Cover, Titel und Interpret.',
      reply:
        'Neben dem Player gibt es jetzt eine Karte **Up next** mit drei Titeln. Farben und Radius kommen aus den Theme-Variablen, sie folgt dem Player also zwischen Dunkel und Hell.'
    },
    collab: {
      you: 'Du',
      yourScreen: 'Dein Bildschirm',
      theirScreen: 'Sams Bildschirm',
      askAgent: 'Agenten fragen'
    },
    sdk: {
      install: 'Installieren'
    }
  },
  download: {
    title: 'OpenPencil herunterladen',
    lede: 'Die Desktop-App für macOS, Windows und Linux. Kostenlos und quelloffen, ohne Anmeldung.',
    version: 'Version {version}, veröffentlicht am {date}',
    forPlatform: 'Für {platform} herunterladen',
    moreFiles: 'Weitere Downloads für {platform}',
    releaseNotes: 'Versionshinweise',
    yourSystem: 'Ihr System',
    arch: {
      appleSilicon: 'Apple Silicon',
      intel: 'Intel',
      x64: 'x64',
      arm: 'ARM'
    },
    formats: {
      dmg: 'Image-Datei',
      exe: 'Installationsprogramm',
      msi: 'Für verwaltete Installationen',
      appimage: 'Läuft auf den meisten Distributionen',
      deb: 'Debian, Ubuntu',
      rpm: 'Fedora, openSUSE'
    },
    requirements: 'Systemanforderungen',
    allTitle: 'Alle Downloads',
    checksums: 'SHA-256-Prüfsummen',
    onGitHub: 'Release auf GitHub',
    unavailable:
      'Die Liste der Downloads konnte nicht geladen werden. Alle Dateien finden Sie auf der Release-Seite auf GitHub.',
    others: {
      title: 'Weitere Wege',
      homebrew: {
        title: 'Homebrew',
        detail:
          'Die signierte macOS-App aus dem offiziellen Cask. Homebrew prüft jedes Update, daher kann es etwas später ankommen als hier.'
      },
      web: {
        title: 'Im Browser',
        detail: 'Derselbe Editor unter cloud.openpencil.dev, ohne Installation.',
        action: 'Web-App öffnen'
      },
      cli: {
        title: 'Kommandozeile',
        detail:
          '.fig-Dateien untersuchen, exportieren, prüfen und skripten, ohne die App zu öffnen.'
      },
      source: {
        title: 'Aus dem Quellcode',
        detail: 'Bauen Sie die App selbst mit Bun und Rust.',
        action: 'Build-Anleitung'
      }
    },
    nightly: {
      badge: 'Nightly',
      title: 'Probieren Sie, was kommt',
      lede: 'Nightlies entstehen jede Nacht aus dem neuesten Code, sodass neue Funktionen ankommen, sobald sie fertig sind.',
      caveats: [
        'Eine Nightly hat keine Release-Tests durchlaufen und kann fehlerhaft sein; sichern Sie Ihre Arbeit.',
        'Haben Sie die App schon? Wählen Sie Nightly unter Einstellungen → Aktualisierungen → Update-Kanal, statt herunterzuladen.',
        'Eine Nightly aktualisiert sich auf den Build der nächsten Nacht. Wählen Sie dort Stabil, um zurückzukehren.'
      ],
      onGitHub: 'Neueste Nightly auf GitHub'
    }
  }
}
