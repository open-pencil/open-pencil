---
pageClass: guide
title: Motion
description: In OpenPencil die Ebenen eines Rahmens auf einer Zeitleiste animieren, Keyframes und Presets neu timen und die Animation nach Figma und in exportierten Code mitnehmen.
---

# Motion

Motion animiert die Ebenen eines Rahmens auf einer Zeitleiste, so wie Motion in Figma. Eine Ebene bewegt sich, dreht sich, skaliert, blendet ein oder aus und ändert Größe und Ecken, wie es ihre Keyframes vorgeben, und die Motion-Presets von Figma lassen Ebenen erscheinen oder verschwinden. Figma-Dateien behalten ihre Animation, wenn du sie öffnest, speicherst oder kopierst.

<GuideImage name="motion/timeline" alt="Der Tab Motion neben der Arbeitsfläche und darunter die Zeitleiste: die Keyframes für Deckkraft und Position der Card und die Presets Skalierung und Deckkraft von Badge und Button" />

## Die Zeitleiste öffnen

Wähle einen Rahmen oder eine beliebige Ebene darin aus und öffne den Tab **Motion**, die Raute neben **Design** oben in der rechten Seitenleiste. Die Zeitleiste des Rahmens öffnet sich unter der Arbeitsfläche. Zieh die Linie darüber, um ihr mehr Platz zu geben.

Die Zeitleiste listet die Ebenen auf, die sich bewegen. Unter jeder Ebene stehen die Felder, die sie animiert, jeweils mit ihren Keyframes, und die Presets, die sie abspielt, als Balken. Der Pfeil neben einer Ebene klappt sie ein, und der letzte Button der Werkzeugleiste der Zeitleiste klappt alle ein oder aus. Klicke auf eine Zeile, um ihre Ebene auszuwählen.

Solange der Tab Motion geöffnet ist, zeigt die Arbeitsfläche den Rahmen am Abspielkopf. Verlässt du den Tab, werden die Ebenen in ihrem Ruhezustand gezeigt und bearbeitet.

## Abspielen und durchsuchen

Klicke auf **Abspielen**, um die Zeitleiste ab dem Abspielkopf abzuspielen, und noch einmal, um sie anzuhalten. Zieh den Abspielkopf am Lineal entlang, um jeden Moment zu sehen, und lies die Zeit neben **Abspielen** ab.

Ist der Abspielkopf fokussiert, gehen <kbd>←</kbd> und <kbd>→</kbd> ein Bild weiter, und <kbd>Home</kbd> springt zum Anfang. Die Buttons am Ende des Lineals vergrößern und verkleinern die Zeitleiste; du kannst auch auf einem Trackpad mit zwei Fingern zoomen und seitlich wischen, um dich durch die Zeit zu bewegen. In der Zeile jedes Felds springen die Pfeile zum vorherigen oder nächsten Keyframe.

Der Einstellungsbutton neben der Zeit legt die **Dauer** der Zeitleiste und ihre **Wiedergabe** fest: einmal oder in einer Schleife.

<GuideImage name="motion/settings" alt="Zeitleisteneinstellungen: eine Dauer von 1600 ms und Wiedergabe auf Einmal oder Schleife" />

## Eine Ebene animieren

Setze den Abspielkopf dorthin, wo eine Änderung ankommen soll, und ändere dann die Ebene:

- Ändere im Tab Motion ihre **Position**, **Skalierung**, **Drehung**, **Größe**, **Deckkraft** oder ihren **Eckenradius**.
- Verschiebe sie auf der Arbeitsfläche, oder ändere die Größe einer Ebene ohne Kinder oder drehe sie.

Jede Änderung fügt am Abspielkopf einen Keyframe hinzu. Ändert sich ein Feld zum ersten Mal nach dem Anfang, behält es außerdem seinen alten Wert in einem Keyframe am vorherigen Keyframe der Ebene oder am Anfang, sodass das Feld von dort animiert, wo es war. Wird es genau am Anfang geändert, gilt der neue Wert von dort an.

Die Raute neben einer Zeile des Tabs Motion setzt für jedes Feld dieser Zeile einen Keyframe mit seinem aktuellen Wert, etwa für X und Y von **Position**. Sie ist ausgefüllt, wenn der Abspielkopf auf einem Keyframe der Zeile steht; klicke dann darauf, um diesen Keyframe zu entfernen.

## Timing und Easing ändern

- Zieh einen Keyframe entlang seiner Zeile, um zu ändern, wann er abgespielt wird. Er stoppt an den Keyframes links und rechts, und <kbd>Esc</kbd> setzt ihn während des Ziehens zurück.
- Klicke auf den Abschnitt zwischen zwei Keyframes, um im Tab Motion festzulegen, mit welchem Easing er in den zweiten übergeht. Ein Easing kann eine deiner [Easing-Variablen](./variables) sein, sodass eine Änderung jeden Abschnitt aktualisiert, der sie verwendet.

<GuideImage name="motion/easing" alt="Das Easing von Position Y im Tab Motion für den in der Zeitleiste gewählten Abschnitt: Gentle" />

## Presets

Presets sind die fertigen Animationen von Figma: **Position**, **Skalierung**, **Drehung**, **Größe**, **Deckkraft**, **Pfad**, das die Kontur einer Ebene zeichnet, löscht oder an ihr entlangläuft, und **Text**, das Text buchstaben-, wort-, zeilen- oder absatzweise hereinbewegt, einblendet oder aus der Unschärfe holt. Ebenen behalten die Presets, mit denen sie aus Figma-Dateien kommen, und ein [KI-Agent](#ki-mit-motion-verwenden) kann sie hinzufügen.

- Zieh den Balken eines Presets, um es zu verschieben, oder zieh eines seiner Enden, um es kürzer oder länger zu machen.
- Klicke auf den Balken, um seine Ebene auszuwählen und das Preset im Tab Motion zu öffnen: seine **Verzögerung**, seine **Dauer** und sein Easing.

<GuideImage name="motion/preset" alt="Das Preset Skalierung des Badge im Tab Motion: eine Verzögerung von 500 ms, eine Dauer von 500 ms und Ease out" />

Der Abschnitt **Animationen** des Tabs Motion listet die Presets der ausgewählten Ebene auf. Klicke auf eines, um es zu öffnen, und auf **−**, um es zu entfernen.

## Motion anderswo abspielen

- **Vorschau.** Drücke <Keys mac="⌥ ⌘ ↩" other="Ctrl Alt Enter" /> oder klicke neben **Teilen** auf ▶, und jeder Frame der Seite spielt seine Zeitleiste ab wie auf einer Webseite, in Schleife, wo er sich wiederholt. Die Pause-Taste neben **Vorschau** hält alle an, wo sie sind, und spielt sie weiter; **Zurücksetzen** spielt sie von vorn ab und startet auch die Zeitleisten, die nicht von selbst abspielen.
- **Figma.** Speichern oder Kopieren behält die Keyframes, die Presets und wie jede Zeitleiste abgespielt wird. Presets, die du in OpenPencil hinzufügst oder änderst, werden in Figma abgespielt, mit ihren Einstellungen im Motion-Panel von Figma.
- **Präsentationen.** Beim Vorführen einer Folie wird ihre Zeitleiste abgespielt. Um die Folien einer Präsentation Schritt für Schritt zu animieren, verwende den [Tab Animieren](./slides#eine-folie-animieren).
- **Code.** Im Tab **Code** spielen HTML und Tailwind die Zeitleiste als CSS-Animationen ab, und React- und Vue-Komponenten spielen sie mit der Motion-Bibliothek ab: `motion/react` in React und `motion-v` in Vue. Auch die Füllungs- und Konturanimationen von Vektorebenen, Pfadkürzungen und die Presets Text und Pfad werden exportiert; nur 3D-Felder noch nicht. Siehe [Motion in exported code](/developers/cli/exporting#motion-in-exported-code).

## KI mit Motion verwenden

Der [KI-Chat](./ai-chat) und [Coding-Agenten](./coding-agents) schreiben Animationen in Design-JSX: Keyframes auf jeder Ebene, Presets und die Zeitleiste eines Rahmens. Bitte sie, einen Rahmen zu animieren, und ändere auf der Zeitleiste, was sie erstellt haben.
