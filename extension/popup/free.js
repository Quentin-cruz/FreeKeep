// Jeux PC offerts, à garder : disponibles, puis à venir, puis récupérés.
import { STORES } from '../src/config.js';
import { stateFor } from '../src/store.js';
import { wants, showsGame } from '../src/prefs.js';
import { normTitle, formatDuration, formatDate, formatShortDate } from '../src/util.js';
import { h, open, cover, empty, skeletons, send, snackbar } from './dom.js';

const storeName = (id) => STORES[id]?.short || id;

export function freeGames(S) {
  const now = Date.now();
  const w = wants(S.settings);
  const rows = S.games.filter((g) => showsGame(g, w) && !g.hiddenBy && (!g.end || g.end > now)).map((g) => ({ g, s: stateFor(S.states, g) }));
  const active = rows.filter((r) => r.g.status === 'active' && !r.s.claimed);
  const seen = new Set();
  const claimed = Object.entries(S.states).filter(([, s]) => s.claimed && s.snapshot).sort(([, a], [, b]) => (b.claimedAt || 0) - (a.claimedAt || 0)).filter(([, s]) => {
    const id = `${s.snapshot.store}:${normTitle(s.snapshot.title)}`;
    return !seen.has(id) && seen.add(id);
  });
  return {
    available: active.filter((r) => !r.s.hidden).map((r) => r.g),
    hidden: active.filter((r) => r.s.hidden).map((r) => r.g),
    upcoming: w.upcoming ? rows.filter((r) => r.g.status === 'upcoming').map((r) => r.g) : [],
    claimed,
  };
}

const left = (g) => {
  if (!g.end) return 'durée limitée';
  const ms = g.end - Date.now();
  return h('span', { class: ms < 86400e3 ? 'bad' : ms < 3 * 86400e3 ? 'lv-wait' : null, title: `Jusqu’au ${formatDate(g.end)}` }, `encore ${formatDuration(ms)}`);
};

function row(g, line, ...actions) {
  return h('article', { class: 'game' },
    cover(g.images, g.title, { tag: storeName(g.store) }),
    h('div', { class: 'body' },
      h('h3', { class: 'title', title: g.title }, g.title),
      h('div', { class: 'line' }, line, g.worth ? h('span', {}, `vaut ${g.worth}`) : null, g.prime ? h('span', { class: 'lv-wait' }, 'avec Prime') : null, g.cloud ? 'à jouer en cloud' : null, g.via && !g.prime ? `via ${g.via}` : null),
      h('div', { class: 'actions' }, actions)));
}

export function renderFree(S, { list, apply, settingsPage }) {
  if (!wants(S.settings).free) {
    list.append(empty('Jeux gratuits désactivés', h('button', { type: 'button', class: 'link-btn', onclick: settingsPage }, 'Les activer dans les réglages')));
    return;
  }
  if (!S.meta.lastRefresh && !S.games.length) {
    list.append(...skeletons(3));
    return;
  }
  const d = freeGames(S);
  const flag = async (g, type, field, value, text) => {
    apply(await send({ type, key: g.key, [field]: value }));
    if (text) snackbar(text, () => flag(g, type, field, !value));
  };
  const btn = (label, cls, onclick, title) => h('button', { type: 'button', class: `btn ${cls}`, onclick, title }, label);

  if (d.available.length > 1) {
    list.append(h('div', { class: 'head' }, h('h2', {}, `${d.available.length} jeux à récupérer`),
      btn('Tout ouvrir', '', async () => { await send({ type: 'openAll' }); window.close(); })));
  }
  if (!d.available.length) list.append(empty('Rien à récupérer', 'Tu seras prévenu dès qu’un jeu devient gratuit.'));
  d.available.forEach((g) => list.append(row(g, left(g),
    btn('Récupérer', 'primary', async () => { await send({ type: 'openClaim', key: g.key }); window.close(); }),
    btn('Je l’ai', 'quiet', () => flag(g, 'setClaimed', 'claimed', true, `« ${g.title} » marqué récupéré`)),
    btn('✕', 'quiet end', () => flag(g, 'setHidden', 'hidden', true, `« ${g.title} » masqué`), 'Ne plus me montrer'))));

  if (d.upcoming.length) {
    list.append(h('div', { class: 'head' }, h('h2', {}, 'Bientôt gratuits')));
    d.upcoming.forEach((g) => list.append(row(g, g.start ? `dans ${formatDuration(g.start - Date.now())}` : null, btn('Voir la page', 'quiet', () => open(g.url)))));
  }
  if (S.meta.primeHidden) list.append(h('button', { type: 'button', class: 'link-btn more', onclick: settingsPage }, `${S.meta.primeHidden} jeux de plus avec Amazon Prime : l’indiquer dans les réglages`));

  const fold = (title, items, line) => {
    if (!items.length) return;
    const box = h('details', { class: 'note' }, h('summary', {}, `${title} (${items.length})`));
    box.append(...items.slice(0, 200).map(line));
    list.append(box);
  };
  fold('Masqués', d.hidden, (g) => h('div', { class: 'offer' }, h('span', { style: 'flex:1' }, g.title), btn('Remettre', 'quiet', () => flag(g, 'setHidden', 'hidden', false))));
  fold('Déjà récupérés', d.claimed, ([key, s]) => h('div', { class: 'offer' },
    h('span', { style: 'flex:1' }, s.snapshot.title, ' ', h('small', {}, `${storeName(s.snapshot.store)}${s.claimedAt ? `, ${formatShortDate(s.claimedAt)}` : ''}`)),
    btn('Annuler', 'quiet', async () => apply(await send({ type: 'setClaimed', key, claimed: false })))));
}
