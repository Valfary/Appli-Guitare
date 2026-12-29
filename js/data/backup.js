import {
  DATA_STORES,
  ENTITY_STORES,
  validateExportData
} from './model.js';
import { dataStore } from './database.js';

function parseAndValidate(input) {
  let data = input;
  if (typeof input === 'string') {
    try {
      data = JSON.parse(input);
    } catch (error) {
      throw new TypeError(`Le fichier n’est pas un JSON valide : ${error.message}`);
    }
  }
  return validateExportData(data);
}

function compareRecords(existing, incoming) {
  const existingById = new Map(existing.map((record) => [record.id, record]));
  const summary = { ajoutes: 0, modifies: 0, inchanges: 0 };
  const recordsToWrite = [];

  for (const record of incoming) {
    const current = existingById.get(record.id);
    if (!current) {
      summary.ajoutes += 1;
      recordsToWrite.push(record);
    } else if (Date.parse(record.dateModif) > Date.parse(current.dateModif)) {
      summary.modifies += 1;
      recordsToWrite.push(record);
    } else {
      summary.inchanges += 1;
    }
  }

  return { summary, recordsToWrite };
}

function summarizeImport(existingByStore, imported) {
  const summary = {};
  const writes = {};

  for (const storeName of ENTITY_STORES) {
    const compared = compareRecords(existingByStore[storeName], imported[storeName]);
    summary[storeName] = compared.summary;
    writes[storeName] = compared.recordsToWrite;
  }

  const existingConfiguration = existingByStore.configuration[0];
  const importedConfiguration = imported.configuration;
  if (!existingConfiguration) {
    summary.configuration = { ajoutes: 1, modifies: 0, inchanges: 0 };
    writes.configuration = importedConfiguration;
  } else if (Date.parse(importedConfiguration.dateModif) > Date.parse(existingConfiguration.dateModif)) {
    summary.configuration = { ajoutes: 0, modifies: 1, inchanges: 0 };
    writes.configuration = importedConfiguration;
  } else {
    summary.configuration = { ajoutes: 0, modifies: 0, inchanges: 1 };
    writes.configuration = undefined;
  }

  summary.totalAjoutes = DATA_STORES.reduce((total, storeName) =>
    total + summary[storeName].ajoutes, 0);
  summary.totalModifies = DATA_STORES.reduce((total, storeName) =>
    total + summary[storeName].modifies, 0);
  summary.totalInchanges = DATA_STORES.reduce((total, storeName) =>
    total + summary[storeName].inchanges, 0);

  return { summary, writes };
}

function validateLibraryRelationships(data, existingNodes = []) {
  const nodes = new Map([...existingNodes, ...data.noeuds].map((node) => [node.id, node]));
  for (const node of data.noeuds) {
    if (node.parentId === null) {
      if (node.niveau !== 1) {
        throw new TypeError(`« ${node.nom} » doit être une catégorie racine.`);
      }
      continue;
    }
    const parent = nodes.get(node.parentId);
    if (!parent || parent.niveau !== node.niveau - 1) {
      throw new TypeError(`La hiérarchie de la bibliothèque est invalide pour « ${node.nom} ».`);
    }
  }
  for (const exercise of data.exercices) {
    const family = nodes.get(exercise.familleId);
    if (!family || family.niveau !== 3) {
      throw new TypeError(`La famille de l’exercice « ${exercise.nom} » est absente ou n’est pas une famille.`);
    }
  }
}

async function readAllData(store) {
  const entries = await Promise.all(DATA_STORES.map(async (storeName) => [
    storeName,
    await store.getAll(storeName)
  ]));
  return Object.fromEntries(entries);
}

const LIBRARY_STORES = ['noeuds', 'exercices', 'morceaux'];

async function prepareLibraryImport(input, store) {
  const imported = parseAndValidate(input);
  const [nodes, exercises, pieces] = await Promise.all(
    LIBRARY_STORES.map((storeName) => store.getAll(storeName))
  );
  validateLibraryRelationships(imported, nodes);
  const existing = { noeuds: nodes, exercices: exercises, morceaux: pieces };
  const summary = {};
  const writes = {};

  for (const storeName of LIBRARY_STORES) {
    const compared = compareRecords(existing[storeName], imported[storeName]);
    summary[storeName] = compared.summary;
    writes[storeName] = compared.recordsToWrite;
  }
  summary.totalAjoutes = LIBRARY_STORES.reduce((total, name) => total + summary[name].ajoutes, 0);
  summary.totalModifies = LIBRARY_STORES.reduce((total, name) => total + summary[name].modifies, 0);
  summary.totalInchanges = LIBRARY_STORES.reduce((total, name) => total + summary[name].inchanges, 0);
  return { summary, writes, imported };
}

export async function previewLibraryImport(input, { store = dataStore } = {}) {
  const { summary } = await prepareLibraryImport(input, store);
  return summary;
}

export async function importLibraryData(input, { store = dataStore } = {}) {
  const imported = parseAndValidate(input);
  const database = await store.open();
  const transaction = database.transaction(LIBRARY_STORES, 'readwrite');
  let operationError;
  const completion = new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(operationError || transaction.error
      || new Error('La fusion de la bibliothèque a été annulée.'));
    transaction.onerror = () => reject(transaction.error || new Error('La fusion de la bibliothèque a échoué.'));
  });

  let remainingReads = LIBRARY_STORES.length;
  let result;
  let writesQueued = false;
  const existing = {};

  for (const storeName of LIBRARY_STORES) {
    const objectStore = transaction.objectStore(storeName);
    const request = objectStore.getAll();
    request.onsuccess = () => {
      existing[storeName] = request.result;
      remainingReads -= 1;
      if (remainingReads !== 0 || writesQueued) {
        return;
      }

      writesQueued = true;
      try {
        validateLibraryRelationships(imported, existing.noeuds);
        const prepared = {};
        result = {};
        for (const name of LIBRARY_STORES) {
          const compared = compareRecords(existing[name], imported[name]);
          result[name] = compared.summary;
          prepared[name] = compared.recordsToWrite;
        }
        result.totalAjoutes = LIBRARY_STORES.reduce((total, name) => total + result[name].ajoutes, 0);
        result.totalModifies = LIBRARY_STORES.reduce((total, name) => total + result[name].modifies, 0);
        result.totalInchanges = LIBRARY_STORES.reduce((total, name) => total + result[name].inchanges, 0);

        for (const name of LIBRARY_STORES) {
          const target = transaction.objectStore(name);
          for (const record of prepared[name]) {
            target.put(record);
          }
        }
      } catch (error) {
        operationError = error;
        transaction.abort();
      }
    };
    request.onerror = () => transaction.abort();
  }

  await completion;
  return result;
}

export async function exportData({ store = dataStore, now = new Date() } = {}) {
  const configuration = await store.getConfiguration();
  if (!configuration) {
    throw new Error('La configuration n’est pas initialisée ; impossible de créer une sauvegarde.');
  }

  const exportedAt = now.toISOString();
  await store.save('configuration', {
    ...configuration,
    derniereSauvegarde: exportedAt,
    dateModif: exportedAt
  });

  const data = await readAllData(store);
  const exportObject = {
    versionFormat: configuration.versionFormat,
    dateExport: exportedAt,
    idApp: await store.getDeviceId(),
    ...Object.fromEntries(ENTITY_STORES.map((storeName) => [storeName, data[storeName]])),
    configuration: data.configuration[0]
  };
  const content = JSON.stringify(exportObject, null, 2);
  const fileDate = exportedAt.slice(0, 10);
  return {
    filename: `guitare-${fileDate}.json`,
    content,
    data: exportObject
  };
}

export async function previewImport(input, { store = dataStore } = {}) {
  const imported = parseAndValidate(input);
  const existing = await readAllData(store);
  return summarizeImport(existing, imported);
}

export async function importData(input, { store = dataStore } = {}) {
  const imported = parseAndValidate(input);
  const database = await store.open();
  const transaction = database.transaction(DATA_STORES, 'readwrite');
  const completion = new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error || new Error('La fusion a été annulée.'));
    transaction.onerror = () => reject(transaction.error || new Error('La fusion a échoué.'));
  });

  const existing = {};
  let remainingReads = DATA_STORES.length;
  let summary;
  let queuedWrites = false;

  for (const storeName of DATA_STORES) {
    const objectStore = transaction.objectStore(storeName);
    const request = storeName === 'configuration'
      ? objectStore.get('unique')
      : objectStore.getAll();

    request.onsuccess = () => {
      existing[storeName] = storeName === 'configuration'
        ? (request.result ? [((({ cle, ...record }) => record)(request.result))] : [])
        : request.result;
      remainingReads -= 1;

      if (remainingReads === 0 && !queuedWrites) {
        queuedWrites = true;
        const compared = summarizeImport(existing, imported);
        summary = compared.summary;

        for (const entityStore of ENTITY_STORES) {
          const target = transaction.objectStore(entityStore);
          for (const record of compared.writes[entityStore]) {
            target.put(record);
          }
        }
        if (compared.writes.configuration) {
          transaction.objectStore('configuration').put({
            ...compared.writes.configuration,
            cle: 'unique'
          });
        }
      }
    };

    request.onerror = () => transaction.abort();
  }

  await completion;
  return summary;
}

