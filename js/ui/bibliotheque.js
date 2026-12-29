export function render() {
  const section = document.createElement('section');
  section.className = 'screen';

  const title = document.createElement('h1');
  title.textContent = 'Bibliothèque';

  const text = document.createElement('p');
  text.textContent = 'Les exercices et les morceaux pourront être organisés ici dans une prochaine étape.';

  section.append(title, text);
  return section;
}
