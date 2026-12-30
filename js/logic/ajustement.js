import { getEligibleExercises, getExercisePart, sortPiecesByPriority } from './session.js';

const PART_ORDER = ['echauffement', 'exercices', 'repertoire'];

function recalculate(session, sequences) {
  const parts = Object.fromEntries(PART_ORDER.map((part) => [
    part,
    { ...session.parts[part], total: 0 }
  ]));
  const orderedSequences = sequences
    .map((sequence, index) => ({ ...sequence, ordre: index }))
    .sort((a, b) => PART_ORDER.indexOf(a.partie) - PART_ORDER.indexOf(b.partie) || a.ordre - b.ordre)
    .map((sequence, index) => ({ ...sequence, ordre: index }));

  for (const sequence of orderedSequences) {
    parts[sequence.partie].total += sequence.dureePrevue;
  }
  return {
    ...session,
    sequences: orderedSequences,
    parts,
    dureeTotale: orderedSequences.reduce((total, sequence) => total + sequence.dureePrevue, 0)
  };
}

function availableExercises(session, library, configuration) {
  const used = new Set(session.sequences
    .filter((sequence) => sequence.type === 'exercice')
    .map((sequence) => sequence.exerciceId));
  return getEligibleExercises(library, configuration)
    .filter((exercise) => !used.has(exercise.id));
}

function weightedPick(items, weightFor, random) {
  const weighted = items.map((item) => ({ item, weight: weightFor(item) }))
    .filter((entry) => entry.weight > 0);
  const total = weighted.reduce((sum, entry) => sum + entry.weight, 0);
  if (total === 0) return undefined;
  const roll = Math.max(0, Math.min(0.999999999999, random())) * total;
  let cumulative = 0;
  for (const entry of weighted) {
    cumulative += entry.weight;
    if (roll < cumulative) return entry.item;
  }
  return weighted[weighted.length - 1].item;
}

function effectiveCoefficient(nodeId, nodes, configuration) {
  const byId = new Map(nodes.filter((node) => !node.supprime).map((node) => [node.id, node]));
  const seen = new Set();
  let node = byId.get(nodeId);
  while (node && !seen.has(node.id)) {
    seen.add(node.id);
    if (node.reglage !== 'herite') return configuration.valeursReglages[node.reglage] ?? 0;
    node = node.parentId ? byId.get(node.parentId) : null;
  }
  return configuration.valeursReglages.base;
}

export function removeSequence(session, sequenceId) {
  return recalculate(session, session.sequences.filter((sequence) => sequence.id !== sequenceId));
}

export function changeSequenceDuration(session, sequenceId, duration) {
  if (!Number.isInteger(duration) || duration < 1) {
    throw new RangeError('La durée d’une séquence doit être un nombre entier positif.');
  }
  const found = session.sequences.some((sequence) => sequence.id === sequenceId);
  if (!found) throw new Error('La séquence à modifier est introuvable.');
  return recalculate(session, session.sequences.map((sequence) =>
    sequence.id === sequenceId ? { ...sequence, dureePrevue: duration } : sequence));
}

export function moveSequence(session, sequenceId, offset) {
  if (![-1, 1].includes(offset)) throw new RangeError('Le déplacement doit être d’une position.');
  const sequences = [...session.sequences];
  const index = sequences.findIndex((sequence) => sequence.id === sequenceId);
  if (index < 0) throw new Error('La séquence à déplacer est introuvable.');
  const sequence = sequences[index];
  const partIndexes = sequences
    .map((item, currentIndex) => item.partie === sequence.partie ? currentIndex : -1)
    .filter((currentIndex) => currentIndex >= 0);
  const localIndex = partIndexes.indexOf(index);
  const targetIndex = partIndexes[localIndex + offset];
  if (targetIndex === undefined) return session;
  [sequences[index], sequences[targetIndex]] = [sequences[targetIndex], sequences[index]];
  return recalculate(session, sequences);
}

export function addExercise(session, exercise, library, configuration) {
  if (session.sequences.some((sequence) => sequence.type === 'exercice' && sequence.exerciceId === exercise.id)) {
    throw new Error('Cet exercice est déjà dans la séance.');
  }
  const eligible = getEligibleExercises(library, configuration, { includeDisabled: true });
  if (!eligible.some((item) => item.id === exercise.id)) {
    throw new Error('Cet exercice est inactif ou n’appartient plus à une famille valide.');
  }
  const family = library.noeuds.find((node) => node.id === exercise.familleId && !node.supprime);
  if (!family) throw new Error('La famille de cet exercice est introuvable.');
  const part = getExercisePart(exercise.familleId, library.noeuds, configuration);
  const sequence = {
    id: `draft-exercice-${exercise.id}-${part}`,
    type: 'exercice',
    exerciceId: exercise.id,
    partie: part,
    ordre: session.sequences.length,
    dureePrevue: exercise.duree,
    dureeReelle: 0,
    statut: 'a_faire',
    note: null,
    commentaire: '',
    tempoAtteint: null,
    nom: exercise.nom,
    familleNom: family.nom,
    force: exercise.force,
    origine: 'ajout_manuel',
    scoreAuTirage: null,
    explication: exercise.force ? 'Forcé (à revoir)' : 'Ajouté manuellement'
  };
  return recalculate(session, [...session.sequences, sequence]);
}

export function addPiece(session, piece, duration = 30) {
  if (!piece || piece.supprime) throw new Error('Ce morceau est supprimé ou introuvable.');
  if (session.sequences.some((sequence) => sequence.type === 'morceau' && sequence.morceauId === piece.id)) {
    throw new Error('Ce morceau est déjà dans la séance.');
  }
  if (!Number.isInteger(duration) || duration < 1) {
    throw new RangeError('La durée d’un morceau doit être un nombre entier positif.');
  }
  const boundedDuration = Math.min(30, duration);
  const sequence = {
    id: `draft-morceau-${piece.id}-repertoire`,
    type: 'morceau',
    morceauId: piece.id,
    partie: 'repertoire',
    ordre: session.sequences.length,
    dureePrevue: boundedDuration,
    dureeReelle: 0,
    statut: 'a_faire',
    note: null,
    commentaire: '',
    tempoAtteint: null,
    nom: piece.titre,
    familleNom: '',
    force: piece.force,
    explication: piece.force ? 'Forcé (à revoir)' : 'Ajouté manuellement'
  };
  return recalculate(session, [...session.sequences, sequence]);
}

export function replaceExercise(session, sequenceId, scope, library, configuration, random = Math.random) {
  if (!['famille', 'sous-categorie'].includes(scope)) {
    throw new RangeError('Le remplacement doit cibler une famille ou une sous-catégorie.');
  }
  const sequence = session.sequences.find((item) => item.id === sequenceId);
  if (!sequence || sequence.type !== 'exercice') throw new Error('La séquence d’exercice est introuvable.');
  const currentExercise = library.exercices.find((exercise) => exercise.id === sequence.exerciceId);
  if (!currentExercise) throw new Error('L’exercice d’origine est introuvable.');
  const currentFamily = library.noeuds.find((node) => node.id === currentExercise.familleId);
  const currentSubcategory = library.noeuds.find((node) => node.id === currentFamily?.parentId);
  const candidates = availableExercises(session, library, configuration).filter((exercise) => {
    if (scope === 'famille') return exercise.familleId === currentExercise.familleId;
    const family = library.noeuds.find((node) => node.id === exercise.familleId);
    return family?.parentId === currentSubcategory?.id
      && getExercisePart(exercise.familleId, library.noeuds, configuration) === sequence.partie;
  });
  const selected = weightedPick(candidates,
    (exercise) => effectiveCoefficient(exercise.familleId, library.noeuds, configuration), random);
  if (!selected) return session;
  const family = library.noeuds.find((node) => node.id === selected.familleId);
  return recalculate(session, session.sequences.map((item) => item.id === sequenceId
    ? {
      ...item,
      id: `draft-exercice-${selected.id}-${sequence.partie}`,
      exerciceId: selected.id,
      nom: selected.nom,
      familleNom: family.nom,
      dureePrevue: selected.duree,
      force: selected.force,
      origine: 'remplacement',
      explication: selected.force ? 'Forcé (à revoir)' : `Remplacé dans la ${scope}`
    }
    : item));
}

export function replacePiece(session, sequenceId, pieces, history) {
  const sequence = session.sequences.find((item) => item.id === sequenceId);
  if (!sequence || sequence.type !== 'morceau') throw new Error('La séquence de morceau est introuvable.');
  const used = new Set(session.sequences
    .filter((item) => item.type === 'morceau' && item.id !== sequenceId)
    .map((item) => item.morceauId));
  const candidates = pieces.filter((piece) => !piece.supprime
    && (piece.force || piece.statut === 'en_cours')
    && piece.id !== sequence.morceauId
    && !used.has(piece.id));
  if (candidates.length === 0) return session;
  const forced = candidates
    .filter((piece) => piece.force)
    .sort((a, b) => (Date.parse(a.forceDepuis) || 0) - (Date.parse(b.forceDepuis) || 0));
  const selected = forced[0] ?? sortPiecesByPriority(candidates, history)[0];
  return recalculate(session, session.sequences.map((item) => item.id === sequenceId
    ? {
      ...item,
      id: `draft-morceau-${selected.id}-repertoire`,
      morceauId: selected.id,
      nom: selected.titre,
      force: selected.force,
      origine: 'remplacement',
      explication: selected.force ? 'Forcé (à revoir)' : `Priorité ${selected.priorite}`
    }
    : item));
}
