---
pageClass: guide
title: Folien
description: In OpenPencil eine Präsentation erstellen, ihre Folien anordnen, Vortragsnotizen und Animationen hinzufügen, sie vorführen und Figma-Slides-Dateien öffnen oder exportieren.
---

# Folien

Eine Präsentation ist ein Dokument aus Folien, gebaut aus denselben Ebenen, Komponenten, Variablen und Bibliotheken wie deine Designs. OpenPencil öffnet und speichert Figma-Slides-Dateien (`.deck`) und exportiert Präsentationen als PDF und PowerPoint.

<GuideImage name="slides/grid" alt="Eine Präsentation in der Rasteransicht: Der Folienstreifen links listet fünf Folien in zwei Abschnitten auf, und die Arbeitsfläche zeigt sie in Reihen" />

## Eine Präsentation erstellen

Klicke auf der **Startseite** auf **Folien**. Die neue Präsentation beginnt mit einer Folie.

Um an einer Präsentation aus Figma Slides zu arbeiten, öffne ihre `.deck`-Datei wie jede andere Datei. Ihre Abschnitte, ihre Foliengröße, Vortragsnotizen, übersprungene Folien, Übergänge und Animationen kommen mit, und beim Speichern werden sie zurückgeschrieben.

## Folien hinzufügen und anordnen

Der Folienstreifen, wo ein Design seine Seiten zeigt, listet die Folien der Reihe nach auf.

- Klicke oben im Folienstreifen auf **+** oder drücke <Keys mac="⇧ S" other="Shift S" />, um nach der ausgewählten Folie eine hinzuzufügen. Eine neue Folie bekommt die Größe der Folie davor.
- Zieh eine Folie im Folienstreifen oder auf der Arbeitsfläche an ihrer Nummer, um sie zu verschieben. Lass sie zwischen zwei Reihen der Arbeitsfläche los, um einen neuen Abschnitt zu beginnen.
- Klicke mit der rechten Maustaste auf eine Folie für weitere Befehle:

<GuideImage name="slides/slide-menu" alt="Das Menü einer Folie: Neue Folie, Duplizieren, Folie überspringen, In neuen Abschnitt verschieben und Löschen" />

**Folie überspringen** behält die Folie in der Präsentation, lässt sie aber beim Vorführen und im PDF weg. Übersprungene Folien verlieren ihre Nummer im Folienstreifen. **In neuen Abschnitt verschieben** beginnt mit den ausgewählten Folien einen Abschnitt, und der Pfeil neben der ersten Folie eines Abschnitts klappt ihn ein.

Wähle mehrere Folien mit <Keys mac="⇧" other="Shift" /> oder <Keys mac="⌘" other="Ctrl" /> aus, um sie gemeinsam zu duplizieren, zu überspringen, zu verschieben oder zu löschen.

## An einer einzelnen Folie arbeiten

Der Button oben im Folienstreifen wechselt zwischen zwei Ansichten:

- **Rasteransicht** zeigt die ganze Präsentation, einen Abschnitt pro Reihe.
- **Folienansicht** passt eine Folie in die Arbeitsfläche ein, die im Folienstreifen ausgewählte. Auswählen, Einfügen und die Ebenenliste bleiben auf dieser Folie. Drücke im Folienstreifen <kbd>↑</kbd> und <kbd>↓</kbd>, um zur Folie davor oder danach zu gehen.

<GuideImage name="slides/slide-view" alt="Folienansicht: Die Agenda-Folie füllt die Arbeitsfläche, darunter ihre Vortragsnotizen" />

## Vortragsnotizen hinzufügen

Tippe in der Folienansicht in das Feld unter der Folie. Zieh die Linie darüber, um den Notizen mehr Platz zu geben. Die Notizen erscheinen im Referentenfenster und kommen in PowerPoint-Dateien mit.

## Die Foliengröße ändern

Klicke auf eine leere Stelle der Arbeitsfläche, sodass nichts ausgewählt ist. Wähle im Design-Panel unter **Foliengröße** **16:9**, **4:3**, **Quadrat** oder **Hochformat** oder gib eine Breite und Höhe ein. Jede Folie der Präsentation bekommt die neue Größe.

Ist **Inhalt skalieren** eingeschaltet, wird der Inhalt jeder Folie passend skaliert. Schalte es aus, damit die Ebenen stattdessen ihren Einschränkungen folgen, wie beim Ändern der Größe eines Rahmens.

## Eine Folie animieren

Zeige eine Folie in der Folienansicht und öffne dann den Tab **Animieren**, den Zauberstab neben **Design** oben in der rechten Seitenleiste.

<GuideImage name="slides/animate" alt="Der Tab Animieren: der Übergang Schieben der Agenda-Folie und ihre Schritte, die Einstellungen des zweiten geöffnet" />

**Folienübergang** legt fest, wie die Präsentation zu dieser Folie wechselt. Klicke auf **+**, um einen hinzuzufügen, und wähle dann seinen Stil: Überblenden, Smart Animate, Schieben, Hereingleiten, Hinausgleiten, Hereinbewegen oder Hinausbewegen. Smart Animate wird vorerst als Überblenden abgespielt und behält seine Einstellung in Figma-Slides-Dateien. Lege seine Richtung, seine Dauer und sein Easing fest und ob er auf einen Klick wartet oder nach einer Verzögerung von selbst weitergeht.

**Animationen** lässt die Ebenen der Folie Schritt für Schritt erscheinen oder verschwinden:

1. Wähle Ebenen auf der Folie aus.
2. Klicke neben **Animationen** auf **+**. Jede Ebene wird zu einem Schritt.
3. Klicke auf einen Schritt, um seine Einstellungen zu öffnen: ein oder aus, ein Einblenden oder ein Gleiten und in welche Richtung, seine Dauer und sein Easing und ob er bei einem Klick oder nach dem vorherigen Schritt beginnt.

Zieh Schritte, um ihre Reihenfolge zu ändern, und klicke auf **−**, um einen zu entfernen. **Animationen abspielen** zeigt die Schritte der Folie nacheinander auf der Arbeitsfläche.

Dauer und Easing können [Timing- und Easing-Variablen](./variables) verwenden, sodass eine Änderung jede Folie aktualisiert, die sie verwendet.

## Eine Präsentation vorführen

Klicke oben in der rechten Seitenleiste auf den Button **Präsentieren**.

<GuideImage name="slides/present-menu" alt="Das Menü Präsentieren: Präsentieren, Von Anfang an präsentieren und Mit Sprechernotizen präsentieren" />

- **Präsentieren** beginnt mit der Folie, auf der du bist, oder mit der ausgewählten.
- **Von Anfang an präsentieren** beginnt mit der ersten Folie.
- **Mit Sprechernotizen präsentieren** öffnet zusätzlich das Referentenfenster, das du auf deinem eigenen Bildschirm behältst.

Die Präsentation füllt den Bildschirm, und übersprungene Folien werden weggelassen. Buttons, Schalter und andere Bedienelemente mit [Verhalten](./components#eine-komponente-wie-ein-bedienelement-funktionieren-lassen) funktionieren auf den Folien weiter.

| Um | Drücke |
| --- | --- |
| Den nächsten Schritt oder die nächste Folie abzuspielen | <kbd>→</kbd>, <kbd>↓</kbd>, <kbd>Space</kbd>, <kbd>Enter</kbd>, <kbd>Page Down</kbd> oder <kbd>N</kbd> oder klicke |
| Zurückzugehen | <kbd>←</kbd>, <kbd>↑</kbd>, <kbd>Backspace</kbd>, <kbd>Page Up</kbd> oder <kbd>P</kbd> |
| Zur ersten oder letzten Folie zu gehen | <kbd>Home</kbd> oder <kbd>End</kbd> |
| Die Präsentation zu beenden | <kbd>Esc</kbd> |

### Das Referentenfenster

<GuideImage name="slides/presenter" alt="Das Referentenfenster: die Agenda-Folie, die nächste Folie, die Vortragsnotizen der Agenda und unten alle Folien" />

Das Referentenfenster zeigt die Folie auf dem Bildschirm, die nächste, deine Notizen zu dieser Folie und welcher Schritt ihrer Animationen gespielt wurde. Oben stehen die Foliennummer, eine Uhr und ein Timer, den **Timer neu starten** auf null zurücksetzt, und unten alle Folien, um zu jeder davon zu springen.

Dieselben Tasten funktionieren darin, ebenso die Pfeile unter der Folie. Mit den Buttons neben den Notizen machst du sie größer oder kleiner. In der Desktop-App ist das Referentenfenster ein eigenes Fenster; im Browser öffnet es sich in einem neuen Fenster, das du im Browser vielleicht erlauben musst.

## Eine Präsentation exportieren

Klicke auf eine leere Stelle der Arbeitsfläche, sodass nichts ausgewählt ist, und [exportiere dann die Seite](./exporting):

- **PDF** erstellt eine Seite pro Folie in der Reihenfolge der Präsentation und lässt übersprungene Folien weg.
- **PPTX** erstellt eine PowerPoint-Folie pro Folie, mit ihren Vortragsnotizen. Übersprungene Folien bleiben drin, ausgeblendet.

Wähle vorher Folien aus, um nur diese zu exportieren, als Bilder oder in jedem anderen Format.

Um einer Figma-Nutzerin oder einem Figma-Nutzer die Präsentation selbst zu geben, speichere sie als `.deck`-Datei.

## KI mit einer Präsentation verwenden

Der [KI-Chat](./ai-chat) und [Coding-Agenten](./coding-agents) bekommen Werkzeuge für Präsentationen, solange eine geöffnet ist. Sie können die Gliederung der Präsentation lesen, Folien hinzufügen und verschieben, Vortragsnotizen schreiben, Folien überspringen und Übergänge und Animationen festlegen, und sie gestalten jede Folie mit denselben Werkzeugen, die sie für Designs verwenden.
