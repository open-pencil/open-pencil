---
pageClass: guide
title: Status
description: Markiere, wo jeder Screen oder jede Komponente steht, etwa Draft, In review oder Ready for dev, und wähle die Status, die dein Team verwendet.
---

# Status

Ein Status zeigt allen, wo ein Teil des Designs steht: noch ein Entwurf, wartet auf Review oder bereit zur Umsetzung. Sektionen, Rahmen, Komponenten und Instanzen können einen neben ihrem Namen auf der Arbeitsfläche zeigen.

<GuideImage name="statuses/canvas" alt="Eine Sektion „Cart“ mit dem Status In review neben ihrem Titel, ein Rahmen „Payment“ mit einem grünen Punkt nach seinem Namen und der Bereich Status im Design-Panel mit In review" />

## Einer Ebene einen Status geben

1. Wähle eine Sektion, einen Rahmen, eine Komponente oder eine Instanz aus, die direkt auf der Seite oder in einer Sektion liegt.
2. Klick im Design-Panel auf **+** neben **Status** und wähle einen Status.

Eine Sektion zeigt ihren Status als Etikett neben ihrem Titel; ein Rahmen oder eine Komponente zeigt einen farbigen Punkt nach dem Namen.

Sind mehrere Ebenen ausgewählt, gilt der Status für alle. Können ihn nur einige tragen, zeigt das Panel, für wie viele er gesetzt wurde.

## Einen Status ändern oder entfernen

Wähle im Bereich **Status** einen anderen Status aus dem Menü oder klick auf **−**, um ihn zu entfernen. Auf der Arbeitsfläche bietet ein Klick auf das Etikett einer Sektion oder den Punkt eines Rahmens dieselben Möglichkeiten.

Ein Rahmen in einem anderen Rahmen oder in einer Sektion mit eigenem Status zeigt keinen. Hatte er schon einen, nennt das Panel die Ebene, die ihn verdeckt, und der Status erscheint wieder, sobald die Ebene herausbewegt wird.

## Deine Status wählen

Jede Datei hat ihre eigene Liste von Status. Eine neue Datei beginnt mit Figmas **Ready for dev** und **Completed**.

1. Klick ohne Auswahl im Design-Panel auf die Schaltfläche neben **Status**. **Status bearbeiten…** im Bereich Status einer Ebene oder in ihrem Menü auf der Arbeitsfläche öffnet denselben Dialog.
2. Willst du mit einer fertigen Liste beginnen, wähle eine **Vorlage**; sie ersetzt die ganze Liste: **Figma-Übergabe**, **Einfach** (Draft, In progress, Done) oder **Design-Review** (Draft, In review, Changes requested, Approved, Ready for dev, Shipped).
3. Benenne einen Status um, klick auf seinen Punkt, um die Farbe zu ändern, zieh ihn an eine andere Stelle oder gib unter der Liste einen Namen ein und drück Enter, um einen hinzuzufügen.
4. Klick auf **Anwenden** und schließ den Dialog.

Vor dem Anwenden zeigt der Dialog, wie viele Ebenen von einem Status in einen anderen wechseln würden. Löschst du einen Status, den Ebenen verwenden, wählst du, wohin sie wechseln: zu einem anderen Status oder zu keinem. Das Anwenden ist ein einziger Rückgängig-Schritt.

## Mit Figma-Dateien arbeiten

**Ready for dev** und **Completed** werden als Figmas eigene Status geöffnet und gespeichert, sodass sie in Figma und im Dev Mode erscheinen. Sie bleiben auch nach dem Umbenennen Figmas Status, sodass **Done** und **Shipped** aus den Vorlagen als Completed gespeichert werden; der Dialog markiert diese Status. Andere Status bleiben für OpenPencil in der Datei, und ein in Figma geänderter Status gewinnt, wenn die Datei wieder geöffnet wird.

## Agenten Status lesen und setzen lassen

Der KI-Chat und Coding-Agents können die Ebenen mit jedem Status auflisten und Status setzen, etwa um alles zu finden, was noch im Review ist. Skripte verwenden `openpencil.statuses` und `openpencil.setStatus`; siehe [Skripte](/de/developers/cli/scripting) und die [Werkzeuge des MCP-Servers](/developers/mcp-server#statuses).
