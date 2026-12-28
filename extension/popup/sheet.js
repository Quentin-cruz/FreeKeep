// Fiche d'un jeu : verdict, meilleurs prix, suivi, toutes les offres.
import { h, open, money, send, snackbar } from './dom.js';
import { formatShortDate, formatDuration, formatAgo } from '../src/util.js';

const FIRST = 5; // offres montrées avant « Voir tout »
const PLATFORM = { switch1: 'Switch', switch2: 'Switch 2' };

const month = (at) => new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(at);

function tile(label, price, sub, { approx, url, cls } = {}) {
  const inside = [h('small', {}, label), h('b', { class: cls }, price == null ? '—' : money(price, approx)), h('small', { title: sub }, sub)];
  return url ? h('button', { type: 'button', class: 'tile', onclick: () => open(url), title: `Ouvrir ${sub}` }, inside) : h('div', { class: 'tile' }, inside);
}

function tiles(s) {
  const { best, key, low } = s.verdict;
  return h('div', { class: 'tiles' },
    tile('Store officiel', best?.price, best?.store || 'introuvable', { approx: best?.approx, url: best?.url, cls: `lv-${s.verdict.level}` }),
    key && !(best && key.price >= best.price) ? tile('Meilleure clé', key.price, `${key.store}${key.code ? ' · code' : ''}`, { approx: key.approx, url: key.url, cls: 'key' }) : null,
    low ? tile('Plus bas connu', low.price, low.at ? month(low.at) : 'aujourd’hui', { approx: low.approx }) : null);
}

function offerRow(o) {
  return h('div', { class: 'offer' },
    h('button', { type: 'button', onclick: () => open(o.url) },
      h('span', { class: 'name' }, o.store),
      o.platform && !['Steam', 'eShop'].includes(o.platform) ? h('small', {}, o.platform) : null,
      o.via ? h('small', {}, `via ${o.via}${o.temperature ? ` ${o.temperature}°` : ''}`) : null,
      o.doubt ? h('small', { class: 'bad', title: 'Beaucoup moins cher que toutes les autres clés : vérifie bien le produit' }, 'à vérifier') : null),
    o.code ? h('button', {
      type: 'button', class: 'code', title: 'Copier le code promo (déjà compté dans le prix)',
      onclick: () => navigator.clipboard.writeText(o.code).then(() => snackbar(`Code ${o.code} copié`)),
    }, o.code) : null,
    h('b', {}, money(o.price, o.approx)));
}

function offers(title, list, note) {
  if (!list.length) return null;
  const rows = h('div', {}, list.slice(0, FIRST).map(offerRow));
  const rest = list.slice(FIRST);
  const more = rest.length ? h('button', { type: 'button', class: 'link-btn more', onclick: () => { rows.append(...rest.map(offerRow)); more.remove(); } }, `Voir les ${rest.length} autres`) : null;
  return [h('div', { class: 'head' }, h('h2', {}, title), note ? h('span', { style: 'font-weight:400' }, note) : null), rows, more];
}

// Suivre : au bon moment, ou sous un prix choisi.
function followBox(s, f, update) {
  const save = async (patch) => {
    const res = await send({ type: 'follow', key: s.key, target: f?.target ?? null, keys: !!f?.keys, ...patch });
    if (res?.error) return snackbar(res.error);
    update(res);
  };
  if (!f) {
    if (s.owned || s.free) return null;
    return h('div', { class: 'follow' }, h('button', { type: 'button', class: 'btn primary', onclick: () => save({}) }, 'Suivre ce jeu et me prévenir'));
  }
  const best = s.verdict.best?.price ?? s.normal;
  const low = s.verdict.low?.price;
  // Des prix ronds sous le prix du jour, pour ne pas avoir à réfléchir
  const ideas = [...new Set([low, best * 0.8, best * 0.6].filter((x) => x > 1).map((x) => Math.floor(x)))].filter((x) => x < best).slice(0, 3);
  const custom = f.target != null && !ideas.includes(f.target);
  const input = h('input', { type: 'number', min: '0', step: '1', inputmode: 'decimal', 'aria-label': 'Prix choisi en euros', value: custom ? f.target : null });
  const send1 = () => { if (input.value !== '' && Number(input.value) !== f.target) save({ target: Number(input.value) }); };
  input.addEventListener('change', send1);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') send1(); });
  const chip = (label, value) => h('button', { type: 'button', class: `chip${f.target === value ? ' on' : ''}`, 'aria-pressed': String(f.target === value), onclick: () => save({ target: value }) }, label);
  return h('div', { class: 'follow on' },
    h('div', { class: 'row' }, h('strong', {}, 'Suivi : préviens-moi'), h('button', { type: 'button', class: 'link-btn', onclick: async () => update(await send({ type: 'unfollow', key: s.key })) }, 'Ne plus suivre')),
    h('div', { class: 'chips' }, s.platform === 'pc' ? chip('au bon moment', null) : null, ideas.map((x) => chip(`à ${x} €`, x)),
      h('label', { class: `field${custom ? ' on' : ''}` }, 'à', input, '€')),
    s.offers.some((o) => o.kind === 'key') || f.keys ? h('label', { class: 'check' },
      h('input', { type: 'checkbox', checked: f.keys, onchange: (e) => save({ keys: e.target.checked }) }), 'Compter aussi les sites de clés') : null);
}

const facts = (s) => [
  PLATFORM[s.platform],
  s.rating != null && s.reviews > 0 ? `${s.rating} % d’avis positifs (${new Intl.NumberFormat('fr-FR', { notation: 'compact' }).format(s.reviews)})` : null,
  s.released ? (s.released > Date.now() ? `sort le ${formatShortDate(s.released)}` : `sorti en ${new Date(s.released).getFullYear()}`) : null,
].filter(Boolean).join(' · ');

/** @param update appelé avec { sheet, follow } quand quelque chose change */
export function renderSheet({ sheet: s, follow }, { back, update, refresh }) {
  const official = s.offers.filter((o) => o.kind === 'official');
  const keys = s.offers.filter((o) => o.kind === 'key');
  const q = encodeURIComponent(s.title);
  return h('div', { class: 'sheet' },
    h('button', { type: 'button', class: 'link-btn back', onclick: back }, '← Retour'),
    s.image ? h('div', { class: `hero${s.platform === 'pc' ? '' : ' flat'}` }, h('img', { src: s.image, alt: '', referrerpolicy: 'no-referrer' })) : null,
    h('h2', {}, s.title),
    h('div', { class: 'line' }, facts(s)),
    h('div', { class: `verdict ${s.verdict.level}` },
      h('strong', { class: `lv-${s.verdict.level}` }, s.verdict.title),
      s.verdict.text ? h('p', {}, s.verdict.text) : null,
      s.steamEnd && s.steamEnd > Date.now() ? h('p', {}, `Promo ${s.platform === 'pc' ? 'Steam' : 'eShop'} encore ${formatDuration(s.steamEnd - Date.now())}`) : null),
    tiles(s),
    s.bundles.map((b) => h('div', { class: 'verdict good' }, h('strong', {}, `Aussi dans un bundle${b.price != null ? ` à ${money(b.price)}` : ''}`),
      h('p', {}, h('button', { type: 'button', class: 'link-btn', style: 'padding:0', onclick: () => open(b.url) }, `${b.title} (${b.games} jeux, ${b.merchant})`)))),
    followBox(s, follow, update),
    offers('Stores officiels', official),
    offers('Sites de clés', keys, 'marché gris : moins cher, sans garantie'),
    s.errors.length || s.stale ? h('p', { class: 'note' }, s.stale ? 'Prix pas à jour : les sites n’ont pas répondu.' : `N’a pas répondu : ${s.errors.join(', ')}.`) : null,
    h('div', { class: 'links' },
      s.appid ? h('button', { type: 'button', class: 'link-btn', onclick: () => open(`https://steamdb.info/app/${s.appid}/`) }, 'SteamDB') : null,
      h('button', { type: 'button', class: 'link-btn', onclick: () => open(s.url) }, s.appid ? 'Page Steam' : 'Page eShop'),
      h('button', { type: 'button', class: 'link-btn', onclick: () => open(`https://www.dealabs.com/search?q=${s.platform === 'pc' ? q : `${q}%20switch`}`) }, 'Dealabs'),
      h('button', { type: 'button', class: 'link-btn', onclick: refresh }, `Relire les prix (${formatAgo(s.at)})`)));
}
