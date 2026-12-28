// Fil « Promos » : PC, Switch, bundles. Trié selon tes goûts, trois menus pour affiner, rien d'autre.
import { STORES, PC_STORE_ORDER, BUNDLE_STORES } from '../src/config.js';
import { GENRE_BY_ID } from '../src/genres.js';
import { h, open, money, cover, empty, skeletons } from './dom.js';
import { formatDuration } from '../src/util.js';

const PAGE = 20;
const PRICES = [['', 'Tous les prix'], ['5', 'Moins de 5 €'], ['10', 'Moins de 10 €'], ['20', 'Moins de 20 €'], ['40', 'Moins de 40 €']];
const SORTS = [['best', 'Pour toi'], ['discount', 'Plus grosse remise'], ['price', 'Prix croissant'], ['recent', 'Jeux récents'], ['end', 'Bientôt fini']];
const LABEL = { pc: 'PC', switch: 'Switch', bundle: 'Bundles' };

// Mémoire des choix de l'écran : confort, sans importance si le navigateur la refuse.
const load = () => {
  try {
    return JSON.parse(localStorage.getItem('fk:feed')) || {};
  } catch {
    return {};
  }
};
const ui = { section: 'pc', where: '', max: '', sort: 'best', ...load(), shown: PAGE, rest: false };
const save = () => {
  try {
    localStorage.setItem('fk:feed', JSON.stringify({ section: ui.section, where: ui.where, max: ui.max, sort: ui.sort }));
  } catch { /* rien */ }
};

const isHidden = (S, d) => (d.ids || [d.id]).some((id) => S.dealStates?.[id]?.hidden);
const alive = (d) => !d.end || d.end > Date.now();

/** Fiche prix correspondant à l'annonce, si on sait de quel jeu il s'agit. */
export const keyOf = (d) => (d.section === 'pc' && d.steamAppID ? `steam:${d.steamAppID}` : d.section === 'switch' && /^7001\d+$/.test(d.nsuid || '') ? `eshop:${d.nsuid}` : null);

function places(S) {
  if (ui.section === 'pc') return [['', 'Tous mes stores'], ...PC_STORE_ORDER.filter((id) => S.settings.stores?.[id]).map((id) => [id, STORES[id].short]), ['keyshop', 'Sites de clés']];
  if (ui.section === 'bundle') return [['', 'Tous les sites'], ...Object.values(BUNDLE_STORES).filter((b) => S.settings.bundleStores?.[b.id] !== false).map((b) => [b.id, b.short])];
  return [['', 'Partout'], ['eshop', 'eShop'], ['physical', 'En boîte'], ['keyshop', 'Sites de clés']];
}

const inPlace = (d) => {
  if (!ui.where) return true;
  if (ui.where === 'keyshop') return d.channel === 'keyshop' || !!d.keyshop;
  if (d.section === 'pc') return d.platform === ui.where || !!d.offers?.[ui.where];
  return d.section === 'bundle' ? d.store === ui.where : d.channel === ui.where;
};

// Store choisi : on montre son prix et son lien, même si le jeu est moins cher ailleurs.
const localPrice = (d) => (d.section === 'pc' && d.offers?.[ui.where] && d.platform !== ui.where ? { ...d, ...d.offers[ui.where], platform: ui.where, flags: { ...d.flags, historicLow: false } } : d);

const SORT = {
  best: () => 0, // ordre calculé : envie, note, goûts, prix
  discount: (a, b) => (b.discount ?? 0) - (a.discount ?? 0),
  price: (a, b) => (a.price ?? Infinity) - (b.price ?? Infinity),
  recent: (a, b) => (a.age ?? 99) - (b.age ?? 99),
  end: (a, b) => (a.end ?? Infinity) - (b.end ?? Infinity),
};

const hiddenLabel = (reason) => {
  if (reason === 'owned') return 'déjà dans ta bibliothèque';
  if (reason === 'platform') return 'store non coché';
  if (reason === 'wishlist') return 'souhait Steam vendu ailleurs';
  if (reason?.startsWith('genre:')) return `genre masqué : ${GENRE_BY_ID[reason.slice(6)]?.label || ''}`;
  if (reason?.startsWith('keyword:')) return `licence bannie : ${reason.slice(8)}`;
  return 'masqué';
};

// Trois raisons au plus : pourquoi cette annonce mérite un regard.
function reasons(d) {
  const f = d.flags || {};
  const out = [];
  if (f.priceError) out.push(h('span', { class: 'bad' }, 'Erreur de prix ?'));
  if (f.wishlist) out.push(d.section === 'bundle' ? 'Contient un souhait' : 'Dans tes souhaits');
  if (f.historicLow) out.push(h('span', { class: 'lv-buy' }, 'Plus bas historique'));
  if (f.drop) out.push('Vient de baisser');
  if (d.affinity >= 0.2) out.push('Ton style');
  if (d.bundle) out.push(d.bundle.average ? `${d.bundle.average} % d’avis positifs` : `${d.bundle.good} bons jeux sur ${d.bundle.games}`);
  if (d.bundle?.owned) out.push(`tu en as ${d.bundle.owned}`);
  if (d.temperature >= 100) out.push(`${d.temperature}° sur Dealabs`);
  if (d.rating?.steam) out.push(`${d.rating.steam} % d’avis positifs`);
  if (d.channel === 'physical') out.push('En boîte');
  if (d.end && d.end - Date.now() < 3 * 86400e3) out.push(h('span', { class: d.end - Date.now() < 86400e3 ? 'bad' : '' }, `fin dans ${formatDuration(d.end - Date.now())}`));
  return out.slice(0, 3).flatMap((r, i) => [i ? ' · ' : null, r]);
}

function card(d, { showGame, hide, dim }) {
  const key = keyOf(d);
  const go = () => (key ? showGame(key) : open(d.url));
  const cheaper = d.keyshop && d.channel !== 'keyshop' ? d.keyshop : null;
  const el = h('article', { class: `game${dim ? ' dim' : ''}` },
    cover(d.images, d.label || d.title, { contain: !!d.square, tag: d.section === 'pc' ? STORES[d.platform]?.short : d.platform === 'switch2' ? 'Switch 2' : null }),
    h('div', { class: 'body' },
      h('h3', { class: 'title', title: d.title }, d.label || d.title),
      h('div', { class: 'line' },
        d.price != null ? h('span', { class: 'price' }, money(d.price, d.approx)) : null,
        d.discount ? h('span', { class: 'disc' }, `-${d.discount} %`) : null,
        h('span', { class: 'where' }, d.merchant)),
      cheaper ? h('div', { class: 'line key' }, `Clé à ${money(cheaper.price)}${cheaper.merchant ? ` chez ${cheaper.merchant}` : ''}`) : null,
      d.bundle?.highlights?.length ? h('div', { class: 'line' }, d.bundle.highlights.slice(0, 3).join(', ')) : null,
      dim ? h('div', { class: 'line' }, hiddenLabel(d.hiddenBy)) : h('div', { class: 'line' }, h('span', {}, reasons(d))),
      h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'btn', onclick: () => open(d.url) }, 'Voir l’offre'),
        key ? h('button', { type: 'button', class: 'btn quiet', onclick: go }, 'Comparer') : null,
        h('button', { type: 'button', class: 'btn quiet end', onclick: () => hide(d, !isHiddenNow(d)), title: dim ? 'Remettre' : 'Ne plus me montrer', 'aria-label': dim ? 'Remettre' : 'Ne plus me montrer' }, dim ? 'Remettre' : '✕'))));
  // Toute la carte mène à la fiche ; les boutons gardent leur rôle.
  el.addEventListener('click', (e) => { if (!e.target.closest('button')) go(); });
  el.style.cursor = 'pointer';
  return el;
}
let isHiddenNow = () => false;

/** @param ctx { controls, list, showGame, hide, render, settingsPage } */
export function renderFeed(S, ctx) {
  const { controls, list, render } = ctx;
  isHiddenNow = (d) => isHidden(S, d);
  const w = S.settings;
  const sections = [w.pc && w.pcDeals ? 'pc' : null, w.switch && w.switchDeals ? 'switch' : null, w.pc && w.bundles !== false ? 'bundle' : null].filter(Boolean);
  if (!sections.length) {
    controls.hidden = true;
    list.append(empty('Aucune promo activée', h('button', { type: 'button', class: 'link-btn', onclick: ctx.settingsPage }, 'Choisir dans les réglages')));
    return;
  }
  if (!sections.includes(ui.section)) Object.assign(ui, { section: sections[0], where: '' });
  if (!places(S).some(([v]) => v === ui.where)) ui.where = '';

  const change = (patch) => {
    Object.assign(ui, { shown: PAGE, rest: false }, patch);
    save();
    render();
    list.scrollTop = 0;
  };
  const menu = (name, options, label) => {
    const el = h('select', { class: ui[name] && ui[name] !== 'best' ? 'set' : null, 'aria-label': label }, options.map(([v, t]) => h('option', { value: v, selected: v === ui[name] }, t)));
    el.addEventListener('change', () => change({ [name]: el.value }));
    return el;
  };
  controls.hidden = false;
  controls.replaceChildren(
    sections.length > 1 ? h('div', { class: 'seg' }, sections.map((s) => h('button', { type: 'button', class: s === ui.section ? 'active' : null, 'aria-pressed': String(s === ui.section), onclick: () => change({ section: s, where: '' }) }, LABEL[s]))) : '',
    menu('where', places(S), 'Où'), menu('max', PRICES, 'Prix maximum'), menu('sort', SORTS, 'Ordre'));

  const all = (S.deals || []).filter((d) => d.section === ui.section && alive(d));
  if (!all.length && !S.meta.dealsInitialized) {
    list.append(...skeletons(4));
    return;
  }
  const match = (d) => inPlace(d) && (!ui.max || (d.price != null && d.price <= Number(ui.max)));
  const visible = all.filter((d) => !d.hiddenBy && !isHidden(S, d)).map(localPrice).filter(match);
  const good = visible.filter((d) => d.good);
  const rest = visible.filter((d) => !d.good);
  const rows = [...(ui.rest ? visible : good)].sort(SORT[ui.sort] || SORT.best);
  if (!rows.length) list.append(empty('Rien avec ces choix', rest.length ? 'Il reste des annonces moins intéressantes ci-dessous.' : 'Élargis le prix ou le store.'));
  list.append(...rows.slice(0, ui.shown).map((d) => card(d, ctx)));
  const left = rows.length - ui.shown;
  if (left > 0) list.append(h('button', { type: 'button', class: 'btn more', onclick: () => { ui.shown += PAGE; render(); } }, `Voir plus (${left})`));
  else if (rest.length && !ui.rest) list.append(h('button', { type: 'button', class: 'link-btn more', onclick: () => { ui.rest = true; ui.shown = rows.length + PAGE; render(); } }, `Ajouter ${rest.length} annonces moins intéressantes (vieux jeux, avis moyens…)`));

  const masked = all.filter((d) => d.hiddenBy || isHidden(S, d));
  if (masked.length && left <= 0) {
    const box = h('details', { class: 'note' }, h('summary', {}, `${masked.length} masquées par toi ou tes réglages`));
    box.addEventListener('toggle', () => { if (box.open && box.children.length === 1) box.append(...masked.slice(0, 60).map((d) => card(d, { ...ctx, dim: true }))); }, { once: true });
    list.append(box);
  }
}

/** Jeux populaires en promo, pour donner une idée quand « Mes jeux » est vide. */
export function popular(S, n = 5) {
  return (S.deals || []).filter((d) => d.topRank && d.steamAppID && !d.hiddenBy).sort((a, b) => a.topRank - b.topRank).slice(0, n)
    .map((d) => ({ key: `steam:${d.steamAppID}`, title: d.label || d.title, image: d.images?.[0], price: d.price, normal: d.normalPrice, discount: d.discount }));
}
