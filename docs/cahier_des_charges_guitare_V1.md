# Cahier des charges – Application de sessions de guitare (usage personnel)

Version du document : 1.3 – 30/12/2026 (plafond d’exercice configurable et explication du tirage)
Destinataire : assistant de développement IA (et relecture par l'utilisateur)

---

## 1. Contexte et objectif

Application personnelle d'organisation des sessions de travail de guitare classique. L'utilisateur choisit une durée ; l'application génère une session composée de séquences (échauffement, exercices techniques, répertoire) à partir de sa bibliothèque d'exercices, de ses réglages de pondération et, à terme, de l'historique des sessions réalisées. L'utilisateur peut ajuster la session, la dérouler pas à pas, noter chaque séquence (à revoir, difficile, correct, maîtrisé) et commenter. Ces données alimentent les sessions suivantes.

Principe directeur : **démarrer simple, mais câbler les données dès le début** pour que les fonctionnalités avancées (statistiques, calendrier, répétition espacée, minuteur, métronome) s'ajoutent sans migration lourde ni réécriture.

## 2. Contraintes générales

- Usage strictement personnel (un seul utilisateur, aucun compte, aucun backend, aucune collecte de données).
- Plateformes : iPhone (sans App Store) et Windows.
- Fonctionnement 100 % hors-ligne après le premier chargement.
- Données persistantes d'une session à l'autre.
- Partage de données entre appareils par export/import manuel de fichier JSON (cloud personnel de l'utilisateur pour transporter le fichier : aucun service imposé).
- Outils et hébergement gratuits.
- Développement entièrement délégué à l'IA, par petites étapes, avec un minimum de crédits.
- Interface en français.

## 3. Choix techniques

- **PWA** (Progressive Web App) : HTML, CSS, JavaScript « vanilla » (sans framework ni outil de build, sauf nécessité justifiée).
- **Stockage** : IndexedDB (via une petite couche d'accès maison ou une bibliothèque légère sans dépendance lourde).
- **Hors-ligne** : service worker avec mise en cache de tous les fichiers de l'application ; manifest web app (nom, icônes, mode `standalone`).
- **Hébergement** : site statique en HTTPS (GitHub Pages, dépôt public ; alternative Cloudflare Pages ou Netlify). Aucun secret ni donnée personnelle dans le code.
- **Installation iPhone** : via Safari, « Ajouter à l'écran d'accueil » (Brave iOS ne permet pas l'installation en mode application autonome). L'app installée est exemptée de la purge de stockage de 7 jours d'inactivité qui touche les sites ouverts dans un onglet, mais le stockage peut toujours être perdu en cas de manque d'espace : l'export JSON est la sauvegarde de référence.
- **Windows** : utilisation dans un navigateur, installation possible comme application depuis Edge ou Chrome.
- Demander `navigator.storage.persist()` au démarrage lorsque disponible.
- Interface adaptée au mobile d'abord (portrait), utilisable sur ordinateur.

### Architecture logicielle (impératif)

Séparer strictement trois couches, dans des fichiers distincts :
1. **Données** : accès IndexedDB, schéma, migrations, export/import/fusion.
2. **Logique métier** : moteur de génération de session, calcul des poids, calcul de statistiques. Fonctions pures, sans accès au DOM. Signature principale : `genererSession(duree, bibliotheque, historique, configuration) -> session`.
3. **Interface** : un module par écran, navigation par onglets. Ajouter un écran = ajouter un module et une entrée de menu, sans toucher aux données.

Les règles de séquençage (parts par durée, plafonds, valeurs de pondération) sont stockées dans une **configuration** modifiable, pas codées en dur.

## 4. Périmètre par version

### V1 (à développer en premier)
- Bibliothèque d'exercices arborescente avec réglages de pondération.
- Liste de morceaux minimale (répertoire).
- Génération de session par durée fixe.
- Ajustement de la session générée.
- Déroulé pas à pas (validation manuelle des séquences, sans minuteur).
- Notation à quatre niveaux (à revoir, difficile, correct, maîtrisé), commentaire, tempo atteint.
- Forçage automatique des exercices notés « à revoir » dans la session suivante.
- Historique des sessions réalisées, ajout manuel de sessions.
- Export/import JSON avec fusion, import initial de bibliothèque.
- Réglages (configuration, rappel de sauvegarde).
- Durée maximale configurable d’un exercice (1 à 10 minutes, 5 par défaut) ; les exercices au-dessus du plafond restent stockés mais ne sont pas tirés.
- Explication repliable du choix de chaque exercice dans l’écran d’ajustement.

### V1.5
- Pondération par historique (notes, ancienneté).
- Calendrier des sessions.
- Statistiques : temps total par période (semaine, mois, année).
- Planification de sessions à venir (statut « prévue »).

### V2
- Minuteur de séquence (voir section 11).
- Métronome intégré avec tempo réglable et tempo cible.
- Onglet Projet (backlog de morceaux, catégories d'avancement, priorisation manuelle).
- Onglet Entretien du répertoire (répétition espacée de type Anki).
- Durées de session libres avec génération cohérente sans règle préétablie.
- Suivi du temps par exercice et par morceau, graphiques d'évolution du tempo.

Les champs de données de V1.5 et V2 existent dès la V1 (voir section 5), même s'ils restent vides ou inutilisés.

## 5. Modèle de données

Règles communes à toute entité : `id` (UUID v4), `dateModif` (ISO 8601 UTC), `supprime` (booléen, suppression logique pour que la fusion propage les suppressions). Aucune suppression physique en V1.

### 5.1 Nœud (catégorie, sous-catégorie, famille)
Arbre générique : `id`, `nom`, `parentId` (null pour la racine), `niveau` (1 catégorie, 2 sous-catégorie, 3 famille), `reglage` (pondération : `desactive` | `rare` | `base` | `frequent` | `herite`), `ordre`, `description`, `couleur` (facultative), `archive`, `dateModif`, `supprime`.
Exemple : Technique > Arpèges > Arpèges 4 notes (famille) > exercice « pima ».
Catégories initiales : Échauffement, Technique, Répertoire, Études (optionnelle), Entretien du répertoire (optionnelle). Les catégories sont des données, pas du code.

### 5.2 Exercice
`id`, `nom`, `familleId`, `duree` (minutes, 1 à 10 en V1, limitée par `configuration.dureeMaxExercice`), `actif` (booléen), `force` (booléen, défaut faux), `forceDepuis` (date du forçage, vide si non forcé), `consigne` (texte d’explication), `description` (alias historique de la consigne), `tempoCible`, `tempoDepart`, `uniteTempo` (ex. noire, croche), `tags` (liste libre), `lienRessource`, `ordre`, `origine` (`import` | `manuel`), `dureeMin`, `dureeMax` (vides en V1, pour les durées libres futures), `exerciceSourceId` (variante dérivée de, facultatif), `dateModif`, `supprime`.
Chaque variante (ex. pima, piam, pmia) est un exercice autonome avec son propre historique.

### 5.3 Morceau
`id`, `titre`, `compositeur` (facultatif), `statut` (`backlog` | `en_cours` | `entretien`), `sousStatut` (niveau d’avancement), `priorite` (entier, manuelle), `tonalite`, `dureeEstimee`, `tempoCible`, `dateDebut`, `echeance`, `objectifId` (facultatif), `lienPartition`, `lienEnregistrement`, `notes`, `force` (booléen, défaut faux), `forceDepuis` (date), `facilite`, `intervalle` (jours), `prochaineRevision`, `derniereRevision`, `nbRevisions` (champs d’entretien V2), `dateModif`, `supprime`.

### 5.4 Objectif
`id`, `nom`, `date` (facultative), `type` (`examen` | `concert` | `programme` | `autre`), `notes`, `dateModif`, `supprime`. L’entité est prévue dès la V1 pour relier les morceaux à une échéance ; aucun écran de gestion n’est requis avant une étape ultérieure.

### 5.5 Session
`id`, `date`, `heureDebut`, `heureFin`, `statut` (`prevue` | `en_cours` | `realisee` | `abandonnee`), `source` (`app` | `manuelle`), `dureeCible`, `dureeReelle` (alias historique : `dureeTotale`), `configUtilisee` (copie des parts appliquées), `noteGlobale` (facultative), `ressenti` (énergie ou fatigue, facultatif), `commentaire`, `instrument` (facultatif), `dateModif`, `supprime`.
Le statut `en_cours` permet de reprendre une session après fermeture accidentelle. Une session générée n'est enregistrée qu'au clic sur « Commencer » (ou lors de la planification en V1.5).

### 5.6 Séquence réalisée
`id`, `sessionId`, `type` (`exercice` | `morceau`), `exerciceId` ou `morceauId`, `partie` (`echauffement` | `exercices` | `repertoire`), `ordre`, `dureePrevue`, `dureeReelle`, `statut` (`terminee` | `passee` | `interrompue` | `a_faire`), `note` (notation textuelle : `a_revoir` | `difficile` | `correct` | `maitrise`, ou vide), `commentaire`, `tempoUtilise`, `tempoAtteint`, `heureDebut`, `heureFin`, `origine` (`tirage` | `force` | `ajout_manuel` | `remplacement`), `scoreAuTirage` (facultatif), `remplaceeParId` (facultatif), `date`, `dateModif`, `supprime`.
Le feedback est stocké sur la séquence réalisée, pas sur l'exercice, afin de conserver l'historique complet.
Pour une session saisie manuellement : possibilité de ne renseigner que la date et la durée totale, sans séquences détaillées.

### 5.6 bis Distinction pondération / notation
Deux notions distinctes, avec des libellés distincts, enregistrés sous forme de texte (jamais de chiffres) :
- **Pondération** (fréquence souhaitée, fixée à l'avance par l'utilisateur sur un nœud) : désactivé, rare, base, fréquent.
- **Notation** (ressenti après une séquence jouée) : à revoir, difficile, correct, maîtrisé.
Les coefficients numériques n'existent que dans la configuration.

### 5.7 Configuration (une seule entité)
- `versionSchema` (entier, pour les migrations), `appareilId` (UUID v4 stable), `dureeMaxExercice` (1 à 10 minutes, défaut 5).
- `dateDernierExport`, `dateDernierImport`.
- `valeursReglages` : désactivé = 0, rare = 0,3, base = 1, fréquent = 3 (modifiables).
- `partsParDuree` (minutes) :

| Durée | Échauffement | Exercices | Répertoire |
|---|---|---|---|
| 20 | 5 | 10 | 5 |
| 30 | 5 | 15 | 10 |
| 45 | 10 | 15 | 20 |
| 60 | 10 | 20 | 30 |
| 90 | 10 | 30 | 50 |

- `plafondFamille` : 10 minutes par session.
- `tolerance` : ±1 minute par partie.
- `ordreTirageSousCategories` (défaut `proportionnel`).
- `echelleNotes` : libellés de notation textuels.
- `facteursNotation` (V1.5) : à revoir = 4,0 ; difficile = 3,0 ; correct = 1,5 ; maîtrisé = 0,7 ; sans note = 1,0. Le facteur « à revoir » ne sert que si le forçage a été levé (par exemple exercice désactivé), le forçage assurant déjà la priorité.
- `facteurAnciennete` (V1.5) : 1 + min(jours depuis dernier passage / 14, 2), soit un plafond de 3,0. Jamais joué = 3,0 (plafond).
- `rappelSauvegardeJours` (défaut 7).

## 6. Règles de génération de session

### 6.1 Entrées et sortie
Entrées : durée choisie, bibliothèque, morceaux, historique, configuration. Sortie : liste ordonnée de séquences (échauffement, exercices, répertoire) avec leurs durées, total proche de la durée choisie.

### 6.2 Répartition
Les parts proviennent de la table de configuration. Règle générale (échauffement) : 5 min pour une session de 30 min ou moins, 10 min au-delà. Le répertoire est prépondérant dans les sessions longues, moins que les exercices à 30 min.

### 6.2 bis Exercices forcés (« à revoir »)
Règle : une séquence notée **à revoir** force son exercice à revenir dans la session suivante.
- **Activation** : à la fin d'une séquence notée « à revoir », `force` passe à vrai et `forceDepuis` reçoit la date du jour.
- **Désactivation** : `force` repasse à faux dès que l'exercice est joué (séquence au statut `terminee`) avec une autre note, ou sans note. S'il est de nouveau noté « à revoir », il reste forcé et `forceDepuis` est mis à jour. Une séquence `passee` ne lève pas le forçage.
- **Placement** : en début de génération, avant le tirage, les exercices forcés sont placés dans la partie correspondant à leur catégorie (échauffement ou exercices), du plus ancien `forceDepuis` au plus récent.
- **Budget insuffisant** : si les exercices forcés dépassent la part disponible (tolérance comprise), les plus anciens passent en premier ; les autres restent forcés pour la session suivante. Le tirage normal complète ensuite la partie avec le temps restant.
- **Priorité sur le plafond de famille** : le forçage prime sur le plafond de 10 minutes par famille. Le temps forcé compte néanmoins dans le total de la famille, donc les tirages normaux de cette famille sont limités au reliquat éventuel.
- **Priorité sur la désactivation** : le forçage prime sur une pondération « désactivé » d'une sous-catégorie ou d'une famille. En revanche, désactiver manuellement l'exercice lui-même (`actif` = faux) lève son forçage.
- **Morceaux** : la même règle s'applique aux morceaux notés « à revoir » dans la partie répertoire.
- **Visibilité** : les séquences forcées portent un repère « forcé (à revoir) » dans l'écran d'ajustement.
- **Retrait manuel** : supprimer une séquence forcée de la session générée ne lève pas le forçage ; une action « retirer le forçage » est disponible dans l'ajustement et dans la bibliothèque, ainsi qu'une action « forcer pour la prochaine session » (option manuelle).

### 6.3 Tirage des exercices (échauffement et technique)
0. Placer d'abord les exercices forcés (section 6.2 bis).
1. Considérer uniquement les exercices `actif`, non supprimés, dont la durée ne dépasse pas `dureeMaxExercice` et dont aucun ancêtre n'a un réglage effectif « désactivé ». Cette limite s'applique également aux exercices forcés ; ceux qui la dépassent restent dans la bibliothèque et restent forcés.
2. Réglage effectif d'un nœud : le sien, ou celui de l'ancêtre le plus proche non « hérité » ; par défaut « base ».
3. Tirage en cascade par niveau : sous-catégorie, puis famille, puis exercice, chaque niveau avec un tirage aléatoire pondéré par la valeur du réglage effectif (multipliée en V1.5 par les facteurs de l'historique).
4. Une famille ne peut pas dépasser 10 minutes (plafond) dans une session ; plusieurs variantes de la même famille peuvent s'enchaîner dans ce plafond.
5. Un même exercice n'apparaît qu'une fois par session.
6. Continuer jusqu'à remplir la part de la partie, avec une tolérance de ±1 minute. Les durées d'exercice étant fixes, si aucune combinaison ne tombe dans la tolérance, choisir la plus proche sans dépasser la tolérance du total de session.
7. L'échauffement suit la même logique dans la catégorie Échauffement.

### 6.4 Répertoire
Tirer parmi les morceaux au statut `en_cours`, pondérés par `priorite` (la priorité manuelle l'emporte ; à égalité, le plus ancien travail). Les morceaux forcés sont placés en premier. Si aucun morceau n'est `en_cours` ni forcé, la durée de la partie est redistribuée aux exercices. En V1, la durée d'une séquence de répertoire est la part restante, découpée en blocs si plusieurs morceaux sont proposés, avec un maximum de 30 minutes par bloc et par morceau.

### 6.5 Pondération par historique (V1.5)
Poids d'un exercice = coefficient de pondération × facteur de la dernière notation × facteur d'ancienneté. Une séquence sans note ne modifie pas le facteur de notation de l'exercice (facteur 1,0) mais compte pour l'ancienneté et le temps total. Les facteurs sont lus dans la configuration. L'utilisateur voit la raison de la sélection (ex. « noté difficile il y a 4 jours »).

### 6.6 Transparence
Chaque séquence générée conserve une courte explication affichable dans un champ repliable de l'écran d'ajustement. En V1, l'explication d'un exercice indique le forçage ou, pour un tirage normal, les réglages effectifs de sous-catégorie et de famille, le budget restant, les limites d'admissibilité, le poids de la famille et le nombre de candidats dans le tirage équiprobable. Les raisons liées à la notation et à l'ancienneté seront ajoutées avec la pondération historique en V1.5.

## 7. Écrans de la V1

Navigation par barre d'onglets : Générer, Historique, Bibliothèque, Réglages. Les écrans Ajustement et Déroulé s'ouvrent depuis Générer.

### 7.1 Générer
Choix de la durée parmi la liste de configuration ; bouton « Générer ». Si une session `en_cours` existe, proposer de la reprendre.

### 7.2 Ajustement
Liste des séquences groupées par partie : nom, durée, commentaire de la dernière réalisation. Chaque exercice propose une explication repliable de sa sélection. Actions : remplacer (nouveau tirage dans la même famille, ou dans la même sous-catégorie), supprimer, réordonner, changer la durée d'une séquence, ajouter un exercice ou un morceau depuis la bibliothèque. Affichage continu du total et de l'écart avec la durée choisie. Bouton « Commencer ».

### 7.3 Déroulé
Une séquence à la fois : nom, famille, durée prévue, commentaire de la dernière réalisation (et dernier tempo atteint). En fin de séquence : notation à quatre boutons (à revoir, difficile, correct, maîtrisé ; facultative), commentaire (facultatif), tempo atteint (facultatif), durée réelle (par défaut égale à la durée prévue, modifiable). Boutons « Terminer » et « Passer ». Indicateur de progression dans la session. Session enregistrée en continu (statut `en_cours`). Fin : écran de récapitulatif, passage au statut `realisee`. Écran conçu avec un emplacement réservé pour le minuteur et le métronome (V2).
Un bouton « Interrompre la séance » permet d’abandonner la session en cours après confirmation ; la séance et ses séquences sont supprimées logiquement et exclues de l’application, avec conservation des marqueurs de suppression pour la synchronisation des sauvegardes.
Option d'affichage : gros caractères, écran lisible sur un pupitre ; demande de maintien de l'écran allumé (Wake Lock) lorsque disponible, sans que l'application en dépende.

### 7.4 Bibliothèque
Onglets Exercices et Morceaux.
- Exercices : arbre navigable ; pour chaque nœud, pondération désactivé / rare / base / fréquent / hérité ; création, modification, déplacement, désactivation d'exercices et de nœuds ; durée de l'exercice à la création. Création rapide de variantes à partir d'une famille.
- Morceaux : liste avec titre, statut (backlog, en cours, entretien), priorité manuelle.

### 7.5 Historique
Liste des sessions réalisées par date, détail des séquences (note, commentaire, durées). Ajout manuel d'une session hors application (date, durée, séquences facultatives). Modification et suppression logique.

### 7.6 Réglages
Export JSON, import JSON, date de la dernière sauvegarde, rappel de sauvegarde, modification de la configuration (durées, parts, durée maximale d’exercice, plafonds, valeurs de réglages), import initial de bibliothèque. Les catégories de réglages sont séparées et repliables.

## 8. Export, import et fusion

- **Export** : un seul fichier JSON horodaté (`guitare-AAAA-MM-JJ.json`) contenant toutes les tables (`noeuds`, `exercices`, `morceaux`, `objectifs`, `sessions`, `sequences`) et la configuration, avec `versionSchema`, `dateExport` et `appareilId`.
- **Import** : lecture du fichier, validation du format et de la version, aperçu (nombre d'éléments ajoutés et modifiés), puis confirmation.
- **Fusion** : union des éléments par `id` ; si un même `id` existe des deux côtés, conserver celui dont `dateModif` est la plus récente ; les éléments `supprime` se propagent. Aucune suppression physique. Les sessions et séquences sont dédoublonnées par `id`.
- **Configuration** : la plus récente (par `dateModif`) l'emporte.
- **Import initial de bibliothèque** : le même format permet de charger en une fois les familles et ~100 variantes préparées à l'avance avec l'IA.
- **Migration** : si `versionSchema` est plus ancien, le migrer avant fusion ; refuser un fichier d'une version plus récente que l'application. Les anciens exports `versionFormat` / `idApp` sont acceptés et migrés à l’import.
- **Sauvegarde** : rappel affiché si la dernière sauvegarde dépasse `rappelSauvegardeJours`. Transport du fichier via le cloud personnel de l'utilisateur et l'application Fichiers de l'iPhone.

## 9. Statistiques et calendrier (V1.5)

- Calendrier mensuel des sessions réalisées (et prévues), avec détail au clic et ajout manuel de session.
- Temps total joué par jour, semaine, mois, année, calculé à partir des sessions réalisées, y compris celles ajoutées manuellement.
- Optionnel : temps par exercice, par famille, par morceau ; évolution du `tempoAtteint` par exercice.

## 10. Planification et répertoire avancé (V2)

- Onglet Projet : backlog et morceaux en cours avec plusieurs niveaux d'avancement, priorisation manuelle, utilisés pour le tirage de la partie répertoire.
- Onglet Entretien du répertoire : répétition espacée simple (intervalle qui augmente après une réussite, remise à zéro après un échec), utilisant `derniereRevision`, `intervalle` et la notation (à revoir, difficile, correct, maîtrisé). Les morceaux dus peuvent être injectés dans la partie répertoire des sessions.
- Durées de session libres avec génération cohérente sans règle préétablie.

## 11. Minuteur et métronome (V2)

- Minuteur par séquence, basé sur l'**heure de fin cible** (et non sur un compteur de secondes), de façon à recalculer l'état exact au retour dans l'application. Fonctionne écran allumé au premier plan ; limites iOS connues : pas de sonnerie fiable en arrière-plan ou écran verrouillé.
- Métronome intégré (Web Audio, planification précise, déblocage du son par une action de l'utilisateur sur iOS), tempo réglable, lien avec `tempoCible`. L'intégration dans l'application évite de changer d'application, ce qui interromprait le minuteur.
- Actions : pause, passage manuel à la séquence suivante, signal sonore de fin.
- Le déroulé de la V1 prévoit déjà l'emplacement et les champs nécessaires ; aucune modification du modèle de données n'est requise.
- Si le minuteur pose des difficultés, il peut rester optionnel (l'utilisateur utilise alors l'application de son téléphone).

## 12. Exigences non fonctionnelles

- Démarrage rapide, interaction fluide avec ~100 exercices et plusieurs centaines de sessions.
- Aucune dépendance réseau après installation ; mise à jour de l'application par rechargement du service worker, avec indication de version.
- Aucune perte de données lors d'une mise à jour (migrations de schéma versionnées).
- Boutons larges, utilisables d'une main, lisibles à distance.
- Code lisible, commenté sobrement, organisé en modules ; pas de dépendances inutiles.
- Tests manuels documentés pour les cas critiques : génération, fusion d'imports, reprise de session, mode hors-ligne.

## 13. Plan de développement par étapes (pour l'IA)

1. Squelette PWA : manifest, service worker, navigation par onglets, hébergement, installation sur iPhone et Windows.
2. Couche de données IndexedDB, schéma, configuration par défaut, export/import avec fusion et tests.
3. Bibliothèque : arbre, réglages, exercices, morceaux, import initial.
4. Moteur de génération (fonctions pures, tests avec jeux de données) puis écrans Générer et Ajustement.
5. Déroulé, enregistrement des séquences réalisées, reprise de session.
6. Historique et ajout manuel de session.
7. Réglages, rappel de sauvegarde, finitions.
8. V1.5 puis V2, par modules indépendants.

À chaque étape : livrer un état fonctionnel, tester sur iPhone (Safari, application installée) et sur Windows avant de poursuivre.

## 14. Critères d'acceptation de la V1

- L'application s'installe sur l'iPhone depuis Safari et fonctionne en mode avion.
- Choisir une durée génère une session dont la durée totale est à ±1 minute par partie de la cible, avec respect de la répartition, du plafond de famille et des réglages (un nœud « désactivé » n'est jamais tiré, sauf exercice forcé).
- Le plafond d’exercice réglable (1 à 10 minutes) limite les exercices proposés, y compris les exercices forcés ; les exercices enregistrés au-dessus du plafond restent conservés.
- Chaque exercice tiré présente dans l’ajustement une explication repliable de son admissibilité et des pondérations effectives.
- Les blocs de morceau ne dépassent pas 30 minutes par morceau.
- La session peut être ajustée, déroulée, notée et enregistrée ; les données persistent après fermeture et réouverture.
- Un export d'un appareil importé sur l'autre fusionne sans doublon et sans perte, y compris les suppressions.
- Un exercice noté « à revoir » apparaît dans la session suivante (priorité sur le plafond de famille et sur une pondération « désactivé »), puis cesse d'être forcé une fois joué ; en cas de budget insuffisant, les plus anciens passent d'abord et les autres restent forcés.
- L'ajout manuel d'une session apparaît dans l'historique.
- Les champs de V1.5 et V2 existent dans le schéma et dans l'export.

## 15. Points de vigilance connus

- Le stockage iOS peut être perdu (espace, purge) : sauvegardes régulières.
- Dépôt public sur GitHub Pages : ne rien y placer de personnel.
- Le minuteur et le métronome sont limités par iOS en arrière-plan ; les reporter en V2 est un choix assumé.
- Désactiver manuellement un exercice forcé lève son forçage (choix à confirmer à l'usage).
- Valeurs par défaut des coefficients et des parts : initiales, destinées à être ajustées à l'usage.
- Choix de l'outil de développement IA : décision séparée, sans impact sur ce cahier des charges.
