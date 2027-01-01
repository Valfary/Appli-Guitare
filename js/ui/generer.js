import { dataStore, initializeDataStore } from '../data/database.js';
import { ensureInitialCategories } from '../data/library.js';
import { createUuid } from '../data/model.js';
import { createSessionRecords, recordSequenceResult } from '../logic/deroulement.js';
import { softDeleteSession } from '../logic/historique.js';
import { genererSession, getEligibleExercises } from '../logic/session.js';
import { render as renderAdjustment } from './ajustement.js';
import { render as renderRun } from './deroule.js';

let wakeLockSentinel = null;
let wakeLockRequestId = 0;
let runScreenVisible = false;
let wakeLockStatus = 'Le maintien de l’écran sera demandé pendant le déroulé.';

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

async function requestScreenWakeLock() {
  const requestId = ++wakeLockRequestId;
  if (typeof navigator.wakeLock?.request !== 'function') {
    wakeLockStatus = 'Le maintien de l’écran n’est pas disponible dans ce navigateur.';
    updateWakeLockMessage();
    return;
  }

  wakeLockStatus = 'Demande de maintien de l’écran…';
  updateWakeLockMessage();
  try {
    const sentinel = await navigator.wakeLock.request('screen');
    if (!runScreenVisible || requestId !== wakeLockRequestId) {
      await sentinel.release();
      return;
    }
    wakeLockSentinel = sentinel;
    wakeLockStatus = 'L’écran restera allumé pendant le déroulé, si le navigateur le permet.';
    sentinel.addEventListener('release', () => {
      if (wakeLockSentinel === sentinel) {
        wakeLockSentinel = null;
        if (runScreenVisible) {
          wakeLockStatus = 'Le maintien de l’écran a été interrompu par le navigateur.';
          updateWakeLockMessage();
        }
      }
    });
    updateWakeLockMessage();
  } catch (error) {
    console.error('La demande de maintien de l’écran a échoué.', error);
    wakeLockStatus = 'Le maintien de l’écran n’a pas été accordé ; le déroulé reste disponible.';
    updateWakeLockMessage();
  }
}

function updateWakeLockMessage() {
  const message = document.querySelector('.run-wake-lock');
  if (message) message.textContent = wakeLockStatus;
}

async function releaseScreenWakeLock() {
  runScreenVisible = false;
  wakeLockRequestId += 1;
  const sentinel = wakeLockSentinel;
  wakeLockSentinel = null;
  if (!sentinel || sentinel.released) return;
  try {
    await sentinel.release();
  } catch (error) {
    console.error('La libération du maintien de l’écran a échoué.', error);
  }
}

export async function onHide() {
  await releaseScreenWakeLock();
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && runScreenVisible && !wakeLockSentinel) {
    void requestScreenWakeLock();
  }
});

function ongoingSession(history) {
  return history.sessions
    .filter((session) => !session.supprime && session.statut === 'en_cours')
    .sort((a, b) => (Date.parse(b.dateModif) || 0) - (Date.parse(a.dateModif) || 0))[0] ?? null;
}

export async function render() {
  const data = await loadData();
  const screen = element('section', 'screen generation-screen');
  let draft = null;
  let feedback;
  const configuredDurations = Object.keys(data.configuration.partsParDuree ?? {})
    .map(Number)
    .sort((a, b) => a - b);
  let selectedDuration = configuredDurations[0];
  let activeSession = ongoingSession(data.history);
  let activeSequences = [];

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
      onStart: startSession
    }));
  }

  function showRun() {
    if (!activeSession) throw new Error('La session à dérouler est introuvable.');
    if (activeSession.statut === 'realisee') runScreenVisible = false;
    screen.replaceChildren(renderRun({
      session: activeSession,
      sequences: activeSequences,
      library: data.library,
      history: data.history,
      wakeLockStatus,
      onComplete: (sequence, result) => saveSequenceResult(sequence, 'terminee', result),
      onPass: (sequence) => saveSequenceResult(sequence, 'passee'),
      onAbort: abortSession,
      onBackToGenerate: backToGeneration
    }));
  }

  function backToGeneration() {
    void releaseScreenWakeLock();
    activeSession = ongoingSession(data.history);
    draft = null;
    renderScreen();
  }

  async function startSession(sessionDraft) {
    if (ongoingSession(data.history)) {
      throw new Error('Une session est déjà en cours. Reprenez-la avant d’en démarrer une autre.');
    }
    if (sessionDraft.sequences.length === 0) {
      throw new Error('Ajoutez au moins une séquence avant de commencer.');
    }

    runScreenVisible = true;
    void requestScreenWakeLock();
    const { session, sequences } = createSessionRecords(sessionDraft, {
      idFactory: createUuid,
      timestamp: new Date().toISOString(),
      configuration: data.configuration
    });

    try {
      await dataStore.saveSessionState(session, sequences);
    } catch (error) {
      await releaseScreenWakeLock();
      throw error;
    }

    activeSession = session;
    activeSequences = sequences;
    data.history.sessions.push(session);
    data.history.sequences.push(...sequences);
    feedback = null;
    showRun();
  }

  async function resumeSession() {
    activeSession = ongoingSession(data.history);
    if (!activeSession) {
      throw new Error('Aucune session en cours à reprendre.');
    }
    activeSequences = data.history.sequences
      .filter((sequence) => sequence.sessionId === activeSession.id && !sequence.supprime)
      .sort((a, b) => a.ordre - b.ordre);

    if (!activeSequences.some((sequence) => sequence.statut === 'a_faire')) {
      const timestamp = new Date().toISOString();
      activeSession = {
        ...activeSession,
        statut: 'realisee',
        dureeTotale: activeSequences.reduce((total, sequence) =>
          total + (sequence.statut === 'terminee' ? sequence.dureeReelle : 0), 0),
        dureeReelle: activeSequences.reduce((total, sequence) =>
          total + (sequence.statut === 'terminee' ? sequence.dureeReelle : 0), 0),
        heureFin: timestamp,
        dateModif: timestamp
      };
      await dataStore.saveSessionState(activeSession, []);
      data.history.sessions = data.history.sessions.map((session) =>
        session.id === activeSession.id ? activeSession : session);
    }

    runScreenVisible = true;
    void requestScreenWakeLock();
    showRun();
  }

  async function saveSequenceResult(sequence, status, result = {}) {
    const update = recordSequenceResult({
      session: activeSession,
      sequences: activeSequences,
      sequenceId: sequence.id,
      status,
      result,
      library: data.library,
      timestamp: new Date().toISOString()
    });
    await dataStore.saveSessionState(update.session, [update.sequence], update.relatedRecord);
    activeSession = update.session;
    activeSequences = update.sequences;
    data.history.sessions = data.history.sessions.map((item) =>
      item.id === update.session.id ? update.session : item);
    data.history.sequences = data.history.sequences.map((item) =>
      item.id === update.sequence.id ? update.sequence : item);
    if (update.relatedRecord) {
      data.library[update.relatedRecord.storeName] =
        data.library[update.relatedRecord.storeName].map((item) =>
          item.id === update.relatedRecord.record.id ? update.relatedRecord.record : item);
    }
    if (update.session.statut === 'realisee') await releaseScreenWakeLock();
    showRun();
  }

  async function abortSession() {
    if (!activeSession || activeSession.statut !== 'en_cours') {
      throw new Error('Aucune session en cours à interrompre.');
    }
    const timestamp = new Date().toISOString();
    const deleted = softDeleteSession({
      ...activeSession,
      statut: 'abandonnee',
      heureFin: timestamp
    }, activeSequences, timestamp);
    await dataStore.saveSessionState(deleted.session, deleted.sequences);
    data.history.sessions = data.history.sessions.map((session) =>
      session.id === deleted.session.id ? deleted.session : session);
    const deletedSequences = new Map(deleted.sequences.map((sequence) => [sequence.id, sequence]));
    data.history.sequences = data.history.sequences.map((sequence) =>
      deletedSequences.get(sequence.id) ?? sequence);
    backToGeneration();
  }

  function renderScreen() {
    const heading = element('h1', '', 'Générer une séance');
    const intro = element('p', '', 'Choisissez une durée. La séance générée reste un brouillon jusqu’à son enregistrement.');
    const form = element('div', 'generation-form');
    const label = element('label', 'library-field');
    label.append(element('span', '', 'Durée de la séance'));
    const select = document.createElement('select');
    select.setAttribute('aria-label', 'Durée de la séance');
    for (const duration of configuredDurations) {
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
    const generateButton = makeButton('Générer', () => {
      try {
        draft = genererSession(selectedDuration, data.library, data.history, data.configuration);
        feedback = null;
        showAdjustment();
      } catch (error) {
        showError(error);
      }
    }, true);
    form.append(label, generateButton);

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
      generateButton.disabled = true;
      help.append(element('p', '', 'Ajoutez des exercices actifs ou des morceaux en cours dans la bibliothèque avant de générer.'));
    }
    if (activeSession) {
      generateButton.disabled = true;
      help.append(
        element('p', '', 'Une session est en cours et a été enregistrée. Reprenez-la pour continuer.'),
        makeButton('Reprendre la session', () => {
          resumeSession().catch(showError);
        }, true)
      );
    }
    if (feedback) help.append(element('p', 'library-feedback library-feedback-error', feedback));
    screen.replaceChildren(heading, intro, form, help);
  }

  renderScreen();
  return screen;
}
