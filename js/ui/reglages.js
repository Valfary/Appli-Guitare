import { dataStore, initializeDataStore } from '../data/database.js';
import { exportData, importData, previewImport } from '../data/backup.js';

const SETTING_LABELS = [
  ['desactive', 'Désactivé'],
  ['rare', 'Rare'],
  ['base', 'Base'],
  ['frequent', 'Fréquent']
];

const STORE_LABELS = {
  noeuds: 'Nœuds',
  exercices: 'Exercices',
  morceaux: 'Morceaux',
  objectifs: 'Objectifs',
  sessions: 'Sessions',
  sequences: 'Séquences',
  configuration: 'Configuration'
};

const DAY_MS = 24 * 60 * 60 * 1000;

function element(tag, className = '', text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function makeButton(label, action, primary = false) {
  const button = element('button', `library-button${primary ? ' library-button-primary' : ''}`, label);
  button.type = 'button';
  button.addEventListener('click', action);
  return button;
}

function makeCollapsibleCategory(title, className = 'settings-disclosure') {
  const details = element('details', className);
  const summary = element('summary', 'settings-disclosure-summary', title);
  const content = element('div', 'settings-disclosure-content');
  details.append(summary, content);
  return { details, content };
}

function makeField(labelText, value, {
  type = 'number',
  min,
  max,
  step = '1',
  required = true
} = {}) {
  const label = element('label', 'library-field');
  const caption = element('span', '', labelText);
  const input = document.createElement('input');
  input.type = type;
  input.value = value ?? '';
  input.required = required;
  if (min !== undefined) input.min = String(min);
  if (max !== undefined) input.max = String(max);
  if (step !== undefined) input.step = String(step);
  label.append(caption, input);
  return { label, input };
}

function displayMessage(target, message, isError = false) {
  target.textContent = message;
  target.className = isError
    ? 'settings-feedback library-feedback-error'
    : 'settings-feedback library-feedback';
  target.setAttribute('role', isError ? 'alert' : 'status');
}

function readNumber(input, label, { integer = false, minimum = 0, maximum = Number.POSITIVE_INFINITY } = {}) {
  const value = Number(input.value);
  if (!input.value.trim() || !Number.isFinite(value) || value < minimum
    || value > maximum
    || (integer && !Number.isInteger(value))) {
    const range = Number.isFinite(maximum)
      ? `compris entre ${minimum} et ${maximum}`
      : `supérieur ou égal à ${minimum}`;
    throw new TypeError(`${label} doit être ${integer ? 'un entier' : 'un nombre'} ${range}.`);
  }
  return value;
}

function readFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error || new Error('Impossible de lire ce fichier.'));
    reader.readAsText(file);
  });
}

function downloadFile(file, filename) {
  const url = URL.createObjectURL(file);
  const link = element('a');
  link.href = url;
  link.download = filename;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function formatDate(value) {
  return new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'long',
    timeStyle: 'short'
  }).format(new Date(value));
}

function defaultParts(duration) {
  const echauffement = Math.min(10, Math.floor(duration / 6));
  const repertoire = Math.floor(duration / 3);
  return {
    echauffement,
    exercices: duration - echauffement - repertoire,
    repertoire
  };
}

export async function render(options = {}) {
  const {
    storageStatus = Promise.resolve('indisponible'),
    cacheVersion = async () => 'indisponible',
    dataInitializationStatus = 'Base locale prête.'
  } = options;

  await initializeDataStore();
  let configuration = await dataStore.getConfiguration();
  if (!configuration) {
    throw new Error('La configuration locale est introuvable.');
  }

  const section = element('section', 'screen settings-screen');
  section.append(element('h1', '', 'Réglages'));

  const reminder = element('div', 'settings-reminder');
  reminder.setAttribute('aria-live', 'polite');
  const backupDate = element('p');
  reminder.append(backupDate);

  function updateReminder() {
    const interval = configuration.rappelSauvegardeJours;
    if (!configuration.dateDernierExport) {
      reminder.className = 'settings-reminder settings-reminder-due';
      backupDate.textContent = 'Aucune sauvegarde exportée. Pensez à en créer une et à conserver le fichier hors de cet appareil.';
      return;
    }

    const savedAt = Date.parse(configuration.dateDernierExport);
    if (!Number.isFinite(savedAt)) {
      reminder.className = 'settings-reminder settings-reminder-due';
      backupDate.textContent = 'La date de la dernière sauvegarde est invalide. Créez une nouvelle sauvegarde.';
      return;
    }
    const daysSinceBackup = Math.max(0, Math.floor((Date.now() - savedAt) / DAY_MS));
    const savedDate = formatDate(configuration.dateDernierExport);
    if (daysSinceBackup >= interval) {
      reminder.className = 'settings-reminder settings-reminder-due';
      backupDate.textContent = `Sauvegarde à effectuer : la dernière date du ${savedDate} (il y a ${daysSinceBackup} jour(s)).`;
      return;
    }
    const remaining = interval - daysSinceBackup;
    reminder.className = 'settings-reminder';
    backupDate.textContent = `Dernière sauvegarde : ${savedDate}. Prochain rappel dans ${remaining} jour(s).`;
  }
  updateReminder();

  const backupCategory = makeCollapsibleCategory('Sauvegardes', 'settings-card settings-category');
  const backupCard = backupCategory.details;
  backupCategory.content.append(reminder);
  const backupHelp = element('p', 'settings-help',
    'L’export contient toutes les données et réglages. Conservez le fichier dans un emplacement séparé de l’application.');
  backupCategory.content.append(backupHelp);
  const backupActions = element('div', 'library-actions');
  const backupFeedback = element('p', 'settings-feedback');
  backupFeedback.setAttribute('aria-live', 'polite');
  let preparedFile = null;
  let preparedFilename = '';
  const exportButton = makeButton('Exporter une sauvegarde JSON', async () => {
    exportButton.disabled = true;
    try {
      if (!preparedFile) {
        const backup = await exportData();
        preparedFile = new File([backup.content], backup.filename, { type: 'application/json' });
        preparedFilename = backup.filename;
        exportButton.textContent = 'Partager ou télécharger le fichier';
        configuration = await dataStore.getConfiguration();
        updateReminder();
        displayMessage(backupFeedback,
          `Fichier préparé : ${preparedFilename}. Touchez le bouton pour le conserver hors de l’application.`);
        return;
      }

      let canShareFile = false;
      if (navigator.share && navigator.canShare) {
        try {
          canShareFile = navigator.canShare({ files: [preparedFile] });
        } catch (error) {
          console.warn('La prise en charge du partage de fichier n’a pas pu être vérifiée.', error);
        }
      }

      let exportMessage;
      if (canShareFile) {
        try {
          await navigator.share({ files: [preparedFile], title: 'Sauvegarde Atelier guitare' });
          exportMessage = `Sauvegarde partagée : ${preparedFilename}.`;
        } catch (error) {
          if (error.name === 'AbortError') {
            displayMessage(backupFeedback,
              'Partage annulé. Le fichier reste prêt ; touchez le bouton pour réessayer.');
            return;
          }
          console.warn('Le partage de fichier a échoué ; tentative de téléchargement.', error);
          downloadFile(preparedFile, preparedFilename);
          exportMessage = `Partage indisponible ; téléchargement demandé : ${preparedFilename}.`;
        }
      } else {
        downloadFile(preparedFile, preparedFilename);
        exportMessage = `Téléchargement demandé : ${preparedFilename}.`;
      }
      preparedFile = null;
      preparedFilename = '';
      exportButton.textContent = 'Exporter une sauvegarde JSON';
      displayMessage(backupFeedback, exportMessage);
    } catch (error) {
      if (error.name === 'AbortError') {
        displayMessage(backupFeedback, 'Le partage de la sauvegarde a été annulé.');
      } else {
        displayMessage(backupFeedback, error.message, true);
      }
    } finally {
      exportButton.disabled = false;
    }
  }, true);

  const importInput = document.createElement('input');
  importInput.type = 'file';
  importInput.accept = 'application/json,.json';
  importInput.hidden = true;
  const importButton = makeButton('Importer une sauvegarde JSON', () => importInput.click());
  backupActions.append(exportButton, importButton);
  backupCategory.content.append(backupActions, backupFeedback, importInput);

  const importPreview = element('section', 'settings-import-preview');
  importPreview.hidden = true;
  backupCategory.content.append(importPreview);

  async function refreshAfterImport(message) {
    const replacement = await render(options);
    const feedback = replacement.querySelector('.settings-backup-feedback');
    if (feedback) displayMessage(feedback, message);
    section.replaceWith(replacement);
  }

  importInput.addEventListener('change', async () => {
    const file = importInput.files?.[0];
    importInput.value = '';
    if (!file) return;
    importButton.disabled = true;
    importPreview.hidden = false;
    importPreview.replaceChildren(element('p', '', 'Lecture et vérification du fichier…'));
    try {
      const content = await readFile(file);
      const preview = await previewImport(content);
      const title = element('h3', '', 'Aperçu de la fusion');
      const summary = element('p', '',
        `${preview.summary.totalAjoutes} ajout(s), ${preview.summary.totalModifies} modification(s), ${preview.summary.totalInchanges} élément(s) inchangé(s).`);
      const details = element('ul', 'settings-import-counts');
      for (const [storeName, label] of Object.entries(STORE_LABELS)) {
        const counts = preview.summary[storeName];
        if (!counts) continue;
        details.append(element('li', '', `${label} : ${counts.ajoutes} ajout(s), ${counts.modifies} modification(s), ${counts.inchanges} inchangé(s).`));
      }
      const note = element('p', '',
        'La fusion conserve la version la plus récente de chaque élément. Les suppressions logiques seront également importées.');
      const feedback = element('p', 'settings-feedback');
      feedback.setAttribute('aria-live', 'polite');
      const actions = element('div', 'library-actions');
      const confirmButton = makeButton('Confirmer la fusion', async () => {
        confirmButton.disabled = true;
        try {
          const result = await importData(content);
          await refreshAfterImport(
            `Import terminé : ${result.totalAjoutes} ajout(s), ${result.totalModifies} modification(s).`
          );
        } catch (error) {
          displayMessage(feedback, error.message, true);
          confirmButton.disabled = false;
        }
      }, true);
      const cancelButton = makeButton('Annuler', () => {
        importPreview.hidden = true;
        importPreview.replaceChildren();
      });
      actions.append(confirmButton, cancelButton);
      importPreview.replaceChildren(title, summary, details, note, actions, feedback);
    } catch (error) {
      displayMessage(backupFeedback, error.message, true);
      importPreview.hidden = true;
    } finally {
      importButton.disabled = false;
    }
  });

  const configurationCard = element('section', 'settings-card');
  configurationCard.append(
    element('h2', '', 'Configuration des sessions'),
    element('p', 'settings-help',
      'Chaque durée doit être égale à la somme de ses trois parties. Les changements prennent effet à la prochaine génération.')
  );
  const configForm = document.createElement('form');
  configForm.className = 'settings-form';
  const durationRows = element('div', 'settings-duration-list');

  function makeDurationRow(duration, parts) {
    const row = element('fieldset', 'settings-duration-row');
    row.dataset.durationRow = 'true';
    const legend = element('legend', '', 'Durée de session');
    const fields = element('div', 'settings-duration-fields');
    const durationField = makeField('Durée totale', duration, { min: 1 });
    durationField.input.dataset.field = 'duration';
    fields.append(durationField.label);
    for (const [key, label] of [
      ['echauffement', 'Échauffement'],
      ['exercices', 'Exercices'],
      ['repertoire', 'Répertoire']
    ]) {
      const field = makeField(label, parts[key], { min: 0 });
      field.input.dataset.field = key;
      fields.append(field.label);
    }
    const removeButton = makeButton('Supprimer cette durée', () => row.remove());
    removeButton.classList.add('library-button-danger');
    row.append(legend, fields, removeButton);
    return row;
  }

  for (const [duration, parts] of Object.entries(configuration.partsParDuree)
    .sort(([a], [b]) => Number(a) - Number(b))) {
    durationRows.append(makeDurationRow(Number(duration), parts));
  }

  const addDurationRow = element('div', 'settings-add-duration');
  const newDurationField = makeField('Nouvelle durée (minutes)', '', { min: 1 });
  newDurationField.input.placeholder = 'ex. 25';
  newDurationField.input.required = false;
  const durationFeedback = element('p', 'settings-feedback');
  durationFeedback.setAttribute('aria-live', 'polite');
  addDurationRow.append(newDurationField.label);
  addDurationRow.append(makeButton('Ajouter une durée', () => {
    try {
      const duration = readNumber(newDurationField.input, 'La durée', { integer: true, minimum: 1 });
      const currentDurations = [...durationRows.querySelectorAll('[data-field="duration"]')]
        .map((input) => Number(input.value));
      if (currentDurations.includes(duration)) {
        throw new TypeError('Cette durée existe déjà.');
      }
      durationRows.append(makeDurationRow(duration, defaultParts(duration)));
      newDurationField.input.value = '';
      displayMessage(durationFeedback, `Durée de ${duration} minutes ajoutée.`);
    } catch (error) {
      displayMessage(durationFeedback, error.message, true);
    }
  }));
  const durationCategory = makeCollapsibleCategory('Durées et répartition');
  durationCategory.content.append(durationRows, addDurationRow, durationFeedback);
  configForm.append(durationCategory.details);

  const exerciseLimitCategory = makeCollapsibleCategory('Durée maximale des exercices');
  const exerciseMaxField = makeField(
    'Durée maximale acceptée (minutes)', configuration.dureeMaxExercice, { min: 1, max: 10 }
  );
  exerciseMaxField.input.dataset.setting = 'dureeMaxExercice';
  exerciseLimitCategory.content.append(
    exerciseMaxField.label,
    element('p', 'settings-help',
      'Les exercices plus longs restent dans la bibliothèque, mais ne sont pas tirés, même s’ils sont forcés.')
  );
  configForm.append(exerciseLimitCategory.details);

  const familyCapField = makeField('Plafond par famille (min)', configuration.plafondFamille, { min: 1 });
  familyCapField.input.dataset.setting = 'plafondFamille';
  const familyCapCategory = makeCollapsibleCategory('Plafond par famille');
  familyCapCategory.content.append(familyCapField.label);
  configForm.append(familyCapCategory.details);

  const weightCategory = makeCollapsibleCategory('Valeurs des pondérations');
  const reminderDaysField = makeField('Rappel de sauvegarde (jours)', configuration.rappelSauvegardeJours, {
    min: 1
  });
  reminderDaysField.input.dataset.setting = 'rappelSauvegardeJours';
  const weightFields = element('div', 'settings-config-grid');
  for (const [setting, label] of SETTING_LABELS) {
    const field = makeField(label, configuration.valeursReglages[setting], { min: 0, step: '0.1' });
    field.input.dataset.weight = setting;
    weightFields.append(field.label);
  }
  weightCategory.content.append(weightFields);
  configForm.append(weightCategory.details);

  const reminderCategory = makeCollapsibleCategory('Rappel de sauvegarde');
  reminderCategory.content.append(reminderDaysField.label);
  configForm.append(reminderCategory.details);

  const configFeedback = element('p', 'settings-feedback');
  configFeedback.setAttribute('aria-live', 'polite');
  const saveButton = element('button', 'library-button library-button-primary', 'Enregistrer la configuration');
  saveButton.type = 'submit';
  configForm.append(saveButton, configFeedback);

  configForm.addEventListener('invalid', (event) => {
    event.target.closest('details')?.setAttribute('open', '');
  }, true);

  configForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    saveButton.disabled = true;
    try {
      const partsParDuree = {};
      for (const row of durationRows.querySelectorAll('[data-duration-row]')) {
        const duration = readNumber(row.querySelector('[data-field="duration"]'),
          'La durée de session', { integer: true, minimum: 1 });
        if (Object.prototype.hasOwnProperty.call(partsParDuree, duration)) {
          throw new TypeError(`La durée ${duration} minutes est présente plusieurs fois.`);
        }
        const parts = {
          echauffement: readNumber(row.querySelector('[data-field="echauffement"]'), 'L’échauffement'),
          exercices: readNumber(row.querySelector('[data-field="exercices"]'), 'Les exercices'),
          repertoire: readNumber(row.querySelector('[data-field="repertoire"]'), 'Le répertoire')
        };
        if (Object.values(parts).some((value) => !Number.isInteger(value))) {
          throw new TypeError('Les parts doivent être des nombres entiers de minutes.');
        }
        if (Object.values(parts).reduce((sum, value) => sum + value, 0) !== duration) {
          throw new TypeError(`Les parts de la session de ${duration} minutes doivent totaliser ${duration}.`);
        }
        partsParDuree[duration] = parts;
      }
      if (Object.keys(partsParDuree).length === 0) {
        throw new TypeError('Conservez au moins une durée de session.');
      }
      const valeursReglages = {};
      for (const [setting, label] of SETTING_LABELS) {
        valeursReglages[setting] = readNumber(
          configForm.querySelector(`[data-weight="${setting}"]`),
          `Le réglage ${label}`
        );
      }
      const updated = await dataStore.save('configuration', {
        ...configuration,
        partsParDuree,
        dureeMaxExercice: readNumber(exerciseMaxField.input, 'La durée maximale d’un exercice', {
          integer: true,
          minimum: 1,
          maximum: 10
        }),
        plafondFamille: readNumber(familyCapField.input, 'Le plafond par famille', {
          integer: true,
          minimum: 1
        }),
        rappelSauvegardeJours: readNumber(reminderDaysField.input,
          'Le rappel de sauvegarde', { integer: true, minimum: 1 }),
        valeursReglages,
        dateModif: new Date().toISOString()
      });
      configuration = updated;
      updateReminder();
      displayMessage(configFeedback, 'Configuration enregistrée.');
    } catch (error) {
      displayMessage(configFeedback, error.message, true);
    } finally {
      saveButton.disabled = false;
    }
  });
  configurationCard.append(configForm);

  const libraryInfo = element('section', 'settings-card');
  libraryInfo.append(
    element('h2', '', 'Bibliothèque initiale'),
    element('p', 'settings-help',
      'L’import initial de bibliothèque, sans sessions ni réglages, est disponible dans l’onglet Bibliothèque.')
  );

  const status = element('div', 'screen-note settings-status');
  status.setAttribute('aria-live', 'polite');
  const storageLine = element('p', '', 'Stockage persistant : vérification en cours…');
  Promise.resolve(storageStatus).then((result) => {
    storageLine.textContent = `Stockage persistant : ${result}.`;
  });
  const versionLine = element('p');
  const versionLabel = element('span', '', 'chargement…');
  versionLabel.id = 'cache-version';
  versionLine.append('Version du cache : ', versionLabel);
  Promise.resolve(cacheVersion()).then((version) => {
    versionLabel.textContent = version;
  });
  const databaseLine = element('p');
  const databaseLabel = element('span', '', dataInitializationStatus);
  databaseLabel.id = 'database-status';
  databaseLine.append('Base locale : ', databaseLabel);
  status.append(storageLine, versionLine, databaseLine);

  section.append(backupCard, configurationCard, libraryInfo, status);
  backupFeedback.classList.add('settings-backup-feedback');
  return section;
}
