---
pageClass: guide
title: Verhalten
description: Lass eine Komponente wie eine echte Schaltfläche, einen Schalter, Schieberegler, ein Menü, eine Auswahl oder einen Dialog funktionieren, probiere sie in der Vorschau aus und exportiere sie als Vue- oder React-Code.
---

# Verhalten

Ein Verhalten lässt eine Komponente in der Vorschau deines Designs wie ein echtes Bedienelement funktionieren: Schalter schalten um, Schieberegler lassen sich ziehen, Textfelder nehmen Eingaben an, und Auswahlen öffnen ihre Liste. Dafür braucht es keine neuen Ebenen.

Das Verhalten legt fest, welche Eigenschaften der Komponente den Wert des Bedienelements halten und welche ihrer Slots seine Teile zeichnen. Die Bedienelemente stammen aus [Reka UI](https://reka-ui.com).

<GuidePair>

<GuideImage name="behaviours/closed" alt="Eine Karte Billing in der Vorschau mit einer Tarifauswahl auf Free, über Zeilen zu Plätzen, Verlängerung, Rechnungen und Zahlung" caption="In der Vorschau" />
<GuideImage name="behaviours/open" alt="Dieselbe Karte mit geöffneter Auswahl über den Zeilen: Free und Pro unter Personal, eine Trennlinie und Team" caption="Klick auf die Auswahl, und ihre Liste öffnet sich" />

</GuidePair>

## Ein Bedienelement wählen

1. Wähle eine Hauptkomponente oder ein Komponentenset aus. Wie du eine anlegst, steht unter [Komponenten](./components).
2. Klick im Design-Panel auf **+** neben **Verhalten**.
3. Wähle ein Bedienelement oder tippe, um danach zu suchen.

<GuideImage name="behaviours/picker" alt="Die Liste Verhalten hinzufügen mit den ersten Bedienelementen, jeweils mit einer Zeile dazu, was es tut" />

Zur Wahl stehen Schaltfläche, Textfeld, Textbereich, Zahlenfeld, Umschalter, Schalter, Kontrollkästchen, Option, Optionsgruppe, Umschaltergruppe, Schieberegler, Fortschritt, Tabs, Tab, Ausklappbereich, Akkordeon, Popover, Tooltip, Hover-Karte, Dropdown-Menü, Auswahl und Dialog. Um ein Verhalten zu entfernen, klick auf **−** neben **Verhalten**.

## Ausfüllen, was es braucht

Jedes Bedienelement fragt nach dem, womit es arbeitet. Ein Schalter braucht eine Eigenschaft, die sagt, ob er an ist; ein Schieberegler braucht die Slots, die seine Spur und seinen Regler zeichnen; eine Auswahl braucht einen Auslöser und den Inhalt, den er öffnet.

<GuideImage name="behaviours/missing" alt="Der Abschnitt Verhalten für einen Schalter mit der Zeile Noch nötig: Ausgewählt und einem Feld Ausgewählt, in dem noch keine Eigenschaft gewählt ist" />

Solange das Bedienelement nicht funktioniert, sagt eine Zeile unter seinem Namen, was noch fehlt. Klick auf einen Namen darin, um zu dieser Zeile zu springen.

Wähle in jeder Zeile die Eigenschaft oder den Slot, der die Aufgabe übernimmt. Soll eine Ebene, die du gezeichnet hast, ein Teil werden, etwa der Knopf eines Schalters, mach sie zuerst mit **Slot erstellen** zu einem Slot (siehe [Komponenten](./components)). Eine Zeile kann auch anlegen, was fehlt: **Varianten Aus und Ein hinzufügen** legt die Varianten für einen Wert an, und **Slot Regler hinzufügen** legt in jeder Variante einen leeren Slot an.

Unter **Weitere Optionen** stehen die Zeilen, ohne die ein Bedienelement auskommt, etwa der Regler eines Schalters oder die Eigenschaft, die ihn deaktiviert. Sobald nichts mehr fehlt, zeigt der Abschnitt **Bereit**. Ein Dialog ist auch ohne **Titel** bereit, aber die Zeile empfiehlt einen, weil der Titel den Dialog für Screenreader benennt.

## Hover, Gedrückt und andere Zustände zeichnen

Ein Bedienelement kann unter dem Zeiger, beim Drücken, mit Tastaturfokus, deaktiviert und, bei Feldern und anderen Formularelementen, als ungültig anders aussehen. Jedes dieser Aussehen ist eine Variante.

<GuideLegend>

<GuideImage name="behaviours/ready" alt="Der Abschnitt Verhalten für einen Schalter, als Bereit markiert, mit Ausgewählt an State gebunden, Regler, Zuständen an Interaction gebunden und einem Übergang von 200 ms mit Ease out" />

- **Zustände** ist die Varianten-Eigenschaft, die sie zeichnet. Wähle darunter, welcher ihrer Werte welcher Zustand ist; ein Zustand auf **Keine** sieht aus wie der Standard. Hat die Komponente noch keine Varianten, legt **Zustandsvarianten hinzufügen** für jeden Zustand eine an, die du gestalten kannst.
- **Übergang** blendet das Bedienelement weich von einem Zustand in den nächsten. Klick auf **+**, um einen hinzuzufügen, und stelle Dauer und Easing ein. Beide können [Easing- und Timing-Variablen](./variables) folgen.

</GuideLegend>

## Menüs, Auswahlen und Dialoge bauen

Popover, Tooltips, Hover-Karten, Dropdown-Menüs, Auswahlen und Dialoge öffnen ihren Inhalt über einen Auslöser. Zeichne sie als Komponentenset mit einer Eigenschaft **Open**:

1. Zeichne in der Variante **Open=Off** den Auslöser im Ruhezustand.
2. Zeichne in der Variante **Open=On** zusätzlich den Inhalt dort, wo er erscheint: unter oder neben dem Auslöser, bei einem Dialog über dem Rahmen. Gib ihm eine absolute Position, damit er aus der Komponente herausragt, statt sie zu vergrößern.
3. Wähle im Abschnitt Verhalten die Eigenschaft **Open** sowie die Slots **Auslöser** und **Inhalt**.

<GuideImage name="behaviours/open-variant" alt="Ein Set Plan select: Die Variante Open=Off zeigt nur den Auslöser, die Variante Open=On den Auslöser mit seiner Liste darunter" />

Die geschlossene Variante muss den Inhalt gar nicht zeichnen. Damit eine Auswahl den gewählten Eintrag zeigt, setze ihren **Wert** unter **Weitere Optionen** auf die Texteigenschaft, die ihr Auslöser zeigt.

## Überschriften und Trennlinien in eine Liste setzen

Jede Ebene in der Liste eines Menüs oder einer Auswahl ist ein wählbarer Eintrag. Um eine zur Überschrift oder Trennlinie zu machen oder Einträge unter einer Überschrift zu gruppieren:

1. Wähle die Ebene in der Liste der Hauptkomponente aus. Wähle den Eintrag selbst, nicht eine Ebene darin.
2. Setze unter **Verhalten** die **Rolle** auf **Beschriftung**, **Trennlinie** oder **Gruppe**. **Eintrag** macht sie wieder zu einem Eintrag.

<GuideImage name="behaviours/role" alt="Der Abschnitt Verhalten für eine Ebene in der Liste einer Auswahl, mit Rolle auf Trennlinie und dem Hinweis, dass nur Einträge wählbar sind" />

Die Ebenen einer Gruppe sind ebenfalls Einträge, Beschriftungen und Trennlinien, und die Gruppe heißt wie ihre Beschriftung. Beschriftungen und Trennlinien werden in der Vorschau nie gewählt.

## In der Vorschau ausprobieren

Setze eine [Instanz](./components) der Komponente in einen Rahmen, dann drücke <Keys mac="⌥ ⌘ ↩" other="Ctrl Alt Enter" /> oder klicke neben **Teilen** auf ▶. Die Vorschau lässt die Instanzen auf der Seite als echte Bedienelemente laufen, in den Zuständen, die du gezeichnet hast; die Hauptkomponenten selbst bleiben unverändert.

- Schalter schalten um, Schieberegler lassen sich ziehen, Tabs öffnen ihre Bereiche und Textfelder nehmen Eingaben an, und die Tastatur funktioniert wie im Browser.
- Popover, Menüs, Auswahlen und Dialoge öffnen sich über ihren Auslöser und schließen mit <Keys mac="Esc" other="Esc" /> oder einem Klick daneben. Ein Dialog dunkelt den Rahmen ab, in dem er liegt.
- **Zurücksetzen** bringt jedes Bedienelement in den gezeichneten Zustand zurück.

Die Vorschau ändert deine Datei nie. Rahmen mit [Motion](./motion) spielen dabei auch ihre Zeitleisten ab, und Bedienelemente funktionieren weiter, wenn du [Folien präsentierst](./slides). Drücke <Keys mac="Esc" other="Esc" />, wenn nichts geöffnet ist, um zum Bearbeiten zurückzukehren.

## In Code übernehmen

Wähle die Komponente aus und öffne den Tab **Code**, um sie als Vue-Komponente auf Basis von Reka UI oder als React-Komponente auf Basis von Radix zu sehen. Ihre Zustände werden zu CSS für Hover, Gedrückt, Fokus und Deaktiviert, und ihr Übergang wird ebenfalls als CSS geschrieben. [Exportierte](/developers/cli/exporting) Vue- und React-Komponenten funktionieren genauso, ebenso Storybook-Stories für Vue oder React; HTML-Stories zeigen jede Variante, reagieren aber nicht auf Klicks.

Verhalten wird mit der Komponente in `.fig`-Dateien gespeichert und kommt mit, wenn du sie kopierst oder in einer [Bibliothek](/user-guide/component-libraries) veröffentlichst.

## Einen Agenten fragen

Der [KI-Chat](./ai-chat) und [Coding-Agenten](./coding-agents) können ein Verhalten für dich hinzufügen, etwa mit „mach daraus einen Schalter“ oder „mach aus dem Set Plan eine Auswahl“, und dir sagen, was einer Komponente noch fehlt.
