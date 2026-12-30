export function createSessionRecords(draft, {
  idFactory,
  timestamp,
  configuration = {}
}) {
  const sessionId = idFactory();
  const session = {
    id: sessionId,
    date: timestamp,
    statut: 'en_cours',
    source: 'app',
    dureeCible: draft.dureeCible,
    dureeTotale: 0,
    dureeReelle: 0,
    heureDebut: timestamp,
    heureFin: null,
    configUtilisee: {
      versionSchema: configuration.versionSchema ?? null,
      partsParDuree: {
        [draft.dureeCible]: Object.fromEntries(
          Object.entries(draft.parts ?? {}).map(([part, values]) => [part, values.cible])
        )
      },
      dureeMaxExercice: configuration.dureeMaxExercice ?? 5,
      plafondFamille: configuration.plafondFamille ?? null,
      valeursReglages: configuration.valeursReglages ?? null
    },
    noteGlobale: null,
    ressenti: null,
    commentaire: '',
    instrument: '',
    dateModif: timestamp,
    supprime: false
  };
  const sequences = draft.sequences.map((sequence, index) => ({
    id: idFactory(),
    sessionId,
    type: sequence.type,
    ...(sequence.type === 'exercice'
      ? { exerciceId: sequence.exerciceId }
      : { morceauId: sequence.morceauId }),
    partie: sequence.partie,
    ordre: index,
    dureePrevue: sequence.dureePrevue,
    dureeReelle: 0,
    statut: 'a_faire',
    heureDebut: null,
    heureFin: null,
    origine: sequence.force ? 'force' : sequence.origine ?? 'tirage',
    scoreAuTirage: sequence.scoreAuTirage ?? null,
    remplaceeParId: sequence.remplaceeParId ?? null,
    note: null,
    commentaire: '',
    tempoAtteint: null,
    date: timestamp,
    dateModif: timestamp,
    supprime: false
  }));
  return { session, sequences };
}

export function recordSequenceResult({
  session,
  sequences,
  sequenceId,
  status,
  result = {},
  library,
  timestamp
}) {
  if (!['terminee', 'passee'].includes(status)) {
    throw new RangeError('Le résultat doit être terminé ou passé.');
  }
  const current = sequences.find((sequence) => sequence.id === sequenceId);
  if (!current || current.statut !== 'a_faire') {
    throw new Error('Cette séquence n’est plus en attente.');
  }

  if (status === 'terminee') {
    if (!Number.isInteger(result.dureeReelle) || result.dureeReelle < 0) {
      throw new RangeError('La durée réelle doit être un nombre entier positif ou nul.');
    }
    if (result.note !== null && result.note !== undefined
      && !['a_revoir', 'difficile', 'correct', 'maitrise'].includes(result.note)) {
      throw new RangeError('La notation de la séquence n’est pas reconnue.');
    }
    if (result.tempoAtteint !== null && result.tempoAtteint !== undefined
      && (!Number.isInteger(result.tempoAtteint) || result.tempoAtteint < 1)) {
      throw new RangeError('Le tempo atteint doit être un entier supérieur à 0.');
    }
    if (typeof result.commentaire !== 'string') {
      throw new TypeError('Le commentaire de la séquence doit être un texte.');
    }
  }

  const updatedSequence = {
    ...current,
    statut: status,
    dureeReelle: status === 'terminee' ? result.dureeReelle : 0,
    note: status === 'terminee' ? result.note ?? null : null,
    commentaire: status === 'terminee' ? result.commentaire : '',
    tempoAtteint: status === 'terminee' ? result.tempoAtteint ?? null : null,
    dateModif: timestamp
  };
  const updatedSequences = sequences.map((sequence) =>
    sequence.id === sequenceId ? updatedSequence : sequence);
  const completed = updatedSequences.every((sequence) => sequence.statut !== 'a_faire');
  const durationTotal = updatedSequences.reduce((total, sequence) =>
    total + (sequence.statut === 'terminee' ? sequence.dureeReelle : 0), 0);
  const updatedSession = {
    ...session,
    statut: completed ? 'realisee' : 'en_cours',
    dureeTotale: durationTotal,
    dureeReelle: durationTotal,
    heureFin: completed ? timestamp : null,
    dateModif: timestamp
  };
  let relatedRecord = null;

  if (status === 'terminee') {
    const storeName = current.type === 'exercice' ? 'exercices' : 'morceaux';
    const itemId = current.type === 'exercice' ? current.exerciceId : current.morceauId;
    const record = library[storeName].find((item) => item.id === itemId);
    if (!record) throw new Error('L’élément de bibliothèque de cette séquence est introuvable.');
    const forced = updatedSequence.note === 'a_revoir';
    relatedRecord = {
      storeName,
      record: {
        ...record,
        force: forced,
        forceDepuis: forced ? timestamp : '',
        dateModif: timestamp
      }
    };
  }

  return {
    session: updatedSession,
    sequence: updatedSequence,
    sequences: updatedSequences,
    relatedRecord
  };
}
