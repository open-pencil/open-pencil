---
title: Exportieren
description: Dokumentinhalte als Bilder, PDF, PowerPoint, `.fig`, JSX, HTML oder Storybook-Stories exportieren, mit Richtlinien zur Schriftersetzung für Raster- und PDF-Ausgabe.
---

# Exportieren

Exportieren Sie Designs aus dem Terminal: Rasterbilder, Vektoren, PDF, bearbeitbares PowerPoint, Teile eines Dokuments als `.fig`, JSX-Code, HTML oder Storybook-Stories.

## Bildexport {#image-export}

```sh
openpencil export design.fig                           # PNG (Standard)
openpencil export design.fig -f jpg -s 2 -q 90        # JPG mit 2×, Qualität 90
openpencil export design.fig -f webp -s 3             # WEBP mit 3×
openpencil export design.fig -f svg                   # SVG-Vektor
openpencil export design.fig -f pdf                   # PDF
openpencil export design.fig -f pptx                  # bearbeitbares PowerPoint
openpencil export design.fig -f fig --page "Page 1"   # eine Seite als .fig exportieren
openpencil export design.fig -f fig --node 1:23        # einen Knoten als .fig exportieren
openpencil export design.fig -f html --css tailwind    # HTML-Fragment mit Tailwind-Klassen exportieren
openpencil export design.fig -f react --node 1:23      # eine Ebene als React-Komponente exportieren
```

Optionen:

- `-f` — Format: `png`, `jpg`, `webp`, `svg`, `pdf`, `pptx`, `jsx`, `html`, `vue`, `react`, `fig`, `storybook`
- `-s` — Exportmaßstab (Standard: `1`)
- `-q` — Qualität: `0`–`100` (nur JPG/WEBP)
- `-o` — Ausgabepfad
- `--page` — Seitenname, oder `--page-id` — Seiten-ID
- `--node` — ID eines bestimmten Knotens

## Richtlinie zur Schriftersetzung {#font-substitution-policy}

Für dateibasierte PNG-, JPG-, WEBP- und PDF-Exporte sowie für `openpencil convert` legen Sie fest, wie fehlende oder ersetzte Schriften behandelt werden:

```sh
openpencil export design.fig -f pdf --font-policy strict
openpencil export design.fig -f png --font-policy warn
openpencil export design.fig -f webp --font-policy allow
openpencil convert design.pen --font-policy strict
```

- `warn` (Standard) — meldet Ersetzungen und setzt den Export fort.
- `strict` — bricht mit einem Exit-Status ungleich null ab, wenn die Schriftvorbereitung die angeforderten Schnitte nicht originalgetreu auflösen kann.
- `allow` — exportiert ohne die zusätzliche Prüfung der Schrifttreue.

Führen Sie zuerst [`openpencil fonts`](/developers/cli/inspecting#font-diagnostics) aus, um die betroffenen Schnitte zu prüfen. Die Exportvorbereitung kann konfigurierte Schriftanbieter nutzen, daher kann ihr Ergebnis von der Offline-Diagnose der Datei abweichen.

`convert` lädt Schriften für `.pen`-, draw.io- und Mermaid-Dateien, die Layoutabsichten statt Größen speichern: Es legt sie vor dem Schreiben neu an und misst ihren Text in ihren eigenen Schriften, sodass `strict` den Befehl stoppt, bevor etwas geschrieben wird. Ein Mermaid-Flussdiagramm (`.mmd` oder `.mermaid`) wird beim Einlesen angelegt, sein Text in den Schriften gemessen, in denen es gezeichnet wird.

Diese Richtlinie gilt weder für Exporte aus der laufenden Anwendung noch für SVG-, PowerPoint-, JSX-, HTML- und `.fig`-Exporte. Sie prüft die Auflösung der Schriften, nicht die vollständige visuelle Übereinstimmung mit Figma.

## JSX-Export {#jsx-export}

Als JSX mit Tailwind-Utility-Klassen exportieren:

```sh
openpencil export design.fig -f tailwind-jsx    # oder: -f jsx --style tailwind
```

Ausgabe:

```html
<div className="flex flex-col gap-4 p-6 bg-white rounded-xl">
  <p className="text-2xl font-bold text-[#1D1B20]">Card Title</p>
  <p className="text-sm text-[#49454F]">Description text</p>
</div>
```

Mit `--style openpencil` steht außerdem das native JSX-Format zur Verfügung (siehe [JSX-Renderer](../jsx-renderer)).

## HTML-Export {#html-export}

Als HTML-Fragment exportieren, standardmäßig mit Inline-Stilen, oder mit Tailwind-Utility-Klassen:

```sh
openpencil export design.fig -f html
openpencil export design.fig -f html --css tailwind
```

Mit `--html standalone` entsteht ein im Browser öffnbares HTML-Dokument mit Reset-Stilen und einem Seiten-Wrapper. Eigenständiges HTML ist als brauchbare visuelle Übergabe und Code-Übergabe gedacht, nicht als pixelgenauer Ersatz für den Renderer:

```sh
openpencil export design.fig -f html --html standalone --css inline
openpencil export design.fig -f html --html standalone --css tailwind
openpencil export design.fig -f html --html standalone --css tailwind --assets external
```

Eigenständige Tailwind-Ausgabe wird während des Exports kompiliert und hängt nicht von der Browser-Laufzeit von Tailwind ab. `--assets external` schreibt CSS und extrahierte Bilddateien neben die HTML-Datei. `--fonts assets` löst zusammen mit externen Assets die erkannten Textschriften des SceneGraph über die in OpenPencil konfigurierten Webschrift-Anbieter auf und erzeugt lokale `@font-face`-Dateien.

Der HTML-Export ist im Dateimodus verfügbar.

### Motion im exportierten Code {#motion-in-exported-code}

HTML und Tailwind-JSX spielen die Motion-Zeitleiste eines Frames als CSS ab: Jede animierte Ebene erhält eine `animation` über die Dauer der Zeitleiste, die sich wiederholt, wenn die Zeitleiste in einer Schleife läuft, und pausiert ist, wenn sie nicht von selbst startet. Die `@keyframes`, auf die sie verweist, stehen im Stylesheet der eigenständigen Seite, in einem `<style>` vor einem Fragment oder in einem `<style>`-Element vor dem JSX. Verschiebungen, Drehungen und Skalierungen sind die Eigenschaften `translate`, `rotate` und `scale`; Deckkraft, Größe, Ecken, Innenabstände und Lücken, Füllungen und Effekte sind das CSS, mit dem die Ebene bei jedem Keyframe exportiert wird. Jeder Abschnitt folgt der Easing-Kurve seines Keyframes, eine Easing-Variable als ihr Token (`var(--ease-out, …)`); ein Abschnitt, den CSS so nicht abbilden kann, etwa ein Abschnitt einer Spur, der vom Keyframe einer anderen Spur auf derselben Eigenschaft geteilt wird, wird als Stützwerte geschrieben. Ein Vektor, dessen Formen eine einzige Vollfüllung und eine einzige Kontur teilen, animiert diese an seinem `<svg>`, von dem die Formen sie erben, und ein Pfad-Trim an einem Vektor oder einer Linie zeichnet einen Teil seiner Kontur wie die Arbeitsfläche: entlang seines Pfads gezogen und zentriert statt aus einem für die ganze Kontur gespeicherten Umriss, mit Strichen über eine Länge von 1, die eine Kontur mit eigenen Strichen als Maske übernimmt. Ein Text-Stagger bewegt jedes Stück (Zeichen, Wort oder Absatz) als eigenen Inline-Block ab seinem Schritt; ein Zeilen-Stagger bewegt den Text als ein Stück, da Zeilen erst feststehen, wenn die Seite den Text umbricht. 3D-Felder (Tiefe, Drehung um X und Y, Perspektive) werden nicht exportiert, da die Arbeitsfläche sie auch noch nicht zeichnet.

Auch der Aufbau einer Folie wird abgespielt. Der Schritt jeder Ebene (eine Überblendung oder ein Ein- bzw. Ausschieben von einer Seite) besteht aus eigenen Keyframes über die Dauer des Schritts: Ein Schritt, der beim Erscheinen der Folie abläuft, startet sofort, und einer, der auf die vortragende Person wartet, ist pausiert, bis ein Klick auf die Folie oder →, Leertaste oder Eingabetaste den nächsten Schritt startet. Der HTML-Export enthält für diese Klicks ein kleines Inline-Skript; Tailwind-JSX spielt nur den ersten Schritt ab.

Eine als Ganzes als eigenständige Seite exportierte Präsentation (`openpencil export deck.deck -f html --html standalone`) ist eine Seite, die sie vorführt: die nicht übersprungenen Folien, eine nach der anderen, an das Fenster angepasst, beginnend mit der Folie, die die Adresse nennt (`#3`). Ein Klick, →, Leertaste oder Eingabetaste spielt den nächsten Aufbauschritt der Folie ab oder wechselt mit dem Übergang der Folie weiter (Schieben, Bewegen, Ein- und Ausschieben oder Auflösen, mit der eingestellten Easing-Kurve; Smart Animate wird als Auflösen abgespielt); ← kehrt zur vorherigen Folie zurück, so wie sie endete. Ein Übergang „Nach Verzögerung“ wechselt von selbst weiter, und bei reduzierter Bewegung ist jeder Übergang ein harter Schnitt. Eine als Fragment exportierte Präsentation oder eine einzelne Folie besteht aus den Folien, wie sie sind, und jede spielt ihren Aufbau ab.

### Tokens im exportierten Code {#tokens-in-exported-code}

HTML und Tailwind-JSX schreiben an Variablen gebundene Eigenschaften als die Design-Tokens, aus denen sie stammen: Eine an `Primary` gebundene Füllung wird zu `background-color: var(--color-primary)`, in Tailwind zu `bg-primary` oder zu `bg-(--name)` für ein Token außerhalb der Namespaces von Tailwind. Eine Ebene, die auf einen anderen Modus gesetzt ist, erhält das Attribut dieses Modus, etwa `data-theme="dark"`, sodass die Tokens so aufgelöst werden, wie die Arbeitsfläche sie zeichnet.

Ein Wert bleibt literal, wo CSS ihn nicht wiedergeben würde: wenn die Ebene den Wert der Variablen nicht mehr zeichnet, das Token einheitenlos ist, wo eine Länge gebraucht wird, oder die Ebene in einem Modus liegt, den nur seine eigene Bedingung, etwa eine `@media`-Abfrage, auswählen kann. Eigenständiges HTML enthält das Stylesheet für die verwendeten Tokens; für Fragmente und JSX erzeugen Sie es mit `openpencil tokens` (siehe unten).

## Design-Tokens {#design-tokens}

Die Variablen des Dokuments als CSS Custom Properties schreiben:

```sh
openpencil tokens design.fig > tokens.css
openpencil tokens design.fig --format tailwind > theme.css
openpencil tokens design.fig --collection Theme --type COLOR
```

Der Standardmodus jeder Sammlung steht in `:root`. Jeder andere Modus überschreibt die abweichenden Werte unter seiner Bedingung: `[data-theme="dark"]` für den Modus Dark einer Sammlung Theme oder der Selektor bzw. die `@media`-Abfrage, die der Modus nennt. Aliase bleiben `var()`-Verweise und werden in jedem Modus, der ändert, worauf sie zeigen, erneut deklariert, sodass das Umschalten von `data-theme` an einem beliebigen Element alles neu gestaltet, was darauf aufbaut.

```css
:root {
  --color-blue-500: #3b82f5;
  --color-primary: var(--color-blue-500);
}

/* Theme: Dark */
[data-theme='dark'] {
  --color-primary: var(--color-blue-300);
}
```

`--format tailwind` legt Tokens mit einem Namespace von Tailwind v4 (`--color-*`, `--spacing-*`, `--radius-*`, `--text-*`, …) in `@theme` ab, sodass `bg-primary` und `rounded-card` funktionieren, und fügt pro Modus eine `@custom-variant` hinzu, sodass `dark:bg-surface` derselben Bedingung folgt. Importieren Sie die Datei nach `@import "tailwindcss";`. Die Namen stammen aus der Code-Syntax der Variablen, wenn diese eine Custom Property nennt (`--x` oder `var(--x)`), andernfalls aus Name und Typ: `Blue/500` als Farbe wird zu `--color-blue-500`.

Tokens, die sich nicht schreiben lassen, etwa boolesche Variablen oder eine Bedingung, die weder Selektor noch Abfrage ist, werden auf stderr aufgelistet und ausgelassen. Der Befehl funktioniert im Dateimodus und mit der laufenden Anwendung.

### W3C-Design-Tokens {#w3c-design-tokens}

`--format dtcg` schreibt die Variablen und Stile als [W3C-Design-Tokens](https://www.designtokens.org/tr/2025.10/format/) in einen Ordner:

```sh
openpencil tokens design.fig --format dtcg --out tokens
```

Jeder Modus einer Sammlung ist eine Datei, `Theme/Light.tokens.json` und `Theme/Dark.tokens.json`, in der Form, die Figma als Modus importiert: Längen in `px`, Zeiten in `s`, boolesche Werte als Zahlen, die mit `com.figma.type` gekennzeichnet sind, und Aliase auf eine andere Sammlung, die diese in `com.figma.aliasData` nennen. Text- und Effektstile werden zu Typografie- und Schatten-Tokens in `styles.tokens.json`, getrennt gehalten, weil der Import von Figma zusammengesetzte Tokens ablehnt; ein an eine Variable gebundenes Stilfeld, etwa die Unschärfe eines Schattens, wird als Verweis auf das Token dieser Variablen geschrieben und beim Einlesen wieder als Bindung gelesen. OpenPencil hält außerdem fest, in welcher Sammlung die Variable jedes gebundenen Felds liegt, sodass ein Pfad, den zwei Sammlungen teilen, wieder der richtigen zugeordnet wird; der Export warnt vor solchen Verweisen, weil andere Werkzeuge diese Variablen nicht unterscheiden können. Ein Effektstil ohne sichtbaren Schatten hat kein Token, daher wird seine gebundene Unschärfe nicht geschrieben. `tokens.resolver.json` ist ein DTCG-Resolver, der die Modi jeder Sammlung umschaltet und die übrigen schichtet, für Werkzeuge wie Style Dictionary. OpenPencils eigene Felder, etwa die `rem`-Einheit eines Tokens, sein CSS-Name, seine Geltungsbereiche oder ein `clamp()`-Ausdruck, sowie die Bedingung jedes Modus stehen in `$extensions["dev.openpencil"]`, sodass der Export exakt zurückgelesen wird.

Token-Dateien importieren Sie mit dem Werkzeug `import_design_tokens` in ein Dokument, indem Sie Pfad und Text jeder Datei übergeben:

```sh
openpencil tool call import_design_tokens design.fig --args-file tokens.json --write
```

Es liest eine Datei pro Modus, nach Ordnern gruppiert, einen Resolver mit den Dateien, auf die er verweist, oder eine Tokens-Studio-Datei mit `$themes`. Sammlungen und Modi mit vorhandenen Namen sowie Variablen und Stile mit gleichem Namen werden aktualisiert; der Rest wird hinzugefügt, und nichts wird gelöscht. Das Ergebnis listet auf, was hinzugefügt, aktualisiert und übersprungen wurde, mit dem Grund für jedes Überspringen.

## Komponentenexport {#component-export}

Ebenen als Vue- oder React-Komponenten, also den Code, den das Code-Panel zeigt, in einen Ordner schreiben:

```sh
openpencil export design.fig -f vue                          # jede oberste Ebene der ersten Seite in ./design-vue/
openpencil export design.fig -f react --node 1:23 -o src/components
openpencil export design.fig -f react --css tailwind --page "Components"
```

Ein Komponentensatz ist eine Komponente, deren Varianten Props sind; eine Komponente mit Verhalten baut auf Reka UI (Vue) oder Radix (React) auf. `--css inline` (Standard) gibt jeder Komponente ein Stylesheet, in Vue ein scoped `<style>` und in React ein CSS-Modul; `--css tailwind` schreibt Utility-Klassen; `--css tailwind-variants` schreibt sie in einen einzigen `tv()`-Aufruf, der sie anhand der Props der Komponente auswählt (zu seiner Form siehe [Storybook-Export](#storybook-export)). Tokens und Motion werden wie beim [HTML-Export](#tokens-in-exported-code) geschrieben. Bei laufender Anwendung übergeben Sie `--node`. Das MCP-Werkzeug `export_code` liefert dieselben Dateien.

## Storybook-Export {#storybook-export}

Erzeugt pro Komponentensatz oder Komponente eine CSF3-Datei `.stories.ts`:

```sh
openpencil export design.fig -f storybook                      # React-Stories in ./design-stories/
openpencil export design.fig -f storybook --framework vue -o src/stories
openpencil export design.fig -f storybook --css tailwind     # Komponenten mit Tailwind gestaltet
openpencil export design.fig -f storybook --css tailwind-variants  # Utilities per tv() anhand der Props gewählt
openpencil export design.fig -f storybook --framework html --page "Components"
openpencil export design.pen -f storybook -o src/stories --watch  # bei jedem Speichern neu exportieren
openpencil export 'src/**/*.pen' -f storybook --beside --watch    # Stories neben jedem Design
openpencil export design.fig -f storybook --rules stories.json    # Stories und Titel per Regel
```

### Weniger Stories in der Seitenleiste {#fewer-stories-in-the-sidebar}

Jede Story-Datei beginnt mit einer Story `Default`, der Variante, die das Design im Ruhezustand zeigt, mit allen Controls. Jede andere Varianten- oder Zustands-Story erhält das Tag `variant`, und jede Datei die Tags `openpencil` und `page:<page>`, etwa `page:icons`. Der Seitenleistenfilter von Storybook wählt nach diesen Tags aus, und `.storybook/main.ts` kann festlegen, was er standardmäßig zeigt, etwa eine Story pro Komponente und keine Icons-Seite:

```ts
const config: StorybookConfig = {
  // …
  tags: {
    variant: { defaultFilterSelection: 'exclude' },
    'page:icons': { excludeFromSidebar: true }
  }
}
```

### Stories und Titel per Regel {#stories-and-titles-by-rule}

Was die Tags nicht leisten, etwa Komponenten auszulassen oder ein Icon-Set als Galerie anzuordnen, entscheidet eine Regeldatei. Der Export liest `openpencil.stories.json` aus dem Arbeitsverzeichnis, sofern vorhanden, oder die mit `--rules` angegebene Datei, beim Beobachten bei jedem Export erneut:

```json
{
  "rules": [
    { "match": "**", "title": "Design system/{page}/{name}" },
    { "match": "Icons/**", "stories": "gallery" },
    { "match": "**/_*", "stories": "none" }
  ]
}
```

Eine Regel gilt für jede Story-Datei, deren Pfad `<page>/<name>` auf ihren Glob passt, gebildet aus den Namen im Dokument: dem der Seite und dem des Komponentensatzes oder der Komponente bzw. dem Präfix von Komponenten mit Schrägstrich im Namen, etwa `Icons/icon`. Jede passende Regel gilt der Reihe nach, sodass eine spätere Regel eine frühere überschreibt, jedes Feld für sich. `generate: false` behält bei einem Vue- oder React-Export statische Stories bei, wo sonst eine Komponente erzeugt würde, etwa für ein Icon-Set. `stories` ist `variants`, eine Story pro Variante oder Zustand wie ohne Regeln; `single`, nur die Story `Default`; `gallery`, `Default` und eine Story `Gallery`, die jede Variante mit ihrem Namen anordnet, für statische Stories; oder `none`, das die Datei auslässt. `title` ist der Titel der Datei, wobei `{document}`, `{page}`, `{name}` und `{path}`, der Titel, den sie sonst hätte, eingesetzt werden; Titel, die gleich ausfallen, werden wie immer auseinandergehalten. Regeln passen auf die Namen im Dokument, nie auf einen umbenannten Titel, sodass das Umbenennen einer Datei nie ändert, welche Regeln für sie gelten.

### Designs neben ihren Stories {#designs-next-to-their-stories}

Legen Sie die Designdatei jeder Komponente in den Ordner der Komponente und exportieren Sie mit `--beside`: Die Stories, Designbilder und das Manifest `.openpencil-stories.json` jedes Dokuments landen im eigenen Ordner dieses Dokuments, neben dem Code der Komponente. Ein Storybook-`stories`-Glob wie `../src/**/*.stories.ts` in `.storybook/main.ts` erfasst sie dann ohne weitere Konfiguration.

Sie können mehrere Dokumente übergeben oder einen Glob in Anführungszeichen wie `'src/**/*.pen'`, den OpenPencil selbst auflöst (Node.js 22 oder neuer). Mehrere Dokumente erfordern `--beside` oder `--output`; `--page` funktioniert nur mit einem Dokument. Die Dokumente werden nacheinander exportiert, und schlägt eines fehl, werden die übrigen trotzdem exportiert, bevor der Befehl mit einem Fehler endet. `--watch` beobachtet jedes passende Dokument; ein Dokument, das nach dem Start der Beobachtung entsteht, erfordert einen neuen Lauf.

Stories erhalten den Dateinamen des Dokuments als Titel und danach die Seite, wenn mehr als eine Seite Komponenten enthält: `pricing.fig` ergibt `pricing/Plan picker`, sodass gemeinsam exportierte Dokumente ihre Stories getrennt halten. Jede Variante eines Komponentensatzes wird zu einer Story, und ihre Variantenmerkmale werden zu `select`-Controls, sodass das Umschalten eines Controls die passende Variante zeigt. Ein Satz mit Verhalten erhält stattdessen die Props des Controls selbst: ein Switch oder eine Checkbox ein boolesches `checked`, ein Toggle `pressed`, ein Collapsible `open`, `disabled`, wenn der Satz einen deaktivierten Zustand zeichnet, und `invalid`, wenn der Satz eines Formular-Controls einen ungültigen Zustand zeichnet; Hover, Pressed und Fokus bleiben eigene Stories. Eigenständige Komponenten mit Schrägstrich im Namen, etwa `Button/Primary` und `Button/Secondary`, werden in einer `Button`-Datei mit einem `Variant`-Control zusammengefasst. Eine Kombination, für die das Design keine Variante hat, löst in Storybook einen benannten Fehler aus, statt eine andere Variante zu zeigen.

Die Stories rendern die Komponente wie `-f html` als HTML mit Inline-Stilen und benötigen daher keine OpenPencil-Laufzeit; `--framework` (`react`, `vue` oder `html`) ändert nur den Wrapper und den Import von `Meta`/`StoryObj` aus `@storybook/react-vite`, `@storybook/vue3-vite` oder `@storybook/html-vite`. Text verwendet die Schriftfamilien des Dokuments: Der Export lädt deren Dateien von den Webschrift-Anbietern, die auch der Editor nutzt, nach `openpencil/<document>/`, zusammen mit einer `fonts.css`, die jede Story-Datei importiert, sodass Stories in diesen Schriften gezeichnet werden und nie zuerst in einer Ersatzschrift. Auch die Designvariablen des Dokuments landen dort, als Custom Properties in einer `tokens.css`, die jede Story-Datei importiert, sodass an Variablen gebundene Stile so aufgelöst werden, wie das Design sie zeichnet. Eine Familie, die kein Anbieter führt, etwa Menlo, fällt auf die Schriften des Browsers zurück, wovor der Export warnt; `--fonts none` liefert keine Schriftdateien mit. Statische Stories exportieren Text-, Boolean- und Instanztausch-Eigenschaften noch nicht.

Mit `--framework vue` oder `--framework react` wird stattdessen jeder Komponentensatz und jede eigenständige Komponente zu einer echten Komponente, `<Name>.vue` oder `<Name>.tsx` mit einer `<Name>.module.css` (mit `--css tailwind` stehen Tailwind-Utilities im Markup und ihre Zustände als Varianten wie `data-[state=checked]:`, für ein Projekt, das Tailwind v4 baut; mit `--css tailwind-variants` stehen dieselben Utilities in einem einzigen `tv()`-Aufruf aus `tailwind-variants` neben der Komponente, ein Slot pro Ebene, unter `variants`, was jeder Wert eines Varianten-Props ändert, und unter `compoundVariants` Darstellungen, die für mehrere Props zugleich gezeichnet sind, sodass die Komponente ihre Klassen anhand ihrer Props wählt und die Klasse eines Aufrufers in ihre Wurzel einfügt). Ausgenommen sind Komponenten mit Schrägstrich im Namen, die in einer Datei zusammengefasst werden, und solche, für die eine Regel `"generate": false` setzt; sie behalten statische Stories. Eine Komponente ohne Verhalten besteht aus den Elementen des Designs selbst: Ihre Wurzel ist das Element, das das Design zeichnet, ein `div` für einen Frame, und sie nimmt die Props des Wurzelelements an, etwa `onClick` und `class`. Ihre Variantenmerkmale sind Props, die sie als `data-*`-Attribute setzt, sodass eine Variante `State=hover` ein Prop wie jedes andere ist; ihre booleschen Eigenschaften sind boolesche Props, die die daran gebundenen Ebenen ein- oder ausblenden; und ihre Slot-Eigenschaften sind Inhalte, die sie anstelle des Designinhalts zeigt, in Vue ein benannter `<slot>` und in React ein `ReactNode`-Prop, mit dem Inhalt des Designs als Rückfall. Eine Komponente, deren Verhalten ein Button, Switch, Checkbox, Toggle, Collapsible, Tabs, Radio group, Toggle group, Accordion, Slider, Progress, Number field, Text field oder Textarea ist, baut auf Reka UI oder auf dem Paket `radix-ui` von Radix UI auf, und ihre Interaktionszustände, etwa Hover und Deaktiviert, werden zu echten `:hover`- und `data-disabled`-Stilen. Ein Formular-Control, dessen Satz einen ungültigen Zustand zeichnet, nimmt ein Prop `invalid` an, das `aria-invalid` auf das Control setzt, das ausgefüllt wird (das Eingabefeld eines Felds oder die Wurzel eines Switch, einer Checkbox oder eines Radio), und `data-invalid` auf die Wurzel, an der seine Ungültig-Stile hängen. Seine Varianten werden zu einem Stylesheet kompiliert, das auf die von Reka und Radix gesetzten Zustände reagiert (`data-state`, `data-disabled`, Hover und Fokus), und jedes weitere Variantenmerkmal ist ein Prop, das die Komponente als `data-*`-Attribut setzt. In Vue ist sein Wert ein `v-model` wie `checked` oder `open`; in React nimmt die Komponente die Props der Radix-Wurzel an, etwa `checked`, `defaultChecked` und `onCheckedChange`. Ein Text field oder Textarea setzt die übergebenen Attribute, etwa `name`, `required` oder `aria-invalid`, auf sein Eingabefeld und eine `class` auf seine Wurzel, in beiden Frameworks. Seine Text-Eigenschaften sind String-Props mit dem Wortlaut des Designs als Standardwert, den die daran gebundenen Ebenen zeichnen, mit einem Text-Control in seinen Stories.

Tabs nehmen den geöffneten Tab als `value` an (`v-model:value` bzw. in React `defaultValue` und `onValueChange`), benannt nach dem Wortlaut jedes Triggers als Slug, etwa `account` oder `password`, und beginnen mit dem ersten; jeder Trigger und sein Panel sind die `Tabs`-Teile von Reka oder Radix um die Ebenen des Designs, jeder Trigger wird wie die anderen Trigger des Designs gezeichnet und übernimmt die Darstellung des ersten Triggers, solange sein Tab aktiv ist, und die Stories erhalten ein `select`-Control und eine Story pro Tab. Eine Radio group, Toggle group oder ein Accordion erzeugt zwei Komponenten: die Gruppe, die auf dieselbe Weise ein Element auswählt, beginnend mit dem Element, das das Design aktiv zeichnet, und `<Group>Item` aus dem Komponentensatz ihrer Elemente, gebaut als Element-Primitive der Gruppe (`RadioGroupItem`, `ToggleGroupItem` oder `AccordionItem` mit seinem Trigger in einem Header), das den `value` annimmt, für den es steht. Die Gruppe verwendet es einmal pro Element in ihrem Element-Slot, mit dem Wert jedes Elements, benannt nach seiner Label-Eigenschaft oder sonst seinem Wortlaut, und seinen Textwerten. Ein Slider, Progress oder Number field bindet seine Zahl als `value` (`v-model:value` bzw. in React `defaultValue`, für den Slider von Radix eine Liste), innerhalb des Bereichs, den sein Verhalten festlegt, und beginnt dort, wo das Design beginnt; Bereich und Thumb des Sliders sowie der Fortschrittsindikator verlieren die Position, an der das Design sie zeichnet, da der Wert sie festlegt, und die Stories erhalten ein Bereichs-Control und je eine Story an jedem Ende. Ein Text field oder Textarea zeichnet seine Textebene als natives `input` oder `textarea`, das `value` bindet und in React die Props der Komponente annimmt; zeichnet das Design das Feld gefüllt und leer, ist der Wortlaut des leeren Felds der Platzhalter und seine Darstellung die des Platzhalters, und die gefüllte Darstellung erscheint, solange das Feld Text enthält. Das Number field von Reka UI zeichnet in Vue Eingabefeld und Stepper; Radix hat keines, daher ist das in React ein natives Zahlenfeld, dessen Stepper den Wert um einen Schritt ändern und das sich beim Verlassen in seinen Bereich einpendelt. Fokus auf dem Thumb eines Sliders oder dem Eingabefeld eines Felds zeichnet den Fokuszustand des Controls. Ein Radio wird nur als Element einer Gruppe erzeugt; ein allein verwendetes Toggle oder Collapsible wird weiterhin zu einer eigenen Komponente.

Innerhalb einer erzeugten Komponente verwendet eine Instanz einer anderen Komponente, die im selben Export erzeugt wird, diese Komponente, statt ihre Ebenen zu zeichnen: `<Switch>`, importiert aus `./Switch.vue` oder `./Switch`, gesetzt auf die Werte für Variante, Text, `disabled` und `invalid`, die die Instanz zeigt. Ein Control, das das Design eingeschaltet zeichnet, etwa ein aktivierter Switch, startet eingeschaltet und bleibt bedienbar: in Vue ein lokales `ref`, gebunden mit `v-model`, in React `defaultChecked`. Die Elternkomponente platziert es nur, sodass das Control seine eigene Darstellung und seine Zustandsstile behält. Nur eine Instanz, die genau wie ihre Variante gezeichnet wird, abgesehen von ihren Eigenschaftswerten und der Stelle, an der ihre Elternkomponente sie platziert, verwendet die Komponente; eine mit bearbeitetem Text, den keine Eigenschaft setzt, einer eigenen Füllung oder anderen Änderungen zeichnet ihre eigenen Ebenen, sodass die Story behält, was das Design zeigt. Instanzen von Komponenten, die nicht oder nur als statische Stories exportiert werden, werden wie bisher gezeichnet. Ein Variantenmerkmal, dessen Standardwert das Dokument leer lässt, beginnt bei der Standardvariante, der in der oberen linken Ecke des Satzes, mit der seine Stories öffnen. Ein aus einem Set platziertes Icon ist, sofern seine Pfade nicht bearbeitet wurden, die Komponente von Iconify, `<Icon icon="lucide:bell">` aus `@iconify/vue` oder `@iconify/react`, die das Icon beim Anzeigen lädt.

Eine mit einem Shader gefüllte Ebene spielt ihn hinter ihrem Inhalt mit `<Shader>` der Bibliothek `shaders` aus `shaders/vue` oder `shaders/react` ab, jeder Effekt ein Kindelement mit den Props des Presets und abgeschalteter Telemetrie (`disableTelemetry`); Browser ohne WebGPU zeigen an seiner Stelle nichts.

Eine Ebene, die sich auf der Motion-Zeitleiste ihres Frames bewegt, spielt diese mit der Bibliothek Motion ab: ein `motion.div` (oder das eigene Tag der Ebene) aus `motion-v` in Vue bzw. `motion/react` in React, wobei `animate` die Keyframes jedes Werts enthält und `transition` deren Zeiten, Easing-Kurven und die Dauer der Zeitleiste, mit Wiederholung, wenn die Zeitleiste in einer Schleife läuft. Verschiebungen, Drehungen und Skalierungen sind die eigenen Werte `x`, `y`, `rotate`, `scaleX` und `scaleY` von Motion, jeder mit eigenem Timing; eine Feder zwischen Keyframes ist eine Easing-Funktion `(t) => …`, der Oszillator, den die Zeitleiste in diesen Abschnitt einpasst. Eine Ebene, die ein Teil von Reka oder Radix zeichnet, behält diesen Teil und wird nicht animiert. Die Farbgebung eines Vektors wird an seinem `motion.svg` animiert, ein Pfad-Trim als `strokeDasharray` dieser Zeichnung über Formen der Länge 1, und jedes Stück eines Text-Staggers ist ein `motion.span`, das seinen Schritt abspielt. Keine Ebene behält eine CSS-`animation`, da eine Komponente keine `@keyframes` schreibt. 3D-Felder werden auch hier nicht exportiert.

Ihre Stories rendern die Komponente, und eine Play-Funktion klickt das Control an und prüft seinen Zustand; die Play-Funktion eines Overlays öffnet es über seinen Trigger, per Klick oder, bei einem Tooltip und einer Hover-Card, mit dem Zeiger, findet seinen Inhalt auf der Seite, bei einem Menü oder einem Select mit einem Element, und schließt es mit Escape. Das Storybook-Projekt braucht daher `reka-ui` oder `radix-ui`, außerdem `@iconify/vue` oder `@iconify/react`, wenn Komponenten Icons enthalten, `shaders`, wenn Ebenen mit Shadern gefüllt sind, und `motion-v` oder `motion`, wenn sich Ebenen auf einer Motion-Zeitleiste bewegen.

Die Stories enthalten `parameters.design`-Einträge für [`@storybook/addon-designs`](https://github.com/storybookjs/addon-designs):

- **OpenPencil** — liegt der Dokumentpfad im aktuellen Verzeichnis, ein [`openpencil://`-Link](../url-scheme), der das Dokument in der Desktop-Anwendung öffnet und die Variante auswählt, oder ihren Komponentensatz, wenn eine andere Ebene den Namen der Variante trägt. Das Schema adressiert Ebenen über ihren Namen; eine Story, deren Varianten- und Komponentenname beide von anderen Ebenen geteilt werden, erhält keinen Link.
- **Design** — ein PNG der Variante in 2×, das neben der Story in `<Name>.design/` abgelegt und mit `new URL(…, import.meta.url)` referenziert wird, sodass Vite es bündelt. Kopieren Sie den Parameter in die Story Ihrer eigenen Komponente, um die Implementierung mit dem Design zu vergleichen. `--no-design-images` überspringt das Rendern; die Schriftersetzung folgt wie beim Rasterexport `--font-policy`.

`-o` benennt das Ausgabeverzeichnis. Ein dortiges Manifest `.openpencil-stories.json` hält fest, welches Dokument (als Pfad relativ zum Ausgabeverzeichnis) und welche Seite jede Story und jedes Designbild erzeugt hat; checken Sie es zusammen mit den Stories ein. Ein Export ersetzt die Dateien, die ein früherer Export desselben Dokuments dort erzeugt hat, auch die inzwischen gelöschter oder umbenannter Komponenten; mit `--page` nur die dieser Seite. Er weigert sich, bevor etwas geändert wird, jede andere Datei zu überschreiben – eine handgeschriebene Story, die eines anderen Dokuments oder ein verirrtes Bild. Ein Export einer einzelnen Seite, dessen Dateinamen auf die Stories einer anderen Seite verschoben wurden, verlangt stattdessen einen vollständigen Export. Ohne das Manifest gelten vorhandene Stories als fremd, entfernen Sie sie daher vor einem erneuten Export. `--watch` hält den Befehl am Laufen und exportiert bei jedem Speichern des Dokuments neu, sodass das Hot Reload von Storybook dem Design folgt; ein Speicherstand, der nicht gelesen werden kann, wird gemeldet, und die Beobachtung läuft weiter. Ein fehlendes `--page` oder eine Ersetzung bei `--font-policy strict` beendet den Befehl dennoch.

## Laufende Anwendung {#live-app-mode}

Ohne Dateiargument exportiert die CLI aus der laufenden Anwendung:

```sh
openpencil export -f png                       # jede Ebene der ersten Seite des aktiven Dokuments exportieren
openpencil export --page "Components" -f png   # jede Ebene einer anderen Seite exportieren
openpencil export --node 1:23 -f png           # eine Ebene auf einer beliebigen Seite exportieren
```

`--page` nimmt einen Seitennamen und `--page-id` eine Seiten-ID aus `openpencil pages`; beide exportieren diese Seite, ohne die Anwendung zu ihr zu wechseln. Mit `--document-id` exportieren Sie aus einem anderen als dem aktiven Dokument.

Bei laufender Anwendung werden PNG, JPG, WEBP, SVG und PDF unterstützt. PowerPoint, JSX, HTML, Storybook und `.fig` erfordern ein Dateiargument. Der Export von Vorschaubildern im Dateimodus wird derzeit nicht unterstützt.
