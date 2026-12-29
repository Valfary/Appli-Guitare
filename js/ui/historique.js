export function render() {
  const section = document.createElement('section');
  section.className = 'screen';

  const title = document.createElement('h1');
  title.textContent = 'Historique';

  const text = document.createElement('p');
  text.textContent = 'Les séances réalisées apparaîtront ici dans une prochaine étape.';

  section.append(title, text);
  return section;
}
