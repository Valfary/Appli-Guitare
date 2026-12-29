import { renderGenerer } from './ui/generer.js';
import { renderHistorique } from './ui/historique.js';
import { renderBibliotheque } from './ui/bibliotheque.js';
import { renderReglages } from './ui/reglages.js';

const VERSION_LOCALE = '0.1.0';

/**
 * Registre des onglets.
 * Pour ajouter un écran : créer un module dans js/ui/ et ajouter une entrée ici.
 */
const ONGLETS = [
  {
    id: 'generer',
    libelle: 'Générer',
    icone: '<svg viewBox="0 0 24 24" aria-hidden="true"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg>',
    render: renderGenerer,
  },
  {
    id: 'historique',
    libelle: 'Historique',
    icone: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><polyline points="12 7 12 12 15 15"></polyline></svg>',
    render: renderHistorique,
  },
  {
    id: 'bibliotheque',
    libelle: 'Bibliothèque',
    icone: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path></svg>',
    render: renderBibliotheque,
  },
  {
    id: 'reglages',
    libelle: 'Réglages',
    icone: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg>',
    render: renderReglages,
  },
];

const appState = {
  ongletActif: ONGLETS[0].id,
  version: VERSION_LOCALE,
  stockagePersistant: 'Vérification en cours…',
  etatSw: 'Initialisation…',
  swRegistration: null,
};

const contentEl = document.getElementById('app-content');
const tabBarEl = document.getElementById('tab-bar');
const versionBadgeEl = document.getElementById('app-version');

function afficherVersion() {
  versionBadgeEl.textContent = `v${appState.version}`;
}

function construireBarreOnglets() {
  tabBarEl.innerHTML = '';

  for (const onglet of ONGLETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tab-btn';
    btn.dataset.tabId = onglet.id;
    btn.innerHTML = `${onglet.icone}<span>${onglet.libelle}</span>`;
    btn.addEventListener('click', () => activerOnglet(onglet.id));
    tabBarEl.append(btn);
  }
}

function mettreAJourOngletsActifs() {
  const boutons = tabBarEl.querySelectorAll('.tab-btn');
  for (const btn of boutons) {
    if (btn.dataset.tabId === appState.ongletActif) {
      btn.setAttribute('aria-current', 'page');
    } else {
      btn.removeAttribute('aria-current');
    }
  }
}

function afficherOngletCourant() {
  const onglet = ONGLETS.find((item) => item.id === appState.ongletActif) ?? ONGLETS[0];
  onglet.render(contentEl, {
    version: appState.version,
    stockagePersistant: appState.stockagePersistant,
    etatSw: appState.etatSw,
    verifierMiseAJour,
  });
}

function activerOnglet(id) {
  appState.ongletActif = id;
  mettreAJourOngletsActifs();
  afficherOngletCourant();
}

function rafraichirSiReglages() {
  if (appState.ongletActif === 'reglages') {
    afficherOngletCourant();
  }
}

async function demanderStockagePersistant() {
  if (!navigator.storage || typeof navigator.storage.persist !== 'function') {
    appState.stockagePersistant = 'Non supporté par ce navigateur';
    rafraichirSiReglages();
    return;
  }

  try {
    const dejaPersistant =
      typeof navigator.storage.persisted === 'function'
        ? await navigator.storage.persisted()
        : false;

    if (dejaPersistant) {
      appState.stockagePersistant = 'Accordé (déjà persistant)';
    } else {
      const accorde = await navigator.storage.persist();
      appState.stockagePersistant = accorde
        ? 'Accordé'
        : 'Refusé ou non garanti par le navigateur';
    }
  } catch (erreur) {
    appState.stockagePersistant = `Erreur (${erreur.message})`;
  }

  rafraichirSiReglages();
}

function lireVersionDepuisWorker(worker) {
  if (!worker) {
    return;
  }

  const canal = new MessageChannel();
  canal.port1.onmessage = (event) => {
    if (event.data && event.data.version) {
      appState.version = event.data.version;
      afficherVersion();
      rafraichirSiReglages();
    }
  };
  worker.postMessage({ type: 'GET_VERSION' }, [canal.port2]);
}

async function verifierMiseAJour() {
  if (!appState.swRegistration) {
    return;
  }
  try {
    await appState.swRegistration.update();
    if (navigator.serviceWorker.controller) {
      lireVersionDepuisWorker(navigator.serviceWorker.controller);
    }
  } catch (erreur) {
    appState.etatSw = `Erreur de mise à jour (${erreur.message})`;
    rafraichirSiReglages();
  }
}

async function initialiserServiceWorker() {
  if (!('serviceWorker' in navigator)) {
    appState.etatSw = 'Non supporté par ce navigateur';
    rafraichirSiReglages();
    return;
  }

  try {
    const registration = await navigator.serviceWorker.register('./sw.js', { scope: './' });
    appState.swRegistration = registration;
    appState.etatSw = 'Actif (prêt pour le hors-ligne)';

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      lireVersionDepuisWorker(navigator.serviceWorker.controller);
    });

    if (navigator.serviceWorker.controller) {
      lireVersionDepuisWorker(navigator.serviceWorker.controller);
    } else if (registration.active) {
      lireVersionDepuisWorker(registration.active);
    }
  } catch (erreur) {
    appState.etatSw = `Erreur d'enregistrement (${erreur.message})`;
  }

  rafraichirSiReglages();
}

function demarrer() {
  afficherVersion();
  construireBarreOnglets();
  activerOnglet(appState.ongletActif);

  // Appels non bloquants au démarrage
  demanderStockagePersistant();
  initialiserServiceWorker();
}

demarrer();
