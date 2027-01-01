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

function familyPathFor(sequence, library) {
  if (sequence.type !== 'exercice') return '';
  const exercise = recordFor(sequence, library);
  const family = library.noeuds.find((node) => node.id === exercise?.familleId);
  const subcategory = library.noeuds.find((node) => node.id === family?.parentId);
  return [subcategory?.nom, family?.nom].filter(Boolean).join(' / ');
}

function renderPartition(exercise, name) {
  const section = element('section', 'run-partition');
  section.append(element('h3', '', 'Partition'));
  const content = element('div', 'run-partition-content');
  const resource = exercise?.lienRessource?.trim();

  if (!resource) {
    content.append(element('p', 'run-partition-message',
      'Aucune image de partition associée à cet exercice.'));
    section.append(content);
    return section;
  }

  let imageUrl;
  try {
    const url = new URL(resource, window.location.href);
    if (!['http:', 'https:'].includes(url.protocol)
      || (window.location.protocol === 'https:' && url.protocol !== 'https:')) {
      throw new TypeError('Le lien doit utiliser HTTPS.');
    }
    if (url.hostname === 'drive.google.com') {
      const pathMatch = url.pathname.match(/^\/file\/d\/([^/]+)/);
      const fileId = pathMatch?.[1] ?? url.searchParams.get('id');
      if (fileId && /^[A-Za-z0-9_-]+$/.test(fileId)) {
        const previewUrl = `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/preview`;
        const message = element('p', 'run-partition-message',
          'Aperçu Drive intégré. Si le lecteur ne s’affiche pas, vérifiez l’accès au compte ou ouvrez le fichier dans Drive.');
        const frame = document.createElement('iframe');
        frame.className = 'run-partition-frame';
        frame.title = `Aperçu de la partition de ${name} dans Google Drive`;
        frame.loading = 'lazy';
        frame.src = previewUrl;
        const link = element('a', 'run-partition-open-link', 'Ouvrir dans Google Drive');
        link.href = url.href;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        content.append(message, frame, link);
        section.append(content);
        return section;
      }
    }
    imageUrl = url.href;
  } catch {
    content.append(element('p', 'run-partition-message',
      'Le lien de partition doit être une URL HTTPS valide.'));
    section.append(content);
    return section;
  }

  const message = element('p', 'run-partition-message', 'Chargement de la partition…');
  message.setAttribute('aria-live', 'polite');
  const image = document.createElement('img');
  image.className = 'run-partition-image';
  image.alt = `Partition de ${name}`;
  image.hidden = true;
  image.decoding = 'async';
  image.referrerPolicy = 'no-referrer';
  image.addEventListener('load', () => {
    message.hidden = true;
    image.hidden = false;
  });
  image.addEventListener('error', () => {
    message.textContent = 'Impossible d’afficher cette image. Vérifiez que le lien mène à une image accessible.';
    const link = element('a', '', 'Ouvrir la ressource');
    link.href = imageUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    content.append(link);
  });
  image.src = imageUrl;
  content.append(message, image);
  section.append(content);
  return section;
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
  onAbort,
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
  const record = recordFor(sequence, library);
  const familyPath = familyPathFor(sequence, library);
  const textSizeToggle = button('Gros caractères', () => {
    const enlarged = screen.classList.toggle('run-screen-large');
    textSizeToggle.textContent = enlarged ? 'Texte normal' : 'Gros caractères';
    textSizeToggle.setAttribute('aria-pressed', String(enlarged));
  });
  textSizeToggle.setAttribute('aria-pressed', 'false');
  const header = element('header', 'run-sequence-header');
  const sequenceHeading = element('div', 'run-sequence-heading');
  sequenceHeading.append(element('h2', 'run-sequence-title', name));
  if (familyPath) {
    sequenceHeading.append(element('span', 'run-sequence-family', familyPath));
  }
  header.append(
    element('p', 'run-progress', `Séquence ${currentIndex + 1} sur ${sequences.length}`),
    sequenceHeading,
    element('p', 'run-planned-duration', `Durée prévue : ${sequence.dureePrevue} min`)
  );
  const previous = latestFeedback(sequence, history);
  if (previous) {
    header.append(element('p', 'run-previous-feedback', `Dernière réalisation : ${previous}`));
  }

  screen.append(
    element('h1', '', 'Déroulé de la séance'),
    textSizeToggle,
    header
  );

  const walkthrough = element('section', 'run-walkthrough');
  walkthrough.append(element('h2', 'run-block-title', 'Déroulé'));
  const instruction = element('details', 'run-instruction');
  const instructionText = record?.consigne?.trim() || record?.description?.trim();
  instruction.append(
    element('summary', '', 'Consigne de l’exercice'),
    element('p', '', instructionText || 'Aucune consigne renseignée.')
  );
  walkthrough.append(instruction);
  if (sequence.type === 'exercice') {
    walkthrough.append(renderPartition(record, name));
  }
  const tools = element('section', 'run-tools');
  tools.append(element('h3', '', 'Outils'));
  const toolPlaceholders = element('div', 'run-tool-placeholders');
  for (const name of ['Minuteur', 'Métronome']) {
    const placeholder = element('div', 'run-tool-placeholder');
    placeholder.append(element('strong', '', name), element('span', '', 'À venir'));
    toolPlaceholders.append(placeholder);
  }
  tools.append(toolPlaceholders, element('p', 'run-wake-lock', wakeLockStatus));
  walkthrough.append(tools);
  screen.append(walkthrough);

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

  const ratingBlock = element('section', 'run-rating-block');
  ratingBlock.append(form);
  const status = element('p', 'run-status');
  status.setAttribute('aria-live', 'polite');
  ratingBlock.append(status);
  screen.append(ratingBlock);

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
  const abort = button('Interrompre la séance', () => {
    if (!window.confirm('Interrompre cette séance ? Elle et ses séquences seront retirées de l’application. Une trace de suppression sera conservée pour la synchronisation des sauvegardes.')) {
      return;
    }
    void runAction(onAbort, 'Interruption…');
  });
  abort.classList.add('library-button-danger');
  actions.append(finish, pass, leave, abort);
  screen.append(actions);

  let busy = false;
  async function runAction(action, pendingMessage = 'Enregistrement…') {
    if (busy) return;
    busy = true;
    finish.disabled = true;
    pass.disabled = true;
    leave.disabled = true;
    abort.disabled = true;
    status.textContent = pendingMessage;
    try {
      await action();
    } catch (error) {
      busy = false;
      finish.disabled = false;
      pass.disabled = false;
      leave.disabled = false;
      abort.disabled = false;
      status.textContent = `L’action a échoué : ${error.message}`;
      console.error('L’action du déroulé a échoué.', error);
    }
  }

  return screen;
}
