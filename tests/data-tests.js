import { createDefaultConfiguration } from '../js/data/configuration.js';
import { exportData, importData, previewImport } from '../js/data/backup.js';
import { createDataStore } from '../js/data/database.js';
import { createUuid } from '../js/data/model.js';

const results = document.querySelector('#results');
const summary = document.querySelector('#summary');
const databaseName = `atelier-guitare-tests-${createUuid()}`;
const store = createDataStore({ databaseName });
let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

async function test(name, callback) {
  const item = document.createElement('li');
  try {
    await callback();
    item.className = 'ok';
    item.textContent = `Réussi : ${name}`;
    passed += 1;
  } catch (error) {
    item.className = 'error';
    item.textContent = `Échec : ${name} — ${error.message}`;
    failed += 1;
    console.error(name, error);
  }
  results.append(item);
}

function makeExercise(id, dateModif, supprime = false) {
  return {
    id,
    nom: 'Arpège de test',
    familleId: createUuid(),
    duree: 3,
    actif: true,
    force: false,
    forceDepuis: '',
    tempoCible: null,
    description: '',
    dateModif,
    supprime
  };
}

function deleteDatabase(name) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error || new Error('Suppression de la base de test impossible.'));
    request.onblocked = () => reject(new Error('Un autre onglet bloque la suppression de la base de test.'));
  });
}

await test('initialise les valeurs par défaut et conserve l’identifiant d’appareil', async () => {
  await store.initialize();
  const firstDeviceId = await store.getDeviceId();
  const config = await store.getConfiguration();
  await store.close();
  await store.initialize();
  assert(config.versionFormat === 1, 'versionFormat doit être 1.');
  assert(config.coefficientsPonderation.rare === 0.3, 'Le coefficient rare par défaut est absent.');
  assert(config.parts[90].repertoire === 50, 'Les parts de 90 minutes sont incorrectes.');
  assert(config.rappelSauvegardeJours === 7, 'Le rappel de sauvegarde par défaut est incorrect.');
  assert(firstDeviceId === await store.getDeviceId(), 'L’identifiant d’appareil doit rester stable.');
});

await test('valide les entités et refuse un exercice de plus de cinq minutes', async () => {
  const invalid = makeExercise(createUuid(), new Date().toISOString());
  invalid.duree = 6;
  let rejected = false;
  try {
    await store.save('exercices', invalid);
  } catch (error) {
    rejected = error instanceof TypeError;
  }
  assert(rejected, 'La durée invalide doit être refusée.');
  assert((await store.getAll('exercices')).length === 0, 'Un exercice invalide ne doit pas être enregistré.');

  const invalidDate = makeExercise(createUuid(), '2026-02-31T12:00:00Z');
  rejected = false;
  try {
    await store.save('exercices', invalidDate);
  } catch (error) {
    rejected = error instanceof TypeError && error.message.includes('dateModif');
  }
  assert(rejected, 'Une date calendrier invalide doit être refusée.');
  assert((await store.getAll('exercices')).length === 0, 'Une date invalide ne doit pas être enregistrée.');
});

await test('exporte un JSON valide avec la date de sauvegarde', async () => {
  const date = new Date();
  const backup = await exportData({ store, now: date });
  const decoded = JSON.parse(backup.content);
  assert(backup.filename === `guitare-${date.toISOString().slice(0, 10)}.json`, 'Le nom du fichier est incorrect.');
  assert(decoded.idApp === await store.getDeviceId(), 'L’identifiant d’appareil n’est pas exporté.');
  assert(decoded.configuration.derniereSauvegarde === date.toISOString(), 'La sauvegarde n’est pas datée.');
  assert(Array.isArray(decoded.sequences), 'La liste des séquences est absente.');
  const preview = await previewImport(backup.content, { store });
  assert(preview.summary.totalInchanges === 1, 'La prévisualisation JSON doit compter la configuration inchangée.');
});

await test('prévisualise, fusionne et propage une suppression logique', async () => {
  const otherStore = createDataStore({ databaseName: `${databaseName}-import` });
  await otherStore.initialize();

  const exerciseId = createUuid();
  const localExercise = makeExercise(exerciseId, new Date(Date.now() - 60000).toISOString());
  await otherStore.save('exercices', localExercise);

  const sourceExercise = makeExercise(exerciseId, new Date(Date.now() + 60000).toISOString(), true);
  const backup = await exportData({ store, now: new Date() });
  backup.data.exercices.push(sourceExercise);
  const preview = await previewImport(backup.data, { store: otherStore });
  assert(preview.summary.exercices.modifies === 1, 'L’aperçu doit signaler la modification.');
  assert((await otherStore.getById('exercices', exerciseId)).supprime === false,
    'L’aperçu ne doit pas modifier la base.');

  const result = await importData(backup.data, { store: otherStore });

  const merged = await otherStore.getById('exercices', exerciseId);
  assert(result.exercices.modifies === 1, 'Le résultat doit signaler la modification.');
  assert(merged.supprime === true, 'La suppression logique doit se propager.');

  const repeated = await importData(backup.data, { store: otherStore });
  assert(repeated.exercices.inchanges === 1, 'Un import répété doit être idempotent.');
  await otherStore.close();
  await deleteDatabase(`${databaseName}-import`);
});

await test('la configuration la plus récente l’emporte, même avec un autre identifiant', async () => {
  const anotherStore = createDataStore({ databaseName: `${databaseName}-config` });
  await anotherStore.initialize();
  const backup = await exportData({ store, now: new Date() });
  const remoteConfig = {
    ...backup.data.configuration,
    id: createUuid(),
    dateModif: new Date(Date.now() + 120000).toISOString(),
    coefficientsPonderation: {
      ...backup.data.configuration.coefficientsPonderation,
      rare: 0.45
    }
  };
  backup.data.configuration = remoteConfig;

  const preview = await previewImport(backup.data, { store: anotherStore });
  assert(preview.summary.configuration.modifies === 1, 'L’aperçu doit marquer la configuration comme modifiée.');
  await importData(backup.data, { store: anotherStore });
  assert((await anotherStore.getConfiguration()).coefficientsPonderation.rare === 0.45,
    'La configuration la plus récente doit être appliquée.');
  await anotherStore.close();
  await deleteDatabase(`${databaseName}-config`);
});

await test('refuse un format futur sans toucher aux données', async () => {
  const backup = await exportData({ store, now: new Date() });
  backup.data.versionFormat = 2;
  let rejected = false;
  try {
    await importData(backup.data, { store });
  } catch (error) {
    rejected = error instanceof TypeError && error.message.includes('plus récent');
  }
  assert(rejected, 'Le format futur doit être refusé avec un message explicite.');
  assert((await store.getConfiguration()).versionFormat === 1, 'Les données locales ne doivent pas changer.');
});

await test('refuse un fichier JSON illisible sans modifier la base', async () => {
  let rejected = false;
  try {
    await previewImport('{ JSON invalide', { store });
  } catch (error) {
    rejected = error instanceof TypeError && error.message.includes('JSON valide');
  }
  assert(rejected, 'Le JSON invalide doit être refusé.');
  assert((await store.getAll('exercices')).length === 0, 'Le fichier invalide ne doit rien importer.');
});

await test('expose une configuration par défaut valide', async () => {
  const defaultConfig = createDefaultConfiguration();
  assert(defaultConfig.parts[20].echauffement === 5, 'La configuration par défaut est incomplète.');
  assert(defaultConfig.supprime === false, 'La configuration doit être active.');
});

await store.close();
await deleteDatabase(databaseName);
summary.textContent = `${passed} test(s) réussi(s), ${failed} échec(s).`;
summary.className = failed === 0 ? 'ok' : 'error';
