const NOTE_LABELS = {
  a_revoir: 'À revoir',
  difficile: 'Difficile',
  correct: 'Correct',
  maitrise: 'Maîtrisé'
};

export function latestFeedback(sequence, history) {
  const matching = (history?.sequences ?? [])
    .filter((item) => !item.supprime
      && item.statut === 'terminee'
      && (sequence.type === 'exercice'
        ? item.type === 'exercice' && item.exerciceId === sequence.exerciceId
        : item.type === 'morceau' && item.morceauId === sequence.morceauId))
    .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));
  const last = matching[0];
  if (!last) return null;
  const details = [];
  if (last.note) details.push(NOTE_LABELS[last.note] ?? last.note);
  if (last.commentaire?.trim()) details.push(last.commentaire.trim());
  if (last.tempoAtteint !== null && last.tempoAtteint !== undefined) {
    details.push(`tempo ${last.tempoAtteint}`);
  }
  return details.length ? details.join(' · ') : 'Aucun commentaire à la dernière réalisation.';
}
