# Modèle tableur et import de bibliothèque

Ce dossier contient trois modèles CSV UTF-8 (séparateur `;`) et un convertisseur Python sans dépendance externe. Excel, LibreOffice Calc et Google Sheets peuvent ouvrir et enregistrer ces fichiers.

## Fichiers du modèle

- `noeuds.csv` : sous-catégories et familles. Les trois catégories principales sont reprises de l’export de l’application.
- `exercices.csv` : exercices et variantes.
- `morceaux.csv` : répertoire.

Chaque ligne doit avoir une `cle` stable, unique dans son tableau. Utilisez des clés simples sans espace, par exemple `technique.arpeges.pima`. Une clé sert à retrouver la même donnée au prochain import ; ne la renommez pas après le premier import.

Dans `noeuds.csv`, `parent_cle` vaut `echauffement`, `technique` ou `repertoire` pour une sous-catégorie. Pour une famille, il vaut la `cle` d’une sous-catégorie présente dans le fichier ou déjà importée. Pour la première conversion, inscrivez toutes les sous-catégories et familles concernées, dans l’ordre parent puis enfant ; le convertisseur les associe aux nœuds déjà présents si leur nom et leur parent correspondent sans ambiguïté.

Dans `exercices.csv`, `famille_cle` doit correspondre à une clé de famille existante ou déclarée dans `noeuds.csv`. `exercice_source_cle` est facultatif et sert à relier une variante à son exercice source. Dans `tags`, séparez les valeurs par `|`.

Les champs booléens acceptent `oui`/`non` ou `true`/`false`. Pour un exercice déjà importé, laisser `actif` ou `force` vide conserve sa valeur actuelle ; pour un nouvel exercice, les valeurs par défaut sont oui et non. `date_debut` et `echeance` sont au format `AAAA-MM-JJ`. `prochaine_revision` et `derniere_revision` sont des dates/heures UTC, par exemple `2026-03-01T10:00:00Z`. Laissez vide un champ facultatif que vous ne connaissez pas. Pour les morceaux, `statut` vaut `backlog`, `en_cours` ou `entretien`. Pour les nœuds, `reglage` vaut `herite`, `desactive`, `rare`, `base` ou `frequent`.

Ne saisissez pas d’identifiants UUID, de dates de modification, de champs de suppression logique, ni les champs internes de l’application : le convertisseur les crée ou les conserve. Les durées d’exercice acceptées par le modèle vont de 2 à 10 minutes ; le réglage de l’application peut ensuite limiter le tirage à une durée plus basse.

## Première conversion puis ajouts ultérieurs

1. Dans l’application, ouvrez **Bibliothèque** une fois afin que ses trois catégories principales soient créées.
2. Dans **Réglages**, exportez une sauvegarde JSON complète et gardez-la comme sauvegarde. Copiez-la dans un dossier de travail ; ne la modifiez pas.
3. Ouvrez les CSV dans votre tableur en choisissant UTF-8 et le séparateur `;`. Ne renommez pas les colonnes. Enregistrez-les comme CSV UTF-8. N’effacez pas une ligne pour supprimer une donnée de l’application : la suppression se fait dans l’application.
4. Depuis PowerShell, placez-vous dans le dossier du dépôt et lancez :

   ```powershell
   py -3 outils\import_bibliotheque\convertir.py --base "C:\chemin\vers\guitare-AAAA-MM-JJ.json"
   ```

   Remplacez le chemin par celui de votre copie de sauvegarde. Le résultat est créé dans le dossier courant sous le nom `bibliotheque-import.json`.
5. Si le convertisseur signale une erreur, corrigez la cellule indiquée dans le CSV puis relancez la commande.
6. Dans **Bibliothèque**, choisissez **Importer une bibliothèque JSON**, sélectionnez `bibliotheque-import.json`, vérifiez l’aperçu puis confirmez.

Le convertisseur crée `identifiants.json` à côté des CSV. Conservez ce fichier avec le tableur : il garantit que chaque `cle` garde le même UUID d’une conversion à l’autre. Faites-en une copie de sauvegarde et ne le modifiez pas à la main. Les lignes sans clé connue sont rapprochées des données existantes par nom et parent/famille ; si plusieurs correspondent, la conversion s’arrête au lieu de choisir au hasard. Le convertisseur ne supprime aucune donnée absente des CSV et ne remplace un élément existant que si ses champs de tableur ont changé. Les champs de forçage et de révision qui ne sont pas renseignés dans le tableur sont conservés pour les morceaux. Après un premier import, exportez une nouvelle sauvegarde de l’application avant la conversion suivante ; elle sert de base à jour. Ainsi, les données modifiées dans l’application ne sont pas écrasées par une vieille copie.

Le JSON produit reste le format v3 complet attendu par l’application. L’import de bibliothèque ne fusionne que les catégories, sous-catégories, familles, exercices et morceaux ; les sessions et réglages locaux restent inchangés.
