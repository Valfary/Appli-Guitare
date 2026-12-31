import { dataStore } from '../data/database.js';
import { createUuid } from '../data/model.js';
import { ensureInitialCategories, removeNodeBranch } from '../data/library.js';
import { importLibraryData, previewLibraryImport } from '../data/backup.js';

const WEIGHT_OPTIONS = [
  ['herite', 'Hérité'],
  ['desactive', 'Désactivé'],
  ['rare', 'Rare'],
  ['base', 'Base'],
  ['frequent', 'Fréquent']
];
const PIECE_STATUSES = [
  ['backlog', 'À apprendre'],
  ['en_cours', 'En cours'],
  ['entretien', 'Entretien']
];

function createButton(label, action, className = '') {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `library-button ${className}`.trim();
  button.textContent = label;
  button.addEventListener('click', (event) => {
    try {
      Promise.resolve(action(event)).catch((error) => {
        const content = button.closest('.library-screen')?.querySelector('.library-content');
        displayError(content ?? button.parentElement, error);
      });
    } catch (error) {
      const content = button.closest('.library-screen')?.querySelector('.library-content');
      displayError(content ?? button.parentElement, error);
    }
  });
  return button;
}

function createIconButton(icon, label, action, className = '') {
  const button = createButton(icon, action, `library-button-icon ${className}`.trim());
  button.setAttribute('aria-label', label);
  button.title = label;
  return button;
}

function createField(labelText, value, { type = 'text', options, min, max, step = '1', required = false } = {}) {
  const label = document.createElement('label');
  label.className = 'library-field';
  const caption = document.createElement('span');
  caption.textContent = labelText;

  let input;
  if (options) {
    input = document.createElement('select');
    for (const [optionValue, optionLabel] of options) {
      const option = document.createElement('option');
      option.value = optionValue;
      option.textContent = optionLabel;
      input.append(option);
    }
    input.value = value ?? '';
  } else if (type === 'textarea') {
    input = document.createElement('textarea');
    input.value = value ?? '';
    input.rows = 3;
  } else if (type === 'checkbox') {
    input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = Boolean(value);
  } else {
    input = document.createElement('input');
    input.type = type;
    input.value = value ?? '';
    if (min !== undefined) input.min = String(min);
    if (max !== undefined) input.max = String(max);
    if (step !== undefined) input.step = String(step);
    input.required = required;
  }

  label.append(caption, input);
  return { label, input };
}

function readFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error || new Error('Impossible de lire ce fichier.'));
    reader.readAsText(file);
  });
}

function sortByOrder(items) {
  return [...items].sort((a, b) => a.ordre - b.ordre || a.nom.localeCompare(b.nom, 'fr'));
}

function descendantsOf(nodeId, nodes) {
  const result = new Set([nodeId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const node of nodes) {
      if (node.parentId && result.has(node.parentId) && !result.has(node.id)) {
        result.add(node.id);
        changed = true;
      }
    }
  }
  return result;
}

function displayError(container, error) {
  const message = document.createElement('p');
  message.className = 'library-feedback library-feedback-error';
  message.setAttribute('role', 'alert');
  message.textContent = error.message;
  container.replaceChildren(message);
}

export async function render() {
  const section = document.createElement('section');
  section.className = 'screen library-screen';
  let activeTab = 'exercices';
  let pendingImport = null;
  const expandedNodes = new Set();
  const collapsedNodes = new Set();
  await ensureInitialCategories();
  const configuration = await dataStore.getConfiguration();
  if (!configuration) throw new Error('La configuration de la bibliothèque est introuvable.');
  const maxExerciseDuration = configuration.dureeMaxExercice ?? 5;

  async function loadData() {
    const [nodes, exercises, pieces] = await Promise.all([
      dataStore.getAll('noeuds'),
      dataStore.getAll('exercices'),
      dataStore.getAll('morceaux')
    ]);
    return {
      nodes: nodes.filter((node) => !node.supprime),
      exercises: exercises.filter((exercise) => !exercise.supprime),
      pieces: pieces.filter((piece) => !piece.supprime)
    };
  }

  function openEditor(titleText, fields, onSave) {
    const editor = section.querySelector('#library-editor');
    const form = document.createElement('form');
    form.className = 'library-editor-form';
    const title = document.createElement('h2');
    title.textContent = titleText;
    form.append(title);
    const controls = [];
    for (const field of fields) {
      controls.push(field.input);
      form.append(field.label);
    }
    const actions = document.createElement('div');
    actions.className = 'library-actions';
    const feedback = document.createElement('div');
    feedback.setAttribute('aria-live', 'polite');
    const cancel = createButton('Annuler', () => {
      editor.hidden = true;
      editor.replaceChildren();
    });
    const submit = document.createElement('button');
    submit.type = 'submit';
    submit.className = 'library-button library-button-primary';
    submit.textContent = 'Enregistrer';
    actions.append(submit, cancel);
    form.append(actions, feedback);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      submit.disabled = true;
      try {
        await onSave(controls);
        editor.hidden = true;
        editor.replaceChildren();
        await renderContent();
      } catch (error) {
        displayError(feedback, error);
      } finally {
        submit.disabled = false;
      }
    });
    editor.replaceChildren(form);
    editor.hidden = false;
    controls[0]?.focus();
  }

  function openNodeEditor(node, nodes, parentDefault = null) {
    const level = node?.niveau ?? (parentDefault
      ? nodes.find((item) => item.id === parentDefault)?.niveau + 1
      : 1);
    const forbiddenParents = node ? descendantsOf(node.id, nodes) : new Set();
    const possibleParents = nodes
      .filter((item) => item.niveau === level - 1 && !forbiddenParents.has(item.id));
    const parentOptions = level === 1
      ? [['', 'Catégorie racine']]
      : possibleParents.map((item) => [item.id, `${'— '.repeat(item.niveau - 1)}${item.nom}`]);
    const defaultParent = node?.parentId ?? parentDefault ?? '';
    const fields = [
      createField('Nom', node?.nom ?? '', { required: true }),
      createField('Parent', defaultParent, { options: parentOptions }),
      createField('Pondération', node?.reglage ?? 'herite', { options: WEIGHT_OPTIONS }),
      createField('Ordre d’affichage', node?.ordre ?? nodes.length, { type: 'number', min: 0 })
    ];

    openEditor(node ? 'Modifier le nœud' : `Ajouter ${level === 1 ? 'une catégorie' : level === 2 ? 'une sous-catégorie' : 'une famille'}`,
      fields, async ([name, parent, weight, order]) => {
        const now = new Date().toISOString();
        const parentId = level === 1 ? null : parent.value;
        await dataStore.save('noeuds', {
          id: node?.id ?? createUuid(),
          nom: name.value.trim(),
          parentId,
          niveau: level,
          reglage: weight.value,
          ordre: Number(order.value),
          dateModif: now,
          supprime: false
        });
        if (parentId) {
          collapsedNodes.delete(parentId);
          expandedNodes.add(parentId);
        }
      });
  }

  function openExerciseEditor(exercise, family, families) {
    const familyOptions = families.map((item) => [item.id, item.nom]);
    const fields = [
      createField('Nom de l’exercice ou de la variante', exercise?.nom ?? '', { required: true }),
      createField('Famille', exercise?.familleId ?? family?.id, { options: familyOptions }),
      createField(`Durée prévue (minutes, maximum ${maxExerciseDuration})`,
        exercise?.duree ?? Math.min(3, maxExerciseDuration),
        { type: 'number', min: 2, max: maxExerciseDuration }),
      createField('Consigne de l’exercice', exercise?.consigne ?? exercise?.description ?? '', { type: 'textarea' }),
      createField('Lien direct vers l’image de la partition (facultatif)',
        exercise?.lienRessource ?? '', { type: 'url' }),
      createField('Actif', exercise?.actif ?? true, { type: 'checkbox' }),
      createField('Forcer pour une prochaine session', exercise?.force ?? false, { type: 'checkbox' })
    ];

    openEditor(exercise ? 'Modifier l’exercice' : 'Ajouter un exercice', fields,
      async ([name, familyId, duration, instruction, resource, active, forced]) => {
        const now = new Date().toISOString();
        collapsedNodes.delete(familyId.value);
        expandedNodes.add(familyId.value);
        await dataStore.save('exercices', {
          id: exercise?.id ?? createUuid(),
          nom: name.value.trim(),
          familleId: familyId.value,
          duree: Number(duration.value),
          actif: active.checked,
          force: forced.checked,
          forceDepuis: forced.checked
            ? (exercise?.force && exercise.forceDepuis ? exercise.forceDepuis : now)
            : '',
          tempoCible: exercise?.tempoCible ?? null,
          consigne: instruction.value.trim(),
          description: instruction.value.trim(),
          lienRessource: resource.value.trim(),
          dateModif: now,
          supprime: false
        });
      });
  }

  function openPieceEditor(piece) {
    const fields = [
      createField('Titre', piece?.titre ?? '', { required: true }),
      createField('Compositeur (facultatif)', piece?.compositeur ?? ''),
      createField('Statut', piece?.statut ?? 'backlog', { options: PIECE_STATUSES }),
      createField('Priorité manuelle', piece?.priorite ?? 0, { type: 'number', min: 0 }),
      createField('Forcer pour une prochaine session', piece?.force ?? false, { type: 'checkbox' })
    ];

    openEditor(piece ? 'Modifier le morceau' : 'Ajouter un morceau', fields,
      async ([title, composer, state, priority, forced]) => {
        const now = new Date().toISOString();
        await dataStore.save('morceaux', {
          id: piece?.id ?? createUuid(),
          titre: title.value.trim(),
          compositeur: composer.value.trim(),
          statut: state.value,
          priorite: Number(priority.value),
          force: forced.checked,
          forceDepuis: forced.checked
            ? (piece?.force && piece.forceDepuis ? piece.forceDepuis : now)
            : '',
          derniereRevision: piece?.derniereRevision ?? null,
          intervalle: piece?.intervalle ?? null,
          facilite: piece?.facilite ?? null,
          dateModif: now,
          supprime: false
        });
      });
  }

  async function renderContent() {
    const data = await loadData();
    const { nodes, exercises, pieces } = data;
    const oldEditor = section.querySelector('#library-editor');
    const editorContents = oldEditor && !oldEditor.hidden ? oldEditor.firstChild : null;
    section.replaceChildren();

    const title = document.createElement('h1');
    title.textContent = 'Bibliothèque';
    const description = document.createElement('p');
    description.textContent = 'Organise les familles, les exercices et les morceaux de ton répertoire.';
    section.append(title, description);

    const tabs = document.createElement('div');
    tabs.className = 'library-tabs';
    for (const [id, label] of [['exercices', 'Exercices'], ['morceaux', 'Morceaux']]) {
      const button = createButton(label, async () => {
        activeTab = id;
        await renderContent();
      }, activeTab === id ? 'library-tab-active' : '');
      button.setAttribute('aria-pressed', String(activeTab === id));
      tabs.append(button);
    }
    section.append(tabs);

    const editor = document.createElement('div');
    editor.id = 'library-editor';
    editor.className = 'library-editor';
    editor.hidden = true;
    if (editorContents) {
      editor.append(editorContents);
    }
    section.append(editor);

    const content = document.createElement('div');
    content.className = 'library-content';
    section.append(content);

    if (activeTab === 'exercices') {
      renderExercises(content, nodes, exercises);
    } else {
      renderPieces(content, pieces);
    }
  }

  function renderExercises(container, nodes, exercises) {
    const toolbar = document.createElement('div');
    toolbar.className = 'library-actions library-toolbar';
    toolbar.append(
      createButton('Ajouter une catégorie', () => openNodeEditor(null, nodes), 'library-button-primary'),
      createButton('Importer une bibliothèque JSON', () => openLibraryImport(container))
    );
    container.append(toolbar);

    if (nodes.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'library-empty';
      empty.textContent = 'Aucune catégorie. Les catégories Échauffement, Technique et Répertoire sont créées au premier démarrage.';
      container.append(empty);
      return;
    }

    const tree = document.createElement('ul');
    tree.className = 'library-tree';
    const childrenByParent = new Map();
    for (const node of sortByOrder(nodes)) {
      const key = node.parentId ?? '';
      if (!childrenByParent.has(key)) childrenByParent.set(key, []);
      childrenByParent.get(key).push(node);
    }
    const exerciseByFamily = new Map();
    for (const exercise of exercises) {
      if (!exerciseByFamily.has(exercise.familleId)) exerciseByFamily.set(exercise.familleId, []);
      exerciseByFamily.get(exercise.familleId).push(exercise);
    }

    function appendNode(parentList, node) {
      const item = document.createElement('li');
      const row = document.createElement('div');
      row.className = 'library-row';
      const children = childrenByParent.get(node.id) ?? [];
      const familyExercises = node.niveau === 3 ? (exerciseByFamily.get(node.id) ?? []) : [];
      const hasContents = children.length > 0 || familyExercises.length > 0;
      const expanded = !collapsedNodes.has(node.id) && (node.niveau === 1 || expandedNodes.has(node.id));
      const contentId = `library-content-${node.id}`;

      if (hasContents) {
        const disclosure = createIconButton(expanded ? '−' : '+',
          `${expanded ? 'Replier' : 'Déplier'} ${node.nom}`, async () => {
            if (expanded) {
              expandedNodes.delete(node.id);
              collapsedNodes.add(node.id);
            } else {
              collapsedNodes.delete(node.id);
              expandedNodes.add(node.id);
            }
            await renderContent();
          }, 'library-disclosure');
        disclosure.setAttribute('aria-expanded', String(expanded));
        disclosure.setAttribute('aria-controls', contentId);
        row.append(disclosure);
      } else {
        const spacer = document.createElement('span');
        spacer.className = 'library-disclosure-spacer';
        spacer.setAttribute('aria-hidden', 'true');
        row.append(spacer);
      }

      const name = document.createElement('strong');
      name.textContent = node.nom;
      const type = document.createElement('span');
      type.className = 'library-type';
      type.textContent = ['Catégorie', 'Sous-catégorie', 'Famille'][node.niveau - 1];
      row.append(name, type);

      const weight = createField('Pondération', node.reglage, { options: WEIGHT_OPTIONS });
      weight.label.classList.add('library-weight-field', 'library-field-compact');
      weight.input.setAttribute('aria-label', `Pondération de ${node.nom}`);
      weight.input.addEventListener('change', async () => {
        try {
          await dataStore.save('noeuds', { ...node, reglage: weight.input.value, dateModif: new Date().toISOString() });
        } catch (error) {
          displayError(container, error);
        }
      });
      row.append(weight.label);
      row.append(createIconButton('✎', `Modifier ${node.nom}`, () => openNodeEditor(node, nodes)));
      if (node.niveau < 3) {
        row.append(createIconButton('+', `Ajouter ${node.niveau === 1 ? 'une sous-catégorie' : 'une famille'} à ${node.nom}`,
          () => openNodeEditor(null, nodes, node.id)));
      } else {
        row.append(createIconButton('＋', `Ajouter un exercice à ${node.nom}`,
          () => openExerciseEditor(null, node, nodes.filter((item) => item.niveau === 3))));
      }
      if (hasContents) {
        const count = document.createElement('span');
        count.className = 'library-count';
        count.textContent = String(children.length + familyExercises.length);
        count.setAttribute('aria-label', `${children.length + familyExercises.length} élément(s) contenu(s)`);
        row.append(count);
      }
      row.append(createIconButton('×', `Supprimer ${node.nom} et son contenu`, async () => {
        if (!window.confirm(`Supprimer logiquement « ${node.nom} » et tout son contenu ? Ces éléments seront exclus de la bibliothèque, sans effacement physique.`)) {
          return;
        }
        try {
          await removeNodeBranch(node.id);
          await renderContent();
        } catch (error) {
          displayError(container, error);
        }
      }, 'library-button-danger'));
      item.append(row);

      if (familyExercises.length > 0) {
        const exerciseList = document.createElement('ul');
        exerciseList.id = contentId;
        exerciseList.className = 'library-exercises';
        exerciseList.hidden = !expanded;
        for (const exercise of familyExercises) {
          const exerciseItem = document.createElement('li');
          const exerciseRow = document.createElement('div');
          exerciseRow.className = 'library-row library-exercise-row';
          const exerciseName = document.createElement('span');
          exerciseName.className = 'library-exercise-name';
          exerciseName.textContent = `${exercise.nom} · ${exercise.duree} min`;
          exerciseRow.append(exerciseName);
          if (!exercise.actif) {
            const inactive = document.createElement('span');
            inactive.className = 'library-type';
            inactive.textContent = 'Inactif';
            exerciseRow.append(inactive);
          }
          if (exercise.force) {
            const forced = document.createElement('span');
            forced.className = 'library-type library-forced';
            forced.textContent = 'Forcé';
            exerciseRow.append(forced);
          }
          exerciseRow.append(
            createIconButton('✎', `Modifier ${exercise.nom}`,
              () => openExerciseEditor(exercise, node, nodes.filter((item) => item.niveau === 3))),
            createIconButton(exercise.actif ? '◌' : '✓',
              exercise.actif ? `Désactiver ${exercise.nom}` : `Activer ${exercise.nom}`, async () => {
                const disabling = exercise.actif;
                await dataStore.save('exercices', {
                  ...exercise,
                  actif: !exercise.actif,
                  force: disabling ? false : exercise.force,
                  forceDepuis: disabling ? '' : exercise.forceDepuis,
                  dateModif: new Date().toISOString()
                });
                await renderContent();
              }),
            createIconButton(exercise.force ? '!' : '↗',
              exercise.force ? `Retirer le forçage de ${exercise.nom}` : `Forcer ${exercise.nom}`, async () => {
                const now = new Date().toISOString();
                await dataStore.save('exercices', {
                  ...exercise,
                  force: !exercise.force,
                  forceDepuis: exercise.force ? '' : now,
                  dateModif: now
                });
                await renderContent();
              }),
            createIconButton('×', `Supprimer ${exercise.nom}`, async () => {
              if (!window.confirm(`Supprimer logiquement l’exercice « ${exercise.nom} » ?`)) return;
              await dataStore.save('exercices', {
                ...exercise,
                supprime: true,
                force: false,
                forceDepuis: '',
                dateModif: new Date().toISOString()
              });
              await renderContent();
            }, 'library-button-danger')
          );
          exerciseItem.append(exerciseRow);
          exerciseList.append(exerciseItem);
        }
        item.append(exerciseList);
      }

      if (children.length > 0) {
        const childList = document.createElement('ul');
        childList.className = 'library-tree-children';
        childList.id = contentId;
        childList.hidden = !expanded;
        for (const child of children) appendNode(childList, child);
        item.append(childList);
      }
      parentList.append(item);
    }

    for (const root of childrenByParent.get('') ?? []) appendNode(tree, root);
    container.append(tree);
  }

  function renderPieces(container, pieces) {
    const toolbar = document.createElement('div');
    toolbar.className = 'library-actions library-toolbar';
    toolbar.append(createButton('Ajouter un morceau', () => openPieceEditor(null), 'library-button-primary'));
    container.append(toolbar);

    if (pieces.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'library-empty';
      empty.textContent = 'Aucun morceau dans le répertoire.';
      container.append(empty);
      return;
    }

    const list = document.createElement('ul');
    list.className = 'library-piece-list';
    for (const piece of [...pieces].sort((a, b) => a.titre.localeCompare(b.titre, 'fr'))) {
      const item = document.createElement('li');
      const row = document.createElement('div');
      row.className = 'library-row library-piece-row';
      const details = document.createElement('div');
      details.className = 'library-piece-details';
      const title = document.createElement('strong');
      title.textContent = piece.titre;
      const meta = document.createElement('span');
      const status = PIECE_STATUSES.find(([value]) => value === piece.statut)?.[1] ?? piece.statut;
      meta.textContent = [piece.compositeur, status, `Priorité ${piece.priorite}`].filter(Boolean).join(' · ');
      details.append(title, meta);
      row.append(details);
      if (piece.force) {
        const forced = document.createElement('span');
        forced.className = 'library-type library-forced';
        forced.textContent = 'Forcé';
        row.append(forced);
      }
      row.append(
        createIconButton('✎', `Modifier ${piece.titre}`, () => openPieceEditor(piece)),
        createIconButton(piece.force ? '!' : '↗',
          piece.force ? `Retirer le forçage de ${piece.titre}` : `Forcer ${piece.titre}`, async () => {
          const now = new Date().toISOString();
          await dataStore.save('morceaux', {
            ...piece,
            force: !piece.force,
            forceDepuis: piece.force ? '' : now,
            dateModif: now
          });
          await renderContent();
        }),
        createIconButton('×', `Supprimer ${piece.titre}`, async () => {
          if (!window.confirm(`Supprimer logiquement « ${piece.titre} » ?`)) return;
          await dataStore.save('morceaux', {
            ...piece,
            supprime: true,
            force: false,
            forceDepuis: '',
            dateModif: new Date().toISOString()
          });
          await renderContent();
        }, 'library-button-danger')
      );
      item.append(row);
      list.append(item);
    }
    container.append(list);
  }

  async function openLibraryImport(container) {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.hidden = true;
    container.append(input);
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) return;
      try {
        const content = await readFile(file);
        const preview = await previewLibraryImport(content);
        pendingImport = content;

        const panel = document.createElement('section');
        panel.className = 'library-import-preview';
        const title = document.createElement('h2');
        title.textContent = 'Aperçu de la fusion';
        const detail = document.createElement('p');
        detail.textContent = `${preview.totalAjoutes} ajout(s), ${preview.totalModifies} modification(s), ${preview.totalInchanges} élément(s) inchangé(s).`;
        const notice = document.createElement('p');
        notice.textContent = 'Seuls les nœuds, exercices et morceaux seront fusionnés ; les sessions et réglages locaux ne seront pas modifiés.';
        const feedback = document.createElement('div');
        feedback.setAttribute('aria-live', 'polite');
        const actions = document.createElement('div');
        actions.className = 'library-actions';
        actions.append(
          createButton('Confirmer la fusion', async (event) => {
            const confirmButton = event.currentTarget;
            confirmButton.disabled = true;
            try {
              const result = await importLibraryData(pendingImport);
              pendingImport = null;
              const done = document.createElement('p');
              done.className = 'library-feedback';
              done.textContent = `Fusion terminée : ${result.totalAjoutes} ajout(s), ${result.totalModifies} modification(s).`;
              panel.replaceChildren(title, done);
              await renderContent();
              section.querySelector('.library-content')?.prepend(panel);
            } catch (error) {
              displayError(feedback, error);
              confirmButton.disabled = false;
            }
          }, 'library-button-primary'),
          createButton('Annuler', () => {
            pendingImport = null;
            panel.remove();
          })
        );
        panel.append(title, detail, notice, actions, feedback);
        container.prepend(panel);
      } catch (error) {
        displayError(container, error);
      }
    }, { once: true });
    input.click();
  }

  await renderContent();
  return section;
}
