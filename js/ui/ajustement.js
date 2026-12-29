import {
  addExercise,
  addPiece,
  changeSequenceDuration,
  moveSequence,
  removeSequence,
  replaceExercise,
  replacePiece
} from '../logic/ajustement.js';
import { getEligibleExercises, getExercisePart } from '../logic/session.js';

const PARTS = [
  ['echauffement', 'Échauffement'],
  ['exercices', 'Technique'],
  ['repertoire', 'Répertoire']
];

const NOTE_LABELS = {
  a_revoir: 'À revoir',
  difficile: 'Difficile',
  correct: 'Correct',
  maitrise: 'Maîtrisé'
};

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function actionButton(label, action, { primary = false, disabled = false } = {}) {
  const button = element('button', `library-button${primary ? ' library-button-primary' : ''}`, label);
  button.type = 'button';
  button.disabled = disabled;
  button.addEventListener('click', action);
  return button;
}

function latestFeedback(sequence, history) {
  const matching = (history?.sequences ?? [])
    .filter((item) => !item.supprime
      && item.statut === 'terminee'
      && (sequence.type === 'exercice'
        ? item.type === 'exercice' && item.exerciceId === sequence.exerciceId
        : item.type === 'morceau' && item.morceauId === sequence.morceauId))
    .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));
  const last = matching[0];
  if (!last) return null;
  const details = [];
  if (last.note) details.push(NOTE_LABELS[last.note] ?? last.note);
  if (last.commentaire?.trim()) details.push(last.commentaire.trim());
  if (last.tempoAtteint !== null && last.tempoAtteint !== undefined) {
    details.push(`tempo ${last.tempoAtteint}`);
  }
  return details.length ? details.join(' · ') : 'Aucun commentaire à la dernière réalisation.';
}

function sequenceCard(sequence, index, sequences, {
  library,
  history,
  session,
  configuration,
  onChange,
  onError,
  onForceChange,
  hasReplacement,
  hasPieceReplacement
}) {
  const card = element('article', 'adjustment-sequence');
  const heading = element('div', 'adjustment-sequence-heading');
  const title = element('strong', 'adjustment-sequence-title', sequence.nom);
  heading.append(title);
  if (sequence.force) {
    heading.append(element('span', 'library-type library-forced', 'Forcé · à revoir'));
  }
  card.append(heading);

  const detail = sequence.familleNom
    ? `${sequence.familleNom}${sequence.explication ? ` · ${sequence.explication}` : ''}`
    : sequence.explication || '';
  if (detail) card.append(element('p', 'adjustment-sequence-detail', detail));

  const feedback = latestFeedback(sequence, history);
  if (feedback) {
    card.append(element('p', 'adjustment-feedback', `Dernière réalisation : ${feedback}`));
  }

  const controls = element('div', 'adjustment-controls');
  const durationLabel = element('label', 'library-field adjustment-duration');
  durationLabel.append(element('span', '', 'Durée (min)'));
  const duration = document.createElement('input');
  duration.type = 'number';
  duration.min = '1';
  duration.step = '1';
  duration.value = String(sequence.dureePrevue);
  duration.setAttribute('aria-label', `Durée de ${sequence.nom} en minutes`);
  duration.addEventListener('change', () => {
    try {
      onChange(changeSequenceDuration(session, sequence.id, Number(duration.value)));
    } catch (error) {
      onError(error);
    }
  });
  durationLabel.append(duration);
  controls.append(
    durationLabel,
    actionButton('Monter', () => onChange(moveSequence(session, sequence.id, -1)), {
      disabled: index === 0,
    }),
    actionButton('Descendre', () => onChange(moveSequence(session, sequence.id, 1)), {
      disabled: index === sequences.length - 1,
    }),
    actionButton('Retirer', () => onChange(removeSequence(session, sequence.id)))
  );
  card.append(controls);

  const actions = element('div', 'library-actions adjustment-actions');
  if (sequence.type === 'exercice') {
    actions.append(
      actionButton('Autre de la même famille', () => onChange(replaceExercise(
        session, sequence.id, 'famille', library, configuration
      )), { disabled: !hasReplacement(sequence, 'famille') }),
      actionButton('Autre de la sous-catégorie', () => onChange(replaceExercise(
        session, sequence.id, 'sous-categorie', library, configuration
      )), { disabled: !hasReplacement(sequence, 'sous-categorie') })
    );
  } else {
    actions.append(actionButton('Changer de morceau', () => onChange(replacePiece(
      session, sequence.id, library.morceaux, history
    )), { disabled: !hasPieceReplacement(sequence) }));
  }

  const record = sequence.type === 'exercice'
    ? library.exercices.find((item) => item.id === sequence.exerciceId)
    : library.morceaux.find((item) => item.id === sequence.morceauId);
  if (record) {
    actions.append(actionButton(
      sequence.force ? 'Retirer le forçage' : 'Forcer pour la prochaine séance',
      async () => {
        try {
          await onForceChange(sequence.type, record.id, !sequence.force);
          onChange({
            ...session,
            sequences: session.sequences.map((item) => item.id === sequence.id
              ? {
                ...item,
                force: !sequence.force,
                explication: sequence.force
                  ? 'Forçage retiré pour la prochaine séance'
                  : 'Forcé (à revoir)'
              }
              : item)
          });
        } catch (error) {
          onError(error);
        }
      }
    ));
  }
  card.append(actions);
  return card;
}

export function render({ session: initialSession, library, history, configuration, onBack, onForceChange }) {
  const screen = element('section', 'screen adjustment-screen');
  let session = initialSession;
  let feedback;

  function update(nextSession) {
    session = nextSession;
    renderScreen();
  }

  function showError(error) {
    feedback = error.message;
    renderScreen();
  }

  function hasReplacement(sequence, scope) {
    const used = new Set(session.sequences
      .filter((item) => item.type === 'exercice' && item.id !== sequence.id)
      .map((item) => item.exerciceId));
    const current = library.exercices.find((item) => item.id === sequence.exerciceId);
    const family = library.noeuds.find((node) => node.id === current?.familleId);
    const subcategory = library.noeuds.find((node) => node.id === family?.parentId);
    return getEligibleExercises(library, configuration, { includeDisabled: true }).some((item) => {
      if (used.has(item.id) || item.id === sequence.exerciceId) return false;
      if (scope === 'famille') return item.familleId === current?.familleId;
      const candidateFamily = library.noeuds.find((node) => node.id === item.familleId);
      return candidateFamily?.parentId === subcategory?.id
        && getExercisePart(item.familleId, library.noeuds, configuration) === sequence.partie;
    });
  }

  function hasPieceReplacement(sequence) {
    return library.morceaux.some((piece) => !piece.supprime
      && (piece.force || piece.statut === 'en_cours')
      && piece.id !== sequence.morceauId
      && !session.sequences.some((item) => item.type === 'morceau'
        && item.id !== sequence.id && item.morceauId === piece.id));
  }

  function card(sequence, index, partSequences) {
    return sequenceCard(sequence, index, partSequences, {
      library,
      history,
      session,
      configuration,
      onChange: update,
      onError: showError,
      onForceChange,
      hasReplacement,
      hasPieceReplacement
    });
  }

  function addControls(part) {
    const area = element('div', 'adjustment-add');
    const usedExercises = new Set(session.sequences
      .filter((item) => item.type === 'exercice')
      .map((item) => item.exerciceId));
    const usedPieces = new Set(session.sequences
      .filter((item) => item.type === 'morceau')
      .map((item) => item.morceauId));

    if (part !== 'repertoire') {
      const exercises = getEligibleExercises(library, configuration, { includeDisabled: true })
        .filter((exercise) => !usedExercises.has(exercise.id)
          && getExercisePart(exercise.familleId, library.noeuds, configuration) === part);
      const form = element('div', 'adjustment-add-row');
      const select = document.createElement('select');
      select.className = 'adjustment-select';
      select.setAttribute('aria-label', 'Choisir un exercice à ajouter');
      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = exercises.length ? 'Ajouter un exercice…' : 'Aucun exercice disponible';
      select.append(placeholder);
      for (const exercise of exercises) {
        const family = library.noeuds.find((node) => node.id === exercise.familleId);
        const option = document.createElement('option');
        option.value = exercise.id;
        option.textContent = `${exercise.nom} · ${family?.nom ?? ''} · ${exercise.duree} min`;
        select.append(option);
      }
      form.append(select, actionButton('Ajouter', () => {
        const exercise = exercises.find((item) => item.id === select.value);
        if (!exercise) return;
        try {
          update(addExercise(session, exercise, library, configuration));
        } catch (error) {
          showError(error);
        }
      }, { disabled: exercises.length === 0 }));
      area.append(form);
    } else {
      const pieces = library.morceaux.filter((piece) => !piece.supprime && !usedPieces.has(piece.id));
      const form = element('div', 'adjustment-add-row');
      const select = document.createElement('select');
      select.className = 'adjustment-select';
      select.setAttribute('aria-label', 'Choisir un morceau à ajouter');
      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = pieces.length ? 'Ajouter un morceau…' : 'Aucun morceau disponible';
      select.append(placeholder);
      for (const piece of pieces) {
        const option = document.createElement('option');
        option.value = piece.id;
        option.textContent = `${piece.titre} · ${piece.statut}`;
        select.append(option);
      }
      form.append(select, actionButton('Ajouter', () => {
        const piece = pieces.find((item) => item.id === select.value);
        if (!piece) return;
        const remaining = session.parts.repertoire.cible - session.parts.repertoire.total;
        try {
          update(addPiece(session, piece, Math.min(30, Math.max(1, remaining || 30))));
        } catch (error) {
          showError(error);
        }
      }, { disabled: pieces.length === 0 }));
      area.append(form);
    }
    return area;
  }

  function renderScreen() {
    const heading = element('h1', '', 'Ajuster la séance');
    const intro = element('p', '', 'Cette séance est un brouillon : elle n’est pas encore enregistrée.');
    const total = element('div', 'adjustment-total');
    const difference = session.dureeTotale - session.dureeCible;
    const sign = difference > 0 ? '+' : '';
    total.append(
      element('strong', '', `Total : ${session.dureeTotale} min`),
      element('span', '', `Durée choisie : ${session.dureeCible} min · Écart : ${sign}${difference} min`)
    );
    const sections = PARTS.map(([part, label]) => {
      const partSequences = session.sequences.filter((sequence) => sequence.partie === part);
      const partSection = element('section', 'adjustment-part');
      const partHeading = element('div', 'adjustment-part-heading');
      partHeading.append(
        element('h2', '', label),
        element('span', '', `${session.parts[part].total} / ${session.parts[part].cible} min`)
      );
      partSection.append(partHeading);
      if (partSequences.length === 0) {
        partSection.append(element('p', 'library-empty', 'Aucune séquence dans cette partie.'));
      } else {
        const list = element('ol', 'adjustment-list');
        partSequences.forEach((sequence, index) => {
          const item = document.createElement('li');
          item.append(card(sequence, index, partSequences));
          list.append(item);
        });
        partSection.append(list);
      }
      const addHeading = element('h3', 'adjustment-add-heading', 'Ajouter depuis la bibliothèque');
      partSection.append(addHeading, addControls(part));
      return partSection;
    });

    const underfilled = PARTS.some(([part]) =>
      session.parts[part].total < session.parts[part].cible - configuration.tolerance);
    const warning = underfilled
      ? element('p', 'library-feedback', 'La bibliothèque ne permet pas de remplir toutes les parts à ±1 min. Ajoutez des exercices ou complétez le répertoire.')
      : null;
    const notice = feedback ? element('p', 'library-feedback library-feedback-error', feedback) : null;
    const footer = element('div', 'adjustment-footer');
    footer.append(
      actionButton('Retour', onBack),
      actionButton('Commencer', () => {
        feedback = 'Le déroulé et l’enregistrement seront disponibles à l’étape 5. Ce brouillon n’a pas été enregistré.';
        renderScreen();
      }, { primary: true })
    );
    screen.replaceChildren(
      heading,
      intro,
      total,
      ...(warning ? [warning] : []),
      ...(notice ? [notice] : []),
      ...sections,
      footer
    );
  }

  renderScreen();
  return screen;
}
