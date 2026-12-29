const tabs = [
  { id: 'generer', label: 'Générer' },
  { id: 'historique', label: 'Historique' },
  { id: 'bibliotheque', label: 'Bibliothèque' },
  { id: 'reglages', label: 'Réglages' }
];

const main = document.querySelector('#app-main');
const tabList = document.querySelector('#tab-list');
const storageStatus = requestStoragePersistence();
let activeRegistration = null;
let displayedTab = null;
let screens = new Map();
let renderSequence = 0;
let dataInitializationStatus = 'Initialisation de la base locale…';

function requestStoragePersistence() {
  if (!navigator.storage?.persist) {
    return Promise.resolve('indisponible dans ce navigateur');
  }

  return navigator.storage.persist()
    .then((isPersistent) => isPersistent
      ? 'stockage persistant accordé'
      : 'stockage persistant non accordé par le navigateur')
    .catch((error) => {
      console.error('La demande de stockage persistant a échoué.', error);
      return 'demande échouée (voir la console)';
    });
}

function askWorker(worker, message) {
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    const timeout = window.setTimeout(() => {
      channel.port1.close();
      reject(new Error('Le service worker n’a pas répondu à temps.'));
    }, 5000);

    channel.port1.onmessage = (event) => {
      window.clearTimeout(timeout);
      channel.port1.close();
      if (event.data?.error) {
        reject(new Error(event.data.error));
      } else {
        resolve(event.data);
      }
    };

    worker.postMessage(message, [channel.port2]);
  });
}

async function prepareServiceWorker() {
  if (!('serviceWorker' in navigator)) {
    throw new Error('Les service workers ne sont pas pris en charge.');
  }

  const registration = await navigator.serviceWorker.register('./sw.js');
  activeRegistration = await navigator.serviceWorker.ready;
  const worker = navigator.serviceWorker.controller || activeRegistration.active;

  if (!worker) {
    throw new Error('Aucun service worker actif.');
  }

  const moduleUrls = tabs.map((tab) => new URL(`./ui/${tab.id}.js`, import.meta.url).href);
  await askWorker(worker, { type: 'PRECACHE', urls: moduleUrls });
  return registration;
}

async function readCacheVersion() {
  const worker = navigator.serviceWorker?.controller || activeRegistration?.active;
  if (!worker) {
    return 'indisponible';
  }

  try {
    const result = await askWorker(worker, { type: 'GET_VERSION' });
    return result.version;
  } catch (error) {
    console.error('Impossible de lire la version du cache.', error);
    return 'indisponible';
  }
}

function buildNavigation() {
  for (const tab of tabs) {
    const button = document.createElement('button');
    button.className = 'tab-button';
    button.type = 'button';
    button.textContent = tab.label;
    button.dataset.tabId = tab.id;
    button.addEventListener('click', () => showTab(tab.id).catch(showScreenError));
    tabList.append(button);
  }
}

function showScreenError(error) {
  const message = new Error(`Impossible d’ouvrir cet écran : ${error.message}`);
  const status = document.createElement('p');
  status.className = 'loading-message';
  status.textContent = message.message;
  main.replaceChildren(status);
  console.error(message, error);
}

async function showTab(id) {
  const sequence = ++renderSequence;
  const module = screens.get(id);
  if (!module) {
    return;
  }

  if (displayedTab) {
    const previousModule = screens.get(displayedTab);
    await previousModule?.onHide?.();
    if (sequence !== renderSequence) {
      return;
    }
  }

  const screen = await module.render({
    storageStatus,
    cacheVersion: readCacheVersion,
    dataInitializationStatus
  });

  if (sequence !== renderSequence) {
    return;
  }

  main.replaceChildren(screen);
  displayedTab = id;
  for (const button of tabList.querySelectorAll('button')) {
    if (button.dataset.tabId === id) {
      button.setAttribute('aria-current', 'page');
    } else {
      button.removeAttribute('aria-current');
    }
  }
}

async function refreshVisibleVersion() {
  if (displayedTab !== 'reglages') {
    return;
  }
  const version = await readCacheVersion();
  const versionLabel = document.querySelector('#cache-version');
  if (versionLabel) {
    versionLabel.textContent = version;
  }
}

function updateDataInitializationStatus(status) {
  dataInitializationStatus = status;
  const statusLabel = document.querySelector('#database-status');
  if (displayedTab === 'reglages' && statusLabel) {
    statusLabel.textContent = status;
  }
}

async function start() {
  buildNavigation();
  const cachePreparation = prepareServiceWorker().catch((error) => {
    console.error('La préparation du fonctionnement hors ligne a échoué.', error);
  });
  await cachePreparation;
  const loadedScreens = await Promise.all(tabs.map(async (tab) => {
    const module = await import(`./ui/${tab.id}.js`);
    return [tab.id, module];
  }));
  screens = new Map(loadedScreens);
  await showTab(tabs[0].id);

  import('./data/database.js')
    .then(async ({ initializeDataStore }) => {
      await initializeDataStore();
      const { ensureInitialCategories } = await import('./data/library.js');
      await ensureInitialCategories();
    })
    .then(() => updateDataInitializationStatus('Base locale prête.'))
    .catch((error) => {
      console.error('L’initialisation de la base locale a échoué.', error);
      updateDataInitializationStatus(`Base locale indisponible : ${error.message}`);
    });

  await refreshVisibleVersion();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('controllerchange', refreshVisibleVersion);
  }
}

start().catch((error) => {
  showScreenError(new Error(`Le démarrage de l’application a échoué : ${error.message}`));
});
