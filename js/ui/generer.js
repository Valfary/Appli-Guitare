import { dataStore, initializeDataStore } from '../data/database.js';
import { ensureInitialCategories } from '../data/library.js';
import { genererSession, getEligibleExercises } from '../logic/session.js';
import { render as renderAdjustment } from './ajustement.js';

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function makeButton(label, onClick, primary = false) {
  const button = element('button', `library-button${primary ? ' library-button-primary' : ''}`, label);
  button.type = 'button';
  button.addEventListener('click', onClick);
  return button;
}

async function loadData() {
  await initializeDataStore();
  await ensureInitialCategories();
  const [noeuds, exercices, morceaux, sessions, sequences, configuration] = await Promise.all([
    dataStore.getAll('noeuds'),
    dataStore.getAll('exercices'),
    dataStore.getAll('morceaux'),
    dataStore.getAll('sessions'),
    dataStore.getAll('sequences'),
    dataStore.getConfiguration()
  ]);
  if (!configuration) throw new Error('La configuration de génération est introuvable.');
  return {
    library: { noeuds, exercices, morceaux },
    history: { sessions, sequences },
    configuration
  };
}

function availableContent(library, configuration) {
  const exercises = getEligibleExercises(library, configuration);
  const pieces = library.morceaux.filter((piece) => !piece.supprime
    && (piece.force || piece.statut === 'en_cours'));
  return { exercises, pieces };
}

function updateForceInLibrary(type, id, forced, data) {
  const storeName = type === 'exercice' ? 'exercices' : 'morceaux';
  const record = data.library[storeName].find((item) => item.id === id);
  if (!record) throw new Error('L’élément de bibliothèque à modifier est introuvable.');
  const timestamp = new Date().toISOString();
  const updated = {
    ...record,
    force: forced,
    forceDepuis: forced ? timestamp : '',
    dateModif: timestamp
  };
  return dataStore.save(storeName, updated).then(() => {
    data.library[storeName] = data.library[storeName].map((item) => item.id === id ? updated : item);
  });
}

export async function render() {
  const data = await loadData();
  const screen = element('section', 'screen generation-screen');
  let draft = null;
  let feedback;
  let selectedDuration = data.configuration.durees[0];

  function showError(error) {
    feedback = error.message;
    renderScreen();
  }

  function showAdjustment() {
    screen.replaceChildren(renderAdjustment({
      session: draft,
      library: data.library,
      history: data.history,
      configuration: data.configuration,
      onBack: renderScreen,
      onForceChange: (type, id, forced) => updateForceInLibrary(type, id, forced, data)
    }));
  }

  function generate() {
    try {
      draft = genererSession(selectedDuration, data.library, data.history, data.configuration);
      feedback = null;
      showAdjustment();
    } catch (error) {
      showError(error);
    }
  }

  function renderScreen() {
    const heading = element('h1', '', 'Générer une séance');
    const intro = element('p', '', 'Choisissez une durée. La séance générée reste un brouillon jusqu’à son enregistrement à l’étape 5.');
    const form = element('div', 'generation-form');
    const label = element('label', 'library-field');
    label.append(element('span', '', 'Durée de la séance'));
    const select = document.createElement('select');
    select.setAttribute('aria-label', 'Durée de la séance');
    for (const duration of data.configuration.durees) {
      const option = document.createElement('option');
      option.value = String(duration);
      option.textContent = `${duration} minutes`;
      select.append(option);
    }
    select.value = String(selectedDuration);
    select.addEventListener('change', () => {
      selectedDuration = Number(select.value);
    });
    label.append(select);
    const available = availableContent(data.library, data.configuration);
    const hasAvailableContent = available.exercises.length > 0 || available.pieces.length > 0;
    form.append(label, makeButton('Générer', generate, true));

    const notes = [];
    if (available.exercises.length === 0) {
      notes.push('Aucun exercice actif avec une famille valide et une pondération activée.');
    }
    if (available.pieces.length === 0) {
      notes.push('Aucun morceau en cours ou forcé : la durée du répertoire sera redistribuée aux exercices.');
    }
    const help = element('div', 'generation-help');
    for (const note of notes) help.append(element('p', '', note));
    if (!hasAvailableContent) {
      form.querySelector('button').disabled = true;
      help.append(element('p', '', 'Ajoutez des exercices actifs ou des morceaux en cours dans la bibliothèque avant de générer.'));
    }
    if (feedback) help.append(element('p', 'library-feedback library-feedback-error', feedback));
    screen.replaceChildren(heading, intro, form, help);
  }

  renderScreen();
  return screen;
}
