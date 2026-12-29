import { createDefaultConfiguration } from './configuration.js';
import {
  createUuid,
  DATA_STORES,
  ENTITY_STORES,
  validateRecord,
  validateRecords
} from './model.js';

const DATABASE_NAME = 'atelier-guitare';
const DATABASE_VERSION = 1;
const CONFIGURATION_KEY = 'unique';

function makeError(message) {
  return new Error(message);
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || makeError('Une opération IndexedDB a échoué.'));
  });
}

function transactionResult(transaction) {
  const result = new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error || makeError('La transaction IndexedDB a été annulée.'));
    transaction.onerror = () => reject(transaction.error || makeError('Une transaction IndexedDB a échoué.'));
  });
  result.catch(() => {});
  return result;
}

function exposeConfiguration(record) {
  if (!record) {
    return undefined;
  }
  const { cle, ...configuration } = record;
  return configuration;
}

export function createDataStore({ databaseName = DATABASE_NAME } = {}) {
  let connectionPromise;

  function open() {
    if (connectionPromise) {
      return connectionPromise;
    }
    if (!('indexedDB' in globalThis)) {
      return Promise.reject(makeError('IndexedDB n’est pas disponible dans ce navigateur.'));
    }

    connectionPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(databaseName, DATABASE_VERSION);

      request.onupgradeneeded = () => {
        const database = request.result;
        for (const storeName of ENTITY_STORES) {
          if (!database.objectStoreNames.contains(storeName)) {
            database.createObjectStore(storeName, { keyPath: 'id' });
          }
        }
        if (!database.objectStoreNames.contains('configuration')) {
          database.createObjectStore('configuration', { keyPath: 'cle' });
        }
        if (!database.objectStoreNames.contains('meta')) {
          database.createObjectStore('meta', { keyPath: 'id' });
        }
      };

      request.onblocked = () => reject(makeError(
        'La mise à niveau du stockage est bloquée par un autre onglet. Fermez les autres onglets de l’application puis réessayez.'
      ));
      request.onerror = () => reject(request.error || makeError('Impossible d’ouvrir la base IndexedDB.'));
      request.onsuccess = () => {
        const database = request.result;
        database.onversionchange = () => {
          database.close();
          connectionPromise = null;
        };
        resolve(database);
      };
    }).catch((error) => {
      connectionPromise = null;
      throw error;
    });

    return connectionPromise;
  }

  async function initialize() {
    const database = await open();
    const transaction = database.transaction(['configuration', 'meta'], 'readwrite');
    const configurations = transaction.objectStore('configuration');
    const metadata = transaction.objectStore('meta');
    const completion = transactionResult(transaction);

    const configRequest = configurations.get(CONFIGURATION_KEY);
    const appRequest = metadata.get('app');

    await Promise.all([
      requestResult(configRequest),
      requestResult(appRequest)
    ]).then(([configuration, appMetadata]) => {
      if (!configuration) {
        const initialConfiguration = createDefaultConfiguration();
        validateRecord('configuration', initialConfiguration);
        configurations.put({ ...initialConfiguration, cle: CONFIGURATION_KEY });
      }
      if (!appMetadata) {
        metadata.put({ id: 'app', deviceId: createUuid() });
      }
    });

    await completion;
  }

  async function getAll(storeName) {
    if (!DATA_STORES.includes(storeName)) {
      throw new TypeError(`Type d’entité inconnu : ${storeName}.`);
    }
    const database = await open();
    const transaction = database.transaction(storeName, 'readonly');
    const request = transaction.objectStore(storeName).getAll();
    const completion = transactionResult(transaction);
    const records = await requestResult(request);
    await completion;
    return storeName === 'configuration'
      ? records.map(exposeConfiguration)
      : records;
  }

  async function getById(storeName, id) {
    const records = await getAll(storeName);
    return records.find((record) => record.id === id);
  }

  async function getConfiguration() {
    const database = await open();
    const transaction = database.transaction('configuration', 'readonly');
    const request = transaction.objectStore('configuration').get(CONFIGURATION_KEY);
    const completion = transactionResult(transaction);
    const record = await requestResult(request);
    await completion;
    return exposeConfiguration(record);
  }

  async function save(storeName, record) {
    if (!DATA_STORES.includes(storeName)) {
      throw new TypeError(`Type d’entité inconnu : ${storeName}.`);
    }
    validateRecord(storeName, record);
    const database = await open();
    const transaction = database.transaction(storeName, 'readwrite');
    const completion = transactionResult(transaction);
    const value = storeName === 'configuration'
      ? { ...record, cle: CONFIGURATION_KEY }
      : record;
    transaction.objectStore(storeName).put(value);
    await completion;
    return record;
  }

  async function saveMany(storeName, records) {
    if (!ENTITY_STORES.includes(storeName)) {
      throw new TypeError(`saveMany ne prend pas en charge : ${storeName}.`);
    }
    validateRecords(storeName, records);
    const database = await open();
    const transaction = database.transaction(storeName, 'readwrite');
    const completion = transactionResult(transaction);
    const objectStore = transaction.objectStore(storeName);
    for (const record of records) {
      objectStore.put(record);
    }
    await completion;
    return records.length;
  }

  async function saveSessionState(session, sequences, relatedRecord = null) {
    validateRecord('sessions', session);
    validateRecords('sequences', sequences);
    if (sequences.some((sequence) => sequence.sessionId !== session.id)) {
      throw new TypeError('Toutes les séquences doivent appartenir à la session enregistrée.');
    }

    const storeNames = ['sessions', 'sequences'];
    if (relatedRecord) {
      if (!['exercices', 'morceaux'].includes(relatedRecord.storeName)) {
        throw new TypeError('La mise à jour liée doit concerner un exercice ou un morceau.');
      }
      validateRecord(relatedRecord.storeName, relatedRecord.record);
      storeNames.push(relatedRecord.storeName);
    }

    const database = await open();
    const transaction = database.transaction([...new Set(storeNames)], 'readwrite');
    const completion = transactionResult(transaction);
    transaction.objectStore('sessions').put(session);
    const sequenceStore = transaction.objectStore('sequences');
    for (const sequence of sequences) {
      sequenceStore.put(sequence);
    }
    if (relatedRecord) {
      transaction.objectStore(relatedRecord.storeName).put(relatedRecord.record);
    }
    await completion;
    return session;
  }

  async function getDeviceId() {
    const database = await open();
    const transaction = database.transaction('meta', 'readonly');
    const request = transaction.objectStore('meta').get('app');
    const completion = transactionResult(transaction);
    const metadata = await requestResult(request);
    await completion;
    if (!metadata?.deviceId) {
      throw makeError('L’identifiant de cet appareil n’a pas été initialisé.');
    }
    return metadata.deviceId;
  }

  async function close() {
    if (connectionPromise) {
      const database = await connectionPromise;
      database.close();
      connectionPromise = null;
    }
  }

  return {
    initialize,
    getAll,
    getById,
    getConfiguration,
    save,
    saveMany,
    saveSessionState,
    getDeviceId,
    open,
    close
  };
}

export const dataStore = createDataStore();

export function initializeDataStore() {
  return dataStore.initialize();
}

export { DATA_STORES };
