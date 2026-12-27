---
pageClass: guide
title: Diapositives
description: Créez une présentation dans OpenPencil, organisez ses diapositives, ajoutez des notes de l’orateur et des animations, présentez-la, et ouvrez ou exportez des fichiers Figma Slides.
---

# Diapositives

Une présentation est un document fait de diapositives, construit avec les mêmes calques, composants, variables et bibliothèques que vos designs. OpenPencil ouvre et enregistre les fichiers Figma Slides (`.deck`), et exporte les présentations en PDF et en PowerPoint.

<GuideImage name="slides/grid" alt="Une présentation en Vue grille : la pellicule à gauche liste cinq diapositives réparties en deux sections, et le canevas les affiche en rangées" />

## Créer une présentation

Dans l’**Accueil**, cliquez sur **Diapositives**. La nouvelle présentation commence avec une diapositive.

Pour travailler sur une présentation Figma Slides, ouvrez son fichier `.deck` comme n’importe quel autre fichier. Ses sections, la taille de ses diapositives, ses notes de l’orateur, ses diapositives ignorées, ses transitions et ses animations l’accompagnent, et l’enregistrement les réécrit.

## Ajouter et organiser des diapositives

La pellicule, là où un design affiche ses pages, liste les diapositives dans l’ordre.

- Cliquez sur **+** en haut de la pellicule, ou appuyez sur <Keys mac="⇧ S" other="Shift S" />, pour ajouter une diapositive après celle qui est sélectionnée. Une nouvelle diapositive prend la taille de la diapositive qui la précède.
- Faites glisser une diapositive dans la pellicule, ou sur le canevas par son numéro, pour la déplacer. Déposez-la entre deux rangées du canevas pour commencer une nouvelle section.
- Faites un clic droit sur une diapositive pour plus d’options :

<GuideImage name="slides/slide-menu" alt="Le menu d’une diapositive : Nouvelle diapositive, Dupliquer, Ignorer la diapositive, Déplacer vers une nouvelle section et Supprimer" />

**Ignorer la diapositive** garde la diapositive dans la présentation, mais l’écarte de la présentation à l’écran et du PDF. Les diapositives ignorées perdent leur numéro dans la pellicule. **Déplacer vers une nouvelle section** commence une section avec les diapositives sélectionnées, et la flèche à côté de la première diapositive d’une section la replie.

Sélectionnez plusieurs diapositives avec <Keys mac="⇧" other="Shift" /> ou <Keys mac="⌘" other="Ctrl" /> pour les dupliquer, les ignorer, les déplacer ou les supprimer ensemble.

## Travailler sur une diapositive

Le bouton en haut de la pellicule bascule entre deux vues :

- **Vue grille** affiche toute la présentation, une section par rangée.
- **Vue diapositive** ajuste une seule diapositive au canevas, celle qui est sélectionnée dans la pellicule. La sélection, le collage et la liste des calques restent sur cette diapositive. Appuyez sur <kbd>↑</kbd> et <kbd>↓</kbd> dans la pellicule pour aller à la diapositive précédente ou suivante.

<GuideImage name="slides/slide-view" alt="La Vue diapositive : la diapositive de l’ordre du jour remplit le canevas, avec ses notes de l’orateur en dessous" />

## Ajouter des notes de l’orateur

Saisissez-les dans le champ sous la diapositive, en Vue diapositive. Faites glisser la ligne au-dessus pour donner plus de place aux notes. Les notes s’affichent dans la fenêtre du présentateur et sont incluses dans les fichiers PowerPoint.

## Changer la taille des diapositives

Cliquez sur une partie vide du canevas, pour que rien ne soit sélectionné. Sous **Taille des diapositives** dans le panneau Design, choisissez **16:9**, **4:3**, **Carré** ou **Portrait**, ou saisissez une largeur et une hauteur. Toutes les diapositives de la présentation prennent la nouvelle taille.

Avec **Mettre le contenu à l’échelle** activé, le contenu de chaque diapositive est mis à l’échelle pour s’adapter. Désactivez-le pour que les calques suivent plutôt leurs contraintes, comme lorsque vous redimensionnez un cadre.

## Animer une diapositive

Passez une diapositive en Vue diapositive, puis ouvrez l’onglet **Animer**, la baguette à côté de **Design** en haut de la barre latérale droite.

<GuideImage name="slides/animate" alt="L’onglet Animer : la transition Pousser de la diapositive de l’ordre du jour, et ses étapes avec les réglages de la deuxième ouverts" />

**Transition de diapositive** définit la façon dont la présentation passe à cette diapositive. Cliquez sur **+** pour en ajouter une, puis choisissez son style : Fondu, Animation intelligente, Pousser, Glisser vers l’intérieur, Glisser vers l’extérieur, Déplacer vers l’intérieur ou Déplacer vers l’extérieur. Animation intelligente est jouée comme un Fondu pour l’instant, et garde son réglage dans les fichiers Figma Slides. Définissez sa direction, sa durée et son accélération, et si elle attend un clic ou se lance d’elle-même après un délai.

**Animations** fait entrer les calques de la diapositive, ou les fait sortir, une étape à la fois :

1. Sélectionnez des calques sur la diapositive.
2. Cliquez sur **+** à côté de **Animations**. Chaque calque devient une étape.
3. Cliquez sur une étape pour ouvrir ses réglages : entrée ou sortie, un fondu ou un glissement et dans quel sens, sa durée et son accélération, et si elle démarre au clic ou après l’étape précédente.

Faites glisser les étapes pour changer leur ordre, et cliquez sur **−** pour en retirer une. **Lire les animations** montre les étapes de la diapositive sur le canevas, l’une après l’autre.

Les durées et les accélérations peuvent utiliser des [variables de durée et d’accélération](./variables), si bien qu’un seul changement met à jour toutes les diapositives qui les utilisent.

## Présenter une présentation

Cliquez sur le bouton **Présenter** en haut de la barre latérale droite.

<GuideImage name="slides/present-menu" alt="Le menu Présenter : Présenter, Présenter depuis le début et Présenter avec les notes" />

- **Présenter** commence à la diapositive où vous êtes, ou à celle qui est sélectionnée.
- **Présenter depuis le début** commence à la première diapositive.
- **Présenter avec les notes** ouvre aussi la fenêtre du présentateur, à garder sur votre propre écran.

La présentation remplit l’écran, et les diapositives ignorées sont écartées. Les boutons, interrupteurs et autres commandes dotés de [comportements](./components#faire-fonctionner-un-composant-comme-une-commande) continuent de fonctionner sur les diapositives.

| Pour | Appuyez sur |
| --- | --- |
| Lire l’étape ou la diapositive suivante | <kbd>→</kbd>, <kbd>↓</kbd>, <kbd>Space</kbd>, <kbd>Enter</kbd>, <kbd>Page Down</kbd> ou <kbd>N</kbd>, ou cliquez |
| Revenir en arrière | <kbd>←</kbd>, <kbd>↑</kbd>, <kbd>Backspace</kbd>, <kbd>Page Up</kbd> ou <kbd>P</kbd> |
| Aller à la première ou à la dernière diapositive | <kbd>Home</kbd> ou <kbd>End</kbd> |
| Arrêter la présentation | <kbd>Esc</kbd> |

### La fenêtre du présentateur

<GuideImage name="slides/presenter" alt="La fenêtre du présentateur : la diapositive de l’ordre du jour, la diapositive suivante, les notes de l’orateur de l’ordre du jour et toutes les diapositives en bas" />

La fenêtre du présentateur affiche la diapositive à l’écran, la suivante, vos notes pour cette diapositive, et l’étape de ses animations qui a été jouée. En haut se trouvent le numéro de la diapositive, une horloge et un minuteur, que **Relancer le minuteur** remet à zéro, et en bas toutes les diapositives, pour passer à n’importe laquelle.

Les mêmes touches y fonctionnent, tout comme les flèches sous la diapositive. Agrandissez ou réduisez les notes avec les boutons à côté d’elles. Dans l’app de bureau, la fenêtre du présentateur est une fenêtre à part ; dans le navigateur, elle s’ouvre dans une nouvelle fenêtre, que le navigateur peut vous demander d’autoriser.

## Exporter une présentation

Cliquez sur une partie vide du canevas, pour que rien ne soit sélectionné, puis [exportez la page](./exporting) :

- **PDF** crée une page par diapositive, dans l’ordre de la présentation, en écartant les diapositives ignorées.
- **PPTX** crée une diapositive PowerPoint par diapositive, avec ses notes de l’orateur. Les diapositives ignorées restent incluses, masquées.

Sélectionnez d’abord des diapositives pour n’exporter que celles-ci, en images ou dans n’importe quel autre format.

Pour donner la présentation elle-même à un utilisateur de Figma, enregistrez-la en fichier `.deck`.

## Utiliser l’IA avec une présentation

Le [chat IA](./ai-chat) et les [agents de code](./coding-agents) disposent d’outils pour les présentations lorsqu’une présentation est ouverte. Ils peuvent lire le plan de la présentation, ajouter et déplacer des diapositives, rédiger des notes de l’orateur, ignorer des diapositives et définir des transitions et des animations, et ils conçoivent chaque diapositive avec les mêmes outils que pour les designs.
