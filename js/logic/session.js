const PART_ORDER = ['echauffement', 'exercices', 'repertoire'];
const MAX_PIECE_BLOCK_MINUTES = 10;

function isActive(record) {
  return record && !record.supprime;
}

function createTree(nodes) {
  const activeNodes = nodes.filter(isActive);
  return new Map(activeNodes.map((node) => [node.id, node]));
}

function getPath(nodeId, tree) {
  const path = [];
  const seen = new Set();
  let node = tree.get(nodeId);
  while (node && !seen.has(node.id)) {
    path.unshift(node);
    seen.add(node.id);
    node = node.parentId ? tree.get(node.parentId) : null;
  }
  return path;
}

function isValidFamily(nodeId, tree) {
  const family = tree.get(nodeId);
  const path = getPath(nodeId, tree);
  return family?.niveau === 3
    && path.length === 3
    && path[0].niveau === 1
    && path[1].niveau === 2;
}

function effectiveSetting(nodeId, tree) {
  const path = getPath(nodeId, tree);
  for (let index = path.length - 1; index >= 0; index -= 1) {
    if (path[index].reglage !== 'herite') {
      return path[index].reglage;
    }
  }
  return 'base';
}

function coefficientFor(nodeId, tree, configuration) {
  const setting = effectiveSetting(nodeId, tree);
  return configuration.coefficientsPonderation[setting] ?? 0;
}

export function getExercisePart(familyId, nodes, configuration) {
  const tree = createTree(nodes);
  const path = getPath(familyId, tree);
  const rootId = path[0]?.id;
  return Object.entries(configuration.categoriesParPartie ?? {})
    .find(([part, categoryId]) =>
      ['echauffement', 'exercices', 'repertoire'].includes(part) && categoryId === rootId)?.[0] ?? null;
}

export function getEligibleExercises(library, configuration, { includeDisabled = false } = {}) {
  const tree = createTree(library.noeuds);
  return library.exercices.filter((exercise) => {
    if (!isActive(exercise) || !exercise.actif) return false;
    const family = tree.get(exercise.familleId);
    if (!family || !isValidFamily(family.id, tree)) return false;
    const path = getPath(family.id, tree);
    if (!getExercisePart(family.id, library.noeuds, configuration)) return false;
    if (path.some((node) => !includeDisabled && coefficientFor(node.id, tree, configuration) <= 0)) {
      return false;
    }
    return true;
  });
}

function chooseWeighted(items, weightFor, random) {
  const weighted = items
    .map((item) => ({ item, weight: weightFor(item) }))
    .filter((entry) => Number.isFinite(entry.weight) && entry.weight > 0);
  const total = weighted.reduce((sum, entry) => sum + entry.weight, 0);
  if (total <= 0) return undefined;
  const roll = Math.max(0, Math.min(0.999999999999, random())) * total;
  let cumulative = 0;
  for (const entry of weighted) {
    cumulative += entry.weight;
    if (roll < cumulative) return entry.item;
  }
  return weighted[weighted.length - 1].item;
}

function lastWorkedTime(pieceId, history) {
  const sequences = (history?.sequences ?? [])
    .filter((sequence) => sequence.type === 'morceau'
      && sequence.morceauId === pieceId
      && !sequence.supprime
      && sequence.statut === 'terminee');
  if (sequences.length === 0) return 0;
  return Math.max(...sequences.map((sequence) => Date.parse(sequence.date) || 0));
}

export function sortPiecesByPriority(pieces, history) {
  return [...pieces].sort((a, b) => {
    const priority = b.priorite - a.priorite;
    if (priority !== 0) return priority;
    return lastWorkedTime(a.id, history) - lastWorkedTime(b.id, history);
  });
}

function makeExerciseSequence(exercise, family, part, forced) {
  return {
    id: `draft-exercice-${exercise.id}-${part}`,
    type: 'exercice',
    exerciceId: exercise.id,
    partie: part,
    ordre: 0,
    dureePrevue: exercise.duree,
    dureeReelle: 0,
    statut: 'a_faire',
    note: null,
    commentaire: '',
    tempoAtteint: null,
    nom: exercise.nom,
    familleNom: family.nom,
    force: forced,
    explication: forced ? 'Forcé (à revoir)' : null
  };
}

function makePieceSequence(piece, duration, forced) {
  return {
    id: `draft-morceau-${piece.id}-repertoire`,
    type: 'morceau',
    morceauId: piece.id,
    partie: 'repertoire',
    ordre: 0,
    dureePrevue: duration,
    dureeReelle: 0,
    statut: 'a_faire',
    note: null,
    commentaire: '',
    tempoAtteint: null,
    nom: piece.titre,
    familleNom: '',
    force: forced,
    explication: forced ? 'Forcé (à revoir)' : `Priorité ${piece.priorite}`
  };
}

function selectExerciseForPart(part, candidates, tree, configuration, familyMinutes, usedExerciseIds, remaining, random) {
  const eligible = candidates.filter((exercise) => {
    if (usedExerciseIds.has(exercise.id) || exercise.duree > remaining) return false;
    const family = tree.get(exercise.familleId);
    return family && (familyMinutes.get(family.id) ?? 0) + exercise.duree <= configuration.plafondFamille;
  });
  const partCandidates = eligible.filter((exercise) =>
    getExercisePart(exercise.familleId, [...tree.values()], configuration) === part);
  if (partCandidates.length === 0) return undefined;

  const rootIds = [...new Set(partCandidates.map((exercise) => getPath(exercise.familleId, tree)[0]?.id).filter(Boolean))];
  const rootId = chooseWeighted(rootIds, (id) => coefficientFor(id, tree, configuration), random);
  if (!rootId) return undefined;

  const rootCandidates = partCandidates.filter((exercise) => getPath(exercise.familleId, tree)[0]?.id === rootId);
  const subcategoryIds = [...new Set(rootCandidates.map((exercise) => tree.get(exercise.familleId)?.parentId).filter(Boolean))];
  const subcategoryId = chooseWeighted(subcategoryIds, (id) => coefficientFor(id, tree, configuration), random);
  if (!subcategoryId) return undefined;

  const subcategoryCandidates = rootCandidates.filter((exercise) =>
    tree.get(exercise.familleId)?.parentId === subcategoryId);
  const familyIds = [...new Set(subcategoryCandidates.map((exercise) => exercise.familleId))];
  const familyId = chooseWeighted(familyIds, (id) => coefficientFor(id, tree, configuration), random);
  if (!familyId) return undefined;

  return chooseWeighted(
    subcategoryCandidates.filter((exercise) => exercise.familleId === familyId),
    (exercise) => coefficientFor(exercise.familleId, tree, configuration),
    random
  );
}

function updatePartSummary(parts, part, sequence) {
  parts[part].total += sequence.dureePrevue;
}

export function genererSession(duree, bibliotheque, historique, configuration, { random = Math.random } = {}) {
  if (!configuration.durees.includes(duree)) {
    throw new RangeError(`La durée ${duree} min n’est pas proposée dans la configuration.`);
  }
  const configuredParts = configuration.parts[duree];
  if (!configuredParts) {
    throw new Error(`La répartition de la séance de ${duree} min est absente de la configuration.`);
  }

  const tree = createTree(bibliotheque.noeuds);
  const exercises = bibliotheque.exercices.filter(isActive);
  const pieces = bibliotheque.morceaux.filter(isActive);
  const eligibleExercises = getEligibleExercises(bibliotheque, configuration);
  const repertoirePieces = pieces.filter((piece) => piece.force || piece.statut === 'en_cours');
  const targets = {
    echauffement: configuredParts.echauffement,
    exercices: configuredParts.exercices,
    repertoire: configuredParts.repertoire
  };
  const originalRepertoireTarget = targets.repertoire;
  if (repertoirePieces.length === 0) {
    targets.exercices += targets.repertoire;
    targets.repertoire = 0;
  }

  const tolerance = configuration.tolerance;
  const totalLimit = duree + tolerance;
  const parts = Object.fromEntries(PART_ORDER.map((part) => [
    part,
    { cible: targets[part], cibleInitiale: part === 'exercices'
      ? configuredParts.exercices + (repertoirePieces.length === 0 ? originalRepertoireTarget : 0)
      : configuredParts[part], total: 0 }
  ]));
  const sequences = [];
  const usedExerciseIds = new Set();
  const usedPieceIds = new Set();
  const familyMinutes = new Map();
  let total = 0;

  function add(sequence) {
    sequence.ordre = sequences.length;
    sequences.push(sequence);
    updatePartSummary(parts, sequence.partie, sequence);
    total += sequence.dureePrevue;
    if (sequence.type === 'exercice') {
      usedExerciseIds.add(sequence.exerciceId);
      const familyId = bibliotheque.exercices.find((item) => item.id === sequence.exerciceId)?.familleId;
      familyMinutes.set(familyId, (familyMinutes.get(familyId) ?? 0) + sequence.dureePrevue);
    } else {
      usedPieceIds.add(sequence.morceauId);
    }
  }

  const forcedExercises = exercises
    .filter((exercise) => exercise.force && exercise.actif && isValidFamily(exercise.familleId, tree))
    .sort((a, b) => (Date.parse(a.forceDepuis) || 0) - (Date.parse(b.forceDepuis) || 0));
  const blockedForcedParts = new Set();
  for (const exercise of forcedExercises) {
    const part = getExercisePart(exercise.familleId, [...tree.values()], configuration);
    if (blockedForcedParts.has(part)) continue;
    if (total + exercise.duree > totalLimit) break;
    if (parts[part].total + exercise.duree > targets[part] + tolerance) {
      blockedForcedParts.add(part);
      continue;
    }
    add(makeExerciseSequence(exercise, tree.get(exercise.familleId), part, true));
  }

  const forcedPieces = repertoirePieces
    .filter((piece) => piece.force)
    .sort((a, b) => (Date.parse(a.forceDepuis) || 0) - (Date.parse(b.forceDepuis) || 0));
  for (const piece of forcedPieces) {
    const blockDuration = Math.min(
      MAX_PIECE_BLOCK_MINUTES,
      targets.repertoire + tolerance - parts.repertoire.total,
      totalLimit - total
    );
    if (blockDuration < 1) break;
    add(makePieceSequence(piece, blockDuration, true));
  }

  for (const part of ['echauffement', 'exercices']) {
    while (parts[part].total < targets[part] + tolerance && total < totalLimit) {
      const remaining = Math.min(
        targets[part] + tolerance - parts[part].total,
        totalLimit - total
      );
      const exercise = selectExerciseForPart(
        part, eligibleExercises, tree, configuration, familyMinutes, usedExerciseIds, remaining, random
      );
      if (!exercise) break;
      add(makeExerciseSequence(exercise, tree.get(exercise.familleId), part, false));
    }
  }

  if (targets.repertoire > 0) {
    const availablePieces = sortPiecesByPriority(
      repertoirePieces.filter((piece) => !piece.force && !usedPieceIds.has(piece.id)),
      historique
    );
    while (parts.repertoire.total < targets.repertoire && total < totalLimit) {
      const piece = availablePieces.find((item) => !usedPieceIds.has(item.id));
      if (!piece) break;
      const blockDuration = Math.min(
        MAX_PIECE_BLOCK_MINUTES,
        targets.repertoire - parts.repertoire.total,
        totalLimit - total
      );
      if (blockDuration < 1) break;
      add(makePieceSequence(piece, blockDuration, false));
    }
  }

  return {
    dureeCible: duree,
    dureeTotale: total,
    parts,
    sequences
  };
}
