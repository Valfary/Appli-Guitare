import { createDefaultConfiguration } from '../js/data/configuration.js';
import {
  exportData,
  importData,
  importLibraryData,
  previewImport,
  previewLibraryImport
} from '../js/data/backup.js';
import { createDataStore } from '../js/data/database.js';
import { createUuid, validateRecord, withSchemaDefaults } from '../js/data/model.js';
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

function makeExercise(id, dateModif, supprime = false, familyId = createUuid()) {
  return {
    id,
    nom: 'Arpège de test',
    familleId: familyId,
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

function createLegacyDatabase(name, configuration, node, exercise, deviceId) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      for (const storeName of ['noeuds', 'exercices', 'morceaux', 'sessions', 'sequences']) {
        database.createObjectStore(storeName, { keyPath: 'id' });
      }
      database.createObjectStore('configuration', { keyPath: 'cle' });
      database.createObjectStore('meta', { keyPath: 'id' });
      const transaction = request.transaction;
      transaction.objectStore('configuration').put({ ...configuration, cle: 'unique' });
      transaction.objectStore('meta').put({ id: 'app', deviceId });
      transaction.objectStore('noeuds').put(node);
      transaction.objectStore('exercices').put(exercise);
    };
    request.onsuccess = () => {
      request.result.close();
      resolve();
    };
    request.onerror = () => reject(request.error || new Error('Création de la base historique impossible.'));
  });
}

await test('initialise les valeurs par défaut et conserve l’identifiant d’appareil', async () => {
  await store.initialize();
  const firstDeviceId = await store.getDeviceId();
  const config = await store.getConfiguration();
  await store.close();
  await store.initialize();
  assert(config.versionSchema === 3, 'versionSchema doit être 3.');
  assert(config.dureeMaxExercice === 5, 'Le plafond d’exercice doit être de cinq minutes par défaut.');
  assert(config.valeursReglages.rare === 0.3, 'Le coefficient rare par défaut est absent.');
  assert(config.partsParDuree[90].repertoire === 50, 'Les parts de 90 minutes sont incorrectes.');
  assert(config.rappelSauvegardeJours === 7, 'Le rappel de sauvegarde par défaut est incorrect.');
  assert(firstDeviceId === await store.getDeviceId(), 'L’identifiant d’appareil doit rester stable.');
});

await test('migre le schéma IndexedDB v1 sans perdre les anciennes données', async () => {
  const legacyName = `${databaseName}-legacy-v1`;
  const timestamp = new Date().toISOString();
  const modernConfiguration = createDefaultConfiguration(timestamp);
  const legacyConfiguration = {
    ...modernConfiguration,
    versionFormat: 1,
    coefficientsPonderation: modernConfiguration.valeursReglages,
    durees: Object.keys(modernConfiguration.partsParDuree).map(Number),
    parts: modernConfiguration.partsParDuree,
    derniereSauvegarde: null,
    cle: 'unique'
  };
  for (const field of [
    'versionSchema',
    'appareilId',
    'dateDernierExport',
    'dateDernierImport',
    'valeursReglages',
    'partsParDuree',
    'ordreTirageSousCategories',
    'echelleNotes'
  ]) {
    delete legacyConfiguration[field];
  }
  const node = {
    id: createUuid(), nom: 'Ancienne catégorie', parentId: null, niveau: 1,
    reglage: 'base', ordre: 0, dateModif: timestamp, supprime: false
  };
  const exercise = {
    id: createUuid(), nom: 'Ancien exercice', familleId: createUuid(), duree: 3,
    actif: true, force: false, forceDepuis: '', tempoCible: null, description: 'Consigne historique',
    dateModif: timestamp, supprime: false
  };
  const legacyDeviceId = createUuid();
  await createLegacyDatabase(legacyName, legacyConfiguration, node, exercise, legacyDeviceId);

  const migratedStore = createDataStore({ databaseName: legacyName });
  await migratedStore.initialize();
  const migratedNode = await migratedStore.getById('noeuds', node.id);
  const migratedExercise = await migratedStore.getById('exercices', exercise.id);
  const migratedConfiguration = await migratedStore.getConfiguration();
  const database = await migratedStore.open();
  assert(database.objectStoreNames.contains('objectifs'),
    'La migration doit créer le magasin objectifs.');
  assert(migratedNode.archive === false && migratedNode.description === '',
    'Les valeurs ajoutées au nœud doivent être initialisées.');
  assert(migratedExercise.consigne === exercise.description
    && Array.isArray(migratedExercise.tags) && migratedExercise.ordre === 0,
  'Les nouvelles valeurs de l’exercice doivent être initialisées sans perte de description.');
  assert(migratedConfiguration.versionSchema === 3
    && migratedConfiguration.appareilId === legacyDeviceId
    && migratedConfiguration.partsParDuree[30].repertoire === 10
    && migratedConfiguration.dureeMaxExercice === 5,
  'La configuration historique doit être migrée et liée à l’identifiant local.');
  await migratedStore.close();
  await deleteDatabase(legacyName);
});

await test('valide les entités et refuse un exercice au-delà de dix minutes', async () => {
  const oneMinuteExercise = makeExercise(createUuid(), new Date().toISOString());
  oneMinuteExercise.duree = 1;
  validateRecord('exercices', withSchemaDefaults('exercices', oneMinuteExercise));

  const zeroMinuteExercise = makeExercise(createUuid(), new Date().toISOString());
  zeroMinuteExercise.duree = 0;
  let rejected = false;
  try {
    validateRecord('exercices', withSchemaDefaults('exercices', zeroMinuteExercise));
  } catch (error) {
    rejected = error instanceof TypeError;
  }
  assert(rejected, 'Une durée de zéro minute doit rester refusée.');

  const oneMinuteLimit = {
    ...createDefaultConfiguration(new Date().toISOString()),
    dureeMaxExercice: 1
  };
  validateRecord('configuration', oneMinuteLimit);

  const invalid = makeExercise(createUuid(), new Date().toISOString());
  invalid.duree = 11;
  rejected = false;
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
  const configBeforeExport = await store.getConfiguration();
  const backup = await exportData({ store, now: date });
  const decoded = JSON.parse(backup.content);
  assert(backup.filename === `guitare-${date.toISOString().slice(0, 10)}.json`, 'Le nom du fichier est incorrect.');
  assert(decoded.appareilId === await store.getDeviceId(), 'L’identifiant d’appareil n’est pas exporté.');
  assert(decoded.configuration.dateDernierExport === date.toISOString(), 'La sauvegarde n’est pas datée.');
  assert(decoded.configuration.dateModif === configBeforeExport.dateModif,
    'La date de sauvegarde ne doit pas faire paraître les réglages plus récents.');
  assert(Array.isArray(decoded.sequences), 'La liste des séquences est absente.');
  const preview = await previewImport(backup.content, { store });
  assert(preview.summary.totalInchanges === 1, 'La prévisualisation JSON doit compter la configuration inchangée.');

  const legacy = JSON.parse(JSON.stringify(decoded));
  legacy.versionFormat = 1;
  legacy.idApp = legacy.appareilId;
  delete legacy.versionSchema;
  delete legacy.appareilId;
  delete legacy.objectifs;
  legacy.configuration.versionFormat = 1;
  legacy.configuration.coefficientsPonderation = legacy.configuration.valeursReglages;
  legacy.configuration.durees = Object.keys(legacy.configuration.partsParDuree).map(Number);
  legacy.configuration.parts = legacy.configuration.partsParDuree;
  legacy.configuration.derniereSauvegarde = legacy.configuration.dateDernierExport;
  for (const field of [
    'versionSchema',
    'appareilId',
    'dateDernierExport',
    'dateDernierImport',
    'valeursReglages',
    'partsParDuree',
    'ordreTirageSousCategories',
    'echelleNotes'
  ]) {
    delete legacy.configuration[field];
  }
  const legacyPreview = await previewImport(legacy, { store });
  assert(legacyPreview.summary.totalInchanges >= 1,
    'Un export historique doit être migré pendant l’aperçu.');

  const versionTwo = JSON.parse(JSON.stringify(decoded));
  versionTwo.versionSchema = 2;
  versionTwo.configuration.versionSchema = 2;
  delete versionTwo.configuration.dureeMaxExercice;
  const versionTwoPreview = await previewImport(versionTwo, { store });
  assert(versionTwoPreview.summary.totalInchanges >= 1,
    'Un export v2 sans plafond d’exercice doit être migré avec la valeur par défaut.');
});

await test('fusionne les catégories initiales d’une autre base sans dupliquer les racines', async () => {
  const localName = `${databaseName}-roots-local`;
  const remoteName = `${databaseName}-roots-remote`;
  const localStore = createDataStore({ databaseName: localName });
  const remoteStore = createDataStore({ databaseName: remoteName });
  await Promise.all([localStore.initialize(), remoteStore.initialize()]);
  const [localRoots, remoteRoots] = await Promise.all([
    ensureInitialCategories({ store: localStore }),
    ensureInitialCategories({ store: remoteStore })
  ]);
  const remoteTechnique = remoteRoots.find((node) => node.nom === 'Technique');
  const subcategory = {
    id: createUuid(), nom: 'Arpèges importés', parentId: remoteTechnique.id, niveau: 2,
    reglage: 'base', ordre: 0, dateModif: new Date().toISOString(), supprime: false
  };
  await remoteStore.save('noeuds', subcategory);

  const backup = await exportData({ store: remoteStore });
  const preview = await previewImport(backup.data, { store: localStore });
  assert(preview.summary.noeuds.ajoutes === 1,
    'L’aperçu ne doit compter que la sous-catégorie, pas les racines initiales déjà présentes.');
  await importData(backup.data, { store: localStore });

  const importedNodes = await localStore.getAll('noeuds');
  const activeRoots = importedNodes.filter((node) => node.parentId === null && !node.supprime);
  const localTechnique = localRoots.find((node) => node.nom === 'Technique');
  assert(activeRoots.length === 3, 'La fusion doit conserver une seule racine initiale de chaque type.');
  assert((await localStore.getById('noeuds', subcategory.id)).parentId === localTechnique.id,
    'La sous-catégorie importée doit être rattachée à la racine locale correspondante.');
  assert((await localStore.getConfiguration()).categoriesParPartie.exercices === localTechnique.id,
    'La configuration importée doit référencer la racine locale correspondante.');
  await Promise.all([localStore.close(), remoteStore.close()]);
  await Promise.all([deleteDatabase(localName), deleteDatabase(remoteName)]);
});

await test('valide et exporte les nouveaux champs et la table des objectifs', async () => {
  const schemaStoreName = `${databaseName}-schema-v2`;
  const schemaStore = createDataStore({ databaseName: schemaStoreName });
  await schemaStore.initialize();
  const timestamp = new Date().toISOString();
  const node = {
    id: createUuid(), nom: 'Famille complète', parentId: createUuid(), niveau: 3,
    reglage: 'rare', ordre: 1, description: 'Description famille', couleur: '#214e3c',
    archive: true, dateModif: timestamp, supprime: false
  };
  await schemaStore.save('noeuds', node);

  const objective = {
    id: createUuid(), nom: 'Concert de fin d’année', date: '2026-12-20',
    type: 'concert', notes: 'Programme classique', dateModif: timestamp, supprime: false
  };
  await schemaStore.save('objectifs', objective);
  const exercise = {
    id: createUuid(), nom: 'Rasgueado', familleId: node.id, duree: 3,
    actif: true, force: false, forceDepuis: '', tempoCible: 100, tempoDepart: 60,
    uniteTempo: 'croche', consigne: 'Garder le poignet souple', description: '',
    tags: ['rasgueado', 'CEM'], lienRessource: 'https://example.test/partition',
    ordre: 2, origine: 'manuel', dureeMin: null, dureeMax: null, exerciceSourceId: null,
    dateModif: timestamp, supprime: false
  };
  await schemaStore.save('exercices', exercise);
  const pieceRecord = {
    id: createUuid(), titre: 'Étude', compositeur: 'Compositeur',
    statut: 'en_cours', sousStatut: 'à mémoriser', priorite: 2, force: false,
    forceDepuis: '', tonalite: 'la mineur', dureeEstimee: 12, tempoCible: 72,
    dateDebut: '2026-01-01', echeance: '2026-12-20', objectifId: objective.id,
    lienPartition: 'https://example.test/score', lienEnregistrement: '',
    notes: 'Doigté à revoir', facilite: 2.5, intervalle: 7,
    prochaineRevision: timestamp, derniereRevision: timestamp, nbRevisions: 3,
    dateModif: timestamp, supprime: false
  };
  await schemaStore.save('morceaux', pieceRecord);
  const backup = await exportData({ store: schemaStore, now: new Date(timestamp) });
  assert(backup.data.versionSchema === 3 && backup.data.objectifs.length === 1,
    'Le format exporté doit annoncer la version 3 et inclure les objectifs.');
  assert(backup.data.exercices[0].tags.join('|') === 'rasgueado|CEM'
    && backup.data.exercices[0].consigne === 'Garder le poignet souple',
  'Les champs étendus de l’exercice doivent être exportés.');
  assert(backup.data.morceaux[0].objectifId === objective.id
    && backup.data.morceaux[0].nbRevisions === 3,
  'Les liens et champs d’entretien du morceau doivent être exportés.');
  assert(backup.data.noeuds[0].archive && backup.data.noeuds[0].couleur === '#214e3c',
    'Les champs étendus du nœud doivent être exportés.');
  await schemaStore.close();
  await deleteDatabase(schemaStoreName);
});

await test('prévisualise, fusionne et propage une suppression logique', async () => {
  const otherStore = createDataStore({ databaseName: `${databaseName}-import` });
  await otherStore.initialize();

  const exerciseId = createUuid();
  const category = {
    id: createUuid(), nom: 'Technique', parentId: null, niveau: 1,
    reglage: 'base', ordre: 0, dateModif: new Date().toISOString(), supprime: false
  };
  const subcategory = {
    id: createUuid(), nom: 'Arpèges', parentId: category.id, niveau: 2,
    reglage: 'base', ordre: 0, dateModif: new Date().toISOString(), supprime: false
  };
  const familyId = createUuid();
  const family = {
    id: familyId, nom: 'Arpèges 4 notes', parentId: subcategory.id, niveau: 3,
    reglage: 'base', ordre: 0, dateModif: new Date().toISOString(), supprime: false
  };
  const localExercise = makeExercise(
    exerciseId, new Date(Date.now() - 60000).toISOString(), false, familyId
  );
  await otherStore.save('exercices', localExercise);

  const sourceExercise = makeExercise(
    exerciseId, new Date(Date.now() + 60000).toISOString(), true, familyId
  );
  const backup = await exportData({ store, now: new Date() });
  backup.data.noeuds.push(category, subcategory, family);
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
    valeursReglages: {
      ...backup.data.configuration.valeursReglages,
      rare: 0.45
    }
  };
  backup.data.configuration = remoteConfig;

  const preview = await previewImport(backup.data, { store: anotherStore });
  assert(preview.summary.configuration.modifies === 1, 'L’aperçu doit marquer la configuration comme modifiée.');
  await importData(backup.data, { store: anotherStore });
  assert((await anotherStore.getConfiguration()).valeursReglages.rare === 0.45,
    'La configuration la plus récente doit être appliquée.');
  await anotherStore.close();
  await deleteDatabase(`${databaseName}-config`);
});

await test('un import ancien conserve les réglages locaux et mémorise la date d’import', async () => {
  const configStoreName = `${databaseName}-config-older`;
  const configStore = createDataStore({ databaseName: configStoreName });
  await configStore.initialize();
  const localConfiguration = await configStore.getConfiguration();
  const localDateModif = new Date(Date.now() + 120000).toISOString();
  await configStore.save('configuration', {
    ...localConfiguration,
    dateModif: localDateModif,
    valeursReglages: { ...localConfiguration.valeursReglages, rare: 0.8 }
  });

  const backup = await exportData({ store, now: new Date() });
  backup.data.configuration.dateModif = new Date(Date.now() - 120000).toISOString();
  backup.data.configuration.valeursReglages = {
    ...backup.data.configuration.valeursReglages,
    rare: 0.1
  };
  const result = await importData(backup.data, { store: configStore });
  const finalConfiguration = await configStore.getConfiguration();
  assert(result.configuration.inchanges === 1,
    'La configuration entrante plus ancienne doit être ignorée.');
  assert(finalConfiguration.valeursReglages.rare === 0.8
    && finalConfiguration.dateModif === localDateModif,
  'Les réglages locaux plus récents doivent être conservés.');
  assert(finalConfiguration.dateDernierImport,
    'La date du dernier import doit être mémorisée même si les réglages sont conservés.');
  await configStore.close();
  await deleteDatabase(configStoreName);
});

await test('refuse un format futur sans toucher aux données', async () => {
  const backup = await exportData({ store, now: new Date() });
  backup.data.versionSchema = 4;
  let rejected = false;
  try {
    await importData(backup.data, { store });
  } catch (error) {
    rejected = error instanceof TypeError && error.message.includes('plus récent');
  }
  assert(rejected, 'Le format futur doit être refusé avec un message explicite.');
  assert((await store.getConfiguration()).versionSchema === 3, 'Les données locales ne doivent pas changer.');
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
  assert(defaultConfig.partsParDuree[20].echauffement === 5, 'La configuration par défaut est incomplète.');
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

await test('fusionne les doublons des catégories initiales sans perdre leurs enfants', async () => {
  const canonical = (await store.getAll('noeuds')).find((node) => node.nom === 'Technique');
  const duplicate = {
    ...canonical,
    id: createUuid(),
    ordre: canonical.ordre + 10,
    dateModif: new Date().toISOString()
  };
  const child = {
    ...canonical,
    id: createUuid(),
    nom: 'Sous-catégorie du doublon',
    parentId: duplicate.id,
    niveau: 2,
    dateModif: new Date().toISOString()
  };
  await store.saveMany('noeuds', [duplicate, child]);
  await ensureInitialCategories({ store });

  const roots = (await store.getAll('noeuds'))
    .filter((node) => node.parentId === null && !node.supprime);
  assert(roots.filter((node) => node.nom === canonical.nom).length === 1,
    'Une seule racine active portant le nom initial doit rester.');
  assert((await store.getById('noeuds', duplicate.id)).supprime,
    'Le doublon doit être conservé comme suppression logique.');
  assert((await store.getById('noeuds', child.id)).parentId === canonical.id,
    'Les enfants du doublon doivent être rattachés à la racine conservée.');
});

await test('fusionne une bibliothèque sans importer les sessions ni les réglages', async () => {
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
  const configurationAfterImport = await store.getConfiguration();
  assert(configurationAfterImport.dateModif === configurationBeforeImport.dateModif
    && configurationAfterImport.dateDernierImport,
  'L’import doit enregistrer atomiquement sa date sans remplacer la configuration.');
  assert(JSON.stringify(configurationAfterImport.valeursReglages)
    === JSON.stringify(configurationBeforeImport.valeursReglages),
    'L’import de bibliothèque ne doit pas remplacer les réglages.');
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
