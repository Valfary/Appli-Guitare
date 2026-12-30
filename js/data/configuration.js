import { createUuid } from './model.js';

export function createDefaultConfiguration(dateModif = new Date().toISOString()) {
  const coefficientsPonderation = {
    desactive: 0,
    rare: 0.3,
    base: 1,
    frequent: 3
  };
  const parts = {
    20: { echauffement: 5, exercices: 10, repertoire: 5 },
    30: { echauffement: 5, exercices: 15, repertoire: 10 },
    45: { echauffement: 10, exercices: 15, repertoire: 20 },
    60: { echauffement: 10, exercices: 20, repertoire: 30 },
    90: { echauffement: 10, exercices: 30, repertoire: 50 }
  };
  return {
    id: createUuid(),
    versionSchema: 3,
    appareilId: createUuid(),
    dateDernierExport: null,
    dateDernierImport: null,
    valeursReglages: { ...coefficientsPonderation },
    partsParDuree: Object.fromEntries(Object.entries(parts)
      .map(([duration, values]) => [duration, { ...values }])),
    categoriesParPartie: {
      echauffement: null,
      exercices: null,
      repertoire: null
    },
    plafondFamille: 10,
    tolerance: 1,
    facteursNotation: {
      a_revoir: 4,
      difficile: 3,
      correct: 1.5,
      maitrise: 0.7,
      sans_note: 1
    },
    facteurAnciennete: {
      joursParIncrement: 14,
      plafond: 3
    },
    ordreTirageSousCategories: 'proportionnel',
    echelleNotes: {
      a_revoir: 'À revoir',
      difficile: 'Difficile',
      correct: 'Correct',
      maitrise: 'Maîtrisé'
    },
    rappelSauvegardeJours: 7,
    dureeMaxExercice: 5,
    dateModif,
    supprime: false
  };
}
