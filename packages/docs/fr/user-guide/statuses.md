---
pageClass: guide
title: Statuts
description: Indiquez où en est chaque écran ou composant, par exemple Draft, In review ou Ready for dev, et choisissez les statuts de votre équipe.
---

# Statuts

Un statut indique à tout le monde où en est une partie du design : encore un brouillon, en attente de revue ou prête à être développée. Les sections, cadres, composants et instances peuvent en afficher un à côté de leur nom sur le canevas.

<GuideImage name="statuses/canvas" alt="Une section Cart avec l’étiquette In review à côté de son titre, un cadre Payment avec un point vert après son nom, et la section Statut du panneau Design affichant In review" />

## Donner un statut à un calque

1. Sélectionnez une section, un cadre, un composant ou une instance placé directement sur la page ou dans une section.
2. Dans le panneau Design, cliquez sur **+** à côté de **Statut** et choisissez un statut.

Une section affiche son statut sous forme d’étiquette à côté de son titre ; un cadre ou un composant affiche un point de couleur après son nom.

Si plusieurs calques sont sélectionnés, le statut s’applique à tous. Si seuls certains peuvent en recevoir un, le panneau indique combien l’ont reçu.

## Modifier ou retirer un statut

Choisissez un autre statut dans le menu de la section **Statut**, ou cliquez sur **−** pour le retirer. Sur le canevas, cliquez sur l’étiquette d’une section ou sur le point d’un cadre pour les mêmes choix.

Un cadre placé dans un autre cadre, ou dans une section qui affiche son propre statut, n’en affiche pas. S’il en avait déjà un, le panneau nomme le calque qui le masque, et le statut réapparaît dès que le calque en sort.

## Choisir vos statuts

Chaque fichier garde sa propre liste de statuts. Un nouveau fichier commence avec **Ready for dev** et **Completed**, ceux de Figma.

1. Sans rien sélectionner, cliquez sur le bouton à côté de **Statuts** dans le panneau Design. **Modifier les statuts…** dans la section Statut d’un calque ou dans son menu sur le canevas ouvre la même boîte de dialogue.
2. Pour partir d’une liste toute faite, choisissez un **Modèle** ; il remplace toute la liste : **Transmission Figma**, **Simple** (Draft, In progress, Done) ou **Revue de design** (Draft, In review, Changes requested, Approved, Ready for dev, Shipped).
3. Renommez un statut, cliquez sur son point pour changer sa couleur, faites-le glisser pour le déplacer, ou saisissez un nom sous la liste et appuyez sur Entrée pour en ajouter un.
4. Cliquez sur **Appliquer**, puis fermez la boîte de dialogue.

Avant l’application, la boîte de dialogue indique combien de calques passeraient d’un statut à un autre. Si vous supprimez un statut utilisé par des calques, choisissez où ils vont : vers un autre statut ou aucun. L’application tient en une seule étape d’annulation.

## Travailler avec des fichiers Figma

**Ready for dev** et **Completed** s’ouvrent et s’enregistrent comme les statuts propres à Figma, ils s’affichent donc dans Figma et dans Dev Mode. Ils restent ceux de Figma même renommés : **Done** et **Shipped** des modèles s’enregistrent comme Completed ; la boîte de dialogue signale ces statuts. Les autres statuts restent dans le fichier pour OpenPencil, et un statut modifié dans Figma l’emporte à la réouverture du fichier.

## Laisser les agents lire et définir les statuts

Le chat IA et les agents de code peuvent lister les calques de chaque statut et en définir, par exemple pour trouver tout ce qui est encore en revue. Les scripts utilisent `openpencil.statuses` et `openpencil.setStatus` ; voir [Scripts](/fr/developers/cli/scripting) et les [outils du serveur MCP](/developers/mcp-server#statuses).
