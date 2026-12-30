function assertSessionDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new TypeError('Saisissez une date valide.');
  }
  const parsed = new Date(`${value}T12:00:00.000Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new TypeError('Saisissez une date valide.');
  }
}

function assertDuration(value) {
  if (!Number.isInteger(value) || value <= 0) {
    throw new RangeError('La durée totale doit être un nombre entier supérieur à 0.');
  }
}

export function createManualSession({ date, dureeTotale, details = [], idFactory, timestamp }) {
  assertSessionDate(date);
  assertDuration(dureeTotale);
  if (!Array.isArray(details)) throw new TypeError('Les détails doivent être une liste.');

  const sessionId = idFactory();
  const sessionDate = new Date(`${date}T12:00:00.000Z`).toISOString();
  const session = {
    id: sessionId,
    date: sessionDate,
    statut: 'realisee',
    source: 'manuelle',
    dureeCible: dureeTotale,
    dureeTotale,
    dureeReelle: dureeTotale,
    heureDebut: null,
    heureFin: null,
    configUtilisee: null,
    noteGlobale: null,
    ressenti: null,
    commentaire: '',
    instrument: '',
    dateModif: timestamp,
    supprime: false
  };
  const sequences = details.map((detail, index) => {
    if (!['exercice', 'morceau'].includes(detail.type)) {
      throw new TypeError('Le type de séquence manuelle n’est pas reconnu.');
    }
    if (!Number.isInteger(detail.dureeReelle) || detail.dureeReelle < 0) {
      throw new RangeError('La durée d’une séquence doit être un entier positif ou nul.');
    }
    if (detail.note && !['a_revoir', 'difficile', 'correct', 'maitrise'].includes(detail.note)) {
      throw new TypeError('La notation de séquence n’est pas reconnue.');
    }
    if (typeof detail.commentaire !== 'string') {
      throw new TypeError('Le commentaire de séquence doit être un texte.');
    }
    if (detail.tempoAtteint !== null && detail.tempoAtteint !== undefined
      && (!Number.isInteger(detail.tempoAtteint) || detail.tempoAtteint < 1)) {
      throw new RangeError('Le tempo atteint doit être un entier supérieur à 0.');
    }

    return {
      id: idFactory(),
      sessionId,
      type: detail.type,
      ...(detail.type === 'exercice'
        ? { exerciceId: detail.itemId }
        : { morceauId: detail.itemId }),
      partie: detail.partie ?? (detail.type === 'exercice' ? 'exercices' : 'repertoire'),
      ordre: index,
      dureePrevue: detail.dureeReelle,
      dureeReelle: detail.dureeReelle,
      statut: 'terminee',
      note: detail.note ?? null,
      commentaire: detail.commentaire,
      tempoAtteint: detail.tempoAtteint ?? null,
      date: sessionDate,
      dateModif: timestamp,
      supprime: false
    };
  });
  return { session, sequences };
}

export function updateHistorySession(session, { date, dureeTotale, timestamp }) {
  assertSessionDate(date);
  assertDuration(dureeTotale);
  return {
    ...session,
    date: new Date(`${date}T12:00:00.000Z`).toISOString(),
    dureeCible: dureeTotale,
    dureeTotale,
    dureeReelle: dureeTotale,
    dateModif: timestamp
  };
}

export function softDeleteSession(session, sequences, timestamp) {
  if (session.supprime) throw new Error('Cette séance est déjà supprimée.');
  return {
    session: { ...session, supprime: true, dateModif: timestamp },
    sequences: sequences.map((sequence) => ({
      ...sequence,
      supprime: true,
      dateModif: timestamp
    }))
  };
}
