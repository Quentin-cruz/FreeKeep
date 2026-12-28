// FreeKeep — popup. On cherche un jeu, on voit sa fiche ; en dessous : mes jeux, les gratuits, les promos.
import { STALE_AFTER_MS, REPO } from '../src/config.js';
import { isNewer } from '../src/update.js';
import { DENIED, requestAccess } from '../src/access.js';
import { steamApp } from '../src/claim.js';
import { formatAgo } from '../src/util.js';
import { $, h, send, open, money, cover, empty, skeletons, snackbar } from './dom.js';
import { renderSheet } from './sheet.js';
import { renderFeed, popular } from './feed.js';
import { renderFree, freeGames } from './free.js';

let S = null; // état renvoyé par le service worker
const params = new URLSearchParams(location.search);
const VIEWS = ['home', 'free', 'feed'];
const ui = { view: 'home', game: null, search: null, refreshing: false };
if (params.has('tab')) document.body.classList.add('in-tab');

const list = $('#list');
const q = $('#q');
const settingsPage = () => chrome.runtime.openOptionsPage();
const tutorial = () => chrome.tabs.create({ url: chrome.runtime.getURL('onboarding/onboarding.html') });

// ---------- Recherche ----------
let asked = 0;
let typing = null;
function search() {
  const text = q.value.trim();
  clearTimeout(typing);
  if (text.length < 2) {
    ui.search = null;
    return render();
  }
  ui.game = null;
  if (ui.search?.text !== text) ui.search = { text, results: ui.search?.results || null, focus: 0 };
  render();
  const id = ++asked;
  typing = setTimeout(async () => {
    const res = await send({ type: 'search', q: text }).catch((e) => ({ error: e.message }));
    if (id !== asked || !ui.search) return; // une lettre de plus a été tapée entre-temps
    ui.search = { text, results: res?.results || [], error: res?.error || null, done: true, focus: 0 };
    render();
  }, 220);
}

function resultRow(g, i) {
  return h('button', { type: 'button', class: `game${i === ui.search.focus ? ' focus' : ''}`, onclick: () => showGame(g.key) },
    cover(g.image, g.title, { contain: g.platform !== 'pc', tag: g.platform === 'pc' ? null : g.platform === 'switch2' ? 'Switch 2' : 'Switch' }),
    h('span', { class: 'body' }, h('span', { class: 'title' }, g.title),
      h('span', { class: 'line' }, g.price > 0 ? h('span', { class: 'price' }, money(g.price)) : g.price === 0 ? 'Gratuit' : 'Prix non annoncé', g.discount ? h('span', { class: 'disc' }, `-${g.discount} %`) : null)));
}

function renderSearch() {
  const { results, error, done } = ui.search;
  if (!results) return list.append(...skeletons(4));
  if (error) return list.append(empty('Recherche impossible', 'Steam ne répond pas. Réessaie dans un instant.'));
  if (done && !results.length) return list.append(empty('Aucun jeu trouvé', 'Vérifie l’orthographe, ou tape le titre anglais.'));
  list.append(...results.map(resultRow));
}

// ---------- Fiche ----------
let wanted = 0;
async function showGame(key, force = false) {
  const id = ++wanted;
  if (!force) ui.game = { key, data: null, error: null };
  render();
  list.scrollTop = 0;
  const res = await send({ type: 'game', key, force }).catch((e) => ({ error: e.message }));
  if (id !== wanted || ui.game?.key !== key) return;
  if (res?.sheet) ui.game.data = res;
  else if (!ui.game.data) ui.game.error = res?.error || 'réponse vide';
  else snackbar('Les sites n’ont pas répondu');
  render();
}

function back() {
  ui.game = null;
  render();
  if (ui.search) q.focus();
}

function renderGame() {
  const { data, error, key } = ui.game;
  if (error) list.append(h('button', { type: 'button', class: 'link-btn back', onclick: back }, '← Retour'), empty('Fiche indisponible', `${error}. `, h('button', { type: 'button', class: 'link-btn', onclick: () => showGame(key) }, 'Réessayer')));
  else if (!data) list.append(h('button', { type: 'button', class: 'link-btn back', onclick: back }, '← Retour'), h('div', { class: 'skeleton tall' }), ...skeletons(3));
  else list.append(renderSheet(data, { back, refresh: () => showGame(key, true), update: (res) => { if (res?.sheet) ui.game.data = res; render(); } }));
}

// ---------- Mes jeux ----------
const gameRow = (g, line, extra) => h('button', { type: 'button', class: `game${g.reached ? ' hit' : ''}`, onclick: () => showGame(g.key) },
  cover(g.image, g.title, { contain: !!g.platform && g.platform !== 'pc' }),
  h('span', { class: 'body' }, h('span', { class: 'title' }, g.title), h('span', { class: 'line' }, line), extra ? h('span', { class: 'line' }, extra) : null));

function followRow(f) {
  if (!f.sheet) return gameRow(f, 'Prix en cours de lecture…');
  const { verdict: v } = f.sheet;
  const offer = f.offer || v.best;
  const goal = f.target != null ? (f.reached ? h('span', { class: 'state lv-buy' }, `Sous ton prix de ${money(f.target)}`) : `Ton prix : ${money(f.target)}`) : h('span', { class: `state lv-${v.level}` }, v.title);
  return gameRow(f, [
    offer ? h('span', { class: 'price' }, money(offer.price, offer.approx)) : 'Aucun prix',
    offer && f.sheet.normal > offer.price ? h('span', { class: 'disc' }, `-${Math.round((1 - offer.price / f.sheet.normal) * 100)} %`) : null,
    offer ? h('span', { class: `where${offer.kind === 'key' ? ' key' : ''}` }, offer.store) : null,
  ], [goal, !f.keys && v.key && v.keySaving >= 10 ? h('span', { class: 'key' }, `clé ${money(v.key.price)}`) : null, f.sheet.bundles ? 'en bundle' : null]);
}

const saleRow = (g) => gameRow(g, [h('span', { class: 'price' }, money(g.price)), g.discount ? h('span', { class: 'disc' }, `-${g.discount} %`) : null, g.normal > g.price ? h('s', {}, money(g.normal)) : null]);
const head = (text) => h('div', { class: 'head' }, h('h2', {}, text));

function renderHome() {
  const now = S.follows.filter((f) => f.reached);
  const later = S.follows.filter((f) => !f.reached);
  if (!S.follows.length) {
    list.append(empty('Quel jeu tu veux ?', 'Cherche-le en haut : meilleur prix, clés et plus bas connu. Suis-le, et tu seras prévenu au bon moment.'));
  }
  if (now.length) list.append(head('À acheter maintenant'), ...now.map(followRow));
  if (later.length) list.append(head(now.length ? 'Je surveille' : 'Jeux suivis'), ...later.map(followRow));
  if (S.wishes.length) {
    const rows = S.wishes.map(saleRow);
    list.append(head('Ta liste de souhaits Steam en promo'), ...rows.slice(0, 8));
    if (rows.length > 8) {
      const more = h('button', { type: 'button', class: 'link-btn more', onclick: () => more.replaceWith(...rows.slice(8)) }, `Voir les ${rows.length - 8} autres`);
      list.append(more);
    }
  } else if (!S.follows.length) {
    const ideas = popular(S);
    if (ideas.length) list.append(head('Très demandés en ce moment'), ...ideas.map(saleRow));
  }
}

// ---------- Rendu ----------
function render() {
  if (!S) return;
  const counts = { home: S.follows.filter((f) => f.reached).length, free: freeGames(S).available.length };
  document.querySelectorAll('.tab').forEach((t) => {
    const { view } = t.dataset;
    const active = view === ui.view && !ui.game && !ui.search;
    t.classList.toggle('active', active);
    t.setAttribute('aria-selected', String(active));
    const c = t.querySelector('.count');
    c.hidden = !counts[view];
    c.textContent = counts[view] || '';
    c.classList.add('on');
  });
  const top = list.scrollTop;
  $('#controls').hidden = true;
  list.replaceChildren();
  if (ui.game) renderGame();
  else if (ui.search) renderSearch();
  else if (ui.view === 'free') renderFree(S, { list, apply, settingsPage });
  else if (ui.view === 'feed') renderFeed(S, { controls: $('#controls'), list, showGame, hide, render, settingsPage });
  else renderHome();
  list.scrollTop = top;
  renderBanner();
  $('#last-check').textContent = S.meta.lastRefresh ? `Vérifié ${formatAgo(S.meta.lastRefresh)}` : 'Première vérification…';
  const busy = ui.refreshing || S.refreshing;
  $('#btn-refresh').textContent = busy ? 'Vérification…' : 'Actualiser';
  $('#btn-refresh').disabled = busy;
}

const NAMES = {
  epic: 'Epic Games', steam: 'Steam', gamerpower: 'GamerPower', lootscraper: 'LootScraper', cheapshark: 'CheapShark', wanted: 'meilleures ventes Steam', eshop: 'eShop', dealabs: 'Dealabs', pckeys: 'clés PC',
  gog: 'GOG', ea: 'EA', bundles: 'bundles', storebundles: 'bundles Steam et GOG', itchbundles: 'itch.io', switchkeys: 'clés Switch', dealabsPages: 'pages Dealabs', wishlist: 'souhaits Steam', bons_plans: 'promos',
};

function renderBanner() {
  const box = $('#banner');
  box.replaceChildren();
  if (ui.game || ui.search) return;
  if (!S.settings.onboarded) {
    box.append(h('div', { class: 'banner info' }, 'Dis-moi où tu joues (1 minute). ', h('button', { type: 'button', class: 'btn', onclick: tutorial }, S.tutorialStarted ? 'Reprendre' : 'Commencer')));
    return;
  }
  const version = S.meta.update?.version;
  if (S.settings.checkUpdates && version && isNewer(version, chrome.runtime.getManifest().version)) {
    box.append(h('div', { class: 'banner info' }, `FreeKeep<3 ${version} est disponible. `, h('a', { href: REPO, target: '_blank', rel: 'noopener' }, 'Télécharger')));
  }
  if (ui.view === 'home') return;
  if (S.missing?.length) {
    box.append(h('div', { class: 'banner info' }, `${S.missing.length} site${S.missing.length > 1 ? 's' : ''} à autoriser pour voir toutes les promos. `, h('button', { type: 'button', class: 'btn', onclick: () => requestAccess(S.missing) }, 'Autoriser')));
  }
  const errors = Object.entries(ui.view === 'free' ? S.meta.errors || {} : S.meta.dealErrors || {}).filter(([, v]) => v !== DENIED).map(([k]) => NAMES[k] || k);
  if (errors.length) box.append(h('div', { class: 'banner' }, `N’${errors.length > 1 ? 'ont' : 'a'} pas répondu : ${errors.join(', ')}. Derniers prix connus gardés 24 h.`));
}

// ---------- Actions ----------
const apply = (state) => {
  if (state?.settings) S = state;
  render();
};

async function hide(d, hidden) {
  let state = null;
  for (const id of d.ids || [d.id]) state = await send({ type: 'setDealHidden', id, hidden });
  apply(state);
  if (hidden) snackbar(`« ${d.label || d.title} » masqué`, () => hide(d, false));
}

async function refresh() {
  if (ui.refreshing) return;
  ui.refreshing = true;
  render();
  try {
    apply(await send({ type: 'refresh' }));
  } finally {
    ui.refreshing = false;
    render();
  }
}

function setView(view) {
  Object.assign(ui, { view, game: null, search: null });
  q.value = '';
  try {
    localStorage.setItem('fk:view', view);
  } catch { /* rien */ }
  render();
  list.scrollTop = 0;
}

// ---------- Démarrage ----------
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => setView(t.dataset.view)));
$('#btn-refresh').addEventListener('click', refresh);
$('#btn-options').addEventListener('click', settingsPage);
q.addEventListener('input', search);
q.addEventListener('keydown', (e) => {
  const rows = ui.search?.results;
  if (e.key === 'Escape' && (q.value || ui.game)) {
    e.preventDefault(); // sinon le popup se ferme
    if (ui.game) back();
    else setView(ui.view);
  } else if (rows?.length && !ui.game && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
    e.preventDefault();
    ui.search.focus = (ui.search.focus + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length;
    render();
    list.children[ui.search.focus]?.scrollIntoView({ block: 'nearest' });
  } else if (e.key === 'Enter' && rows?.length && !ui.game && ui.search.done) showGame(rows[ui.search.focus].key);
});

let reload = null;
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'session') return;
  clearTimeout(reload);
  reload = setTimeout(async () => {
    S = await send({ type: 'getState' });
    // Pas de nouveau dessin pendant la lecture d'une fiche : un prix en cours de saisie serait perdu.
    if (!ui.game && !ui.search) render();
  }, 200);
});

(async () => {
  let first = params.get('section');
  try {
    first ||= (await chrome.storage.session.get('openSection')).openSection;
    await chrome.storage.session.remove('openSection');
    ui.view = VIEWS.find((v) => v === localStorage.getItem('fk:view')) || 'home';
  } catch { /* stockage indisponible : accueil */ }
  S = await send({ type: 'getState' });
  if (first?.startsWith('game:')) showGame(first.slice(5));
  else if (first) ui.view = first === 'free' ? 'free' : 'feed';
  else if (!params.has('tab')) {
    // Ouvert depuis la page Steam d'un jeu : sa fiche, tout de suite.
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
    const appid = steamApp(tab?.url);
    if (appid) showGame(`steam:${appid}`);
  }
  render();
  q.focus();
  if (!S.meta.lastRefresh || Date.now() - S.meta.lastRefresh > STALE_AFTER_MS) refresh();
})();
