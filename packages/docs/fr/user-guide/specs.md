---
pageClass: guide
title: Spécifications
description: Rédigez la documentation de design sur le canevas en Markdown, avec de vraies instances de composants, et transmettez-la aux personnes et aux agents sous forme de fichier .md.
---

# Spécifications

Une spécification est un document placé sur le canevas à côté des designs qu’il décrit. Son texte est en Markdown, et chacun de ses blocs est un calque : titres, paragraphes, listes, citations, code et instances de vos composants.

<GuideImage name="specs/spec" alt="Une spécification à côté du jeu de composants Button : un titre, un paragraphe affichant les valeurs de deux variables, une instance Button vivante, une liste de tâches et la collection Theme sous forme de tableau" />

## Ajouter une spécification

Appuyez sur <Keys mac="D" other="D" />, puis cliquez là où la spécification doit commencer. Elle s’ouvre avec un titre prêt à être remplacé par votre saisie.

Pour partir d’un fichier, déposez un fichier `.md` sur le canevas, ou choisissez **Fichier → Placer…**. Ouvrir un fichier `.md` avec **Fichier → Ouvrir…** crée un nouveau document qui contient la spécification.

## Écrire dans une spécification

Double-cliquez sur un bloc pour y saisir du texte. Le curseur se place là où vous avez cliqué, et cliquer sur un autre bloc de la même spécification vous y amène. Le gras, l’italique, les liens et les listes fonctionnent comme dans n’importe quel texte.

Chaque bloc que vous modifiez réécrit son Markdown. Les blocs que vous n’avez pas touchés gardent leur Markdown exactement tel qu’il a été écrit.

Pendant la saisie, le clavier passe d’un bloc à l’autre comme dans un document :

- <Keys mac="Enter" other="Enter" /> coupe un paragraphe ou un titre au curseur ; après un titre, le reste devient un paragraphe. Dans une liste ou une citation, il commence un nouvel élément ou une nouvelle ligne, et sur une dernière ligne vide, il en sort pour un nouveau paragraphe.
- <Keys mac="⌫" other="Backspace" /> au début d’un bloc le joint à la fin du bloc au-dessus.
- Les touches fléchées passent dans le bloc au-dessus ou en dessous depuis la première ou la dernière ligne d’un bloc, et dans le bloc suivant depuis son début ou sa fin.
- <Keys mac="Tab" other="Tab" /> imbrique un élément de liste sous celui du dessus, et <Keys mac="⇧ Tab" other="Shift Tab" /> l’en ressort.

Tapez `/` au début d’un bloc, ou après une espace, pour ouvrir un menu de blocs à insérer : les types de blocs, un séparateur et les composants du document. Continuez à taper pour le filtrer, par exemple `/head` pour les titres ou `/butt` pour un composant Button, puis appuyez sur <Keys mac="Enter" other="Enter" /> ou cliquez sur une ligne. Un bloc laissé vide devient celui que vous choisissez ; sinon, le choix vient après lui. Un séparateur ou un composant est suivi d’un nouveau paragraphe où saisir du texte. <Keys mac="Esc" other="Esc" /> ferme le menu et laisse le `/` tel que vous l’avez tapé.

<GuideImage name="specs/insert" alt="Le menu / d’une spécification : Paragraphe, trois titres, listes à puces, numérotée et de tâches, Citation et Bloc de code" />

Tapez un raccourci au début d’un paragraphe, suivi d’une espace, pour le transformer en un autre bloc :

| Tapez | Pour obtenir |
| --- | --- |
| `#`, `##`, `###` | Titre 1, 2 ou 3 |
| `-` ou `*` | Liste à puces |
| `1.` | Liste numérotée |
| `[]` ou `[ ]` | Liste de tâches (`[x]` pour un élément coché) |
| `>` | Citation |

Pendant que vous saisissez du texte dans un bloc, la section Spécification du panneau Design le met en forme avec ce que le Markdown peut contenir : **Bloc** le transforme en paragraphe, en titre, en liste, en liste de tâches, en citation ou en bloc de code, et **Mise en forme du texte** met les mots sélectionnés en gras, en italique, barrés ou en code. **Lien** leur ajoute un lien. La police, la taille et la couleur appartiennent à la spécification : elles ne sont donc pas proposées.

Cliquez sur la case d’un élément de tâche pour le cocher ou le décocher ; son Markdown suit avec `- [x]` ou `- [ ]`.

Le Markdown en ligne prend son style dès que vous tapez sa marque de fermeture : `**bold**`, `*italic*`, `~~strikethrough~~` et `` `code` ``. La saisie se poursuit ensuite dans le style propre du paragraphe.

Tapez ```` ``` ````, éventuellement avec un langage comme ```` ```ts ````, et appuyez sur <Keys mac="Enter" other="Enter" /> pour obtenir un bloc de code. Chacun de ces changements est une étape d’annulation, après la saisie qui le précède : annuler juste après un raccourci fait donc revenir les caractères tapés.

## Modifier le Markdown

Sélectionnez la spécification et ouvrez l’onglet **Code**, ou cliquez sur **Modifier le Markdown** dans la section Spécification du panneau Design. L’onglet Code affiche le Markdown de la spécification, coloré, avec ses lignes numérotées, et la spécification suit votre saisie. Les blocs qui restent identiques gardent leurs calques, si bien que les commentaires et les sélections sur eux restent en place, et une seule annulation reprend tout ce qui a été saisi depuis la sélection de la spécification. Tapez `::` pour un bloc comme `::instance`, à l’intérieur de `component=""` pour les composants du document, ou après une barrière de code pour son langage. Quand la spécification change sur le canevas, du fait d’un agent ou d’un collaborateur, son Markdown dans l’onglet Code suit. La saisie en cours d’application est refaite par-dessus un tel changement : la modification d’un autre bloc par un collaborateur est donc conservée. Le bloc autour du curseur est entouré sur le canevas, comme un élément de Design JSX.

<GuideImage name="specs/code" alt="L’onglet Code affichant le Markdown de la spécification sélectionnée, avec des lignes numérotées, à côté de la spécification sur le canevas" />

## Montrer un composant

Un bloc d’instance montre une vraie instance d’un composant du document :

```md
::instance{component="Button" variant="Primary" label="Pay now"}
::
```

`component` nomme le composant ou le jeu de composants. Les autres attributs choisissent sa variante et définissent ses propriétés, comme le fait `<Instance>` en design JSX. Un bloc qui nomme un composant absent du document affiche son Markdown à la place.

L’instance est une instance comme une autre sur le canevas : double-cliquez dedans pour sélectionner ses calques, changez sa variante et ses propriétés dans le panneau Design, ou modifiez son texte. Le Markdown du bloc suit, avec tout ce que l’instance remplace écrit dans ses props. Le remplacement d’une instance imbriquée est écrit aussi, sous forme de remplacement `Icon:component`. Un changement que ses props ne peuvent pas décrire, comme une valeur liée à une variable, s’affiche sur le canevas mais laisse le Markdown du bloc tel quel ; exposez un tel calque comme propriété de composant pour le garder dans le Markdown.

## Montrer des variables

Un jeton affiche la valeur d’une variable dans le texte d’un bloc :

```md
Buttons use :token{name="color/primary"} on a :token{name="radius/md"} corner.
```

La spécification affiche la valeur dans le mode où elle se trouve, une couleur après une pastille, et l’affiche de nouveau chaque fois que la variable change, tandis que son Markdown continue de nommer la variable. Nommez une variable par son propre nom, ou par le nom de sa collection suivi de son nom, comme `Colors/color/primary`, quand deux variables portent le même nom. Un jeton dont la variable est absente affiche son nom.

Un bloc de jetons affiche toute une collection sous forme de tableau, une ligne par variable et une colonne par mode :

```md
::tokens{collection="Colors"}
::
```

Tapez `/` et le nom d’une variable ou d’une collection pour insérer l’un ou l’autre. La section Spécification du panneau Design liste les variables qu’affiche une spécification ; ouvrez-en une pour la modifier dans la fenêtre Variables.

## Partager une spécification

- **Copier le Markdown** dans la section Spécification, ou **Copier/Coller en tant que → Copier en Markdown** dans le menu du canevas, copie le Markdown de la spécification.
- Dans la section **Export**, ajoutez un export et choisissez **MD** pour l’enregistrer en fichier `.md`, ou **Spec bundle** pour enregistrer un fichier `.spec.json` qui contient aussi les valeurs de ses jetons et des images de ses instances, que [`@open-pencil/comark`](https://www.npmjs.com/package/@open-pencil/comark) affiche sur un site web construit avec VitePress, Nuxt Content ou Vue.

Les blocs copiés depuis une Spec Figma se collent sur le canevas sous forme de spécification de leur Markdown, et une spécification copiée avec **Copier en Markdown** se colle dans une Spec Figma sous forme de ses blocs.

Un commentaire épinglé à une spécification reste sur le bloc où il a été laissé quand les blocs au-dessus changent, et sur la spécification si ce bloc est supprimé.

Les agents placent, lisent et modifient les spécifications de la même façon, avec les outils `create_spec`, `get_spec`, `edit_spec` et `set_spec`. Voir [Serveur MCP](/developers/mcp-server#specs).

## Tenir un design system dans DESIGN.md

Un [DESIGN.md](https://github.com/google-labs-code/design.md) décrit un design system pour les agents de code : ses tokens se trouvent dans le front matter en haut du fichier, suivis d’un texte sur leur usage. Une spécification qui est un DESIGN.md garde ce front matter et les variables et styles de texte du document en phase.

1. Ouvrez ou déposez un fichier nommé `DESIGN.md`, ou sélectionnez une spécification et choisissez **Convertir en DESIGN.md** dans la section Spec ; **Arrêter la synchronisation** la rend à du Markdown simple. Pour partir du document, choisissez **Placer une spécification DESIGN.md** dans le menu de copie de la fenêtre des variables : elle liste les couleurs, longueurs, mouvements, styles de texte et composants du document sous les sections de DESIGN.md.
2. Modifiez une variable ou un style de texte, et le front matter affiche la nouvelle valeur.
3. Modifiez une valeur dans le front matter, sur le canevas ou dans l’onglet Code, et la variable ou le style de texte dont elle vient change avec elle. Un nouveau token de couleur, de longueur ou de mouvement devient une variable de la collection au nom du design system, et un nouveau token de typographie un style de texte. Un easing qui n’est pas une courbe de Bézier cubique, comme `steps(4, end)`, reste seulement dans le front matter. **Annuler** reprend la modification.

Pour enregistrer le fichier, ajoutez un export dans la section **Export** de la spécification et choisissez **DESIGN.md**. Un DESIGN.md n’a pas de modes : il contient le mode par défaut de chaque collection ; les variables qui n’y ont pas de place, comme les textes ou les booléens, sont laissées de côté, et retirer un token du front matter ne touche pas à sa variable.

Dans le texte, une référence comme `{colors.primary}` affiche la valeur de la variable qu’elle nomme, avec une pastille pour une couleur, et la suit quand elle change. Une référence à un token de typographie reste telle qu’elle est écrite, car les styles de texte ne sont pas des variables.
