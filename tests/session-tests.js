import { createDefaultConfiguration } from '../js/data/configuration.js';
import {
  addExercise,
  addPiece,
  changeSequenceDuration,
  moveSequence,
  removeSequence,
  replaceExercise,
  replacePiece
} from '../js/logic/ajustement.js';
import { createSessionRecords, recordSequenceResult } from '../js/logic/deroulement.js';
import {
  createManualSession,
  softDeleteSession,
  updateHistorySession
} from '../js/logic/historique.js';
import { genererSession, getEligibleExercises } from '../js/logic/session.js';

const results = document.querySelector('#results');
const summary = document.querySelector('#summary');
const configuration = {
  ...createDefaultConfiguration('2026-01-01T00:00:00.000Z'),
  categoriesParPartie: {
    echauffement: 'warm',
    exercices: 'tech',
    repertoire: 'rep'
  }
};
const nodes = [
  { id: 'warm', nom: 'Échauffement', parentId: null, niveau: 1, reglage: 'base', ordre: 0 },
  { id: 'warm-sub', nom: 'Mobilité', parentId: 'warm', niveau: 2, reglage: 'herite', ordre: 0 },
  { id: 'warm-family', nom: 'Mains', parentId: 'warm-sub', niveau: 3, reglage: 'herite', ordre: 0 },
  { id: 'tech', nom: 'Technique', parentId: null, niveau: 1, reglage: 'base', ordre: 1 },
  { id: 'tech-sub', nom: 'Arpèges', parentId: 'tech', niveau: 2, reglage: 'herite', ordre: 0 },
  { id: 'family-a', nom: 'Famille A', parentId: 'tech-sub', niveau: 3, reglage: 'herite', ordre: 0 },
  { id: 'family-b', nom: 'Famille B', parentId: 'tech-sub', niveau: 3, reglage: 'frequent', ordre: 1 },
  { id: 'rep', nom: 'Répertoire', parentId: null, niveau: 1, reglage: 'herite', ordre: 2 }
].map((node) => ({ ...node, dateModif: '2026-01-01T00:00:00.000Z', supprime: false }));

function exercise(id, familyId, duration, overrides = {}) {
  return {
    id,
    nom: id,
    familleId: familyId,
    duree: duration,
    actif: true,
    force: false,
    forceDepuis: '',
    tempoCible: null,
    description: '',
    dateModif: '2026-01-01T00:00:00.000Z',
    supprime: false,
    ...overrides
  };
}

function piece(id, priority, overrides = {}) {
  return {
    id,
    titre: id,
    statut: 'en_cours',
    priorite: priority,
    force: false,
    forceDepuis: '',
    derniereRevision: null,
    intervalle: null,
    facilite: null,
    dateModif: '2026-01-01T00:00:00.000Z',
    supprime: false,
    ...overrides
  };
}

function library(exercises = [], pieces = [], nodeOverrides = []) {
  return {
    noeuds: nodes.map((node) => nodeOverrides.find((override) => override.id === node.id)
      ? { ...node, ...nodeOverrides.find((override) => override.id === node.id) }
      : node),
    exercices: exercises,
    morceaux: pieces
  };
}

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (!condition) throw new Error(message);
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
    item.textContent = `Échec : ${name} — ${error.stack || error.message}`;
    failed += 1;
    console.error(name, error);
  }
  results.append(item);
}

await test('utilise les parts de configuration et respecte la tolérance totale', () => {
  const data = library([
    exercise('w1', 'warm-family', 3),
    exercise('w2', 'warm-family', 2),
    exercise('t1', 'family-a', 4),
    exercise('t2', 'family-b', 5),
    exercise('t3', 'family-b', 2),
    exercise('t4', 'family-b', 3)
  ]);
  const session = genererSession(20, data, {}, configuration, { random: () => 0 });
  assert(session.parts.echauffement.cible === 5, 'La cible d’échauffement ne vient pas de la configuration.');
  assert(session.parts.exercices.cible === 15, 'La part répertoire doit être redistribuée sans morceau.');
  assert(session.dureeTotale <= 21, 'La durée totale dépasse la tolérance de la séance.');
  assert(session.dureeTotale >= 19, 'La durée totale n’atteint pas la tolérance basse malgré les exercices disponibles.');
});

await test('ignore un réglage désactivé pour le tirage normal', () => {
  const data = library([exercise('disabled', 'family-a', 3)], [], [
    { id: 'tech', reglage: 'desactive' }
  ]);
  const session = genererSession(20, data, {}, configuration, { random: () => 0 });
  assert(!session.sequences.some((sequence) => sequence.exerciceId === 'disabled'),
    'Un exercice sous un ancêtre désactivé ne doit pas être tiré normalement.');
});

await test('accepte et peut tirer un exercice d’une minute', () => {
  const data = library([exercise('one-minute', 'family-a', 1)]);
  const oneMinuteConfiguration = { ...configuration, dureeMaxExercice: 1 };
  assert(getEligibleExercises(data, oneMinuteConfiguration)
    .some((item) => item.id === 'one-minute'),
  'Un exercice d’une minute doit être admissible avec un plafond d’une minute.');
  const session = genererSession(20, data, {}, oneMinuteConfiguration, { random: () => 0 });
  assert(session.sequences.some((sequence) => sequence.exerciceId === 'one-minute'),
    'Le moteur doit pouvoir intégrer l’exercice d’une minute à une séance.');
});

await test('respecte le plafond de durée, y compris pour un exercice forcé, et explique le tirage', () => {
  const data = library([
    exercise('within-limit', 'family-a', 2),
    exercise('another-within-limit', 'family-a', 2),
    exercise('over-limit-forced', 'family-a', 4, {
      force: true,
      forceDepuis: '2026-01-01T00:00:00.000Z'
    })
  ]);
  const limitedConfiguration = { ...configuration, dureeMaxExercice: 3 };
  const eligible = getEligibleExercises(data, limitedConfiguration);
  assert(eligible.map((item) => item.id).join('|') === 'within-limit|another-within-limit',
    'Les exercices au-dessus du plafond ne doivent pas être admissibles.');
  const session = genererSession(20, data, {}, limitedConfiguration, { random: () => 0 });
  assert(!session.sequences.some((sequence) => sequence.exerciceId === 'over-limit-forced'),
    'Le forçage ne doit pas contourner le plafond de durée.');
  assert(data.exercices.find((item) => item.id === 'over-limit-forced').force,
    'Un exercice exclu par le plafond doit rester forcé pour une session ultérieure.');
  const selected = session.sequences.find((sequence) =>
    sequence.type === 'exercice' && !sequence.force);
  assert(selected?.explication.includes('sous-catégorie')
    && selected.explication.includes('Tirage équiprobable parmi 2 exercices admissibles')
    && selected.explication.includes('restait')
    && selected.explication.includes('3 min par exercice')
    && selected.scoreAuTirage > 0,
  'La sélection doit expliquer les réglages, les candidats, le budget restant et le poids utilisé.');
});

await test('applique la pondération à la sélection en cascade', () => {
  const data = library([
    exercise('rare-1', 'family-a', 3),
    exercise('rare-2', 'family-a', 3),
    exercise('rare-3', 'family-a', 3),
    exercise('frequent-1', 'family-b', 3),
    exercise('frequent-2', 'family-b', 3),
    exercise('frequent-3', 'family-b', 3)
  ], [], [{ id: 'family-a', reglage: 'rare' }]);
  const session = genererSession(20, data, {}, configuration, { random: () => 0 });
  const minutesByFamily = new Map();
  for (const sequence of session.sequences.filter((item) => item.type === 'exercice')) {
    const exerciseRecord = data.exercices.find((item) => item.id === sequence.exerciceId);
    minutesByFamily.set(exerciseRecord.familleId,
      (minutesByFamily.get(exerciseRecord.familleId) ?? 0) + sequence.dureePrevue);
  }
  assert(minutesByFamily.get('family-b') > minutesByFamily.get('family-a'),
    'Le réglage fréquent doit recevoir plus de budget que le réglage rare.');
});

await test('place d’abord les exercices forcés les plus anciens malgré la pondération désactivée', () => {
  const data = library([
    exercise('force-old', 'family-a', 5, { force: true, forceDepuis: '2026-01-01T00:00:00.000Z' }),
    exercise('force-new', 'family-a', 5, { force: true, forceDepuis: '2026-02-01T00:00:00.000Z' }),
    exercise('force-over-budget', 'family-a', 2, { force: true, forceDepuis: '2026-03-01T00:00:00.000Z' }),
    exercise('inactive-force', 'family-a', 3, { force: true, actif: false })
  ], [piece('keep-repertoire', 1)], [{ id: 'tech', reglage: 'desactive' }]);
  const session = genererSession(20, data, {}, configuration, { random: () => 0 });
  const forced = session.sequences.filter((sequence) => sequence.force);
  assert(forced.length === 2, 'Les forçages dépassant le budget doivent rester pour la session suivante.');
  assert(forced[0].exerciceId === 'force-old' && forced[1].exerciceId === 'force-new',
    'Les exercices forcés ne sont pas ordonnés du plus ancien au plus récent.');
  assert(!session.sequences.some((sequence) => sequence.exerciceId === 'inactive-force'),
    'Un exercice inactif ne doit pas être forcé dans la séance.');
});

await test('respecte l’ancienneté des forçages entre échauffement et technique', () => {
  const data = library([
    exercise('tech-old', 'family-a', 5, { force: true, forceDepuis: '2026-01-01T00:00:00.000Z' }),
    exercise('warm-new', 'warm-family', 5, { force: true, forceDepuis: '2026-02-01T00:00:00.000Z' }),
    exercise('tech-new', 'family-b', 5, { force: true, forceDepuis: '2026-03-01T00:00:00.000Z' })
  ], [piece('keep-repertoire', 1)]);
  const session = genererSession(20, data, {}, configuration, { random: () => 0 });
  const forced = session.sequences
    .filter((sequence) => sequence.type === 'exercice' && sequence.force)
    .map((sequence) => sequence.exerciceId);
  assert(forced.length === 3 && new Set(forced).size === 3,
    'Les forçages disponibles dans les budgets des deux parties doivent être réservés.');
  assert(session.sequences.find((sequence) => sequence.force)?.exerciceId === 'warm-new',
    'Les séquences doivent ensuite être regroupées par partie.');
});

await test('regroupe les exercices par famille et les familles par sous-catégorie', () => {
  const data = library([
    exercise('family-a-1', 'family-a', 2),
    exercise('family-a-2', 'family-a', 3),
    exercise('family-b-1', 'family-b', 3),
    exercise('family-c-1', 'family-c', 2),
    exercise('family-c-2', 'family-c', 2)
  ]);
  data.noeuds.push({
    id: 'tech-sub-2',
    nom: 'Autre sous-catégorie',
    parentId: 'tech',
    niveau: 2,
    reglage: 'herite',
    ordre: 1,
    dateModif: '2026-01-01T00:00:00.000Z',
    supprime: false
  }, {
    id: 'family-c',
    nom: 'Famille C',
    parentId: 'tech-sub-2',
    niveau: 3,
    reglage: 'herite',
    ordre: 0,
    dateModif: '2026-01-01T00:00:00.000Z',
    supprime: false
  });
  const session = genererSession(30, data, {}, configuration, { random: () => 0 });
  const selected = session.sequences.filter((sequence) =>
    sequence.type === 'exercice' && sequence.partie === 'exercices');
  const familyIds = selected.map((sequence) =>
    data.exercices.find((exerciseRecord) => exerciseRecord.id === sequence.exerciceId).familleId);
  const subcategoryIds = familyIds.map((familyId) =>
    data.noeuds.find((node) => node.id === familyId).parentId);
  const countRuns = (items) => items.filter((item, index) => index === 0 || item !== items[index - 1]).length;
  assert(countRuns(familyIds) === new Set(familyIds).size,
    'Les exercices d’une même famille ne doivent pas être séparés.');
  assert(countRuns(subcategoryIds) === new Set(subcategoryIds).size,
    'Les familles d’une même sous-catégorie ne doivent pas être séparées.');
});

await test('répartit le budget entre sous-catégories selon leurs coefficients', () => {
  const data = library([
    exercise('rare-a1', 'family-a', 3),
    exercise('rare-a2', 'family-a', 3),
    exercise('rare-a3', 'family-a', 3),
    exercise('rare-b1', 'family-b', 3),
    exercise('rare-b2', 'family-b', 3),
    exercise('rare-b3', 'family-b', 3),
    exercise('frequent-c1', 'family-c', 3),
    exercise('frequent-c2', 'family-c', 3),
    exercise('frequent-c3', 'family-c', 3)
  ], [], [{ id: 'tech-sub', reglage: 'rare' }]);
  data.noeuds.push({
    id: 'tech-sub-2',
    nom: 'Sous-catégorie fréquente',
    parentId: 'tech',
    niveau: 2,
    reglage: 'frequent',
    ordre: 1,
    dateModif: '2026-01-01T00:00:00.000Z',
    supprime: false
  }, {
    id: 'family-c',
    nom: 'Famille C',
    parentId: 'tech-sub-2',
    niveau: 3,
    reglage: 'herite',
    ordre: 0,
    dateModif: '2026-01-01T00:00:00.000Z',
    supprime: false
  });
  const session = genererSession(20, data, {}, configuration, { random: () => 0 });
  const minutesBySubcategory = new Map();
  for (const sequence of session.sequences.filter((item) => item.type === 'exercice')) {
    const exerciseRecord = data.exercices.find((item) => item.id === sequence.exerciceId);
    const family = data.noeuds.find((node) => node.id === exerciseRecord.familleId);
    minutesBySubcategory.set(family.parentId,
      (minutesBySubcategory.get(family.parentId) ?? 0) + sequence.dureePrevue);
  }
  assert(minutesBySubcategory.get('tech-sub-2') > minutesBySubcategory.get('tech-sub'),
    'La sous-catégorie fréquente doit recevoir plus de budget que la sous-catégorie rare.');
});

await test('refuse de forcer un exercice dont le chemin ne mène pas à une famille valide', () => {
  const data = library([exercise('invalid-family-force', 'tech', 3, {
    force: true,
    forceDepuis: '2026-01-01T00:00:00.000Z'
  })]);
  const session = genererSession(20, data, {}, configuration, { random: () => 0 });
  assert(!session.sequences.some((sequence) => sequence.exerciceId === 'invalid-family-force'),
    'Un exercice relié à une catégorie racine ne doit pas être forcé.');
});

await test('respecte le plafond de famille et ne répète pas un exercice', () => {
  const data = library([
    exercise('a1', 'family-a', 4),
    exercise('a2', 'family-a', 4),
    exercise('a3', 'family-a', 4)
  ]);
  const session = genererSession(30, data, {}, configuration, { random: () => 0 });
  const selected = session.sequences.filter((sequence) => sequence.type === 'exercice');
  assert(new Set(selected.map((sequence) => sequence.exerciceId)).size === selected.length,
    'Un exercice est apparu plusieurs fois.');
  assert(selected.reduce((total, sequence) => total + sequence.dureePrevue, 0) <= 10,
    'Le plafond de 10 minutes par famille est dépassé.');
});

await test('redistribue le répertoire vide aux exercices techniques', () => {
  const data = library([
    exercise('t1', 'family-a', 3),
    exercise('t2', 'family-a', 3),
    exercise('t3', 'family-b', 3),
    exercise('t4', 'family-b', 3),
    exercise('t5', 'family-b', 3)
  ]);
  const session = genererSession(20, data, {}, configuration, { random: () => 0 });
  assert(session.parts.repertoire.cible === 0, 'Le répertoire vide doit avoir une cible nulle.');
  assert(session.parts.exercices.cible === 15, 'La durée de répertoire n’a pas été redistribuée.');
});

await test('priorise le morceau manuel et départage par le passage le plus ancien', () => {
  const data = library([], [
    piece('priority-low', 1),
    piece('priority-high-recent', 4),
    piece('priority-high-never', 4)
  ]);
  const history = {
    sequences: [{
      type: 'morceau',
      morceauId: 'priority-high-recent',
      date: '2026-01-15T00:00:00.000Z',
      statut: 'terminee',
      supprime: false
    }]
  };
  const session = genererSession(20, data, history, configuration, { random: () => 0 });
  const selectedPiece = session.sequences.find((sequence) => sequence.type === 'morceau');
  assert(selectedPiece?.morceauId === 'priority-high-never',
    'La priorité ou le départage par ancienneté n’est pas appliqué.');
});

await test('limite chaque bloc de morceau à 30 minutes', () => {
  const data = library([], [piece('long-repertoire', 1)]);
  const session = genererSession(90, data, {}, configuration, { random: () => 0 });
  const repertoire = session.sequences.filter((sequence) => sequence.type === 'morceau');
  assert(repertoire.length === 1 && repertoire[0].dureePrevue === 30,
    'Un morceau ne doit pas recevoir un bloc supérieur à 30 minutes.');
});

await test('place les morceaux forcés par ancienneté et laisse les autres forcés en attente', () => {
  const data = library([], [
    piece('forced-old', 1, { force: true, forceDepuis: '2026-01-01T00:00:00.000Z' }),
    piece('forced-new', 5, { force: true, forceDepuis: '2026-02-01T00:00:00.000Z' })
  ]);
  const session = genererSession(20, data, {}, configuration, { random: () => 0 });
  const selected = session.sequences.filter((sequence) => sequence.type === 'morceau');
  assert(selected.length === 1 && selected[0].morceauId === 'forced-old',
    'Le morceau forcé le plus ancien doit être sélectionné en premier.');
});

await test('ajuste, réordonne et supprime des séquences sans corrompre le total', () => {
  const data = library([
    exercise('a1', 'family-a', 3),
    exercise('b1', 'family-b', 3)
  ]);
  const initial = genererSession(20, data, {}, configuration, { random: () => 0 });
  const exercises = initial.sequences.filter((sequence) => sequence.type === 'exercice');
  assert(exercises.length >= 2, 'Le jeu de données doit produire deux exercices pour tester l’ordre.');
  const changed = changeSequenceDuration(initial, exercises[0].id, 4);
  assert(changed.dureeTotale === initial.dureeTotale + 1, 'Le total ne suit pas le changement de durée.');
  const moved = moveSequence(changed, exercises[1].id, -1);
  assert(moved.sequences.filter((sequence) => sequence.partie === exercises[0].partie)
    .map((sequence) => sequence.exerciceId).join('|').startsWith('b1|'),
  'La séquence n’a pas été déplacée dans sa partie.');
  const removed = removeSequence(moved, exercises[0].id);
  assert(removed.dureeTotale === moved.dureeTotale - 4, 'Le total ne suit pas la suppression.');
});

await test('remplace un exercice uniquement dans la famille demandée', () => {
  const initialLibrary = library([
    exercise('a1', 'family-a', 3),
    exercise('b1', 'family-b', 3)
  ]);
  const replacementLibrary = library([
    exercise('a1', 'family-a', 3),
    exercise('a2', 'family-a', 4),
    exercise('b1', 'family-b', 3)
  ]);
  const initial = genererSession(20, initialLibrary, {}, configuration, { random: () => 0 });
  const first = initial.sequences.find((sequence) => sequence.exerciceId === 'a1');
  assert(first, 'L’exercice de départ doit être généré.');
  const replaced = replaceExercise(initial, first.id, 'famille', replacementLibrary, configuration, () => 0);
  assert(replaced.sequences.some((sequence) => sequence.exerciceId === 'a2'),
    'Le remplacement dans la famille n’a pas sélectionné la variante disponible.');
  assert(!replaced.sequences.some((sequence) => sequence.exerciceId === 'a1'),
    'L’exercice remplacé doit disparaître de la séance.');
  assert(replaced.sequences.some((sequence) => sequence.exerciceId === 'b1'),
    'Le remplacement ne doit pas toucher aux autres séquences.');
});

await test('remplace un morceau par le morceau forcé le plus ancien', () => {
  const data = library([], [
    piece('original', 1),
    piece('forced-later', 5, { force: true, forceDepuis: '2026-02-01T00:00:00.000Z' }),
    piece('forced-earlier', 1, { force: true, forceDepuis: '2026-01-01T00:00:00.000Z' })
  ]);
  const initial = {
    dureeCible: 20,
    dureeTotale: 5,
    parts: {
      echauffement: { cible: 5, cibleInitiale: 5, total: 0 },
      exercices: { cible: 10, cibleInitiale: 10, total: 0 },
      repertoire: { cible: 5, cibleInitiale: 5, total: 5 }
    },
    sequences: [{
      id: 'draft-morceau-original-repertoire',
      type: 'morceau',
      morceauId: 'original',
      partie: 'repertoire',
      ordre: 0,
      dureePrevue: 5,
      nom: 'original',
      force: false,
      explication: 'Priorité 1'
    }]
  };
  const replaced = replacePiece(initial, initial.sequences[0].id, data.morceaux, {});
  assert(replaced.sequences.some((item) => item.morceauId === 'forced-earlier'),
    'Le remplacement n’a pas respecté l’ancienneté du forçage.');
});

await test('signale une répartition absente dans la configuration', () => {
  const invalidConfiguration = {
    ...configuration,
    partsParDuree: { ...configuration.partsParDuree, 75: undefined }
  };
  let thrown = false;
  try {
    genererSession(75, library(), {}, invalidConfiguration);
  } catch (error) {
    thrown = error.message.includes('répartition');
  }
  assert(thrown, 'Une répartition manquante doit produire une erreur explicite.');
});

await test('ajoute manuellement un exercice actif et un morceau dans le brouillon', () => {
  const emptyDraft = genererSession(20, library(), {}, configuration);
  const data = library([exercise('manual-exercise', 'family-a', 3)]);
  const withExercise = addExercise(emptyDraft, data.exercices[0], data, configuration);
  assert(withExercise.sequences.some((sequence) => sequence.exerciceId === 'manual-exercise'),
    'L’exercice n’a pas été ajouté au brouillon.');
  const withPiece = addPiece(emptyDraft, piece('manual-piece', 2), 35);
  const addedPiece = withPiece.sequences.find((sequence) => sequence.type === 'morceau');
  assert(addedPiece?.dureePrevue === 30, 'Un bloc de morceau ajouté manuellement doit être limité à 30 minutes.');
});

await test('prépare des enregistrements persistants à partir du brouillon', () => {
  let nextId = 0;
  const timestamp = '2026-03-01T10:00:00.000Z';
  const records = createSessionRecords({
    dureeCible: 20,
    sequences: [{
      type: 'exercice',
      exerciceId: 'exercise-1',
      partie: 'echauffement',
      dureePrevue: 3,
      scoreAuTirage: 0.3
    }, {
      type: 'morceau',
      morceauId: 'piece-1',
      partie: 'repertoire',
      dureePrevue: 10
    }]
  }, {
    idFactory: () => `id-${++nextId}`,
    timestamp
  });
  assert(records.session.statut === 'en_cours' && records.session.dureeTotale === 0,
    'La session doit démarrer en cours avec une durée réelle nulle.');
  assert(records.session.configUtilisee.dureeMaxExercice === 5,
    'La configuration utilisée doit conserver le plafond d’exercice.');
  assert(records.sequences.length === 2
    && records.sequences.every((sequence) => sequence.sessionId === records.session.id
      && sequence.statut === 'a_faire' && sequence.dateModif === timestamp),
  'Les séquences doivent être liées à la session et rester à faire.');
  assert(records.sequences[1].morceauId === 'piece-1'
    && !Object.prototype.hasOwnProperty.call(records.sequences[1], 'exerciceId'),
  'Chaque séquence ne doit contenir que la référence de son type.');
  assert(records.sequences[0].scoreAuTirage === 0.3,
    'Le poids utilisé au tirage doit être conservé dans la séquence enregistrée.');
});

await test('enregistre une notation à revoir comme forçage et ne compte pas les séquences passées', () => {
  const timestamp = '2026-03-01T10:10:00.000Z';
  const records = createSessionRecords({
    dureeCible: 20,
    sequences: [{
      type: 'exercice',
      exerciceId: 'review-exercise',
      partie: 'exercices',
      dureePrevue: 3
    }, {
      type: 'morceau',
      morceauId: 'skipped-piece',
      partie: 'repertoire',
      dureePrevue: 8
    }]
  }, {
    idFactory: (() => {
      let nextId = 0;
      return () => `record-${++nextId}`;
    })(),
    timestamp
  });
  const initialLibrary = library([
    exercise('review-exercise', 'family-a', 3)
  ], [piece('skipped-piece', 2)]);
  const firstUpdate = recordSequenceResult({
    session: records.session,
    sequences: records.sequences,
    sequenceId: records.sequences[0].id,
    status: 'terminee',
    result: { dureeReelle: 4, note: 'a_revoir', commentaire: 'À reprendre', tempoAtteint: 60 },
    library: initialLibrary,
    timestamp
  });
  assert(firstUpdate.session.statut === 'en_cours' && firstUpdate.session.dureeTotale === 4,
    'Une séquence terminée doit ajouter sa durée réelle sans terminer la session trop tôt.');
  assert(firstUpdate.relatedRecord.record.force
    && firstUpdate.relatedRecord.record.forceDepuis === timestamp,
  'La notation à revoir doit forcer l’élément pour la prochaine session.');

  const finalUpdate = recordSequenceResult({
    session: firstUpdate.session,
    sequences: firstUpdate.sequences,
    sequenceId: records.sequences[1].id,
    status: 'passee',
    library: initialLibrary,
    timestamp
  });
  assert(finalUpdate.session.statut === 'realisee' && finalUpdate.session.dureeTotale === 4,
    'La session se termine après la dernière séquence, sans compter la séquence passée.');
  assert(finalUpdate.relatedRecord === null,
    'Passer une séquence ne doit pas modifier son forçage.');
});

await test('retire le forçage après une séquence terminée sans note à revoir', () => {
  const timestamp = '2026-03-01T10:20:00.000Z';
  const data = library([
    exercise('forced-exercise', 'family-a', 3, {
      force: true,
      forceDepuis: '2026-02-01T10:00:00.000Z'
    })
  ]);
  const records = createSessionRecords({
    dureeCible: 20,
    sequences: [{
      type: 'exercice',
      exerciceId: 'forced-exercise',
      partie: 'exercices',
      dureePrevue: 3
    }]
  }, {
    idFactory: (() => {
      let nextId = 0;
      return () => `clear-${++nextId}`;
    })(),
    timestamp
  });
  const update = recordSequenceResult({
    session: records.session,
    sequences: records.sequences,
    sequenceId: records.sequences[0].id,
    status: 'terminee',
    result: { dureeReelle: 3, note: null, commentaire: '', tempoAtteint: null },
    library: data,
    timestamp
  });
  assert(update.relatedRecord.record.force === false
    && update.relatedRecord.record.forceDepuis === '',
  'Une séquence terminée sans notation à revoir doit lever le forçage.');
});

await test('crée et modifie une séance manuelle avec détails facultatifs', () => {
  let nextId = 0;
  const timestamp = '2026-03-02T10:00:00.000Z';
  const manual = createManualSession({
    date: '2026-03-01',
    dureeTotale: 45,
    details: [],
    idFactory: () => `manual-${++nextId}`,
    timestamp
  });
  assert(manual.session.statut === 'realisee' && manual.session.source === 'manuelle'
    && manual.session.dureeTotale === 45 && manual.sequences.length === 0,
  'Une séance manuelle peut ne contenir que sa date et sa durée totale.');

  const detailed = createManualSession({
    date: '2026-03-01',
    dureeTotale: 45,
    details: [{
      type: 'exercice',
      itemId: 'exercise-uuid',
      partie: 'echauffement',
      dureeReelle: 5,
      note: 'correct',
      commentaire: 'Bien',
      tempoAtteint: 80
    }],
    idFactory: () => `detailed-${++nextId}`,
    timestamp
  });
  assert(detailed.sequences[0].sessionId === detailed.session.id
    && detailed.sequences[0].dureeReelle === 5
    && detailed.sequences[0].note === 'correct',
  'Les détails manuels doivent être liés à la séance et conserver le retour.');

  const updated = updateHistorySession(manual.session, {
    date: '2026-03-03',
    dureeTotale: 50,
    timestamp
  });
  assert(updated.date.startsWith('2026-03-03') && updated.dureeTotale === 50,
    'La date et la durée de la séance manuelle doivent pouvoir être modifiées.');

  const generated = updateHistorySession({ ...manual.session, source: 'app' }, {
    date: '2026-03-03',
    dureeTotale: 50,
    timestamp
  });
  assert(generated.source === 'app' && generated.dureeTotale === 50,
    'La modification de l’historique doit préserver la source de la séance.');
});

await test('supprime logiquement la séance et ses détails sans effacer leurs données', () => {
  const timestamp = '2026-03-02T10:00:00.000Z';
  const session = {
    id: 'session-id',
    source: 'manuelle',
    supprime: false
  };
  const sequence = {
    id: 'sequence-id',
    sessionId: session.id,
    supprime: false
  };
  const deleted = softDeleteSession(session, [sequence], timestamp);
  assert(deleted.session.supprime && deleted.sequences[0].supprime,
    'La suppression doit se propager aux détails.');
  assert(session.supprime === false && sequence.supprime === false,
    'La suppression logique ne doit pas muter les entrées d’origine.');
});

summary.textContent = `${passed} test(s) réussi(s), ${failed} échec(s).`;
summary.className = failed === 0 ? 'ok' : 'error';
