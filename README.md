# Atelier guitare classique

Petite application web installable (PWA) pour organiser ses séances de guitare. Elle fonctionne sans réseau après son premier chargement. Aucune donnée personnelle n’est envoyée à un serveur.

## Publier sur GitHub Pages

1. Créez un dépôt **public** sur GitHub et ajoutez-y les fichiers de ce dossier.
2. Dans le dépôt, ouvrez **Settings > Pages**.
3. Dans **Build and deployment**, choisissez **Deploy from a branch**, puis la branche contenant les fichiers et le dossier **/(root)**. Enregistrez.
4. Attendez la publication et ouvrez l’adresse indiquée par GitHub Pages. Le site et l’application sont conçus pour fonctionner dans le sous-dossier du dépôt.

## Tester localement sur Windows

Depuis le dossier du projet, ouvrez PowerShell et lancez :

```powershell
py -m http.server 8000
```

Ouvrez ensuite `http://localhost:8000` dans Edge ou Chrome. Gardez PowerShell ouvert pendant le test. Pour arrêter le serveur, utilisez `Ctrl+C`.

## Installer sur iPhone

1. Ouvrez l’adresse HTTPS publiée par GitHub Pages **dans Safari**.
2. Touchez **Partager**, puis **Ajouter à l’écran d’accueil** et confirmez.
3. Lancez l’application depuis son icône. Elle doit s’ouvrir sans barre d’adresse et présenter les quatre onglets.

L’installation doit se faire depuis Safari ; les autres navigateurs iOS ne garantissent pas l’ajout en mode application autonome. iOS peut refuser la demande de stockage persistant ou supprimer des données si l’espace manque : cette étape ne stocke encore aucune donnée utilisateur.

## Installer sur Windows

Ouvrez le site HTTPS dans Edge ou Chrome. Utilisez l’icône d’installation dans la barre d’adresse ou le menu du navigateur, puis confirmez l’installation. L’application s’ouvrira dans sa propre fenêtre.

## Vérifier le mode hors ligne

1. Chargez le site une première fois et attendez l’apparition des onglets.
2. Sur Windows, ouvrez les outils de développement du navigateur et activez le mode **Offline** dans l’onglet réseau. Sur iPhone, activez le mode avion.
3. Rechargez ou relancez l’application, puis ouvrez chacun des quatre onglets.
4. Les quatre écrans doivent rester accessibles et navigables. Rétablissez le réseau après le test.

## Vérifier la couche de données (étape 2)

Avec le serveur local lancé, ouvrez `http://localhost:8000/tests/data-tests.html`. La page exécute des tests automatiques dans le navigateur, utilise des bases IndexedDB temporaires et affiche le nombre de réussites et d’échecs. Elle ne modifie pas les données de l’application.

La couche de données crée la base locale `atelier-guitare` et sa configuration initiale. Les entités sont conservées dans IndexedDB, avec suppression logique via `supprime`. Le schéma versionné comprend aussi l’entité Objectifs et les champs préparatoires des morceaux, séances et séquences. Dans **Réglages**, vous pouvez exporter une sauvegarde JSON, prévisualiser puis fusionner un fichier, ajuster les durées, les parts, la durée maximale d’un exercice, les pondérations, le plafond par famille et le rappel de sauvegarde. Le fichier exporté contient `versionSchema`, `dateExport`, `appareilId`, toutes les tables et la configuration. Les anciens exports `versionFormat` / `idApp` restent importables ; les formats plus récents sont refusés explicitement. L’import initial de bibliothèque, sans sessions ni réglages, se trouve dans l’onglet **Bibliothèque**.

L’écran Réglages indique si une sauvegarde est à effectuer selon l’intervalle choisi. L’export se fait en deux temps : le premier appui prépare le fichier, le suivant ouvre la feuille de partage du système si elle accepte les fichiers, sinon le navigateur lance son téléchargement. Sur iPhone, vérifiez que le fichier est bien conservé dans Fichiers ou dans un autre emplacement de sauvegarde.

## Utiliser la bibliothèque

L’onglet **Bibliothèque** crée au premier démarrage les catégories Échauffement, Technique et Répertoire. Dans Exercices, les catégories contiennent des sous-catégories, des familles, puis des exercices. Les lignes sont condensées ; les catégories principales sont ouvertes au départ et chaque étage peut être replié ou déplié à l’aide du bouton `+`/`−`. Les nœuds acceptent les réglages Désactivé, Rare, Base, Fréquent ou Hérité ; la durée d’un exercice va de 2 minutes au plafond réglé (5 par défaut, réglable de 2 à 10). Les morceaux se gèrent dans l’onglet interne **Morceaux**.

Pour charger une bibliothèque préparée, sélectionnez **Importer une bibliothèque JSON**. Le fichier doit suivre le format d’export complet décrit à la section 8 du cahier des charges. L’application montre un aperçu et n’effectue la fusion qu’après confirmation. Cette action ne touche qu’aux catégories, familles, exercices et morceaux ; les sessions et réglages locaux restent inchangés. La fusion respecte les identifiants, les dates de modification et les suppressions logiques. Aucun catalogue d’exercices n’est fourni avec l’application.

## Générer et ajuster une séance (étape 4)

Dans **Générer**, choisissez une durée configurée puis appuyez sur **Générer**. L’application utilise les exercices actifs et les morceaux en cours ou forcés ; si aucun morceau n’est disponible, sa durée est redistribuée aux exercices. Le budget des exercices est réparti proportionnellement aux coefficients, d’abord entre sous-catégories puis entre familles, en réservant d’abord les exercices forcés qui respectent la durée maximale réglée. La sélection des exercices vient ensuite ; le moteur respecte le plafond configuré de 10 minutes par famille et regroupe les exercices par famille puis sous-catégorie. Les blocs de répertoire sont limités à 30 minutes par morceau. Dans **Ajuster la séance**, ouvrez **Pourquoi cet exercice ?** pour voir les réglages effectifs et les limites qui ont rendu l’exercice admissible. La séance peut être réordonnée, modifiée, complétée ou réduite. Elle n’est enregistrée qu’au clic sur **Commencer**.

Pour vérifier l’interface, ajoutez plusieurs exercices actifs dans les catégories Échauffement et Technique, ainsi qu’un morceau en cours, puis générez et ajustez une séance. Si la bibliothèque ne contient pas assez d’éléments, l’écran affiche un avertissement et les parts restent sous leur cible. Vérifiez qu’un forçage est conservé dans la bibliothèque, tandis que le brouillon de séance n’est pas enregistré.

Pour vérifier le moteur sans toucher aux données de l’application, lancez le serveur local puis ouvrez `http://localhost:8000/tests/session-tests.html`. La page affiche les tests de génération, de forçage, de plafond familial, de répertoire et d’ajustement.

## Dérouler et enregistrer une séance (étape 5)

Le bouton **Commencer** enregistre la session et ses séquences dans IndexedDB, puis affiche une séquence à la fois. Pour chacune, choisissez **Terminer** pour saisir une notation facultative avec les quatre boutons proposés, un commentaire, le tempo atteint et la durée réelle ; **Passer** marque la séquence comme passée sans compter de durée réelle. Les changements sont enregistrés ensemble au fil du déroulé. Une note **À revoir** force l’exercice ou le morceau pour une prochaine session ; terminer une séquence avec une autre note ou sans note retire ce forçage. Passer une séquence ne le retire pas.

Si l’application est fermée avant la fin, ouvrez **Générer** puis choisissez **Reprendre la session**. La session terminée affiche un récapitulatif de ses séquences et du temps réellement joué. Le bouton **Gros caractères** améliore la lisibilité à distance. Le maintien de l’écran allumé est demandé lorsque le navigateur le permet ; le déroulé ne dépend pas de cette fonction. Le minuteur et le métronome restent prévus pour la V2.

Pour tester la reprise, commencez une séance, terminez une séquence, puis fermez et rouvrez l’application. Dans **Générer**, reprenez la session : la première séquence encore à faire doit s’afficher. Terminez-la avec **À revoir**, puis vérifiez que l’élément est forcé dans la bibliothèque et qu’il apparaît forcé lors de la prochaine génération.

## Consulter l’historique (étape 6)

L’onglet **Historique** affiche les séances réalisées, de la plus récente à la plus ancienne. Ouvrez **Détails** pour consulter les séquences jouées, leur durée réelle, leur notation, leur commentaire et le tempo atteint. Les séances ajoutées manuellement acceptent une date et une durée totale ; les détails des séquences sont facultatifs. La date et la durée totale d’une séance peuvent être modifiées. Toute séance peut être supprimée de l’historique après confirmation ; la suppression est logique et s’applique aussi à ses séquences, qui restent présentes dans les sauvegardes.

Pour tester, ajoutez une séance manuelle sans détails, puis une autre avec des séquences détaillées. Vérifiez leur date, leur durée et leurs détails, modifiez la première, puis supprimez-la et confirmez qu’elle n’apparaît plus dans la liste.

## Régler et sauvegarder l’application (étape 7)

Dans **Réglages**, les catégories de paramètres sont repliables : durées et répartition, durée maximale des exercices, plafond par famille, pondérations et rappel de sauvegarde. Le plafond d’exercice (2 à 10 minutes, 5 par défaut) filtre aussi les exercices forcés ; ceux déjà enregistrés au-dessus du plafond restent dans la bibliothèque sans être tirés. Les parts de chaque durée doivent totaliser la durée affichée ; vous pouvez ajouter une durée (répartition initiale ajustable) ou en retirer une. Enregistrez puis ouvrez **Générer** pour vérifier que la liste des durées a été mise à jour.

Pour sauvegarder, choisissez **Exporter une sauvegarde JSON** et conservez le fichier dans Fichiers ou dans un autre emplacement distinct de l’application. Pour restaurer ou fusionner une sauvegarde, choisissez **Importer une sauvegarde JSON**, vérifiez l’aperçu puis confirmez. L’application fusionne les données sans doublons ; une suppression logique contenue dans le fichier sera également répercutée. L’import initial de bibliothèque reste dans **Bibliothèque** et n’importe pas les sessions ni les réglages. Le fichier `.gitignore` exclut les fichiers `guitare-*.json` du suivi Git ; gardez toutefois les sauvegardes hors du dépôt public.

Pour tester, ajoutez temporairement une durée, enregistrez et vérifiez qu’elle apparaît dans **Générer**. Exportez une sauvegarde, puis importez-la : l’aperçu doit montrer les éléments déjà présents comme inchangés. Sur iPhone, vérifiez que le partage ou le téléchargement place effectivement le fichier dans **Fichiers**.

## Forcer une mise à jour

Après avoir publié vos modifications, augmentez `CACHE_VERSION` dans `sw.js` (par exemple de `1.0.0` à `1.0.1`), puis publiez le fichier. Le service worker installe le nouveau cache et prend la relève automatiquement ; rechargez l’application si elle était déjà ouverte. Le numéro actif est visible dans **Réglages**.
