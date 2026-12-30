import {
  DATA_STORES,
  ENTITY_STORES,
  FORMAT_VERSION,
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

function validateLibraryRelationships(data, existingNodes = [], existingObjectives = []) {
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
  const objectives = new Set([
    ...(data.objectifs ?? []).map((objective) => objective.id),
    ...existingObjectives.map((objective) => objective.id)
  ]);
  for (const piece of data.morceaux) {
    if (piece.objectifId && !objectives.has(piece.objectifId)) {
      throw new TypeError(`L’objectif du morceau « ${piece.titre} » est absent du fichier.`);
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
const INITIAL_CATEGORY_NAMES = {
  echauffement: 'Échauffement',
  exercices: 'Technique',
  repertoire: 'Répertoire'
};

function normalizeCategoryName(name) {
  return name.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('fr');
}

function remapConfiguredRoots(imported, existingNodes, existingConfiguration) {
  const mappings = new Map();
  const importedPartIds = imported.configuration.categoriesParPartie ?? {};
  const existingPartIds = existingConfiguration?.categoriesParPartie ?? {};

  for (const [part, name] of Object.entries(INITIAL_CATEGORY_NAMES)) {
    const importedId = importedPartIds[part];
    const existingId = existingPartIds[part];
    if (!importedId || !existingId || importedId === existingId) continue;

    const importedRoot = imported.noeuds.find((node) =>
      node.id === importedId && node.parentId === null && node.niveau === 1);
    const existingRoot = existingNodes.find((node) =>
      node.id === existingId && node.parentId === null && node.niveau === 1 && !node.supprime);
    const expectedName = normalizeCategoryName(name);
    if (importedRoot && existingRoot
      && normalizeCategoryName(importedRoot.nom) === expectedName
      && normalizeCategoryName(existingRoot.nom) === expectedName) {
      mappings.set(importedId, existingId);
    }
  }

  if (mappings.size === 0) return;

  const remappedNodes = new Map();
  for (const node of imported.noeuds) {
    const remapped = {
      ...node,
      id: mappings.get(node.id) ?? node.id,
      parentId: mappings.get(node.parentId) ?? node.parentId
    };
    const current = remappedNodes.get(remapped.id);
    if (!current || Date.parse(remapped.dateModif) > Date.parse(current.dateModif)) {
      remappedNodes.set(remapped.id, remapped);
    }
  }
  imported.noeuds = [...remappedNodes.values()];
  imported.configuration = {
    ...imported.configuration,
    categoriesParPartie: Object.fromEntries(Object.entries(importedPartIds)
      .map(([part, id]) => [part, mappings.get(id) ?? id]))
  };
}

async function prepareLibraryImport(input, store) {
  const imported = parseAndValidate(input);
  const [nodes, exercises, pieces, objectives, configuration] = await Promise.all([
    ...LIBRARY_STORES.map((storeName) => store.getAll(storeName)),
    store.getAll('objectifs'),
    store.getConfiguration()
  ]);
  remapConfiguredRoots(imported, nodes, configuration);
  validateLibraryRelationships(imported, nodes, objectives);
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
  const transactionStores = [...LIBRARY_STORES, 'objectifs', 'configuration'];
  const database = await store.open();
  const transaction = database.transaction(transactionStores, 'readwrite');
  let operationError;
  const completion = new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(operationError || transaction.error
      || new Error('La fusion de la bibliothèque a été annulée.'));
    transaction.onerror = () => reject(transaction.error || new Error('La fusion de la bibliothèque a échoué.'));
  });

  let remainingReads = transactionStores.length;
  let result;
  let writesQueued = false;
  const existing = {};
  const timestamp = new Date().toISOString();

  for (const storeName of transactionStores) {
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
        remapConfiguredRoots(imported, existing.noeuds, existing.configuration[0]);
        validateLibraryRelationships(imported, existing.noeuds, existing.objectifs);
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
        const configuration = existing.configuration[0];
        if (!configuration) {
          operationError = new Error('La configuration locale est introuvable pendant l’import.');
          transaction.abort();
          return;
        }
        transaction.objectStore('configuration').put({
          ...configuration,
          dateDernierImport: timestamp,
          cle: 'unique'
        });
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
    dateDernierExport: exportedAt
  });

  const data = await readAllData(store);
  const exportObject = {
    versionSchema: FORMAT_VERSION,
    dateExport: exportedAt,
    appareilId: await store.getDeviceId(),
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
  remapConfiguredRoots(imported, existing.noeuds, existing.configuration[0]);
  validateLibraryRelationships(imported, existing.noeuds, existing.objectifs);
  return summarizeImport(existing, imported);
}

export async function importData(input, { store = dataStore } = {}) {
  const imported = parseAndValidate(input);
  const timestamp = new Date().toISOString();
  const deviceId = await store.getDeviceId();
  imported.configuration = {
    ...imported.configuration,
    appareilId: deviceId,
    dateDernierImport: timestamp
  };
  const database = await store.open();
  const transaction = database.transaction(DATA_STORES, 'readwrite');
  let operationError;
  const completion = new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(operationError || transaction.error
      || new Error('La fusion a été annulée.'));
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
        try {
          remapConfiguredRoots(imported, existing.noeuds, existing.configuration[0]);
          validateLibraryRelationships(imported, existing.noeuds, existing.objectifs);
          const compared = summarizeImport(existing, imported);
          summary = compared.summary;

          for (const entityStore of ENTITY_STORES) {
            const target = transaction.objectStore(entityStore);
            for (const record of compared.writes[entityStore]) {
              target.put(record);
            }
          }
          const selectedConfiguration = compared.writes.configuration
            ?? existing.configuration[0];
          if (!selectedConfiguration) {
            throw new TypeError('La configuration locale est absente pendant la fusion.');
          }
          transaction.objectStore('configuration').put({
            ...selectedConfiguration,
            appareilId: deviceId,
            dateDernierImport: timestamp,
            cle: 'unique'
          });
        } catch (error) {
          operationError = error;
          transaction.abort();
        }
      }
    };

    request.onerror = () => transaction.abort();
  }

  await completion;
  return summary;
}

