/**
 * Écran Réglages (provisoire pour l'étape 1).
 * Affiche la version de l'application, l'état du stockage persistant et la vérification de mise à jour.
 * @param {HTMLElement} container
 * @param {{ version: string, stockagePersistant: string, etatSw: string, verifierMiseAJour: () => Promise<void> }} context
 */
export function renderReglages(container, context) {
  container.innerHTML = '';

  const title = document.createElement('h2');
  title.className = 'screen-title';
  title.textContent = 'Réglages';

  const cardInfo = document.createElement('div');
  cardInfo.className = 'card';

  const list = document.createElement('ul');
  list.className = 'info-list';

  const rows = [
    ['Version', `v${context.version}`],
    ['Hors-ligne (Service Worker)', context.etatSw],
    ['Stockage persistant', context.stockagePersistant],
  ];

  for (const [label, value] of rows) {
    const li = document.createElement('li');
    const spanLabel = document.createElement('span');
    spanLabel.className = 'info-label';
    spanLabel.textContent = label;

    const spanValue = document.createElement('span');
    spanValue.className = 'info-value';
    spanValue.textContent = value;

    li.append(spanLabel, spanValue);
    list.append(li);
  }

  cardInfo.append(list);

  const cardActions = document.createElement('div');
  cardActions.className = 'card';

  const note = document.createElement('p');
  note.textContent =
    'Pour appliquer une nouvelle version publiée sur GitHub Pages, vérifie la mise à jour puis recharge l’application.';

  const btnUpdate = document.createElement('button');
  btnUpdate.type = 'button';
  btnUpdate.className = 'btn btn-primary';
  btnUpdate.textContent = 'Vérifier les mises à jour';
  btnUpdate.addEventListener('click', () => {
    context.verifierMiseAJour();
  });

  cardActions.append(note, btnUpdate);
  container.append(title, cardInfo, cardActions);
}
