const PART_ORDER = ['echauffement', 'exercices', 'repertoire'];
const MAX_PIECE_BLOCK_MINUTES = 30;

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
  return configuration.valeursReglages[setting] ?? 0;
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
    if (!isActive(exercise) || !exercise.actif
      || exercise.duree > (configuration.dureeMaxExercice ?? 5)) return false;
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

function makeExerciseSequence(exercise, family, part, forced, tree, configuration, drawDetails = null) {
  const subcategory = tree.get(family.parentId);
  const maximumDuration = configuration.dureeMaxExercice ?? 5;
  const normalExplanation = drawDetails
    ? `Répartition des minutes selon les réglages effectifs : sous-catégorie « ${subcategory.nom} » (${effectiveSetting(subcategory.id, tree)}) puis famille « ${family.nom} » (${effectiveSetting(family.id, tree)}). Budget attribué à cette famille : ${drawDetails.familyBudget} min ; il restait ${drawDetails.remainingBudget} min dans la partie. ${drawDetails.candidateCount === 1
      ? 'C’était le seul exercice admissible de cette famille.'
      : `Tirage équiprobable parmi ${drawDetails.candidateCount} exercices admissibles de cette famille.`} Plafonds respectés : ${maximumDuration} min par exercice et ${drawDetails.familyLimitRemaining} min encore disponibles pour la famille.`
    : '';
  const explication = forced
    ? `Forcé « à revoir »${exercise.forceDepuis ? ` depuis le ${exercise.forceDepuis.slice(0, 10)}` : ''} ; placé avant le tirage normal. Le forçage prime sur le plafond familial, mais respecte le budget de la partie et le maximum de ${maximumDuration} min par exercice.`
    : normalExplanation;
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
    origine: forced ? 'force' : 'tirage',
    scoreAuTirage: forced ? null : drawDetails?.weight ?? null,
    explication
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
    origine: forced ? 'force' : 'tirage',
    scoreAuTirage: null,
    explication: forced ? 'Forcé (à revoir)' : `Priorité ${piece.priorite}`
  };
}

function maxSelectableMinutes(exercises, budget) {
  const possibleTotals = new Set([0]);
  for (const exercise of exercises) {
    for (const total of [...possibleTotals]) {
      if (total + exercise.duree <= budget) {
        possibleTotals.add(total + exercise.duree);
      }
    }
  }
  return Math.max(...possibleTotals);
}

function allocateProportionally(groups, budget, weightFor, capacityFor, minimumFor) {
  const allocations = new Map(groups.map((group) => [group, 0]));
  let remaining = Math.max(0, Math.floor(budget));

  while (remaining > 0) {
    const active = groups
      .map((group) => ({
        group,
        weight: weightFor(group),
        capacity: capacityFor(group) - allocations.get(group),
        minimum: minimumFor(group)
      }))
      .filter((entry) => entry.weight > 0 && entry.capacity >= entry.minimum);
    if (active.length === 0) break;

    const totalWeight = active.reduce((sum, entry) => sum + entry.weight, 0);
    const shares = active.map((entry) => ({
      ...entry,
      share: remaining * entry.weight / totalWeight
    }));
    const recipients = shares.filter((entry) =>
      entry.share >= entry.minimum && entry.capacity >= entry.minimum);

    if (recipients.length === 0) {
      const smallestShare = shares
        .filter((entry) => entry.minimum <= remaining && entry.capacity >= entry.minimum)
        .sort((a, b) => (b.share / b.minimum) - (a.share / a.minimum))[0];
      if (!smallestShare) break;
      allocations.set(smallestShare.group,
        allocations.get(smallestShare.group) + smallestShare.minimum);
      remaining -= smallestShare.minimum;
      continue;
    }

    let assigned = 0;
    const fractional = [];
    for (const entry of recipients) {
      const wholeShare = Math.floor(entry.share);
      const amount = Math.min(entry.capacity, wholeShare);
      if (amount < entry.minimum) continue;
      allocations.set(entry.group, allocations.get(entry.group) + amount);
      assigned += amount;
      fractional.push({
        group: entry.group,
        fraction: entry.share - wholeShare,
        capacity: entry.capacity - amount
      });
    }
    remaining -= assigned;
    const additionalRecipients = shares
      .filter((entry) => !recipients.includes(entry))
      .filter((entry) => entry.capacity >= entry.minimum && entry.minimum <= remaining)
      .sort((a, b) => (b.share / b.minimum) - (a.share / a.minimum));
    for (const entry of additionalRecipients) {
      if (entry.minimum > remaining) continue;
      allocations.set(entry.group, allocations.get(entry.group) + entry.minimum);
      remaining -= entry.minimum;
    }
    fractional.sort((a, b) => b.fraction - a.fraction);
    for (const entry of fractional) {
      if (remaining === 0) break;
      if (entry.capacity > 0) {
        allocations.set(entry.group, allocations.get(entry.group) + 1);
        entry.capacity -= 1;
        remaining -= 1;
      }
    }
    if (assigned === 0 && fractional.length === 0) break;
  }

  return allocations;
}

function buildFamilyGroups(part, candidates, tree, configuration, familyMinutes, usedExerciseIds) {
  const exercisesByFamily = new Map();
  for (const exercise of candidates) {
    if (usedExerciseIds.has(exercise.id)
      || getExercisePart(exercise.familleId, [...tree.values()], configuration) !== part) {
      continue;
    }
    const exercises = exercisesByFamily.get(exercise.familleId) ?? [];
    exercises.push(exercise);
    exercisesByFamily.set(exercise.familleId, exercises);
  }

  const groups = [];
  for (const [familyId, exercises] of exercisesByFamily) {
    const family = tree.get(familyId);
    const remainingCap = Math.max(
      0,
      configuration.plafondFamille - (familyMinutes.get(familyId) ?? 0)
    );
    const capacity = maxSelectableMinutes(exercises, remainingCap);
    if (capacity === 0) continue;
    groups.push({
      familyId,
      subcategoryId: family.parentId,
      exercises,
      capacity,
      minimum: Math.min(...exercises.map((exercise) => exercise.duree)),
      familyWeight: coefficientFor(familyId, tree, configuration),
      subcategoryWeight: coefficientFor(family.parentId, tree, configuration)
    });
  }
  return groups;
}

function fillExerciseBudget(part, budget, candidates, tree, configuration, familyMinutes, usedExerciseIds, random) {
  const selected = [];
  const localFamilyMinutes = new Map(familyMinutes);
  const localUsedExerciseIds = new Set(usedExerciseIds);
  let remaining = Math.max(0, Math.floor(budget));

  while (remaining > 0) {
    const familyGroups = buildFamilyGroups(
      part, candidates, tree, configuration, localFamilyMinutes, localUsedExerciseIds
    );
    const subcategoryGroups = new Map();
    for (const family of familyGroups) {
      const subcategory = subcategoryGroups.get(family.subcategoryId) ?? {
        id: family.subcategoryId,
        weight: family.subcategoryWeight,
        families: []
      };
      subcategory.families.push(family);
      subcategoryGroups.set(family.subcategoryId, subcategory);
    }
    const subcategories = [...subcategoryGroups.values()].map((subcategory) => ({
      ...subcategory,
      capacity: subcategory.families.reduce((sum, family) => sum + family.capacity, 0),
      minimum: Math.min(...subcategory.families.map((family) => family.minimum))
    }));
    if (subcategories.length === 0) break;

    const subcategoryBudgets = allocateProportionally(
      subcategories,
      remaining,
      (subcategory) => subcategory.weight,
      (subcategory) => subcategory.capacity,
      (subcategory) => subcategory.minimum
    );
    let passMinutes = 0;

    for (const subcategory of subcategories) {
      const subcategoryBudget = subcategoryBudgets.get(subcategory) ?? 0;
      if (subcategoryBudget === 0) continue;
      const familyBudgets = allocateProportionally(
        subcategory.families,
        subcategoryBudget,
        (family) => family.familyWeight,
        (family) => family.capacity,
        (family) => family.minimum
      );

      for (const family of subcategory.families) {
        let familyBudget = familyBudgets.get(family) ?? 0;
        while (familyBudget > 0 && remaining > 0) {
          const familyCapacity = Math.max(
            0,
            configuration.plafondFamille - (localFamilyMinutes.get(family.familyId) ?? 0)
          );
          const eligibleInFamily = family.exercises.filter((item) =>
              !localUsedExerciseIds.has(item.id)
              && item.duree <= familyBudget
              && item.duree <= familyCapacity
              && item.duree <= remaining);
          const exercise = chooseWeighted(
            eligibleInFamily,
            () => family.familyWeight,
            random
          );
          if (!exercise) break;
          selected.push(makeExerciseSequence(
            exercise,
            tree.get(family.familyId),
            part,
            false,
            tree,
            configuration,
            {
              candidateCount: eligibleInFamily.length,
              familyBudget,
              remainingBudget: remaining,
              familyLimitRemaining: familyCapacity,
              weight: family.familyWeight
            }
          ));
          localUsedExerciseIds.add(exercise.id);
          localFamilyMinutes.set(
            family.familyId,
            (localFamilyMinutes.get(family.familyId) ?? 0) + exercise.duree
          );
          familyBudget -= exercise.duree;
          remaining -= exercise.duree;
          passMinutes += exercise.duree;
        }
      }
    }
    if (passMinutes === 0) break;
  }

  return selected;
}

function groupExerciseSequences(sequences, library, tree) {
  const exercisesById = new Map(library.exercices.map((exercise) => [exercise.id, exercise]));
  const ordered = [];
  function groupSortKey(items) {
    const forcedDates = items
      .filter((sequence) => sequence.force)
      .map((sequence) => Date.parse(exercisesById.get(sequence.exerciceId).forceDepuis) || 0);
    return {
      forcedDate: forcedDates.length ? Math.min(...forcedDates) : Number.POSITIVE_INFINITY,
      duration: items.reduce((sum, sequence) => sum + sequence.dureePrevue, 0)
    };
  }

  for (const part of ['echauffement', 'exercices']) {
    const subcategories = new Map();
    for (const sequence of sequences.filter((item) => item.type === 'exercice' && item.partie === part)) {
      const exercise = exercisesById.get(sequence.exerciceId);
      const family = tree.get(exercise.familleId);
      const subcategory = subcategories.get(family.parentId) ?? new Map();
      const familySequences = subcategory.get(family.id) ?? [];
      familySequences.push(sequence);
      subcategory.set(family.id, familySequences);
      subcategories.set(family.parentId, subcategory);
    }
    const orderedSubcategories = [...subcategories.values()]
      .map((families) => ({
        families,
        sequences: [...families.values()].flat()
      }))
      .sort((a, b) => {
        const keyA = groupSortKey(a.sequences);
        const keyB = groupSortKey(b.sequences);
        return keyA.forcedDate - keyB.forcedDate || keyB.duration - keyA.duration;
      });
    for (const { families } of orderedSubcategories) {
      const orderedFamilies = [...families.values()].sort((a, b) => {
        const keyA = groupSortKey(a);
        const keyB = groupSortKey(b);
        return keyA.forcedDate - keyB.forcedDate || keyB.duration - keyA.duration;
      });
      for (const familySequences of orderedFamilies) {
        const forced = familySequences.filter((sequence) => sequence.force)
          .sort((a, b) => (Date.parse(
            exercisesById.get(a.exerciceId).forceDepuis
          ) || 0) - (Date.parse(exercisesById.get(b.exerciceId).forceDepuis) || 0));
        ordered.push(...forced, ...familySequences.filter((sequence) => !sequence.force));
      }
    }
  }
  ordered.push(...sequences.filter((sequence) => sequence.type === 'morceau'));
  ordered.forEach((sequence, index) => {
    sequence.ordre = index;
  });
  return ordered;
}

function updatePartSummary(parts, part, sequence) {
  parts[part].total += sequence.dureePrevue;
}

export function genererSession(duree, bibliotheque, historique, configuration, { random = Math.random } = {}) {
  const configuredDurations = Object.keys(configuration.partsParDuree ?? {}).map(Number);
  if (!configuredDurations.includes(duree)) {
    throw new RangeError(`La durée ${duree} min n’est pas proposée dans la configuration.`);
  }
  const configuredParts = configuration.partsParDuree[duree];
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
    .filter((exercise) => exercise.force && exercise.actif
      && exercise.duree <= (configuration.dureeMaxExercice ?? 5)
      && isValidFamily(exercise.familleId, tree))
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
    add(makeExerciseSequence(exercise, tree.get(exercise.familleId), part, true, tree, configuration));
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
    const budget = Math.min(
      Math.max(0, targets[part] - parts[part].total),
      totalLimit - total
    );
    fillExerciseBudget(
      part, budget, eligibleExercises, tree, configuration, familyMinutes, usedExerciseIds, random
    ).forEach(add);
  }

  for (const part of ['echauffement', 'exercices']) {
    const budget = Math.min(
      Math.max(0, targets[part] + tolerance - parts[part].total),
      totalLimit - total
    );
    fillExerciseBudget(
      part, budget, eligibleExercises, tree, configuration, familyMinutes, usedExerciseIds, random
    ).forEach(add);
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

  const orderedSequences = groupExerciseSequences(sequences, bibliotheque, tree);
  return {
    dureeCible: duree,
    dureeTotale: total,
    parts,
    sequences: orderedSequences
  };
}
