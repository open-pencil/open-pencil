---
pageClass: guide
title: Movimento
description: Anima i livelli di una cornice su una timeline in OpenPencil, cambia i tempi di keyframe e preset, e porta il movimento in Figma e nel codice esportato.
---

# Movimento

Il movimento anima i livelli di una cornice su una timeline, come fa Motion di Figma. Un livello si sposta, ruota, si ridimensiona, si dissolve e cambia dimensioni e angoli come dicono i suoi keyframe, e i preset di movimento di Figma fanno entrare o uscire i livelli. I file Figma mantengono il loro movimento quando li apri, li salvi o li copi.

<GuideImage name="motion/timeline" alt="La scheda Movimento accanto alla tela, e la timeline sotto: i keyframe di opacità e posizione della Card, e i preset Scala e Opacità del Badge e del Button" />

## Aprire la timeline

Seleziona una cornice, o un qualsiasi livello al suo interno, e apri la scheda **Movimento**, il rombo accanto a **Design** in cima alla barra laterale destra. La timeline della cornice si apre sotto la tela. Trascina la linea sopra di essa per darle più spazio.

La timeline elenca i livelli che si muovono. Sotto ogni livello ci sono i campi che anima, ciascuno con i suoi keyframe, e i preset che riproduce, come barre. La freccia accanto a un livello lo comprime, e l’ultimo pulsante della barra degli strumenti della timeline li comprime o li espande tutti. Fai clic su una riga per selezionarne il livello.

Mentre la scheda Movimento è aperta, la tela mostra la cornice nel punto della testina. Lascia la scheda, e i livelli si mostrano e si modificano come sono a riposo.

## Riprodurre e scorrere

Fai clic su **Riproduci** per riprodurre la timeline dalla testina, e di nuovo per metterla in pausa. Trascina la testina lungo il righello per vedere qualsiasi momento, e leggi il tempo accanto a **Riproduci**.

Con la testina attiva, <kbd>←</kbd> e <kbd>→</kbd> avanzano di un fotogramma, e <kbd>Home</kbd> torna all’inizio. I pulsanti alla fine del righello ingrandiscono e riducono la timeline; puoi anche avvicinare due dita sul trackpad, e scorrere di lato per muoverti nel tempo. Sulla riga di ogni campo, le frecce vanno al keyframe precedente o successivo.

Il pulsante delle impostazioni accanto al tempo imposta la **Durata** della timeline e la sua **Riproduzione**: una volta o in loop.

<GuideImage name="motion/settings" alt="Le impostazioni della timeline: una durata di 1600 ms, e Riproduzione impostata su una volta o in loop" />

## Animare un livello

Porta la testina dove deve arrivare un cambiamento, poi modifica il livello:

- Nella scheda Movimento, cambia la sua **Posizione**, **Scala**, **Rotazione**, **Dimensione**, **Opacità** o **Raggio angoli**.
- Sulla tela, spostalo, oppure ridimensiona o ruota un livello che non ha figli.

Ogni modifica aggiunge un keyframe alla testina. La prima volta che un campo cambia dopo l’inizio, conserva anche il suo vecchio valore in un keyframe nel keyframe precedente del livello, o all’inizio, così il campo si anima da dove si trovava. Se lo cambi proprio all’inizio, il campo prende il nuovo valore da lì in poi.

Il rombo accanto a una riga della scheda Movimento fissa ogni campo di quella riga dove si trova, come sia X sia Y di **Posizione**. È pieno quando la testina è su un keyframe della riga; fai clic su di esso in quel momento per rimuovere quel keyframe.

## Cambiare tempi e andamento

- Trascina un keyframe lungo la sua riga per cambiare quando viene riprodotto. Si ferma ai keyframe su entrambi i lati, e <kbd>Esc</kbd> lo rimette a posto mentre trascini.
- Fai clic sul tratto tra due keyframe per impostare, nella scheda Movimento, l’andamento con cui arriva al secondo. Un andamento può essere una delle tue [variabili di easing](./variables), così una sola modifica aggiorna ogni tratto che la usa.

<GuideImage name="motion/easing" alt="L’andamento di Posizione Y nella scheda Movimento per il tratto scelto nella timeline: Delicata" />

## Preset

I preset sono le animazioni già pronte di Figma: **Posizione**, **Scala**, **Rotazione**, **Dimensione**, **Opacità**, **Tracciato**, che disegna, cancella o percorre il contorno di un livello, e **Testo**, che fa entrare il testo spostandolo, dissolvendolo o sfocandolo per lettera, parola, riga o paragrafo. I livelli mantengono i preset con cui arrivano dai file Figma, e un [agente IA](#usare-l-ia-con-il-movimento) può aggiungerli.

- Trascina la barra di un preset per spostarlo, o trascina una delle estremità della barra per accorciarlo o allungarlo.
- Fai clic sulla barra per selezionarne il livello e aprire il preset nella scheda Movimento: il suo **Ritardo**, la **Durata** e l’andamento.

<GuideImage name="motion/preset" alt="Il preset Scala del Badge nella scheda Movimento: un ritardo di 500 ms, una durata di 500 ms ed Ease out" />

La sezione **Animazioni** della scheda Movimento elenca i preset del livello selezionato. Fai clic su uno per aprirlo, e fai clic su **−** per rimuoverlo.

## Riprodurre il movimento altrove

- **Anteprima.** Premi <Keys mac="⌥ ⌘ ↩" other="Ctrl Alt Enter" /> o fai clic su ▶ accanto a **Condividi**, e ogni frame della pagina riproduce la sua timeline come farebbe in una pagina web, in loop dove si ripete. Il pulsante di pausa accanto ad **Anteprima** le ferma tutte dove sono e le fa ripartire; **Ripristina** le riproduce dall’inizio e avvia anche le timeline che non partono da sole.
- **Figma.** Salvare o copiare mantiene i keyframe, i preset e il modo in cui si riproduce ogni timeline. I preset che aggiungi o modifichi in OpenPencil si riproducono in Figma, con le loro impostazioni nel suo pannello Motion.
- **Presentazioni.** Presentare una diapositiva ne riproduce la timeline. Per animare le diapositive di una presentazione un passaggio alla volta, usa la [scheda Anima](./slides#animare-una-diapositiva).
- **Codice.** Nella scheda **Codice**, HTML e Tailwind riproducono la timeline come animazioni CSS, e i componenti React e Vue la riproducono con la libreria Motion: `motion/react` in React e `motion-v` in Vue. Vengono esportati anche le animazioni di riempimento e contorno dei livelli vettoriali, i tagli dei tracciati e i preset Testo e Tracciato; solo i campi 3D non ancora. Vedi [Il movimento nel codice esportato](/developers/cli/exporting#motion-in-exported-code).

## Usare l’IA con il movimento

La [chat IA](./ai-chat) e gli [agenti di programmazione](./coding-agents) scrivono il movimento in design JSX: keyframe su qualsiasi livello, preset e la timeline di una cornice. Chiedi loro di animare una cornice, e modifica sulla timeline ciò che hanno creato.
