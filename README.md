# Sessions Guitare

Application web personnelle (PWA) d'organisation de sessions de guitare classique, conçue pour fonctionner 100 % hors-ligne sur iPhone et Windows.

## 1. Publier sur GitHub Pages

1. Crée un dépôt **public** sur GitHub (par exemple `sessions-guitare`). Ne mets aucune donnée personnelle dans le code.
2. Envoie les fichiers du projet sur la branche `main`.
3. Sur GitHub, ouvre le dépôt puis va dans **Settings > Pages**.
4. Dans **Build and deployment** :
   - **Source** : *Deploy from a branch*
   - **Branch** : `main` et dossier `/ (root)`
5. Clique sur **Save**. Après 1 à 2 minutes, ton site est accessible à l'adresse :
   `https://<ton-identifiant>.github.io/<nom-du-depot>/`

## 2. Installer sur iPhone (Safari obligatoire)

> L'installation en mode application autonome sur iOS fonctionne uniquement depuis **Safari** (pas depuis Brave ou Chrome iOS).

1. Ouvre **Safari** sur ton iPhone et va sur l'URL GitHub Pages de l'application.
2. Appuie sur le bouton **Partager** (carré avec flèche vers le haut, en bas de l'écran).
3. Fais défiler et appuie sur **Sur l'écran d'accueil**.
4. Vérifie le nom (« Sessions Guitare ») puis appuie sur **Ajouter**.
5. Lance l'application depuis l'icône sur ton écran d'accueil : elle s'ouvre en plein écran, sans barre d'adresse.

## 3. Installer sur Windows (Edge ou Chrome)

1. Ouvre **Microsoft Edge** ou **Google Chrome** et va sur l'URL GitHub Pages (ou sur le serveur local).
2. Dans la barre d'adresse à droite, clique sur l'icône d'installation (**Installer Sessions Guitare**) ou passe par le menu du navigateur (**Applications > Installer ce site en tant qu'application**).
3. L'application s'ouvre dans sa propre fenêtre et apparaît dans le menu Démarrer.

## 4. Tester le mode hors-ligne

1. Ouvre l'application au moins une fois avec une connexion réseau (pour que le Service Worker mette tous les fichiers en cache).
2. **Sur iPhone** : active le **Mode avion**, ferme complètement l'application (glisser vers le haut), puis rouvre-la depuis l'écran d'accueil. Les 4 onglets doivent s'afficher et fonctionner normalement.
3. **Sur Windows** : ouvre les outils de développement (`F12`), onglet **Network** (Réseau), coche **Offline** (Hors connexion), puis recharge la page (`Ctrl+R`). L'application doit continuer à s'afficher.

## 5. Forcer une mise à jour

Lorsqu'une nouvelle version est poussée sur GitHub Pages (avec un nouveau numéro `VERSION` dans `sw.js` et `js/app.js`) :

1. Ouvre l'application avec une connexion internet.
2. Va dans l'onglet **Réglages** et appuie sur **Vérifier les mises à jour**.
3. Recharge l'application (sur Windows : `Ctrl+F5` ; sur iPhone : ferme l'application depuis le sélecteur d'applications et rouvre-la, ou attends quelques secondes puis rouvre-la).
4. Vérifie que le numéro de version affiché en haut à droite et dans **Réglages** a bien changé.
