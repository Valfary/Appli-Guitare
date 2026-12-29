export function render({ storageStatus, cacheVersion, dataInitializationStatus }) {
  const section = document.createElement('section');
  section.className = 'screen';

  const title = document.createElement('h1');
  title.textContent = 'Réglages';

  const text = document.createElement('p');
  text.textContent = 'Les réglages de l’application seront disponibles dans une prochaine étape.';

  const status = document.createElement('div');
  status.className = 'screen-note';
  status.setAttribute('aria-live', 'polite');

  const storageLine = document.createElement('p');
  storageLine.textContent = 'Stockage persistant : vérification en cours…';
  storageStatus.then((result) => {
    storageLine.textContent = `Stockage persistant : ${result}.`;
  });

  const versionLine = document.createElement('p');
  const versionLabel = document.createElement('span');
  versionLabel.id = 'cache-version';
  versionLabel.textContent = 'chargement…';
  versionLine.append('Version du cache : ', versionLabel);
  cacheVersion().then((version) => {
    versionLabel.textContent = version;
  });

  const databaseLine = document.createElement('p');
  const databaseLabel = document.createElement('span');
  databaseLabel.id = 'database-status';
  databaseLabel.textContent = dataInitializationStatus;
  databaseLine.append('Base locale : ', databaseLabel);

  status.append(storageLine, versionLine, databaseLine);
  section.append(title, text, status);
  return section;
}
