import { dataStore, initializeDataStore } from '../data/database.js';
import { createUuid } from '../data/model.js';
import { getExercisePart } from '../logic/session.js';
import {
  createManualSession,
  softDeleteSession,
  updateHistorySession
} from '../logic/historique.js';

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

function button(label, action, { primary = false, danger = false } = {}) {
  const classes = ['library-button'];
  if (primary) classes.push('library-button-primary');
  if (danger) classes.push('library-button-danger');
  const node = element('button', classes.join(' '), label);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}

function iconButton(icon, label, action, { danger = false } = {}) {
  const node = button(icon, action, { danger });
  node.classList.add('library-button-icon', 'history-icon-button');
  node.setAttribute('aria-label', label);
  node.title = label;
  return node;
}

function dateInputValue(isoDate) {
  const date = new Date(isoDate);
  if (!Number.isFinite(date.getTime())) return '';
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return localDate.toISOString().slice(0, 10);
}

function formatDate(isoDate) {
  return new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'long'
  }).format(new Date(isoDate));
}

function makeLabel(label, input, className = 'library-field') {
  const wrapper = element('label', className);
  wrapper.append(element('span', '', label), input);
  return wrapper;
}

function sequenceName(sequence, library) {
  if (sequence.type === 'exercice') {
    return library.exercices.find((item) => item.id === sequence.exerciceId)?.nom
      ?? 'Exercice supprimé de la bibliothèque';
  }
  return library.morceaux.find((item) => item.id === sequence.morceauId)?.titre
    ?? 'Morceau supprimé de la bibliothèque';
}

function detailsForSession(sequences, library) {
  const list = element('ol', 'history-sequence-list');
  if (sequences.length === 0) {
    list.append(element('li', 'history-empty-detail',
      'Aucun détail de séquence pour cette séance.'));
    return list;
  }

  for (const sequence of sequences) {
    const item = element('li', 'history-sequence');
    const heading = element('div', 'history-sequence-heading');
    heading.append(
      element('strong', '', sequenceName(sequence, library)),
      element('span', '', sequence.statut === 'passee'
        ? 'Passée'
        : `${sequence.dureeReelle} min`)
    );
    item.append(heading);
    const metadata = [];
    if (sequence.note) metadata.push(NOTE_LABELS[sequence.note] ?? sequence.note);
    if (sequence.tempoAtteint !== null && sequence.tempoAtteint !== undefined) {
      metadata.push(`tempo ${sequence.tempoAtteint}`);
    }
    if (metadata.length) item.append(element('p', 'history-sequence-meta', metadata.join(' · ')));
    if (sequence.commentaire?.trim()) {
      item.append(element('p', 'history-sequence-comment', sequence.commentaire.trim()));
    }
    list.append(item);
  }
  return list;
}

export async function render() {
  await initializeDataStore();
  const [sessions, allSequences, noeuds, exercices, morceaux, configuration] = await Promise.all([
    dataStore.getAll('sessions'),
    dataStore.getAll('sequences'),
    dataStore.getAll('noeuds'),
    dataStore.getAll('exercices'),
    dataStore.getAll('morceaux'),
    dataStore.getConfiguration()
  ]);
  if (!configuration) throw new Error('La configuration de génération est introuvable.');
  const library = { noeuds, exercices, morceaux };
  const screen = element('section', 'screen history-screen');
  let feedback = '';
  let showAddForm = false;
  let editingSessionId = null;
  let detailRows = [];
  let nextDetailId = 0;

  function showError(error) {
    feedback = error.message;
    renderScreen();
  }

  function addDetailRow() {
    detailRows.push({ id: ++nextDetailId });
    renderScreen();
  }

  function captureDetailRows() {
    const form = screen.querySelector('.history-form');
    if (!form) return;
    detailRows = [...form.querySelectorAll('.history-detail-row')].map((row, index) => ({
      id: detailRows[index]?.id ?? ++nextDetailId,
      selected: row.querySelector('.history-detail-item').value,
      dureeReelle: row.querySelector('.history-detail-duration').value,
      note: row.querySelector('.history-detail-note').value,
      commentaire: row.querySelector('.history-detail-comment').value,
      tempoAtteint: row.querySelector('.history-detail-tempo').value
    }));
  }

  function buildDetailRow(row) {
    const wrapper = element('fieldset', 'history-detail-row');
    const legend = document.createElement('legend');
    legend.textContent = `Détail ${detailRows.indexOf(row) + 1}`;
    wrapper.append(legend);

    const itemSelect = document.createElement('select');
    itemSelect.className = 'history-detail-item';
    itemSelect.required = true;
    itemSelect.setAttribute('aria-label', 'Exercice ou morceau');
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Choisir dans la bibliothèque…';
    itemSelect.append(placeholder);

    const activeExercises = exercices.filter((exercise) => !exercise.supprime);
    const activePieces = morceaux.filter((piece) => !piece.supprime);
    if (activeExercises.length) {
      const group = document.createElement('optgroup');
      group.label = 'Exercices';
      for (const exercise of activeExercises) {
        const option = document.createElement('option');
        option.value = `exercice:${exercise.id}`;
        option.textContent = exercise.nom;
        group.append(option);
      }
      itemSelect.append(group);
    }
    if (activePieces.length) {
      const group = document.createElement('optgroup');
      group.label = 'Morceaux';
      for (const piece of activePieces) {
        const option = document.createElement('option');
        option.value = `morceau:${piece.id}`;
        option.textContent = piece.titre;
        group.append(option);
      }
      itemSelect.append(group);
    }
    itemSelect.value = row.selected ?? '';
    wrapper.append(makeLabel('Élément', itemSelect));

    const duration = document.createElement('input');
    duration.type = 'number';
    duration.min = '0';
    duration.step = '1';
    duration.value = row.dureeReelle ?? '';
    duration.required = true;
    duration.className = 'history-detail-duration';
    duration.setAttribute('aria-label', 'Durée réelle de la séquence');
    wrapper.append(makeLabel('Durée (min)', duration, 'library-field history-small-field'));

    const note = document.createElement('select');
    note.className = 'history-detail-note';
    note.setAttribute('aria-label', 'Notation de la séquence');
    const blankNote = document.createElement('option');
    blankNote.value = '';
    blankNote.textContent = 'Sans notation';
    note.append(blankNote);
    for (const [value, label] of Object.entries(NOTE_LABELS)) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      note.append(option);
    }
    note.value = row.note ?? '';
    wrapper.append(makeLabel('Notation', note));

    const comment = document.createElement('textarea');
    comment.rows = 2;
    comment.className = 'history-detail-comment';
    comment.setAttribute('aria-label', 'Commentaire de la séquence');
    comment.value = row.commentaire ?? '';
    wrapper.append(makeLabel('Commentaire', comment));

    const tempo = document.createElement('input');
    tempo.type = 'number';
    tempo.min = '1';
    tempo.step = '1';
    tempo.inputMode = 'numeric';
    tempo.className = 'history-detail-tempo';
    tempo.setAttribute('aria-label', 'Tempo atteint');
    tempo.value = row.tempoAtteint ?? '';
    wrapper.append(makeLabel('Tempo', tempo, 'library-field history-small-field'));
    wrapper.append(button('Retirer ce détail', () => {
      detailRows = detailRows.filter((item) => item.id !== row.id);
      renderScreen();
    }, { danger: true }));
    return wrapper;
  }

  function readDetails(form) {
    return [...form.querySelectorAll('.history-detail-row')].map((row) => {
      const selected = row.querySelector('.history-detail-item').value;
      if (!selected) throw new Error('Choisissez un exercice ou un morceau pour chaque détail.');
      const [type, itemId] = selected.split(':');
      const durationInput = row.querySelector('.history-detail-duration');
      const dureeReelle = Number(durationInput.value);
      if (!durationInput.value || !Number.isInteger(dureeReelle) || dureeReelle < 0) {
        throw new Error('La durée de chaque séquence doit être un entier positif ou nul.');
      }
      const tempoInput = row.querySelector('.history-detail-tempo');
      const tempoAtteint = tempoInput.value ? Number(tempoInput.value) : null;
      if (tempoAtteint !== null && (!Number.isInteger(tempoAtteint) || tempoAtteint < 1)) {
        throw new Error('Le tempo doit être un entier supérieur à 0.');
      }
      const part = type === 'exercice'
        ? getExercisePart(
          exercices.find((exercise) => exercise.id === itemId)?.familleId,
          noeuds,
          configuration
        ) ?? 'exercices'
        : 'repertoire';
      return {
        type,
        itemId,
        partie: part,
        dureeReelle,
        note: row.querySelector('.history-detail-note').value || null,
        commentaire: row.querySelector('.history-detail-comment').value,
        tempoAtteint
      };
    });
  }

  async function saveManualSession(event) {
    event.preventDefault();
    const form = event.currentTarget;
    try {
      const date = form.elements.sessionDate.value;
      const dureeTotale = Number(form.elements.sessionDuration.value);
      const details = readDetails(form);
      const timestamp = new Date().toISOString();
      const records = createManualSession({
        date,
        dureeTotale,
        details,
        idFactory: createUuid,
        timestamp
      });
      await dataStore.saveSessionState(records.session, records.sequences);
      showAddForm = false;
      detailRows = [];
      feedback = 'La séance manuelle a été ajoutée.';
      const refreshed = await render();
      screen.replaceWith(refreshed);
    } catch (error) {
      showError(error);
    }
  }

  async function saveSessionEdit(event, session) {
    event.preventDefault();
    const form = event.currentTarget;
    try {
      const updated = updateHistorySession(session, {
        date: form.elements.sessionDate.value,
        dureeTotale: Number(form.elements.sessionDuration.value),
        timestamp: new Date().toISOString()
      });
      await dataStore.saveSessionState(updated, []);
      editingSessionId = null;
      feedback = 'La séance manuelle a été modifiée.';
      const refreshed = await render();
      screen.replaceWith(refreshed);
    } catch (error) {
      showError(error);
    }
  }

  async function deleteSession(session, sessionSequences) {
    if (!window.confirm('Supprimer cette séance de l’historique ? Elle restera conservée dans les données de sauvegarde.')) {
      return;
    }
    try {
      const deleted = softDeleteSession(session, sessionSequences, new Date().toISOString());
      await dataStore.saveSessionState(deleted.session, deleted.sequences);
      feedback = 'La séance a été supprimée de l’historique.';
      const refreshed = await render();
      screen.replaceWith(refreshed);
    } catch (error) {
      showError(error);
    }
  }

  function renderManualForm() {
    const form = element('form', 'history-form');
    const date = document.createElement('input');
    date.type = 'date';
    date.name = 'sessionDate';
    date.required = true;
    date.value = dateInputValue(new Date().toISOString());
    form.append(makeLabel('Date', date));

    const duration = document.createElement('input');
    duration.type = 'number';
    duration.name = 'sessionDuration';
    duration.min = '1';
    duration.step = '1';
    duration.required = true;
    duration.setAttribute('aria-label', 'Durée totale de la séance en minutes');
    form.append(makeLabel('Durée totale (min)', duration, 'library-field history-small-field'));

    const detailsHeading = element('h3', '', 'Séquences détaillées (facultatif)');
    form.append(detailsHeading);
    const details = element('div', 'history-detail-rows');
    for (const row of detailRows) details.append(buildDetailRow(row));
    form.append(details, button('Ajouter une séquence détaillée', () => {
      captureDetailRows();
      addDetailRow();
    }));
    const actions = element('div', 'library-actions history-form-actions');
    const submit = button('Enregistrer la séance', () => {}, { primary: true });
    submit.type = 'submit';
    actions.append(
      submit,
      button('Annuler', () => {
        showAddForm = false;
        detailRows = [];
        renderScreen();
      })
    );
    form.append(actions);
    form.addEventListener('submit', saveManualSession);
    return form;
  }

  function renderEditForm(session) {
    const form = element('form', 'history-form history-edit-form');
    const date = document.createElement('input');
    date.type = 'date';
    date.name = 'sessionDate';
    date.required = true;
    date.value = dateInputValue(session.date);
    form.append(makeLabel('Date', date));

    const duration = document.createElement('input');
    duration.type = 'number';
    duration.name = 'sessionDuration';
    duration.min = '1';
    duration.step = '1';
    duration.required = true;
    duration.value = String(session.dureeTotale);
    form.append(makeLabel('Durée totale (min)', duration, 'library-field history-small-field'));

    const actions = element('div', 'library-actions history-form-actions');
    const submit = button('Enregistrer les modifications', () => {}, { primary: true });
    submit.type = 'submit';
    actions.append(
      submit,
      button('Annuler', () => {
        editingSessionId = null;
        renderScreen();
      })
    );
    form.append(actions);
    form.addEventListener('submit', (event) => saveSessionEdit(event, session));
    return form;
  }

  function renderScreen() {
    const heading = element('h1', '', 'Historique');
    const intro = element('p', '', 'Consultez les séances réalisées ou ajoutez une séance effectuée hors de l’application.');
    const toolbar = element('div', 'history-toolbar');
    toolbar.append(button(
      showAddForm ? 'Masquer le formulaire' : 'Ajouter une séance manuelle',
      () => {
        showAddForm = !showAddForm;
        editingSessionId = null;
        detailRows = [];
        renderScreen();
      },
      { primary: true }
    ));

    const visibleSessions = sessions
      .filter((session) => !session.supprime && session.statut === 'realisee')
      .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));
    const feedbackMessage = feedback
      ? element('p', 'library-feedback', feedback)
      : null;
    const entries = [];

    if (showAddForm) entries.push(renderManualForm());
    if (visibleSessions.length === 0) {
      entries.push(element('p', 'library-empty', 'Aucune séance réalisée dans l’historique.'));
    }
    for (const session of visibleSessions) {
      const sessionSequences = allSequences
        .filter((sequence) => sequence.sessionId === session.id && !sequence.supprime)
        .sort((a, b) => a.ordre - b.ordre);
      const article = element('article', 'history-session');
      const summary = element('div', 'history-session-summary');
      summary.append(
        element('h2', '', formatDate(session.date)),
        element('span', 'history-session-duration', `${session.dureeTotale} min`)
      );
      const source = element('p', 'history-session-source',
        session.source === 'manuelle' ? 'Séance ajoutée manuellement' : 'Séance réalisée dans l’application');
      const details = document.createElement('details');
      const summaryDetails = document.createElement('summary');
      summaryDetails.textContent = `Détails (${sessionSequences.length} séquence${sessionSequences.length === 1 ? '' : 's'})`;
      details.append(summaryDetails, detailsForSession(sessionSequences, library));
      const actions = element('div', 'history-session-actions');
      actions.append(
        iconButton('✎', 'Modifier la séance', () => {
          editingSessionId = editingSessionId === session.id ? null : session.id;
          showAddForm = false;
          renderScreen();
        }),
        iconButton('×', 'Supprimer la séance', () => {
          deleteSession(session, allSequences.filter((sequence) => sequence.sessionId === session.id));
        }, { danger: true })
      );
      const detailRow = element('div', 'history-session-details-row');
      detailRow.append(details, actions);
      article.append(summary, source, detailRow);

      if (editingSessionId === session.id) {
        article.append(renderEditForm(session));
      }
      entries.push(article);
    }

    screen.replaceChildren(
      heading,
      intro,
      toolbar,
      ...(feedbackMessage ? [feedbackMessage] : []),
      ...entries
    );
  }

  renderScreen();
  return screen;
}
