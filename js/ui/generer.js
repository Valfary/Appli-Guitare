export function render() {
  const section = document.createElement('section');
  section.className = 'screen';

  const title = document.createElement('h1');
  title.textContent = 'Générer';

  const text = document.createElement('p');
  text.textContent = 'La préparation d’une séance de guitare sera disponible dans une prochaine étape.';

  section.append(title, text);
  return section;
}
