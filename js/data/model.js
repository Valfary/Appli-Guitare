export const FORMAT_VERSION = 3;
export const ENTITY_STORES = [
  'noeuds',
  'exercices',
  'morceaux',
  'objectifs',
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

function assertNumber(value, label, { integer = false, minimum = 0, maximum = Number.POSITIVE_INFINITY } = {}) {
  assert(typeof value === 'number' && Number.isFinite(value) && value >= minimum
    && value <= maximum
    && (!integer || Number.isInteger(value)),
  `${label} doit être un nombre${integer ? ' entier' : ''} ${
    Number.isFinite(maximum) ? `compris entre ${minimum} et ${maximum}` : `supérieur ou égal à ${minimum}`
  }.`);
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

function assertNullableDateOnly(value, label) {
  if (value === null || value === undefined || value === '') return;
  assert(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value),
    `${label} doit être une date AAAA-MM-JJ ou vide.`);
  const parsed = new Date(`${value}T12:00:00.000Z`);
  assert(Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value,
    `${label} doit être une date calendaire valide.`);
}

function assertNullableString(value, label) {
  if (value !== null && value !== undefined) {
    assertString(value, label, { allowEmpty: true });
  }
}

function validateNode(record) {
  assertString(record.nom, 'noeud.nom');
  assert(record.parentId === null || isUuid(record.parentId), 'noeud.parentId doit être un UUID v4 ou null.');
  assert([1, 2, 3].includes(record.niveau), 'noeud.niveau doit être 1, 2 ou 3.');
  assert(['desactive', 'rare', 'base', 'frequent', 'herite'].includes(record.reglage),
    'noeud.reglage n’est pas une valeur de pondération reconnue.');
  assertNumber(record.ordre, 'noeud.ordre', { integer: true });
  assertNullableString(record.description, 'noeud.description');
  assertNullableString(record.couleur, 'noeud.couleur');
  assert(typeof record.archive === 'boolean', 'noeud.archive doit être un booléen.');
}

function validateExercise(record) {
  assertString(record.nom, 'exercice.nom');
  assert(isUuid(record.familleId), 'exercice.familleId doit être un UUID v4.');
  assertNumber(record.duree, 'exercice.duree', { integer: true, minimum: 2 });
  assert(record.duree <= 10, 'exercice.duree ne peut pas dépasser 10 minutes.');
  assert(typeof record.actif === 'boolean', 'exercice.actif doit être un booléen.');
  assert(typeof record.force === 'boolean', 'exercice.force doit être un booléen.');
  assertNullableDate(record.forceDepuis, 'exercice.forceDepuis', { allowEmpty: true });
  assertNullableInteger(record.tempoCible, 'exercice.tempoCible');
  assertString(record.description, 'exercice.description', { allowEmpty: true });
  assertString(record.consigne, 'exercice.consigne', { allowEmpty: true });
  assertNullableInteger(record.tempoDepart, 'exercice.tempoDepart');
  assertNullableString(record.uniteTempo, 'exercice.uniteTempo');
  assert(Array.isArray(record.tags) && record.tags.every((tag) => typeof tag === 'string'),
    'exercice.tags doit être une liste de textes.');
  assertNullableString(record.lienRessource, 'exercice.lienRessource');
  assertNumber(record.ordre, 'exercice.ordre', { integer: true });
  assert(['import', 'manuel'].includes(record.origine), 'exercice.origine doit être import ou manuel.');
  assertNullableInteger(record.dureeMin, 'exercice.dureeMin');
  assertNullableInteger(record.dureeMax, 'exercice.dureeMax');
  if (record.dureeMin !== null && record.dureeMin !== undefined
    && record.dureeMax !== null && record.dureeMax !== undefined) {
    assert(record.dureeMin <= record.dureeMax, 'exercice.dureeMin ne peut pas dépasser dureeMax.');
  }
  assert(record.exerciceSourceId === null || record.exerciceSourceId === undefined
    || isUuid(record.exerciceSourceId), 'exercice.exerciceSourceId doit être un UUID v4 ou null.');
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
  assertNullableDate(record.prochaineRevision, 'morceau.prochaineRevision', { allowEmpty: true });
  assertNullableInteger(record.intervalle, 'morceau.intervalle');
  if (record.facilite !== null && record.facilite !== undefined) {
    assertNumber(record.facilite, 'morceau.facilite');
  }
  assertNullableString(record.sousStatut, 'morceau.sousStatut');
  assertNullableString(record.tonalite, 'morceau.tonalite');
  assertNullableInteger(record.dureeEstimee, 'morceau.dureeEstimee');
  assertNullableInteger(record.tempoCible, 'morceau.tempoCible');
  assertNullableDateOnly(record.dateDebut, 'morceau.dateDebut');
  assertNullableDateOnly(record.echeance, 'morceau.echeance');
  assert(record.objectifId === null || record.objectifId === undefined || isUuid(record.objectifId),
    'morceau.objectifId doit être un UUID v4 ou null.');
  assertNullableString(record.lienPartition, 'morceau.lienPartition');
  assertNullableString(record.lienEnregistrement, 'morceau.lienEnregistrement');
  assertNullableString(record.notes, 'morceau.notes');
  assertNullableInteger(record.nbRevisions, 'morceau.nbRevisions');
}

function validateObjective(record) {
  assertString(record.nom, 'objectif.nom');
  assertNullableDateOnly(record.date, 'objectif.date');
  assert(['examen', 'concert', 'programme', 'autre'].includes(record.type),
    'objectif.type doit être examen, concert, programme ou autre.');
  assertString(record.notes, 'objectif.notes', { allowEmpty: true });
}

function validateSession(record) {
  assert(isIsoUtc(record.date), 'session.date doit être une date ISO 8601 UTC.');
  assert(['prevue', 'en_cours', 'realisee', 'abandonnee'].includes(record.statut),
    'session.statut n’est pas reconnu.');
  assert(['app', 'manuelle'].includes(record.source), 'session.source n’est pas reconnu.');
  assertNumber(record.dureeCible, 'session.dureeCible');
  assertNumber(record.dureeTotale, 'session.dureeTotale');
  assertNumber(record.dureeReelle, 'session.dureeReelle');
  assertNullableDate(record.heureDebut, 'session.heureDebut', { allowEmpty: true });
  assertNullableDate(record.heureFin, 'session.heureFin', { allowEmpty: true });
  assert(record.configUtilisee === null || record.configUtilisee === undefined
    || (typeof record.configUtilisee === 'object' && !Array.isArray(record.configUtilisee)),
  'session.configUtilisee doit être un objet ou null.');
  assert(record.noteGlobale === null || record.noteGlobale === undefined
    || ['a_revoir', 'difficile', 'correct', 'maitrise'].includes(record.noteGlobale),
  'session.noteGlobale n’est pas une notation reconnue.');
  assertNullableString(record.ressenti, 'session.ressenti');
  assertNullableString(record.commentaire, 'session.commentaire');
  assertNullableString(record.instrument, 'session.instrument');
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
  assert(['terminee', 'passee', 'a_faire', 'interrompue'].includes(record.statut),
    'sequence.statut n’est pas reconnu.');
  assert(record.note === null || record.note === undefined
    || ['a_revoir', 'difficile', 'correct', 'maitrise'].includes(record.note),
  'sequence.note n’est pas une notation reconnue.');
  assertString(record.commentaire, 'sequence.commentaire', { allowEmpty: true });
  assertNullableInteger(record.tempoAtteint, 'sequence.tempoAtteint');
  assert(isIsoUtc(record.date), 'sequence.date doit être une date ISO 8601 UTC.');
  assertNullableInteger(record.tempoUtilise, 'sequence.tempoUtilise');
  assertNullableDate(record.heureDebut, 'sequence.heureDebut', { allowEmpty: true });
  assertNullableDate(record.heureFin, 'sequence.heureFin', { allowEmpty: true });
  assert(['tirage', 'force', 'ajout_manuel', 'remplacement'].includes(record.origine),
    'sequence.origine n’est pas reconnue.');
  if (record.scoreAuTirage !== null && record.scoreAuTirage !== undefined) {
    assertNumber(record.scoreAuTirage, 'sequence.scoreAuTirage');
  }
  assert(record.remplaceeParId === null || record.remplaceeParId === undefined
    || isUuid(record.remplaceeParId), 'sequence.remplaceeParId doit être un UUID v4 ou null.');
}

function validateConfiguration(record) {
  assert(record.versionSchema === FORMAT_VERSION, 'configuration.versionSchema n’est pas pris en charge.');
  assert(isUuid(record.appareilId), 'configuration.appareilId doit être un UUID v4.');
  assertNullableDate(record.dateDernierExport, 'configuration.dateDernierExport');
  assertNullableDate(record.dateDernierImport, 'configuration.dateDernierImport');

  const weights = record.valeursReglages;
  assert(weights && typeof weights === 'object', 'configuration.coefficientsPonderation est manquant.');
  for (const setting of ['desactive', 'rare', 'base', 'frequent']) {
    assertNumber(weights[setting], `configuration.coefficientsPonderation.${setting}`);
  }

  const partsByDuration = record.partsParDuree;
  assert(partsByDuration && typeof partsByDuration === 'object',
    'configuration.partsParDuree est manquant.');
  const configuredDurations = Object.keys(partsByDuration).map(Number);
  assert(configuredDurations.length > 0,
    'configuration.partsParDuree doit contenir au moins une durée.');
  const durations = new Set();
  for (const duration of configuredDurations) {
    assertNumber(duration, 'configuration.durees', { integer: true, minimum: 1 });
    assert(!durations.has(duration), 'configuration.durees ne peut pas contenir de doublon.');
    durations.add(duration);
  }

  for (const duration of durations) {
    const parts = partsByDuration[duration];
    assert(parts && typeof parts === 'object', `configuration.partsParDuree.${duration} est manquant.`);
    for (const part of ['echauffement', 'exercices', 'repertoire']) {
      assertNumber(parts[part], `configuration.partsParDuree.${duration}.${part}`);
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
  assertNumber(record.dureeMaxExercice, 'configuration.dureeMaxExercice', {
    integer: true,
    minimum: 2,
    maximum: 10
  });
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
  assertNumber(record.rappelSauvegardeJours, 'configuration.rappelSauvegardeJours', {
    integer: true,
    minimum: 1
  });
  assert(['proportionnel', 'ordre', 'aleatoire'].includes(record.ordreTirageSousCategories),
    'configuration.ordreTirageSousCategories n’est pas reconnu.');
  assert(record.echelleNotes && typeof record.echelleNotes === 'object',
    'configuration.echelleNotes est manquant.');
  for (const rating of ['a_revoir', 'difficile', 'correct', 'maitrise']) {
    assertString(record.echelleNotes[rating], `configuration.echelleNotes.${rating}`);
  }
}

const validators = {
  noeuds: validateNode,
  exercices: validateExercise,
  morceaux: validatePiece,
  objectifs: validateObjective,
  sessions: validateSession,
  sequences: validateSequence,
  configuration: validateConfiguration
};

export function withSchemaDefaults(storeName, record) {
  switch (storeName) {
    case 'noeuds':
      return {
        description: '',
        couleur: null,
        archive: false,
        ...record
      };
    case 'exercices':
      return {
        description: '',
        consigne: record.description ?? '',
        tempoDepart: null,
        uniteTempo: '',
        tags: [],
        lienRessource: '',
        ordre: 0,
        origine: 'manuel',
        dureeMin: null,
        dureeMax: null,
        exerciceSourceId: null,
        ...record
      };
    case 'morceaux':
      return {
        sousStatut: '',
        tonalite: '',
        dureeEstimee: null,
        tempoCible: null,
        dateDebut: '',
        echeance: '',
        objectifId: null,
        lienPartition: '',
        lienEnregistrement: '',
        notes: '',
        prochaineRevision: null,
        nbRevisions: 0,
        ...record
      };
    case 'objectifs':
      return {
        date: '',
        type: 'autre',
        notes: '',
        ...record
      };
    case 'sessions':
      return {
        heureDebut: null,
        heureFin: null,
        dureeReelle: record.dureeTotale ?? 0,
        dureeTotale: record.dureeReelle ?? 0,
        configUtilisee: null,
        noteGlobale: null,
        ressenti: null,
        commentaire: '',
        instrument: '',
        ...record
      };
    case 'sequences':
      return {
        tempoUtilise: null,
        heureDebut: null,
        heureFin: null,
        origine: 'tirage',
        scoreAuTirage: null,
        remplaceeParId: null,
        ...record
      };
    case 'configuration': {
      const partsParDuree = record.partsParDuree ?? record.parts;
      const valeursReglages = record.valeursReglages ?? record.coefficientsPonderation;
      const normalized = {
        ...record,
        versionSchema: FORMAT_VERSION,
        appareilId: record.appareilId ?? createUuid(),
        dateDernierExport: record.dateDernierExport ?? record.derniereSauvegarde ?? null,
        dateDernierImport: record.dateDernierImport ?? null,
        dureeMaxExercice: record.dureeMaxExercice ?? 5,
        partsParDuree,
        valeursReglages,
        ordreTirageSousCategories: record.ordreTirageSousCategories ?? 'proportionnel',
        echelleNotes: {
          a_revoir: 'À revoir',
          difficile: 'Difficile',
          correct: 'Correct',
          maitrise: 'Maîtrisé',
          ...record.echelleNotes
        },
      };
      delete normalized.versionFormat;
      delete normalized.coefficientsPonderation;
      delete normalized.durees;
      delete normalized.parts;
      delete normalized.derniereSauvegarde;
      return normalized;
    }
    default:
      throw new TypeError(`Type d’entité inconnu : ${storeName}.`);
  }
}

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
  const sourceVersion = data.versionSchema ?? data.versionFormat;
  assert(Number.isInteger(sourceVersion), 'versionSchema doit être un nombre entier.');
  assert(sourceVersion <= FORMAT_VERSION,
    `Ce fichier utilise le format ${sourceVersion}, plus récent que celui de l’application (${FORMAT_VERSION}).`);
  assert(sourceVersion >= 1,
    `Le format ${sourceVersion} est antérieur au premier format pris en charge ; aucune migration correspondante n’est définie.`);
  const exportDate = data.dateExport;
  const deviceId = data.appareilId ?? data.idApp;
  assert(isIsoUtc(exportDate), 'dateExport doit être une date ISO 8601 UTC.');
  assert(isUuid(deviceId), 'appareilId doit être un UUID v4.');

  const normalized = {
    ...data,
    versionSchema: FORMAT_VERSION,
    appareilId: deviceId,
    objectifs: data.objectifs ?? [],
    configuration: {
      ...withSchemaDefaults('configuration', data.configuration),
      appareilId: deviceId
    }
  };
  delete normalized.versionFormat;
  delete normalized.idApp;
  for (const storeName of ENTITY_STORES) {
    const records = normalized[storeName] ?? [];
    assert(Array.isArray(records), `${storeName} doit être une liste.`);
    normalized[storeName] = records.map((record) => withSchemaDefaults(storeName, record));
    validateRecords(storeName, normalized[storeName]);
  }
  validateRecords('configuration', [normalized.configuration]);
  const objectiveIds = new Set(normalized.objectifs.map((objective) => objective.id));
  for (const piece of normalized.morceaux) {
    assert(piece.objectifId === null || objectiveIds.has(piece.objectifId),
      `L’objectif du morceau « ${piece.titre} » est absent du fichier.`);
  }
  return normalized;
}
