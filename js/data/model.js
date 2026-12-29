export const FORMAT_VERSION = 1;
export const ENTITY_STORES = [
  'noeuds',
  'exercices',
  'morceaux',
  'sessions',
  'sequences'
];
export const DATA_STORES = [...ENTITY_STORES, 'configuration'];
export const DATABASE_STORES = [...DATA_STORES, 'meta'];

const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ISO_UTC_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

export function createUuid() {
  if (typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }

  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function assert(condition, message) {
  if (!condition) {
    throw new TypeError(message);
  }
}

function isUuid(value) {
  return typeof value === 'string' && UUID_V4_PATTERN.test(value);
}

function isIsoUtc(value) {
  if (typeof value !== 'string' || !ISO_UTC_PATTERN.test(value)) {
    return false;
  }
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) {
    return false;
  }
  const canonical = parsed.toISOString();
  const withoutMilliseconds = canonical.replace('.000Z', 'Z');
  if (!value.includes('.')) {
    return withoutMilliseconds === value;
  }
  const fraction = value.match(/\.(\d{1,3})Z$/)[1].padEnd(3, '0');
  return canonical.slice(0, 19) === value.slice(0, 19)
    && canonical.slice(20, 23) === fraction;
}

function assertCommon(record, label) {
  assert(isUuid(record.id), `${label}.id doit être un UUID v4.`);
  assert(isIsoUtc(record.dateModif), `${label}.dateModif doit être une date ISO 8601 UTC.`);
  assert(typeof record.supprime === 'boolean', `${label}.supprime doit être un booléen.`);
}

function assertString(value, label, { allowEmpty = false } = {}) {
  assert(typeof value === 'string' && (allowEmpty || value.trim().length > 0),
    `${label} doit être ${allowEmpty ? 'un texte' : 'un texte non vide'}.`);
}

function assertNumber(value, label, { integer = false, minimum = 0 } = {}) {
  assert(typeof value === 'number' && Number.isFinite(value) && value >= minimum
    && (!integer || Number.isInteger(value)),
  `${label} doit être un nombre${integer ? ' entier' : ''} supérieur ou égal à ${minimum}.`);
}

function assertNullableInteger(value, label) {
  if (value !== null && value !== undefined) {
    assertNumber(value, label, { integer: true });
  }
}

function assertNullableDate(value, label, { allowEmpty = false } = {}) {
  if (value === null || value === undefined || (allowEmpty && value === '')) {
    return;
  }
  assert(isIsoUtc(value), `${label} doit être une date ISO 8601 UTC${allowEmpty ? ' ou vide' : ''}.`);
}

function validateNode(record) {
  assertString(record.nom, 'noeud.nom');
  assert(record.parentId === null || isUuid(record.parentId), 'noeud.parentId doit être un UUID v4 ou null.');
  assert([1, 2, 3].includes(record.niveau), 'noeud.niveau doit être 1, 2 ou 3.');
  assert(['desactive', 'rare', 'base', 'frequent', 'herite'].includes(record.reglage),
    'noeud.reglage n’est pas une valeur de pondération reconnue.');
  assertNumber(record.ordre, 'noeud.ordre', { integer: true });
}

function validateExercise(record) {
  assertString(record.nom, 'exercice.nom');
  assert(isUuid(record.familleId), 'exercice.familleId doit être un UUID v4.');
  assertNumber(record.duree, 'exercice.duree', { integer: true, minimum: 2 });
  assert(record.duree <= 5, 'exercice.duree ne peut pas dépasser 5 minutes.');
  assert(typeof record.actif === 'boolean', 'exercice.actif doit être un booléen.');
  assert(typeof record.force === 'boolean', 'exercice.force doit être un booléen.');
  assertNullableDate(record.forceDepuis, 'exercice.forceDepuis', { allowEmpty: true });
  assertNullableInteger(record.tempoCible, 'exercice.tempoCible');
  if (record.description !== undefined && record.description !== null) {
    assertString(record.description, 'exercice.description', { allowEmpty: true });
  }
}

function validatePiece(record) {
  assertString(record.titre, 'morceau.titre');
  if (record.compositeur !== undefined && record.compositeur !== null) {
    assertString(record.compositeur, 'morceau.compositeur', { allowEmpty: true });
  }
  assert(['backlog', 'en_cours', 'entretien'].includes(record.statut),
    'morceau.statut n’est pas reconnu.');
  assertNumber(record.priorite, 'morceau.priorite', { integer: true });
  assert(typeof record.force === 'boolean', 'morceau.force doit être un booléen.');
  assertNullableDate(record.forceDepuis, 'morceau.forceDepuis', { allowEmpty: true });
  assertNullableDate(record.derniereRevision, 'morceau.derniereRevision', { allowEmpty: true });
  assertNullableInteger(record.intervalle, 'morceau.intervalle');
  if (record.facilite !== null && record.facilite !== undefined) {
    assertNumber(record.facilite, 'morceau.facilite');
  }
}

function validateSession(record) {
  assert(isIsoUtc(record.date), 'session.date doit être une date ISO 8601 UTC.');
  assert(['prevue', 'en_cours', 'realisee'].includes(record.statut), 'session.statut n’est pas reconnu.');
  assert(['app', 'manuelle'].includes(record.source), 'session.source n’est pas reconnu.');
  assertNumber(record.dureeCible, 'session.dureeCible');
  assertNumber(record.dureeTotale, 'session.dureeTotale');
}

function validateSequence(record) {
  assert(isUuid(record.sessionId), 'sequence.sessionId doit être un UUID v4.');
  assert(['exercice', 'morceau'].includes(record.type), 'sequence.type doit être exercice ou morceau.');
  if (record.type === 'exercice') {
    assert(isUuid(record.exerciceId), 'sequence.exerciceId doit être un UUID v4.');
  } else {
    assert(isUuid(record.morceauId), 'sequence.morceauId doit être un UUID v4.');
  }
  assert(['echauffement', 'exercices', 'repertoire'].includes(record.partie),
    'sequence.partie n’est pas reconnue.');
  assertNumber(record.ordre, 'sequence.ordre', { integer: true });
  assertNumber(record.dureePrevue, 'sequence.dureePrevue');
  assertNumber(record.dureeReelle, 'sequence.dureeReelle');
  assert(['terminee', 'passee', 'a_faire'].includes(record.statut), 'sequence.statut n’est pas reconnu.');
  assert(record.note === null || record.note === undefined
    || ['a_revoir', 'difficile', 'correct', 'maitrise'].includes(record.note),
  'sequence.note n’est pas une notation reconnue.');
  assertString(record.commentaire, 'sequence.commentaire', { allowEmpty: true });
  assertNullableInteger(record.tempoAtteint, 'sequence.tempoAtteint');
  assert(isIsoUtc(record.date), 'sequence.date doit être une date ISO 8601 UTC.');
}

function validateConfiguration(record) {
  assert(record.versionFormat === FORMAT_VERSION, 'configuration.versionFormat n’est pas pris en charge.');

  const weights = record.coefficientsPonderation;
  assert(weights && typeof weights === 'object', 'configuration.coefficientsPonderation est manquant.');
  for (const setting of ['desactive', 'rare', 'base', 'frequent']) {
    assertNumber(weights[setting], `configuration.coefficientsPonderation.${setting}`);
  }

  assert(Array.isArray(record.durees) && record.durees.length > 0,
    'configuration.durees doit être une liste non vide.');
  const durations = new Set();
  for (const duration of record.durees) {
    assertNumber(duration, 'configuration.durees', { integer: true, minimum: 1 });
    assert(!durations.has(duration), 'configuration.durees ne peut pas contenir de doublon.');
    durations.add(duration);
  }

  assert(record.parts && typeof record.parts === 'object', 'configuration.parts est manquant.');
  for (const duration of durations) {
    const parts = record.parts[duration];
    assert(parts && typeof parts === 'object', `configuration.parts.${duration} est manquant.`);
    for (const part of ['echauffement', 'exercices', 'repertoire']) {
      assertNumber(parts[part], `configuration.parts.${duration}.${part}`);
    }
    const sum = parts.echauffement + parts.exercices + parts.repertoire;
    assert(sum === duration, `Les parts de la durée ${duration} doivent totaliser ${duration} minutes.`);
  }

  if (record.categoriesParPartie !== undefined) {
    assert(record.categoriesParPartie && typeof record.categoriesParPartie === 'object',
      'configuration.categoriesParPartie est invalide.');
    for (const part of ['echauffement', 'exercices', 'repertoire']) {
      const categoryId = record.categoriesParPartie[part];
      assert(categoryId === null || isUuid(categoryId),
        `configuration.categoriesParPartie.${part} doit être un UUID v4 ou null.`);
    }
  }

  assertNumber(record.plafondFamille, 'configuration.plafondFamille', { minimum: 1 });
  assertNumber(record.tolerance, 'configuration.tolerance');

  const factors = record.facteursNotation;
  assert(factors && typeof factors === 'object', 'configuration.facteursNotation est manquant.');
  for (const rating of ['a_revoir', 'difficile', 'correct', 'maitrise', 'sans_note']) {
    assertNumber(factors[rating], `configuration.facteursNotation.${rating}`);
  }

  const ageFactor = record.facteurAnciennete;
  assert(ageFactor && typeof ageFactor === 'object', 'configuration.facteurAnciennete est manquant.');
  assertNumber(ageFactor.joursParIncrement, 'configuration.facteurAnciennete.joursParIncrement', { minimum: 1 });
  assertNumber(ageFactor.plafond, 'configuration.facteurAnciennete.plafond', { minimum: 1 });
  assertNullableDate(record.derniereSauvegarde, 'configuration.derniereSauvegarde');
  assertNumber(record.rappelSauvegardeJours, 'configuration.rappelSauvegardeJours', {
    integer: true,
    minimum: 1
  });
}

const validators = {
  noeuds: validateNode,
  exercices: validateExercise,
  morceaux: validatePiece,
  sessions: validateSession,
  sequences: validateSequence,
  configuration: validateConfiguration
};

export function validateRecord(storeName, record) {
  const validate = validators[storeName];
  assert(typeof validate === 'function', `Type d’entité inconnu : ${storeName}.`);
  assert(record && typeof record === 'object' && !Array.isArray(record),
    `${storeName} doit être un objet.`);
  assertCommon(record, storeName);
  validate(record);
  return record;
}

export function validateRecords(storeName, records) {
  assert(Array.isArray(records), `${storeName} doit être une liste.`);
  const seenIds = new Set();
  for (const record of records) {
    validateRecord(storeName, record);
    assert(!seenIds.has(record.id), `${storeName} contient un identifiant en double : ${record.id}.`);
    seenIds.add(record.id);
  }
  return records;
}

export function validateExportData(data) {
  assert(data && typeof data === 'object' && !Array.isArray(data), 'Le fichier doit contenir un objet JSON.');
  assert(Number.isInteger(data.versionFormat), 'versionFormat doit être un nombre entier.');
  assert(data.versionFormat <= FORMAT_VERSION,
    `Ce fichier utilise le format ${data.versionFormat}, plus récent que celui de l’application (${FORMAT_VERSION}).`);
  assert(data.versionFormat >= FORMAT_VERSION,
    `Le format ${data.versionFormat} est antérieur au premier format pris en charge (${FORMAT_VERSION}) ; aucune migration correspondante n’est définie.`);
  assert(isIsoUtc(data.dateExport), 'dateExport doit être une date ISO 8601 UTC.');
  assert(isUuid(data.idApp), 'idApp doit être un UUID v4.');

  for (const storeName of ENTITY_STORES) {
    validateRecords(storeName, data[storeName]);
  }
  validateRecords('configuration', [data.configuration]);
  return data;
}
