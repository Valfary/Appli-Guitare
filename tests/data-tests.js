import { createDefaultConfiguration } from '../js/data/configuration.js';
import {
  exportData,
  importData,
  importLibraryData,
  previewImport,
  previewLibraryImport
} from '../js/data/backup.js';
import { createDataStore } from '../js/data/database.js';
import { createUuid } from '../js/data/model.js';
import { ensureInitialCategories, removeNodeBranch } from '../js/data/library.js';
import { softDeleteSession } from '../js/logic/historique.js';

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

await test('enregistre une session, ses séquences et le forçage dans une transaction', async () => {
  const sessionDatabaseName = `${databaseName}-run`;
  const sessionStore = createDataStore({ databaseName: sessionDatabaseName });
  await sessionStore.initialize();
  const timestamp = new Date().toISOString();
  const session = {
    id: createUuid(),
    date: timestamp,
    statut: 'en_cours',
    source: 'app',
    dureeCible: 20,
    dureeTotale: 0,
    dateModif: timestamp,
    supprime: false
  };
  const exercise = makeExercise(createUuid(), timestamp);
  const sequence = {
    id: createUuid(),
    sessionId: session.id,
    type: 'exercice',
    exerciceId: exercise.id,
    partie: 'echauffement',
    ordre: 0,
    dureePrevue: exercise.duree,
    dureeReelle: 0,
    statut: 'a_faire',
    note: null,
    commentaire: '',
    tempoAtteint: null,
    date: timestamp,
    dateModif: timestamp,
    supprime: false
  };
  await sessionStore.saveSessionState(session, [sequence], {
    storeName: 'exercices',
    record: { ...exercise, force: true, forceDepuis: timestamp }
  });
  assert((await sessionStore.getById('sessions', session.id)).statut === 'en_cours',
    'La session doit être enregistrée en cours.');
  assert((await sessionStore.getById('sequences', sequence.id)).sessionId === session.id,
    'La séquence doit être liée à sa session.');
  assert((await sessionStore.getById('exercices', exercise.id)).force,
    'Le forçage lié doit être enregistré avec la séquence.');

  const invalidSession = { ...session, id: createUuid() };
  let rejected = false;
  try {
    await sessionStore.saveSessionState(invalidSession, [sequence]);
  } catch (error) {
    rejected = error instanceof TypeError && error.message.includes('appartenir');
  }
  assert(rejected, 'Une séquence d’une autre session doit être refusée.');
  assert(!(await sessionStore.getById('sessions', invalidSession.id)),
    'Une entrée invalide ne doit pas créer de session partielle.');
  await sessionStore.close();
  await deleteDatabase(sessionDatabaseName);
});

await test('conserve les séances et séquences supprimées logiquement', async () => {
  const historyDatabaseName = `${databaseName}-history-delete`;
  const historyStore = createDataStore({ databaseName: historyDatabaseName });
  await historyStore.initialize();
  const timestamp = new Date().toISOString();
  const sessionId = createUuid();
  const session = {
    id: sessionId,
    date: timestamp,
    statut: 'realisee',
    source: 'manuelle',
    dureeCible: 30,
    dureeTotale: 30,
    dateModif: timestamp,
    supprime: false
  };
  const sequence = {
    id: createUuid(),
    sessionId,
    type: 'morceau',
    morceauId: createUuid(),
    partie: 'repertoire',
    ordre: 0,
    dureePrevue: 30,
    dureeReelle: 30,
    statut: 'terminee',
    note: null,
    commentaire: '',
    tempoAtteint: null,
    date: timestamp,
    dateModif: timestamp,
    supprime: false
  };
  await historyStore.saveSessionState(session, [sequence]);
  const deleted = softDeleteSession(session, [sequence], timestamp);
  await historyStore.saveSessionState(deleted.session, deleted.sequences);
  assert((await historyStore.getById('sessions', session.id)).supprime,
    'La séance doit rester stockée avec sa suppression logique.');
  assert((await historyStore.getById('sequences', sequence.id)).supprime,
    'La séquence doit rester stockée avec sa suppression logique.');
  await historyStore.close();
  await deleteDatabase(historyDatabaseName);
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
  assert(defaultConfig.categoriesParPartie.echauffement === null,
    'La configuration doit prévoir le rattachement des catégories aux parties.');
  assert(defaultConfig.supprime === false, 'La configuration doit être active.');
});

await test('crée les trois catégories principales une seule fois', async () => {
  const created = await ensureInitialCategories({ store });
  const repeated = await ensureInitialCategories({ store });
  const roots = (await store.getAll('noeuds')).filter((node) => !node.supprime && node.parentId === null);
  assert(created.length === 3, 'Les trois catégories initiales doivent être ajoutées.');
  assert(repeated.length === 0, 'Un second démarrage ne doit pas créer de doublons.');
  assert(roots.map((node) => node.nom).sort().join('|') === ['Échauffement', 'Répertoire', 'Technique'].sort().join('|'),
    'Les catégories initiales sont incorrectes.');
  const configuration = await store.getConfiguration();
  assert(configuration.categoriesParPartie.echauffement
    === roots.find((node) => node.nom === 'Échauffement').id
    && configuration.categoriesParPartie.exercices
      === roots.find((node) => node.nom === 'Technique').id
    && configuration.categoriesParPartie.repertoire
      === roots.find((node) => node.nom === 'Répertoire').id,
  'La configuration doit mémoriser les catégories associées aux parties.');
});

await test('fusionne une bibliothèque sans importer les sessions ni la configuration', async () => {
  const now = new Date().toISOString();
  const category = {
    id: createUuid(), nom: 'Technique de test', parentId: null, niveau: 1,
    reglage: 'herite', ordre: 10, dateModif: now, supprime: false
  };
  const subcategory = {
    id: createUuid(), nom: 'Arpèges', parentId: category.id, niveau: 2,
    reglage: 'base', ordre: 0, dateModif: now, supprime: false
  };
  const family = {
    id: createUuid(), nom: 'Arpèges 4 notes', parentId: subcategory.id, niveau: 3,
    reglage: 'frequent', ordre: 0, dateModif: now, supprime: false
  };
  const exercise = {
    id: createUuid(), nom: 'pima', familleId: family.id, duree: 3, actif: true,
    force: false, forceDepuis: '', tempoCible: null, description: '',
    dateModif: now, supprime: false
  };
  const backup = await exportData({ store, now: new Date() });
  backup.data.noeuds.push(category, subcategory, family);
  backup.data.exercices.push(exercise);
  backup.data.sessions.push({
    id: createUuid(), date: now, statut: 'realisee', source: 'manuelle',
    dureeCible: 30, dureeTotale: 25, dateModif: now, supprime: false
  });
  backup.data.configuration.dateModif = new Date(Date.now() + 120000).toISOString();

  const preview = await previewLibraryImport(backup.data, { store });
  assert(preview.noeuds.ajoutes === 3 && preview.exercices.ajoutes === 1,
    'L’aperçu doit compter les nouveaux nœuds et exercices.');

  const configurationBeforeImport = await store.getConfiguration();
  const beforeSessions = (await store.getAll('sessions')).length;
  await importLibraryData(backup.data, { store });
  assert((await store.getById('exercices', exercise.id)).nom === 'pima', 'L’exercice importé est absent.');
  assert((await store.getAll('sessions')).length === beforeSessions, 'L’import ne doit pas ajouter les sessions.');
  assert((await store.getConfiguration()).dateModif === configurationBeforeImport.dateModif,
    'L’import ne doit pas remplacer la configuration.');
});

await test('refuse une bibliothèque aux relations incohérentes sans écriture partielle', async () => {
  const backup = await exportData({ store, now: new Date() });
  const now = new Date().toISOString();
  backup.data.noeuds.push({
    id: createUuid(), nom: 'Famille orpheline', parentId: createUuid(), niveau: 3,
    reglage: 'base', ordre: 0, dateModif: now, supprime: false
  });
  let rejected = false;
  try {
    await importLibraryData(backup.data, { store });
  } catch (error) {
    rejected = error instanceof TypeError && error.message.includes('hiérarchie');
  }
  assert(rejected, 'La hiérarchie invalide doit produire une erreur explicite.');
  assert(!(await store.getAll('noeuds')).some((node) => node.nom === 'Famille orpheline'),
    'Aucun élément invalide ne doit être écrit.');
});

await test('supprime logiquement toute une branche et ses exercices', async () => {
  const now = new Date().toISOString();
  const category = {
    id: createUuid(), nom: 'Branche temporaire', parentId: null, niveau: 1,
    reglage: 'base', ordre: 20, dateModif: now, supprime: false
  };
  const subcategory = {
    id: createUuid(), nom: 'Sous-branche', parentId: category.id, niveau: 2,
    reglage: 'base', ordre: 0, dateModif: now, supprime: false
  };
  const family = {
    id: createUuid(), nom: 'Famille temporaire', parentId: subcategory.id, niveau: 3,
    reglage: 'base', ordre: 0, dateModif: now, supprime: false
  };
  const exercise = makeExercise(createUuid(), now);
  exercise.familleId = family.id;
  await store.saveMany('noeuds', [category, subcategory, family]);
  await store.save('exercices', exercise);
  const result = await removeNodeBranch(category.id, { store });
  assert(result.noeuds === 3 && result.exercices === 1, 'La branche complète doit être marquée supprimée.');
  assert((await store.getById('exercices', exercise.id)).supprime, 'L’exercice doit rester en base comme supprimé.');
});

await store.close();
await deleteDatabase(databaseName);
summary.textContent = `${passed} test(s) réussi(s), ${failed} échec(s).`;
summary.className = failed === 0 ? 'ok' : 'error';
