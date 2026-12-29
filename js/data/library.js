import { createUuid } from './model.js';
import { dataStore } from './database.js';

const INITIAL_CATEGORIES = ['Échauffement', 'Technique', 'Répertoire'];

export async function ensureInitialCategories({ store = dataStore, now = new Date() } = {}) {
  const nodes = await store.getAll('noeuds');
  const knownNames = new Set(nodes
    .filter((node) => node.parentId === null)
    .map((node) => node.nom.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('fr')));
  const createdAt = now.toISOString();
  const missing = INITIAL_CATEGORIES
    .filter((name) => !knownNames.has(name.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('fr')))
    .map((nom, ordre) => ({
      id: createUuid(),
      nom,
      parentId: null,
      niveau: 1,
      reglage: 'herite',
      ordre: nodes.length + ordre,
      dateModif: createdAt,
      supprime: false
    }));

  if (missing.length > 0) {
    await store.saveMany('noeuds', missing);
  }
  return missing;
}

export async function removeNodeBranch(nodeId, { store = dataStore, now = new Date() } = {}) {
  const [nodes, exercises] = await Promise.all([
    store.getAll('noeuds'),
    store.getAll('exercices')
  ]);
  const descendants = new Set([nodeId]);
  let changed = true;

  while (changed) {
    changed = false;
    for (const node of nodes) {
      if (!node.supprime && node.parentId && descendants.has(node.parentId) && !descendants.has(node.id)) {
        descendants.add(node.id);
        changed = true;
      }
    }
  }

  const timestamp = now.toISOString();
  const affectedNodes = nodes
    .filter((node) => descendants.has(node.id) && !node.supprime)
    .map((node) => ({ ...node, supprime: true, dateModif: timestamp }));
  const affectedExercises = exercises
    .filter((exercise) => descendants.has(exercise.familleId) && !exercise.supprime)
    .map((exercise) => ({ ...exercise, supprime: true, dateModif: timestamp }));

  const database = await store.open();
  const transaction = database.transaction(['noeuds', 'exercices'], 'readwrite');
  const completion = new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error || new Error('La suppression logique a été annulée.'));
    transaction.onerror = () => reject(transaction.error || new Error('La suppression logique a échoué.'));
  });

  for (const node of affectedNodes) {
    transaction.objectStore('noeuds').put(node);
  }
  for (const exercise of affectedExercises) {
    transaction.objectStore('exercices').put(exercise);
  }

  await completion;
  return { noeuds: affectedNodes.length, exercices: affectedExercises.length };
}
