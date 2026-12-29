function showStartupError(error) {
  const main = document.querySelector('#app-main');
  if (!main) {
    console.error('L’application n’a pas pu démarrer.', error);
    return;
  }

  const message = document.createElement('p');
  message.className = 'loading-message';
  message.textContent = `L’application n’a pas pu démarrer : ${error.message}`;
  main.replaceChildren(message);
  console.error('L’application n’a pas pu démarrer.', error);
}

import('./app.js').catch(showStartupError);
