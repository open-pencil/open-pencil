---
pageClass: guide
title: Comportamenti
description: Fai funzionare un componente come un vero pulsante, interruttore, cursore, menu, selettore o finestra di dialogo, provalo nell’anteprima ed esportalo come codice Vue o React.
---

# Comportamenti

Un comportamento fa funzionare un componente come un vero controllo nell’anteprima del design: gli interruttori scattano, i cursori si trascinano, i campi di testo accettano l’input e i selettori aprono il loro elenco. Non servono nuovi livelli.

Il comportamento dice quali proprietà del componente contengono il valore del controllo e quali slot ne disegnano le parti. I controlli vengono da [Reka UI](https://reka-ui.com).

<GuidePair>

<GuideImage name="behaviours/closed" alt="Una scheda Billing nell’anteprima con un selettore di piano su Free, sopra le righe di posti, rinnovo, fatture e pagamento" caption="Nell’anteprima" />
<GuideImage name="behaviours/open" alt="La stessa scheda con il selettore aperto sopra le righe: Free e Pro sotto Personal, una linea divisoria e Team" caption="Fai clic sul selettore, e il suo elenco si apre" />

</GuidePair>

## Scegliere un controllo

1. Seleziona un componente principale o un set di componenti. [Componenti](./components) spiega come crearne uno.
2. Nel pannello Design, fai clic su **+** accanto a **Comportamento**.
3. Scegli un controllo, o digita per cercarlo.

<GuideImage name="behaviours/picker" alt="L’elenco Aggiungi comportamento con i primi controlli, ognuno con una riga su cosa fa" />

Puoi scegliere tra Pulsante, Campo di testo, Area di testo, Campo numerico, Interruttore a pulsante, Interruttore, Casella di controllo, Pulsante di opzione, Gruppo radio, Gruppo di interruttori, Cursore, Avanzamento, Schede, Scheda singola, Comprimibile, Fisarmonica, Popover, Tooltip, Scheda al passaggio, Menu a tendina, Selettore e Finestra di dialogo. Per rimuovere un comportamento, fai clic su **−** accanto a **Comportamento**.

## Completare ciò che serve

Ogni controllo chiede ciò con cui lavora. Un interruttore ha bisogno di una proprietà che dica se è acceso; un cursore, degli slot che disegnano la traccia e la maniglia; un selettore, di un attivatore e del contenuto che apre.

<GuideImage name="behaviours/missing" alt="La sezione Comportamento di un Interruttore con la riga Ancora da impostare: Selezionato e un campo Selezionato senza proprietà scelta" />

Finché il controllo non funziona, una riga sotto il suo nome dice cosa manca ancora. Fai clic su un nome in quella riga per andare alla sua voce.

In ogni voce scegli la proprietà o lo slot che fa quel lavoro. Per usare come parte un livello che hai disegnato, come il pallino di un interruttore, rendilo prima uno slot con **Crea slot** (vedi [Componenti](./components)). Una voce può anche creare ciò che manca: **Aggiungi varianti Off e On** aggiunge le varianti di cui ha bisogno un valore, e **Aggiungi slot Cursore** aggiunge uno slot vuoto in ogni variante.

**Altre opzioni** raccoglie le voci di cui un controllo può fare a meno, come la maniglia di un interruttore o la proprietà che lo disattiva. Quando non manca più nulla, la sezione mostra **Pronto**. Una finestra di dialogo è pronta anche senza **Titolo**, ma la riga ne consiglia uno, perché il titolo dà il nome alla finestra per gli screen reader.

## Disegnare hover, pressione e altri stati

Un controllo può avere un aspetto diverso sotto il puntatore, mentre è premuto, con il focus da tastiera, disattivato e, per i campi e gli altri controlli dei moduli, quando non è valido. Ognuno di questi aspetti è una variante.

<GuideLegend>

<GuideImage name="behaviours/ready" alt="La sezione Comportamento di un Interruttore, contrassegnata come Pronto, con Selezionato legato a State, Cursore, Stati legato a Interaction e una transizione di 200 ms con Ease out" />

- **Stati** è la proprietà di variante che li disegna. Sotto, scegli quale suo valore corrisponde a ogni stato; uno stato su **Nessuno** appare come quello predefinito. Se il componente non ha ancora varianti, **Aggiungi varianti di stato** ne crea una per ogni stato, da disegnare.
- **Transizione** ammorbidisce il passaggio da uno stato al successivo. Fai clic su **+** per aggiungerne una e imposta durata e curva. Entrambe possono seguire [variabili di curva e di tempo](./variables).

</GuideLegend>

## Creare menu, selettori e finestre di dialogo

Popover, tooltip, schede al passaggio, menu a tendina, selettori e finestre di dialogo aprono il loro contenuto da un attivatore. Disegnali come un set di componenti con una proprietà **Open**:

1. Nella variante **Open=Off**, disegna l’attivatore a riposo.
2. Nella variante **Open=On**, disegna anche il contenuto dove compare: sotto o accanto all’attivatore, o sopra la cornice per una finestra di dialogo. Dagli una posizione assoluta, così sporge dal componente invece di ingrandirlo.
3. Nella sezione Comportamento, scegli la proprietà **Open** e gli slot **Attivatore** e **Contenuto**.

<GuideImage name="behaviours/open-variant" alt="Un set Plan select: la variante Open=Off mostra solo l’attivatore, la variante Open=On l’attivatore con il suo elenco sotto" />

La variante chiusa non deve per forza disegnare il contenuto. Perché un selettore mostri la voce scelta, imposta il suo **Valore**, in **Altre opzioni**, sulla proprietà di testo che mostra il suo attivatore.

## Aggiungere titoli e divisori a un elenco

Ogni livello nell’elenco di un menu o di un selettore è una voce che si può scegliere. Per farne un titolo o una linea divisoria, o per raggruppare voci sotto un titolo:

1. Seleziona il livello nell’elenco del componente principale. Seleziona la voce stessa, non un livello al suo interno.
2. In **Comportamento**, imposta **Ruolo** su **Etichetta**, **Separatore** o **Gruppo**. **Voce** lo rende di nuovo una voce.

<GuideImage name="behaviours/role" alt="La sezione Comportamento di un livello dell’elenco di un Selettore, con Ruolo su Separatore e l’indicazione che solo le voci si possono scegliere" />

Anche i livelli di un gruppo sono voci, etichette e separatori, e il gruppo prende il nome dalla sua etichetta. Etichette e separatori non vengono mai scelti nell’anteprima.

## Provarlo nell’anteprima

Metti un’[istanza](./components) del componente in una cornice, poi premi <Keys mac="⌥ ⌘ ↩" other="Ctrl Alt Enter" /> o fai clic su ▶ accanto a **Condividi**. L’anteprima fa funzionare le istanze della pagina come veri controlli, negli stati che hai disegnato; i componenti principali restano fermi.

- Gli interruttori scattano, i cursori si trascinano, le schede aprono i loro pannelli e i campi di testo accettano l’input, con la tastiera che funziona come in un browser.
- Popover, menu, selettori e finestre di dialogo si aprono dal loro attivatore e si chiudono con <Keys mac="Esc" other="Esc" /> o con un clic fuori. Una finestra di dialogo scurisce la cornice in cui si trova.
- **Ripristina** riporta ogni controllo a come è stato disegnato.

L’anteprima non modifica mai il file. Le cornici con [animazioni](./motion) riproducono anche le loro timeline, e i controlli continuano a funzionare quando [presenti le slide](./slides). Premi <Keys mac="Esc" other="Esc" /> quando non c’è niente di aperto per tornare alla modifica.

## Portarlo nel codice

Seleziona il componente e apri la scheda **Codice** per vederlo come componente Vue basato su Reka UI o come componente React basato su Radix. I suoi stati diventano CSS per hover, pressione, focus e disattivato, e anche la sua transizione è scritta in CSS. I componenti Vue e React [esportati](/developers/cli/exporting) funzionano allo stesso modo, e così le storie Storybook per Vue o React; le storie HTML mostrano ogni variante ma non rispondono ai clic.

I comportamenti si salvano con il componente nei file `.fig` e lo seguono quando lo copi o lo pubblichi in una [libreria](/user-guide/component-libraries).

## Chiedere a un agente

La [chat IA](./ai-chat) e gli [agenti di programmazione](./coding-agents) possono aggiungere un comportamento al posto tuo, ad esempio «trasformalo in un interruttore» o «fai del set Plan un selettore», e dirti cosa manca ancora a un componente.
