---
pageClass: guide
title: Diapositive
description: Crea una presentazione in OpenPencil, ordina le diapositive, aggiungi note del relatore e animazioni, presentala e apri o esporta file Figma Slides.
---

# Diapositive

Una presentazione è un documento fatto di diapositive, costruite con gli stessi livelli, componenti, variabili e librerie dei tuoi design. OpenPencil apre e salva i file Figma Slides (`.deck`) ed esporta le presentazioni in PDF e PowerPoint.

<GuideImage name="slides/grid" alt="Una presentazione in Vista griglia: la striscia a sinistra elenca cinque diapositive in due sezioni, e la tela le mostra in righe" />

## Creare una presentazione

Nella pagina iniziale, fai clic su **Slide**. La nuova presentazione parte con una diapositiva.

Per lavorare su una presentazione Figma Slides, apri il suo file `.deck` come qualsiasi altro file. Le sue sezioni, le dimensioni delle diapositive, le note del relatore, le diapositive saltate, le transizioni e le animazioni arrivano con lei, e il salvataggio le riscrive.

## Aggiungere e ordinare le diapositive

La striscia delle diapositive, dove un design mostra le sue pagine, elenca le diapositive in ordine.

- Fai clic su **+** in cima alla striscia, o premi <Keys mac="⇧ S" other="Shift S" />, per aggiungere una diapositiva dopo quella selezionata. Una nuova diapositiva prende le dimensioni di quella che la precede.
- Trascina una diapositiva nella striscia, o sulla tela tramite il suo numero, per spostarla. Rilasciala tra due righe della tela per iniziare una nuova sezione.
- Fai clic destro su una diapositiva per altre opzioni:

<GuideImage name="slides/slide-menu" alt="Il menu di una diapositiva: Nuova diapositiva, Duplica, Salta diapositiva, Sposta in una nuova sezione ed Elimina" />

**Salta diapositiva** mantiene la diapositiva nella presentazione ma la esclude dalla presentazione a schermo e dal PDF. Le diapositive saltate perdono il loro numero nella striscia. **Sposta in una nuova sezione** inizia una sezione con le diapositive selezionate, e la freccia accanto alla prima diapositiva di una sezione la comprime.

Seleziona più diapositive con <Keys mac="⇧" other="Shift" /> o <Keys mac="⌘" other="Ctrl" /> per duplicarle, saltarle, spostarle o eliminarle insieme.

## Lavorare su una sola diapositiva

Il pulsante in cima alla striscia passa da una vista all’altra:

- **Vista griglia** mostra l’intera presentazione, una sezione per riga.
- **Vista diapositiva** adatta alla tela una sola diapositiva, quella selezionata nella striscia. La selezione, l’incolla e l’elenco Livelli restano su quella diapositiva. Premi <kbd>↑</kbd> e <kbd>↓</kbd> nella striscia per andare alla diapositiva precedente o successiva.

<GuideImage name="slides/slide-view" alt="Vista diapositiva: la diapositiva dell’agenda riempie la tela, con le sue note del relatore sotto" />

## Aggiungere note del relatore

Scrivi nel campo sotto la diapositiva, in Vista diapositiva. Trascina la linea sopra di esso per dare più spazio alle note. Le note compaiono nella finestra del relatore e finiscono nei file PowerPoint.

## Cambiare le dimensioni delle diapositive

Fai clic su una parte vuota della tela, così che non sia selezionato nulla. In **Dimensioni diapositiva** nel pannello Design, scegli **16:9**, **4:3**, **Quadrato** o **Verticale**, oppure scrivi una larghezza e un’altezza. Ogni diapositiva della presentazione prende le nuove dimensioni.

Con **Ridimensiona contenuto** attivo, ciò che c’è su ogni diapositiva viene scalato per adattarsi. Disattivalo perché i livelli seguano invece i loro vincoli, come quando ridimensioni una cornice.

## Animare una diapositiva

Metti una diapositiva in Vista diapositiva, poi apri la scheda **Anima**, la bacchetta accanto a **Design** in cima alla barra laterale destra.

<GuideImage name="slides/animate" alt="La scheda Anima: la transizione Spingi della diapositiva dell’agenda, e i suoi passaggi con le impostazioni del secondo aperte" />

**Transizione diapositiva** imposta come la presentazione passa a questa diapositiva. Fai clic su **+** per aggiungerne una, poi scegli il suo stile: Dissolvenza, Animazione intelligente, Spingi, Scorri dentro, Scorri fuori, Sposta dentro o Sposta fuori. Animazione intelligente per ora si riproduce come Dissolvenza, e mantiene la sua impostazione nei file Figma Slides. Imposta la direzione, la durata e l’andamento, e se attende un clic o prosegue da sola dopo un ritardo.

**Animazioni** fa entrare i livelli della diapositiva, o li fa uscire, un passaggio alla volta:

1. Seleziona dei livelli sulla diapositiva.
2. Fai clic su **+** accanto ad **Animazioni**. Ogni livello diventa un passaggio.
3. Fai clic su un passaggio per aprirne le impostazioni: entrata o uscita, una dissolvenza o uno scorrimento e in quale direzione, la durata e l’andamento, e se parte al clic o dopo il passaggio precedente.

Trascina i passaggi per cambiarne l’ordine, e fai clic su **−** per rimuoverne uno. **Riproduci** mostra i passaggi della diapositiva sulla tela, uno dopo l’altro.

Durate e andamenti possono usare le [variabili di easing e di tempo](./variables), così una sola modifica aggiorna ogni diapositiva che le usa.

## Presentare

Fai clic sul pulsante **Presenta** in cima alla barra laterale destra.

<GuideImage name="slides/present-menu" alt="Il menu Presenta: Presenta, Presenta dall’inizio e Presenta con note del relatore" />

- **Presenta** parte dalla diapositiva in cui ti trovi, o da quella selezionata.
- **Presenta dall’inizio** parte dalla prima diapositiva.
- **Presenta con note del relatore** apre anche la finestra del relatore, da tenere sul tuo schermo.

La presentazione riempie lo schermo, e le diapositive saltate vengono escluse. Pulsanti, interruttori e altri controlli con [comportamenti](./components#far-funzionare-un-componente-come-un-controllo) continuano a funzionare sulle diapositive.

| Per | Premi |
| --- | --- |
| Riprodurre il passaggio o la diapositiva successiva | <kbd>→</kbd>, <kbd>↓</kbd>, <kbd>Space</kbd>, <kbd>Enter</kbd>, <kbd>Page Down</kbd> o <kbd>N</kbd>, oppure fai clic |
| Tornare indietro | <kbd>←</kbd>, <kbd>↑</kbd>, <kbd>Backspace</kbd>, <kbd>Page Up</kbd> o <kbd>P</kbd> |
| Andare alla prima o all’ultima diapositiva | <kbd>Home</kbd> o <kbd>End</kbd> |
| Interrompere la presentazione | <kbd>Esc</kbd> |

### La finestra del relatore

<GuideImage name="slides/presenter" alt="La finestra del relatore: la diapositiva dell’agenda, la diapositiva successiva, le note del relatore dell’agenda e tutte le diapositive in basso" />

La finestra del relatore mostra la diapositiva sullo schermo, quella successiva, le tue note per questa diapositiva e quale passaggio delle sue animazioni è stato riprodotto. In alto ci sono il numero della diapositiva, un orologio e un timer, che **Riavvia il timer** riporta a zero, e in basso tutte le diapositive, per saltare a una qualsiasi.

Gli stessi tasti funzionano anche lì, così come le frecce sotto la diapositiva. Ingrandisci o rimpicciolisci le note con i pulsanti accanto a esse. Nell’app desktop la finestra del relatore è una finestra a sé; nel browser si apre in una nuova finestra, che il browser potrebbe chiederti di consentire.

## Esportare una presentazione

Fai clic su una parte vuota della tela, così che non sia selezionato nulla, poi [esporta la pagina](./exporting):

- **PDF** crea una pagina per ogni diapositiva, nell’ordine della presentazione, escludendo le diapositive saltate.
- **PPTX** crea una diapositiva PowerPoint per ogni diapositiva, con le sue note del relatore. Le diapositive saltate restano, nascoste.

Seleziona prima delle diapositive per esportare solo quelle, come immagini o in qualsiasi altro formato.

Per dare la presentazione stessa a chi usa Figma, salvala come file `.deck`.

## Usare l’IA con una presentazione

La [chat IA](./ai-chat) e gli [agenti di programmazione](./coding-agents) ricevono strumenti per le presentazioni mentre ne è aperta una. Possono leggere la struttura della presentazione, aggiungere e spostare diapositive, scrivere note del relatore, saltare diapositive e impostare transizioni e animazioni, e progettano ogni diapositiva con gli stessi strumenti che usano sui design.
