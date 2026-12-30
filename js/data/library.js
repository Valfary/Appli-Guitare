import { createUuid } from './model.js';
import { dataStore } from './database.js';

function normalizeCategoryName(name) {
  return name.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('fr');
}

export async function ensureInitialCategories({ store = dataStore, now = new Date() } = {}) {
  const nodes = await store.getAll('noeuds');
  const createdAt = now.toISOString();
  const configuration = await store.getConfiguration();
  const defaults = {
    echauffement: 'Échauffement',
    exercices: 'Technique',
    repertoire: 'Répertoire'
  };
  const categoriesParPartie = { ...configuration?.categoriesParPartie };
  const changedNodes = new Map();
  const missing = [];

  for (const [part, name] of Object.entries(defaults)) {
    const configuredRoot = nodes.find((node) =>
      node.id === categoriesParPartie[part] && node.parentId === null && !node.supprime);
    const matches = nodes
      .filter((node) => node.parentId === null && !node.supprime
        && normalizeCategoryName(node.nom) === normalizeCategoryName(name));
    let canonical = matches.find((node) => node.id === categoriesParPartie[part]);
    if (!canonical) {
      canonical = matches.sort((a, b) => a.ordre - b.ordre)[0];
    }
    if (!canonical) {
      canonical = {
        id: createUuid(),
        nom: name,
        parentId: null,
        niveau: 1,
        reglage: 'herite',
        ordre: nodes.length,
        dateModif: createdAt,
        supprime: false
      };
      missing.push(canonical);
      nodes.push(canonical);
    }
    if (!configuredRoot) {
      categoriesParPartie[part] = canonical.id;
    }

    for (const duplicate of matches) {
      if (duplicate.id === canonical.id) continue;
      changedNodes.set(duplicate.id, {
        ...duplicate,
        supprime: true,
        dateModif: createdAt
      });
      for (const child of nodes.filter((node) => node.parentId === duplicate.id)) {
        changedNodes.set(child.id, {
          ...child,
          parentId: canonical.id,
          dateModif: createdAt
        });
      }
    }
  }

  const nodesToSave = [...changedNodes.values(), ...missing];
  if (nodesToSave.length > 0) {
    await store.saveMany('noeuds', nodesToSave);
  }

  if (configuration) {
    const mappingChanged = Object.keys(defaults).some((part) =>
      categoriesParPartie[part] !== configuration.categoriesParPartie?.[part]);
    if (mappingChanged) {
      await store.save('configuration', {
        ...configuration,
        categoriesParPartie,
        dateModif: createdAt
      });
    }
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
