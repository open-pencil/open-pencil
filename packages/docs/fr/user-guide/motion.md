---
pageClass: guide
title: Animation
description: Animez les calques d’un cadre sur une timeline dans OpenPencil, recalez les images clés et les préréglages, et emportez l’animation dans Figma et dans le code exporté.
---

# Animation

L’animation fait bouger les calques d’un cadre sur une timeline, comme le fait Motion dans Figma. Un calque se déplace, pivote, change d’échelle, s’estompe, et change de taille et d’angles comme le disent ses images clés, et les préréglages d’animation de Figma font entrer ou sortir les calques. Les fichiers Figma gardent leur animation quand vous les ouvrez, les enregistrez ou les copiez.

<GuideImage name="motion/timeline" alt="L’onglet Animation à côté du canevas, et la timeline en dessous : les images clés d’opacité et de position de la Card, et les préréglages Échelle et Opacité du Badge et du Button" />

## Ouvrir la timeline

Sélectionnez un cadre, ou n’importe quel calque qu’il contient, et ouvrez l’onglet **Animation**, le losange à côté de **Design** en haut de la barre latérale droite. La timeline du cadre s’ouvre sous le canevas. Faites glisser la ligne au-dessus pour lui donner plus de place.

La timeline liste les calques qui bougent. Sous chaque calque se trouvent les champs qu’il anime, chacun avec ses images clés, et les préréglages qu’il joue, sous forme de barres. La flèche à côté d’un calque le replie, et le dernier bouton de la barre d’outils de la timeline les replie ou les déplie tous. Cliquez sur une ligne pour sélectionner son calque.

Tant que l’onglet Animation est ouvert, le canevas montre le cadre à la position de la tête de lecture. Quittez l’onglet, et les calques s’affichent et se modifient tels qu’ils sont au repos.

## Lire et parcourir

Cliquez sur **Lire** pour lire la timeline depuis la tête de lecture, et de nouveau pour la mettre en pause. Faites glisser la tête de lecture le long de la règle pour voir n’importe quel instant, et lisez le temps à côté de **Lire**.

Quand la tête de lecture a le focus, <kbd>←</kbd> et <kbd>→</kbd> avancent ou reculent d’une image, et <kbd>Home</kbd> revient au début. Les boutons au bout de la règle font un zoom avant ou arrière sur la timeline ; vous pouvez aussi pincer sur un trackpad, et balayer latéralement pour vous déplacer dans le temps. Sur la ligne de chaque champ, les flèches mènent à l’image clé précédente ou suivante.

Le bouton de réglages à côté du temps définit la **Durée** de la timeline et sa **Lecture** : une fois, ou en boucle.

<GuideImage name="motion/settings" alt="Les réglages de la timeline : une durée de 1600 ms, et la Lecture réglée sur une fois ou en boucle" />

## Animer un calque

Placez la tête de lecture là où un changement doit arriver, puis modifiez le calque :

- Dans l’onglet Animation, changez sa **Position**, son **Échelle**, sa **Rotation**, sa **Taille**, son **Opacité** ou son **Rayon des angles**.
- Sur le canevas, déplacez-le, ou redimensionnez ou faites pivoter un calque sans enfants.

Chaque changement ajoute une image clé à la tête de lecture. La première fois qu’un champ change après le début, il garde aussi son ancienne valeur dans une image clé placée sur l’image clé précédente du calque, ou au début, si bien que le champ s’anime depuis là où il était. Modifié au début même, le champ prend la nouvelle valeur à partir de là.

Le losange à côté d’une ligne de l’onglet Animation fixe une image clé pour chaque champ de cette ligne là où ils se trouvent, comme X et Y de **Position**. Il est plein quand la tête de lecture est sur une image clé de la ligne ; cliquez dessus à ce moment pour retirer cette image clé.

## Recaler et adoucir

- Faites glisser une image clé le long de sa ligne pour changer le moment où elle est jouée. Elle s’arrête aux images clés de part et d’autre, et <kbd>Esc</kbd> la remet en place pendant que vous la faites glisser.
- Cliquez sur l’intervalle entre deux images clés pour définir, dans l’onglet Animation, la façon dont il accélère jusqu’à la seconde. Une accélération peut être l’une de vos [variables d’accélération](./variables), si bien qu’un seul changement met à jour tous les intervalles qui l’utilisent.

<GuideImage name="motion/easing" alt="L’accélération de Position Y dans l’onglet Animation pour l’intervalle choisi dans la timeline : Doux" />

## Préréglages

Les préréglages sont les animations toutes faites de Figma : **Position**, **Échelle**, **Rotation**, **Taille**, **Opacité**, **Tracé**, qui dessine, efface ou parcourt le contour d’un calque, et **Texte**, qui fait entrer du texte en le déplaçant, en le fondant ou en le floutant, par lettre, mot, ligne ou paragraphe. Les calques gardent les préréglages qu’ils ont dans les fichiers Figma, et un [agent IA](#utiliser-l-ia-avec-l-animation) peut en ajouter.

- Faites glisser la barre d’un préréglage pour le déplacer, ou faites glisser l’une de ses extrémités pour le raccourcir ou l’allonger.
- Cliquez sur la barre pour sélectionner son calque et ouvrir le préréglage dans l’onglet Animation : son **Délai**, sa **Durée** et son accélération.

<GuideImage name="motion/preset" alt="Le préréglage Échelle du Badge dans l’onglet Animation : un délai de 500 ms, une durée de 500 ms et Décélération" />

La section **Animations** de l’onglet Animation liste les préréglages du calque sélectionné. Cliquez sur l’un d’eux pour l’ouvrir, et cliquez sur **−** pour le retirer.

## Lire l’animation ailleurs

- **Aperçu.** Appuyez sur <Keys mac="⌥ ⌘ ↩" other="Ctrl Alt Enter" /> ou cliquez sur ▶ à côté de **Partager**, et chaque frame de la page joue sa timeline comme sur une page web, en boucle là où elle se répète. Le bouton pause à côté d’**Aperçu** les arrête toutes où elles en sont et les relance ; **Réinitialiser** les rejoue depuis le début et lance aussi les timelines qui ne démarrent pas d’elles-mêmes.
- **Figma.** L’enregistrement ou la copie conserve les images clés, les préréglages et la façon dont chaque timeline est jouée. Les préréglages que vous ajoutez ou modifiez dans OpenPencil sont joués dans Figma, avec leurs réglages dans son panneau Motion.
- **Présentations.** Présenter une diapositive joue sa timeline. Pour animer les diapositives d’une présentation étape par étape, utilisez l’[onglet Animer](./slides#animer-une-diapositive).
- **Code.** Dans l’onglet **Code**, HTML et Tailwind jouent la timeline sous forme d’animations CSS, et les composants React et Vue la jouent avec la bibliothèque Motion : `motion/react` dans React et `motion-v` dans Vue. Les animations de remplissage et de contour des calques vectoriels, les rognages de tracé et les préréglages Texte et Tracé sont aussi exportés ; seuls les champs 3D ne le sont pas encore. Voir [Motion in exported code](/developers/cli/exporting#motion-in-exported-code).

## Utiliser l’IA avec l’animation

Le [chat IA](./ai-chat) et les [agents de code](./coding-agents) écrivent l’animation en design JSX : des images clés sur n’importe quel calque, des préréglages et la timeline d’un cadre. Demandez-leur d’animer un cadre, et modifiez ce qu’ils ont créé sur la timeline.
