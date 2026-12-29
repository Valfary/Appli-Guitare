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

async function readAllData(store) {
  const entries = await Promise.all(DATA_STORES.map(async (storeName) => [
    storeName,
    await store.getAll(storeName)
  ]));
  return Object.fromEntries(entries);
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

