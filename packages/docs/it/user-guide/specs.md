---
pageClass: guide
title: Specifiche
description: Scrivi la documentazione di design sulla tela in Markdown, con vere istanze dei componenti, e consegnala a persone e agenti come file .md.
---

# Specifiche

Una specifica è un documento che sta sulla tela accanto ai design che descrive. Il suo testo è Markdown, e ogni suo blocco è un livello: titoli, paragrafi, elenchi, citazioni, codice e istanze dei tuoi componenti.

<GuideImage name="specs/spec" alt="Una specifica accanto al set di componenti Button: un titolo, un paragrafo che mostra i valori di due variabili, un’istanza Button attiva, un elenco di attività e la raccolta Theme come tabella" />

## Aggiungere una specifica

Premi <Keys mac="D" other="D" />, poi fai clic dove deve iniziare la specifica. Si apre con un titolo pronto da sovrascrivere.

Per partire da un file, trascina un file `.md` sulla tela, oppure scegli **File → Inserisci…**. Aprire un file `.md` con **File → Apri…** crea un nuovo documento con la specifica al suo interno.

## Scrivere in una specifica

Fai doppio clic su un blocco per scriverci. Il cursore si posiziona dove hai fatto clic, e un clic su un altro blocco della stessa specifica ti porta lì. Grassetto, corsivo, collegamenti ed elenchi funzionano come in qualsiasi testo.

Ogni blocco che modifichi riscrive il suo Markdown. I blocchi che non hai toccato mantengono il Markdown esattamente com’era scritto.

Mentre scrivi, la tastiera si sposta tra i blocchi come in un documento:

- <Keys mac="Enter" other="Enter" /> divide un paragrafo o un titolo nel punto del cursore; dopo un titolo, il resto diventa un paragrafo. In un elenco o in una citazione inizia un nuovo elemento o una nuova riga, e sull’ultima riga vuota esce verso un nuovo paragrafo.
- <Keys mac="⌫" other="Backspace" /> all’inizio di un blocco lo unisce alla fine del blocco sopra.
- I tasti freccia proseguono nel blocco sopra o sotto dalla prima o dall’ultima riga di un blocco, e nel blocco successivo dal suo inizio o dalla sua fine.
- <Keys mac="Tab" other="Tab" /> annida un elemento di elenco sotto quello precedente, e <Keys mac="⇧ Tab" other="Shift Tab" /> lo riporta fuori.

Scrivi `/` all’inizio di un blocco, o dopo uno spazio, per aprire un menu di blocchi da inserire: i tipi di blocco, un divisore e i componenti del documento. Continua a scrivere per filtrarlo, come `/head` per i titoli o `/butt` per un componente Button, poi premi <Keys mac="Enter" other="Enter" /> o fai clic su una riga. Un blocco lasciato vuoto diventa quello che scegli; altrimenti la scelta viene inserita dopo. Un divisore o un componente è seguito da un nuovo paragrafo in cui scrivere. <Keys mac="Esc" other="Esc" /> chiude il menu e lascia la `/` come l’hai scritta.

<GuideImage name="specs/insert" alt="Il menu / di una specifica: Paragrafo, tre titoli, elenchi puntati, numerati e di attività, Citazione e Blocco di codice" />

Scrivi una scorciatoia all’inizio di un paragrafo, seguita da uno spazio, per trasformarlo in un altro blocco:

| Scrivi | Per ottenere |
| --- | --- |
| `#`, `##`, `###` | Titolo 1, 2 o 3 |
| `-` o `*` | Elenco puntato |
| `1.` | Elenco numerato |
| `[]` o `[ ]` | Elenco di attività (`[x]` per un elemento spuntato) |
| `>` | Citazione |

Mentre scrivi in un blocco, la sezione Specifica del pannello Design lo formatta con ciò che il Markdown può contenere: **Blocco** lo trasforma in un paragrafo, un titolo, un elenco, un elenco di attività, una citazione o un blocco di codice, e **Formattazione testo** rende le parole selezionate in grassetto, corsivo, barrate o codice. **Collegamento** le collega. Font, dimensione e colore appartengono alla specifica, quindi non vengono offerti.

Fai clic sulla casella di un elemento di attività per spuntarlo o toglierne la spunta; il suo Markdown segue come `- [x]` o `- [ ]`.

Il Markdown in linea prende il suo stile quando scrivi il segno di chiusura: `**bold**`, `*italic*`, `~~strikethrough~~` e `` `code` ``. Dopo, la scrittura prosegue nello stile del paragrafo.

Scrivi ```` ``` ````, eventualmente con un linguaggio come ```` ```ts ````, e premi <Keys mac="Enter" other="Enter" /> per un blocco di codice. Ognuna di queste modifiche è un passaggio di annullamento a sé, dopo la scrittura che la precede, quindi annullare subito dopo una scorciatoia riporta i caratteri scritti.

## Modificare il Markdown

Seleziona la specifica e apri la scheda **Codice**, oppure fai clic su **Modifica Markdown** nella sezione Specifica del pannello Design. La scheda Codice mostra il Markdown della specifica, evidenziato e con le righe numerate, e la specifica segue mentre scrivi. I blocchi che restano uguali mantengono i loro livelli, quindi i commenti e le selezioni su di essi restano al loro posto, e un solo annullamento riporta indietro tutto ciò che hai scritto da quando hai selezionato la specifica. Scrivi `::` per un blocco come `::instance`, dentro `component=""` per i componenti del documento, o dopo un delimitatore di codice per il suo linguaggio. Quando la specifica cambia sulla tela, da un agente o da un collaboratore, il suo Markdown nella scheda Codice segue. Ciò che stai scrivendo e che è ancora in corso di applicazione viene riapplicato sopra quella modifica, così la modifica di un collaboratore a un altro blocco viene mantenuta. Il blocco attorno al cursore viene evidenziato sulla tela, come un elemento di Design JSX.

<GuideImage name="specs/code" alt="La scheda Codice con il Markdown della specifica selezionata, con le righe numerate, accanto alla specifica sulla tela" />

## Mostrare un componente

Un blocco di istanza mostra una vera istanza di un componente del documento:

```md
::instance{component="Button" variant="Primary" label="Pay now"}
::
```

`component` indica il componente o il set di componenti. Gli altri attributi scelgono la variante e impostano le proprietà, come fa `<Instance>` nel design JSX. Un blocco che indica un componente che il documento non ha mostra invece il suo Markdown.

L’istanza è un’istanza come qualsiasi altra sulla tela: fai doppio clic al suo interno per selezionarne i livelli, cambia la variante e le proprietà nel pannello Design, o modificane il testo. Il Markdown del blocco segue, con tutto ciò che l’istanza sovrascrive scritto nelle sue proprietà. Anche lo scambio di un’istanza annidata al suo interno viene scritto, come override `Icon:component`. Una modifica che le proprietà non possono descrivere, come un valore collegato a una variabile, si vede sulla tela ma lascia il Markdown del blocco com’era; esponi quel livello come proprietà del componente per mantenerlo nel Markdown.

## Mostrare le variabili

Un token mostra il valore di una variabile tra le parole di un blocco:

```md
Buttons use :token{name="color/primary"} on a :token{name="radius/md"} corner.
```

La specifica mostra il valore nella modalità in cui si trova, un colore dopo un campione, e lo mostra di nuovo ogni volta che la variabile cambia, mentre il suo Markdown continua a nominare la variabile. Indica una variabile con il suo nome, oppure con il nome della raccolta e il suo nome, come `Colors/color/primary`, quando due variabili hanno lo stesso nome. Un token la cui variabile manca mostra il suo nome.

Un blocco di token mostra un’intera raccolta come tabella, una riga per variabile e una colonna per modalità:

```md
::tokens{collection="Colors"}
::
```

Scrivi `/` e il nome di una variabile o di una raccolta per inserire l’uno o l’altro. La sezione Specifica del pannello Design elenca le variabili che una specifica mostra; aprine una da lì per modificarla nella finestra Variabili.

## Condividere una specifica

- **Copia Markdown** nella sezione Specifica, o **Copia/Incolla come → Copia come Markdown** nel menu della tela, copia il Markdown della specifica.
- Nella sezione **Esporta**, aggiungi un’esportazione e scegli **MD** per salvarla come file `.md`, oppure **Spec bundle** per salvare un file `.spec.json` che contiene anche i valori dei suoi token e le immagini delle sue istanze, che [`@open-pencil/comark`](https://www.npmjs.com/package/@open-pencil/comark) visualizza su un sito creato con VitePress, Nuxt Content o Vue.

I blocchi copiati da una Spec di Figma si incollano sulla tela come una specifica del loro Markdown, e una specifica copiata con **Copia come Markdown** si incolla in una Spec di Figma come i suoi blocchi.

Un commento fissato a una specifica resta sul blocco su cui è stato lasciato quando i blocchi sopra cambiano, e sulla specifica se quel blocco viene rimosso.

Gli agenti inseriscono, leggono e modificano le specifiche allo stesso modo, con gli strumenti `create_spec`, `get_spec`, `edit_spec` e `set_spec`. Vedi [Server MCP](/developers/mcp-server#specs).

## Tenere un design system in DESIGN.md

Un [DESIGN.md](https://github.com/google-labs-code/design.md) descrive un design system per gli agenti di programmazione: i suoi token stanno nel front matter in cima al file, seguiti dal testo su come usarli. Una specifica che è un DESIGN.md mantiene allineati quel front matter e le variabili e gli stili di testo del documento.

1. Apri o trascina un file chiamato `DESIGN.md`, oppure seleziona una specifica e scegli **Rendi DESIGN.md** nella sezione Spec; **Interrompi la sincronizzazione** la riporta a Markdown semplice. Per partire dal documento, scegli **Posiziona una specifica DESIGN.md** nel menu di copia della finestra delle variabili: elenca colori, lunghezze, movimenti, stili di testo e componenti del documento sotto le sezioni di DESIGN.md.
2. Cambia una variabile o uno stile di testo, e il front matter mostra il nuovo valore.
3. Cambia un valore nel front matter, sulla tela o nella scheda Code, e la variabile o lo stile di testo da cui proviene cambia con esso. Un nuovo token di colore, lunghezza o movimento diventa una variabile nella collezione con il nome del design system, e un nuovo token di tipografia uno stile di testo. Un easing che non è una curva di Bézier cubica, come `steps(4, end)`, resta solo nel front matter. **Annulla** ripristina la modifica.

Per salvare il file, aggiungi un’esportazione nella sezione **Esporta** della specifica e scegli **DESIGN.md**. Un DESIGN.md non ha modalità, quindi contiene la modalità predefinita di ogni collezione; le variabili per cui non ha posto, come testi o booleani, vengono tralasciate, e togliere un token dal front matter lascia la sua variabile com’è.

Nel testo, un riferimento come `{colors.primary}` mostra il valore della variabile che nomina, con un campione per un colore, e lo segue quando cambia. Un riferimento a un token di tipografia resta come è scritto, perché gli stili di testo non sono variabili.
