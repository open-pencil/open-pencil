---
pageClass: guide
title: Comportements
description: Faites fonctionner un composant comme un vrai bouton, interrupteur, curseur, menu, sélecteur ou boîte de dialogue, essayez-le dans l’aperçu et exportez-le en code Vue ou React.
---

# Comportements

Un comportement fait fonctionner un composant comme une vraie commande dans l’aperçu de votre design : les interrupteurs basculent, les curseurs se déplacent, les champs de texte acceptent la saisie et les sélecteurs ouvrent leur liste. Il n’ajoute aucun calque.

Il indique quelles propriétés du composant portent la valeur de la commande, et quels slots en dessinent les parties. Les commandes viennent de [Reka UI](https://reka-ui.com).

<GuidePair>

<GuideImage name="behaviours/closed" alt="Une carte Billing dans l’aperçu, avec un sélecteur de formule sur Free au-dessus de lignes pour les places, le renouvellement, les factures et le paiement" caption="Dans l’aperçu" />
<GuideImage name="behaviours/open" alt="La même carte, le sélecteur ouvert par-dessus les lignes : Free et Pro sous Personal, un trait de séparation et Team" caption="Cliquez sur le sélecteur, et sa liste s’ouvre" />

</GuidePair>

## Choisir une commande

1. Sélectionnez un composant principal ou un ensemble de composants. [Composants](./components) explique comment en créer un.
2. Dans le panneau Design, cliquez sur **+** à côté de **Comportement**.
3. Choisissez une commande, ou tapez pour la chercher.

<GuideImage name="behaviours/picker" alt="La liste Ajouter un comportement avec les premières commandes, chacune avec une ligne sur ce qu’elle fait" />

Vous avez le choix entre Bouton, Champ de texte, Zone de texte, Champ numérique, Bascule, Interrupteur, Case à cocher, Bouton radio, Groupe radio, Groupe de bascules, Curseur, Progression, Onglets, Onglet, Repliable, Accordéon, Popover, Infobulle, Carte au survol, Menu déroulant, Sélecteur et Boîte de dialogue. Pour supprimer un comportement, cliquez sur **−** à côté de **Comportement**.

## Compléter ce qu’il lui faut

Chaque commande demande ce avec quoi elle fonctionne. Un interrupteur a besoin d’une propriété qui dit s’il est activé ; un curseur, des slots qui dessinent sa piste et son bouton ; un sélecteur, d’un déclencheur et du contenu qu’il ouvre.

<GuideImage name="behaviours/missing" alt="La section Comportement d’un Interrupteur avec la ligne Encore requis : Coché, et un champ Coché sans propriété choisie" />

Tant que la commande ne fonctionne pas, une ligne sous son nom dit ce qui manque encore. Cliquez sur un nom dans cette ligne pour aller à sa rangée.

Dans chaque rangée, choisissez la propriété ou le slot qui fait ce travail. Pour utiliser comme partie un calque que vous avez dessiné, comme la pastille d’un interrupteur, faites-en d’abord un slot avec **Créer un slot** (voir [Composants](./components)). Une rangée peut aussi créer ce qui manque : **Ajouter les variantes Off et On** ajoute les variantes dont une valeur a besoin, et **Ajouter le slot Bouton** ajoute un slot vide dans chaque variante.

**Plus d’options** regroupe les rangées dont une commande peut se passer, comme le bouton d’un interrupteur ou la propriété qui le désactive. Quand plus rien ne manque, la section affiche **Prêt**. Une boîte de dialogue est prête sans **Titre**, mais la ligne en recommande un, car le titre nomme la boîte de dialogue pour les lecteurs d’écran.

## Dessiner le survol, l’appui et les autres états

Une commande peut changer d’aspect sous le pointeur, pendant l’appui, avec le focus clavier, désactivée et, pour les champs et autres commandes de formulaire, quand elle est invalide. Chacun de ces aspects est une variante.

<GuideLegend>

<GuideImage name="behaviours/ready" alt="La section Comportement d’un Interrupteur, marquée Prêt, avec Coché lié à State, Bouton, États lié à Interaction et une transition de 200 ms en Ease out" />

- **États** est la propriété de variante qui les dessine. En dessous, choisissez quelle valeur correspond à chaque état ; un état sur **Aucun** ressemble à l’état par défaut. Si le composant n’a pas encore de variantes, **Ajouter des variantes d’état** en crée une par état, à dessiner ensuite.
- **Transition** adoucit le passage d’un état au suivant. Cliquez sur **+** pour en ajouter une, puis réglez sa durée et sa courbe. Les deux peuvent suivre des [variables de courbe et de durée](./variables).

</GuideLegend>

## Créer des menus, sélecteurs et boîtes de dialogue

Les popovers, infobulles, cartes au survol, menus déroulants, sélecteurs et boîtes de dialogue ouvrent leur contenu depuis un déclencheur. Dessinez-les comme un ensemble de composants doté d’une propriété **Open** :

1. Dans la variante **Open=Off**, dessinez le déclencheur au repos.
2. Dans la variante **Open=On**, dessinez aussi le contenu là où il apparaît : sous le déclencheur ou à côté, ou par-dessus le cadre pour une boîte de dialogue. Placez-le en position absolue, pour qu’il dépasse du composant au lieu de l’agrandir.
3. Dans la section Comportement, choisissez la propriété **Open** et les slots **Déclencheur** et **Contenu**.

<GuideImage name="behaviours/open-variant" alt="Un ensemble Plan select : la variante Open=Off ne montre que le déclencheur, la variante Open=On le déclencheur avec sa liste en dessous" />

La variante fermée n’a pas besoin de dessiner le contenu. Pour qu’un sélecteur affiche l’élément choisi, réglez sa **Valeur**, sous **Plus d’options**, sur la propriété de texte qu’affiche son déclencheur.

## Ajouter des titres et des séparateurs à une liste

Chaque calque de la liste d’un menu ou d’un sélecteur est un élément que l’on peut choisir. Pour en faire un titre ou un trait de séparation, ou pour regrouper des éléments sous un titre :

1. Sélectionnez le calque dans la liste du composant principal. Sélectionnez l’élément lui-même, pas un calque à l’intérieur.
2. Sous **Comportement**, réglez **Rôle** sur **Libellé**, **Séparateur** ou **Groupe**. **Élément** en refait un élément.

<GuideImage name="behaviours/role" alt="La section Comportement d’un calque de la liste d’un Sélecteur, avec Rôle sur Séparateur et l’indication que seuls les éléments peuvent être choisis" />

Les calques d’un groupe sont eux aussi des éléments, libellés et séparateurs, et le groupe porte le nom de son libellé. Les libellés et les séparateurs ne sont jamais choisis dans l’aperçu.

## L’essayer dans l’aperçu

Placez une [instance](./components) du composant dans un cadre, puis appuyez sur <Keys mac="⌥ ⌘ ↩" other="Ctrl Alt Enter" /> ou cliquez sur ▶ à côté de **Partager**. L’aperçu fait fonctionner les instances de la page comme de vraies commandes, dans les états que vous avez dessinés ; les composants principaux eux-mêmes ne bougent pas.

- Les interrupteurs basculent, les curseurs se déplacent, les onglets ouvrent leurs panneaux et les champs de texte acceptent la saisie, le clavier fonctionnant comme dans un navigateur.
- Les popovers, menus, sélecteurs et boîtes de dialogue s’ouvrent depuis leur déclencheur et se ferment avec <Keys mac="Esc" other="Esc" /> ou un clic à l’extérieur. Une boîte de dialogue assombrit le cadre où elle se trouve.
- **Réinitialiser** remet chaque commande telle qu’elle a été dessinée.

L’aperçu ne modifie jamais votre fichier. Les cadres animés avec [Motion](./motion) jouent aussi leur timeline, et les commandes continuent de fonctionner quand vous [présentez des diapositives](./slides). Appuyez sur <Keys mac="Esc" other="Esc" /> quand rien n’est ouvert pour revenir à l’édition.

## Passer au code

Sélectionnez le composant et ouvrez l’onglet **Code** pour le voir comme un composant Vue fondé sur Reka UI, ou un composant React fondé sur Radix. Ses états deviennent du CSS pour le survol, l’appui, le focus et l’état désactivé, et sa transition est elle aussi écrite en CSS. Les composants Vue et React [exportés](/developers/cli/exporting) fonctionnent de la même façon, tout comme les stories Storybook pour Vue ou React ; les stories HTML montrent chaque variante mais ne réagissent pas aux clics.

Les comportements sont enregistrés avec le composant dans les fichiers `.fig`, et le suivent quand vous le copiez ou le publiez dans une [bibliothèque](/user-guide/component-libraries).

## Demander à un agent

Le [chat IA](./ai-chat) et les [agents de code](./coding-agents) peuvent ajouter un comportement pour vous, par exemple « fais-en un interrupteur » ou « transforme l’ensemble Plan en sélecteur », et vous dire ce qui manque encore à un composant.
