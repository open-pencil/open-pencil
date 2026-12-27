---
pageClass: guide
title: Specs
description: Designdokumentation in Markdown auf der Arbeitsfläche schreiben, mit echten Komponenteninstanzen darin, und sie Menschen und Agenten als .md-Datei übergeben.
---

# Specs

Eine Spec ist ein Dokument, das auf der Arbeitsfläche neben den Designs liegt, die es beschreibt. Ihr Text ist Markdown, und jeder ihrer Blöcke ist eine Ebene: Überschriften, Absätze, Listen, Zitate, Code und Instanzen deiner Komponenten.

<GuideImage name="specs/spec" alt="Eine Spec neben dem Komponentensatz Button: eine Überschrift, ein Absatz mit den Werten zweier Variablen, eine lebendige Button-Instanz, eine To-do-Liste und die Sammlung Theme als Tabelle" />

## Eine Spec hinzufügen

Drücke <Keys mac="D" other="D" /> und klicke dann dorthin, wo die Spec beginnen soll. Sie öffnet sich mit einer Überschrift, die du direkt überschreiben kannst.

Um mit einer Datei zu beginnen, zieh eine `.md`-Datei auf die Arbeitsfläche oder wähle **Datei → Platzieren…**. Öffnest du eine `.md`-Datei mit **Datei → Öffnen…**, entsteht ein neues Dokument mit der Spec darin.

## In einer Spec schreiben

Doppelklicke auf einen Block, um darin zu tippen. Die Einfügemarke landet dort, wo du geklickt hast, und ein Klick auf einen anderen Block derselben Spec wechselt in ihn. Fett, kursiv, Links und Listen funktionieren wie in jedem Text.

Jeder Block, den du änderst, schreibt sein Markdown zurück. Die Blöcke, die du nicht angefasst hast, behalten ihr Markdown genau so, wie es geschrieben war.

Während du tippst, bewegt dich die Tastatur wie in einem Dokument zwischen den Blöcken:

- <Keys mac="Enter" other="Enter" /> teilt einen Absatz oder eine Überschrift an der Einfügemarke; nach einer Überschrift wird der Rest zu einem Absatz. In einer Liste oder einem Zitat beginnt es einen neuen Eintrag oder eine neue Zeile, und auf einer leeren letzten Zeile verlässt es sie für einen neuen Absatz.
- <Keys mac="⌫" other="Backspace" /> am Anfang eines Blocks hängt ihn an das Ende des Blocks darüber an.
- Die Pfeiltasten gehen von der ersten oder letzten Zeile eines Blocks weiter in den Block darüber oder darunter und von seinem Anfang oder Ende in den nächsten Block.
- <Keys mac="Tab" other="Tab" /> rückt einen Listeneintrag unter den darüber ein, und <Keys mac="⇧ Tab" other="Shift Tab" /> holt ihn wieder heraus.

Tippe `/` am Anfang eines Blocks oder nach einem Leerzeichen, um ein Menü mit Blöcken zum Einfügen zu öffnen: die Blocktypen, eine Trennlinie und die Komponenten des Dokuments. Tippe weiter, um es zu filtern, etwa `/head` für Überschriften oder `/butt` für eine Button-Komponente, und drücke dann <Keys mac="Enter" other="Enter" /> oder klicke auf eine Zeile. Ein leer gelassener Block wird zu dem, den du auswählst; andernfalls folgt die Auswahl auf ihn. Auf eine Trennlinie oder Komponente folgt ein neuer Absatz zum Weitertippen. <Keys mac="Esc" other="Esc" /> schließt das Menü und lässt den `/` so stehen, wie du ihn getippt hast.

<GuideImage name="specs/insert" alt="Das /-Menü einer Spec: Absatz, drei Überschriften, Aufzählung, nummerierte Liste und To-do-Liste, Zitat und Codeblock" />

Tippe eine Kurzschreibweise am Anfang eines Absatzes, gefolgt von einem Leerzeichen, um ihn in einen anderen Block zu verwandeln:

| Tippe | Für |
| --- | --- |
| `#`, `##`, `###` | Überschrift 1, 2 oder 3 |
| `-` oder `*` | Aufzählung |
| `1.` | Nummerierte Liste |
| `[]` oder `[ ]` | To-do-Liste (`[x]` für einen abgehakten Eintrag) |
| `>` | Zitat |

Während du in einem Block tippst, formatiert ihn der Abschnitt Spec im Design-Panel mit dem, was Markdown fassen kann: **Block** macht ihn zu einem Absatz, einer Überschrift, einer Liste, einer To-do-Liste, einem Zitat oder einem Codeblock, und **Textformatierung** macht die ausgewählten Wörter fett, kursiv, durchgestrichen oder zu Code. **Link** verlinkt sie. Schrift, Größe und Farbe gehören zur Spec und werden daher nicht angeboten.

Klicke auf das Kästchen eines To-do-Eintrags, um ihn abzuhaken oder den Haken zu entfernen; sein Markdown folgt als `- [x]` oder `- [ ]`.

Inline-Markdown bekommt seinen Stil, sobald du sein schließendes Zeichen tippst: `**bold**`, `*italic*`, `~~strikethrough~~` und `` `code` ``. Danach geht das Tippen im eigenen Stil des Absatzes weiter.

Tippe ```` ``` ````, optional mit einer Sprache wie ```` ```ts ````, und drücke <Keys mac="Enter" other="Enter" /> für einen Codeblock. Jede dieser Änderungen ist ein eigener Rückgängig-Schritt nach dem Tippen davor, sodass Rückgängig direkt nach einer Kurzschreibweise die getippten Zeichen zurückbringt.

## Das Markdown bearbeiten

Wähle die Spec aus und öffne den Tab **Code** oder klicke im Abschnitt Spec des Design-Panels auf **Markdown bearbeiten**. Der Tab Code zeigt das Markdown der Spec hervorgehoben und mit nummerierten Zeilen, und die Spec folgt, während du tippst. Blöcke, die gleich bleiben, behalten ihre Ebenen, sodass Kommentare und Auswahlen darauf bleiben, wo sie sind, und ein Rückgängig nimmt alles zurück, was seit dem Auswählen der Spec getippt wurde. Tippe `::` für einen Block wie `::instance`, innerhalb von `component=""` für die Komponenten des Dokuments oder nach einem Code-Fence für seine Sprache. Ändert sich die Spec auf der Arbeitsfläche, durch einen Agenten oder durch eine Person, mit der du zusammenarbeitest, folgt ihr Markdown im Tab Code. Getipptes, das noch angewendet wird, wird über einer solchen Änderung erneut ausgeführt, sodass die Bearbeitung eines anderen Blocks durch eine andere Person erhalten bleibt. Der Block um den Cursor wird auf der Arbeitsfläche umrandet, wie ein Element von Design-JSX.

<GuideImage name="specs/code" alt="Der Tab Code mit dem Markdown der ausgewählten Spec und nummerierten Zeilen, neben der Spec auf der Arbeitsfläche" />

## Eine Komponente zeigen

Ein Instanzblock zeigt eine echte Instanz einer Komponente aus dem Dokument:

```md
::instance{component="Button" variant="Primary" label="Pay now"}
::
```

`component` nennt die Komponente oder den Komponentensatz. Andere Attribute wählen ihre Variante und setzen ihre Eigenschaften, wie es `<Instance>` in Design-JSX tut. Ein Block, der eine Komponente nennt, die das Dokument nicht hat, zeigt stattdessen sein Markdown.

Die Instanz ist eine Instanz wie jede andere auf der Arbeitsfläche: Doppelklicke hinein, um ihre Ebenen auszuwählen, ändere ihre Variante und Eigenschaften im Design-Panel oder bearbeite ihren Text. Das Markdown des Blocks folgt, und alles, was die Instanz überschreibt, wird in ihre Props geschrieben. Auch das Austauschen einer darin verschachtelten Instanz wird geschrieben, als Überschreibung `Icon:component`. Eine Änderung, die ihre Props nicht beschreiben können, etwa ein an eine Variable gebundener Wert, ist auf der Arbeitsfläche zu sehen, lässt das Markdown des Blocks aber unverändert; stelle eine solche Ebene als Komponenteneigenschaft bereit, um sie im Markdown zu behalten.

## Variablen zeigen

Ein Token zeigt den Wert einer Variablen im Text eines Blocks:

```md
Buttons use :token{name="color/primary"} on a :token{name="radius/md"} corner.
```

Die Spec zeigt den Wert in dem Modus, in dem sie sich befindet, eine Farbe hinter einem Farbfeld, und zeigt ihn neu an, wann immer sich die Variable ändert, während ihr Markdown weiter die Variable nennt. Nenne eine Variable mit ihrem eigenen Namen oder, wenn zwei Variablen denselben Namen haben, mit dem Namen ihrer Sammlung und ihrem Namen, etwa `Colors/color/primary`. Ein Token, dessen Variable fehlt, zeigt ihren Namen.

Ein Token-Block zeigt eine ganze Sammlung als Tabelle, eine Zeile pro Variable und eine Spalte pro Modus:

```md
::tokens{collection="Colors"}
::
```

Tippe `/` und den Namen einer Variablen oder Sammlung, um eins von beiden einzufügen. Der Abschnitt Spec im Design-Panel listet die Variablen auf, die eine Spec zeigt; öffne dort eine, um sie im Fenster **Variablen** zu bearbeiten.

## Eine Spec teilen

- **Markdown kopieren** im Abschnitt Spec oder **Kopieren/Einfügen als → Als Markdown kopieren** im Kontextmenü der Arbeitsfläche kopiert das Markdown der Spec.
- Füge im Abschnitt **Export** einen Export hinzu und wähle **MD**, um sie als `.md`-Datei zu speichern, oder **Spec bundle**, um eine `.spec.json`-Datei zu speichern, die außerdem die Werte ihrer Tokens und Bilder ihrer Instanzen enthält; [`@open-pencil/comark`](https://www.npmjs.com/package/@open-pencil/comark) stellt sie auf einer Website dar, die mit VitePress, Nuxt Content oder Vue gebaut ist.

Aus einer Figma-Spec kopierte Blöcke werden auf der Arbeitsfläche als Spec aus ihrem Markdown eingefügt, und eine mit **Als Markdown kopieren** kopierte Spec wird in einer Figma-Spec als deren Blöcke eingefügt.

Ein Kommentar, der an eine Spec geheftet ist, bleibt an dem Block, an dem er hinterlassen wurde, auch wenn sich die Blöcke darüber ändern, und an der Spec, wenn dieser Block entfernt wird.

Agenten platzieren, lesen und bearbeiten Specs genauso, mit den Werkzeugen `create_spec`, `get_spec`, `edit_spec` und `set_spec`. Siehe [MCP-Server](/developers/mcp-server#specs).

## Ein Designsystem in DESIGN.md pflegen

Eine [DESIGN.md](https://github.com/google-labs-code/design.md) beschreibt ein Designsystem für Coding-Agenten: Ihre Tokens stehen im Front Matter am Anfang der Datei, danach folgt Text dazu, wie man sie verwendet. Eine Spec, die eine DESIGN.md ist, hält dieses Front Matter und die Variablen und Textstile des Dokuments im Gleichklang.

1. Öffne eine Datei namens `DESIGN.md` oder ziehe sie hinein, oder wähle eine Spec und wähle im Abschnitt Spec **Zu DESIGN.md machen**; **Synchronisierung beenden** macht daraus wieder einfaches Markdown. Um mit dem Dokument zu beginnen, wähle im Kopieren-Menü des Variablen-Fensters **DESIGN.md-Spec platzieren**: Sie führt die Farben, Längen, Bewegungen, Textstile und Komponenten des Dokuments unter den Abschnitten von DESIGN.md auf.
2. Ändere eine Variable oder einen Textstil, und das Front Matter zeigt den neuen Wert.
3. Ändere einen Wert im Front Matter, auf der Leinwand oder im Code-Tab, und die Variable oder der Textstil, aus dem er stammt, ändert sich mit. Ein neuer Farb-, Längen- oder Bewegungstoken wird zu einer Variable in der Sammlung, die nach dem Designsystem benannt ist, ein neuer Typografie-Token zu einem Textstil. Eine Easing-Funktion, die keine kubische Bézierkurve ist, etwa `steps(4, end)`, bleibt nur im Front Matter. **Rückgängig** nimmt die Änderung zurück.

Um die Datei zu speichern, füge im Abschnitt **Export** der Spec einen Export hinzu und wähle **DESIGN.md**. Eine DESIGN.md hat keine Modi, daher enthält sie den Standardmodus jeder Sammlung; Variablen, für die sie keinen Platz hat, etwa Text oder Booleans, werden ausgelassen, und ein aus dem Front Matter entfernter Token lässt seine Variable unberührt.

Im Text zeigt ein Verweis wie `{colors.primary}` den Wert der Variable, die er nennt, bei einer Farbe mit Farbfeld, und folgt ihm, wenn er sich ändert. Ein Verweis auf einen Typografie-Token bleibt, wie er geschrieben ist, da Textstile keine Variablen sind.
