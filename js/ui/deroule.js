import { latestFeedback } from './sequence-feedback.js';

const NOTES = [
  ['a_revoir', 'À revoir'],
  ['difficile', 'Difficile'],
  ['correct', 'Correct'],
  ['maitrise', 'Maîtrisé']
];

const NOTE_LABELS = Object.fromEntries(NOTES.filter(([value]) => value));

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label, action, primary = false) {
  const node = element('button', `library-button${primary ? ' library-button-primary' : ''}`, label);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}

function recordFor(sequence, library) {
  return sequence.type === 'exercice'
    ? library.exercices.find((item) => item.id === sequence.exerciceId)
    : library.morceaux.find((item) => item.id === sequence.morceauId);
}

function titleFor(sequence, library) {
  const record = recordFor(sequence, library);
  return sequence.type === 'exercice'
    ? record?.nom ?? 'Exercice indisponible'
    : record?.titre ?? 'Morceau indisponible';
}

function familyNameFor(sequence, library) {
  if (sequence.type !== 'exercice') return '';
  const exercise = recordFor(sequence, library);
  const family = library.noeuds.find((node) => node.id === exercise?.familleId);
  return family?.nom ?? '';
}

function renderRecap(session, sequences, library, onBackToGenerate) {
  const screen = element('section', 'screen run-screen');
  screen.append(
    element('h1', '', 'Séance terminée'),
    element('p', '', `Durée réelle : ${session.dureeTotale} min · Durée choisie : ${session.dureeCible} min`)
  );
  const results = element('ol', 'run-recap-list');
  for (const sequence of sequences) {
    const item = element('li', 'run-recap-item');
    const details = sequence.statut === 'terminee'
      ? `${sequence.dureeReelle} min${sequence.note ? ` · ${NOTE_LABELS[sequence.note]}` : ''}`
      : 'Passée';
    item.append(
      element('strong', '', titleFor(sequence, library)),
      element('span', '', details)
    );
    results.append(item);
  }
  screen.append(results, button('Retour à Générer', onBackToGenerate, true));
  return screen;
}

export function render({
  session,
  sequences: sessionSequences,
  library,
  history,
  wakeLockStatus,
  onComplete,
  onPass,
  onBackToGenerate
}) {
  const sequences = [...sessionSequences].sort((a, b) => a.ordre - b.ordre);
  if (session.statut === 'realisee') {
    return renderRecap(session, sequences, library, onBackToGenerate);
  }

  const currentIndex = sequences.findIndex((sequence) => sequence.statut === 'a_faire');
  if (currentIndex < 0) {
    return renderRecap(session, sequences, library, onBackToGenerate);
  }

  const sequence = sequences[currentIndex];
  const screen = element('section', 'screen run-screen');
  const name = titleFor(sequence, library);
  const familyName = familyNameFor(sequence, library);
  const textSizeToggle = button('Gros caractères', () => {
    const enlarged = screen.classList.toggle('run-screen-large');
    textSizeToggle.textContent = enlarged ? 'Texte normal' : 'Gros caractères';
    textSizeToggle.setAttribute('aria-pressed', String(enlarged));
  });
  textSizeToggle.setAttribute('aria-pressed', 'false');
  screen.append(
    element('h1', '', 'Déroulé de la séance'),
    textSizeToggle,
    element('p', 'run-progress', `Séquence ${currentIndex + 1} sur ${sequences.length}`),
    element('h2', 'run-sequence-title', name)
  );
  if (familyName) screen.append(element('p', 'run-sequence-family', familyName));
  screen.append(element('p', 'run-planned-duration', `Durée prévue : ${sequence.dureePrevue} min`));

  const previous = latestFeedback(sequence, history);
  if (previous) {
    screen.append(element('p', 'run-previous-feedback', `Dernière réalisation : ${previous}`));
  }

  const form = element('div', 'run-feedback-form');
  let selectedNote = null;
  const noteGroup = document.createElement('fieldset');
  noteGroup.className = 'run-rating-field';
  const noteLegend = document.createElement('legend');
  noteLegend.textContent = 'Notation (facultative)';
  noteGroup.append(noteLegend);
  const noteOptions = element('div', 'run-rating-options');
  for (const [value, label] of NOTES) {
    const option = button(label, () => {
      selectedNote = selectedNote === value ? null : value;
      for (const ratingButton of noteOptions.querySelectorAll('button')) {
        ratingButton.setAttribute('aria-pressed', String(ratingButton.dataset.note === selectedNote));
      }
    });
    option.dataset.note = value;
    option.setAttribute('aria-pressed', 'false');
    noteOptions.append(option);
  }
  noteGroup.append(noteOptions);

  const commentLabel = element('label', 'library-field');
  commentLabel.append(element('span', '', 'Commentaire (facultatif)'));
  const comment = document.createElement('textarea');
  comment.rows = 3;
  comment.setAttribute('aria-label', 'Commentaire de la séquence');
  commentLabel.append(comment);

  const tempoLabel = element('label', 'library-field run-number-field');
  const tempoHeading = element('span', 'run-tempo-heading');
  const tempoRecord = recordFor(sequence, library);
  const targetTempo = tempoRecord?.tempoCible;
  const targetUnit = sequence.type === 'exercice' ? tempoRecord?.uniteTempo : '';
  tempoHeading.append(
    element('span', '', 'Tempo atteint (facultatif)'),
    element('span', 'run-tempo-target',
      targetTempo === null || targetTempo === undefined
        ? 'Cible : non définie'
        : targetUnit ? `Cible : ${targetTempo} ${targetUnit}/min` : `Cible : ${targetTempo} BPM`)
  );
  tempoLabel.append(tempoHeading);
  const tempo = document.createElement('input');
  tempo.type = 'number';
  tempo.min = '1';
  tempo.step = '1';
  tempo.inputMode = 'numeric';
  tempo.setAttribute('aria-label', 'Tempo atteint');
  tempoLabel.append(tempo);

  const durationLabel = element('label', 'library-field run-number-field');
  durationLabel.append(element('span', '', 'Durée réelle (min)'));
  const duration = document.createElement('input');
  duration.type = 'number';
  duration.min = '0';
  duration.step = '1';
  duration.inputMode = 'numeric';
  duration.value = String(sequence.dureePrevue);
  duration.required = true;
  duration.setAttribute('aria-label', 'Durée réelle en minutes');
  durationLabel.append(duration);
  form.append(noteGroup, commentLabel, tempoLabel, durationLabel);
  screen.append(form);

  const timerNotice = element('p', 'run-v2-notice',
    'Minuteur et métronome : prévus pour une version ultérieure.');
  const wakeLock = element('p', 'run-wake-lock', wakeLockStatus);
  const status = element('p', 'run-status');
  status.setAttribute('aria-live', 'polite');
  screen.append(timerNotice, wakeLock, status);

  const actions = element('div', 'run-actions');
  const finish = button('Terminer', async () => {
    const actualDuration = Number(duration.value);
    if (!duration.value || !Number.isInteger(actualDuration) || actualDuration < 0) {
      duration.setCustomValidity('Saisissez une durée réelle entière, égale ou supérieure à 0.');
      duration.reportValidity();
      return;
    }
    duration.setCustomValidity('');
    const tempoValue = tempo.value ? Number(tempo.value) : null;
    if (tempoValue !== null && (!Number.isInteger(tempoValue) || tempoValue < 1)) {
      tempo.setCustomValidity('Saisissez un tempo entier supérieur à 0.');
      tempo.reportValidity();
      return;
    }
    tempo.setCustomValidity('');
    await runAction(async () => onComplete(sequence, {
      dureeReelle: actualDuration,
      note: selectedNote,
      commentaire: comment.value,
      tempoAtteint: tempoValue
    }));
  }, true);
  const pass = button('Passer', async () => {
    await runAction(() => onPass(sequence));
  });
  const leave = button('Quitter le déroulé', onBackToGenerate);
  actions.append(finish, pass, leave);
  screen.append(actions);

  let busy = false;
  async function runAction(action) {
    if (busy) return;
    busy = true;
    finish.disabled = true;
    pass.disabled = true;
    leave.disabled = true;
    status.textContent = 'Enregistrement…';
    try {
      await action();
    } catch (error) {
      busy = false;
      finish.disabled = false;
      pass.disabled = false;
      leave.disabled = false;
      status.textContent = `L’enregistrement a échoué : ${error.message}`;
      console.error('L’enregistrement de la séquence a échoué.', error);
    }
  }

  return screen;
}
