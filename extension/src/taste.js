// Goûts : quels tags Steam reviennent dans tes jeux plus souvent que dans les promos en général.
// Sert seulement à l'ordre du fil : rien n'est masqué à cause des goûts.
const MAIN = 8;       // tags les plus votés d'un jeu
const MIN_GAMES = 10; // en dessous, on ne sait rien de fiable
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

const count = (items) => {
  const out = {};
  for (const it of items) for (const t of new Set((it.tags || []).slice(0, MAIN))) out[t] = (out[t] || 0) + 1;
  return out;
};

/**
 * @param mine fiches { tags } de tes jeux (possédés, suivis, souhaités)
 * @param all  fiches de jeux quelconques, pour comparer (« Action » est partout : ça ne dit rien de toi)
 * @returns { n, tags: { [tag]: poids de -1 à 1 } } ou null
 */
export function buildTaste(mine, all) {
  const a = mine.filter((i) => i?.tags?.length);
  const b = all.filter((i) => i?.tags?.length);
  if (a.length < MIN_GAMES || b.length < MIN_GAMES) return null;
  const ca = count(a);
  const cb = count(b);
  const tags = {};
  for (const t of new Set([...Object.keys(ca), ...Object.keys(cb)])) {
    // Part habituelle de ce tag, puis la tienne (ramenée vers l'habituelle quand tu as peu de jeux)
    const usual = ((cb[t] || 0) + 1) / (b.length + 2);
    const lift = (((ca[t] || 0) + 5 * usual) / (a.length + 5)) / usual;
    const w = clamp(Math.log2(lift) / 2, -1, 1);
    if (Math.abs(w) >= 0.1) tags[t] = Math.round(w * 100) / 100;
  }
  return { n: a.length, tags };
}

/** De -1 (pas du tout ton genre) à 1 (en plein dedans), ou null si on ne sait pas. */
export function affinity(tags, taste) {
  const main = (tags || []).slice(0, MAIN);
  if (!taste || main.length < 3) return null;
  return Math.round((main.reduce((s, t) => s + (taste.tags[t] || 0), 0) / main.length) * 100) / 100;
}
