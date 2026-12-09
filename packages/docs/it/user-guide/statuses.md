---
pageClass: guide
title: Stati
description: Indica a che punto è ogni schermata o componente, come Draft, In review o Ready for dev, e scegli gli stati che usa il tuo team.
---

# Stati

Uno stato dice a tutti a che punto è una parte del design: ancora una bozza, in attesa di revisione o pronta da sviluppare. Sezioni, cornici, componenti e istanze possono mostrarne uno accanto al loro nome sulla tela.

<GuideImage name="statuses/canvas" alt="Una sezione Cart con l’etichetta In review accanto al titolo, una cornice Payment con un punto verde dopo il nome e la sezione Stato del pannello Design che mostra In review" />

## Dare uno stato a un livello

1. Seleziona una sezione, una cornice, un componente o un’istanza che si trova direttamente sulla pagina o in una sezione.
2. Nel pannello Design, fai clic su **+** accanto a **Stato** e scegli uno stato.

Una sezione mostra il suo stato come un’etichetta accanto al titolo; una cornice o un componente mostra un punto colorato dopo il nome.

Con più livelli selezionati, lo stato vale per tutti. Se solo alcuni possono averne uno, il pannello dice per quanti è stato impostato.

## Cambiare o rimuovere uno stato

Scegli un altro stato dal menu della sezione **Stato**, oppure fai clic su **−** per rimuoverlo. Sulla tela, fai clic sull’etichetta di una sezione o sul punto di una cornice per le stesse scelte.

Una cornice dentro un’altra cornice, o dentro una sezione che mostra il proprio stato, non ne mostra uno. Se ne aveva già uno, il pannello indica il livello che lo nasconde, e lo stato riappare quando il livello viene spostato fuori.

## Scegliere i tuoi stati

Ogni file ha il proprio elenco di stati. Un file nuovo parte con **Ready for dev** e **Completed** di Figma.

1. Senza nulla selezionato, fai clic sul pulsante accanto a **Stati** nel pannello Design. **Modifica stati…** nella sezione Stato di un livello o nel suo menu sulla tela apre la stessa finestra.
2. Per partire da un elenco già pronto, scegli un **Modello**; sostituisce l’intero elenco: **Consegna in Figma**, **Semplice** (Draft, In progress, Done) o **Revisione del design** (Draft, In review, Changes requested, Approved, Ready for dev, Shipped).
3. Rinomina uno stato, fai clic sul suo punto per cambiarne il colore, trascinalo per riordinarlo o scrivi un nome sotto l’elenco e premi Invio per aggiungerne uno.
4. Fai clic su **Applica**, poi chiudi la finestra.

Prima di applicare, la finestra mostra quanti livelli passerebbero da uno stato a un altro. Se elimini uno stato usato da alcuni livelli, scegli dove vanno: un altro stato o nessuno. Applicare è un solo passo di annullamento.

## Lavorare con i file di Figma

**Ready for dev** e **Completed** si aprono e si salvano come gli stati di Figma, quindi compaiono in Figma e in Dev Mode. Restano di Figma anche se rinominati, quindi **Done** e **Shipped** dei modelli si salvano come Completed; la finestra segnala questi stati. Gli altri stati restano nel file per OpenPencil, e uno stato cambiato in Figma prevale quando il file viene riaperto.

## Far leggere e impostare gli stati agli agenti

La chat IA e gli agenti di programmazione possono elencare i livelli con ciascuno stato e impostarli, per esempio per trovare tutto ciò che è ancora in revisione. Gli script usano `openpencil.statuses` e `openpencil.setStatus`; vedi [Scripting](/it/developers/cli/scripting) e gli [strumenti del server MCP](/developers/mcp-server#statuses).
