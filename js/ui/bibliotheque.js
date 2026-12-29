/**
 * Écran Bibliothèque (provisoire pour l'étape 1).
 * @param {HTMLElement} container
 */
export function renderBibliotheque(container) {
  container.innerHTML = `
    <h2 class="screen-title">Bibliothèque</h2>
    <div class="card">
      <p>Écran provisoire de la bibliothèque.</p>
      <p>Tu y géreras l'arbre des exercices (pondération, durées) et la liste de tes morceaux.</p>
    </div>
  `;
}
