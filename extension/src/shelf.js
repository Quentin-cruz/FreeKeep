// « Mes jeux » : les fiches prix gardées, les jeux suivis et leurs alertes.
import { locked } from './store.js';
import { loadGame } from './sources/lookup.js';
import { fetchSteamItems } from './sources/steamstore.js';
import { mergeOffers, bundlesWith, dealsAbout, verdict, sayVerdict, watchedPrice, checkTarget } from './compare.js';
import { sameGameStrict } from './titles.js';

const HOUR = 3600 * 1000;
export const FRESH = 30 * 60 * 1000; // fiche ouverte à la main : relue au-delà
const RETRY_AFTER = 2 * 60 * 1000;     // fiche incomplète : un site n'avait pas répondu
const FULL_EVERY = 6 * HOUR;         // jeux suivis : tous les stores, toutes les 6 h (le prix Steam, à chaque fois)
const FULL_PER_RUN = 6;
const MAX_SHEETS = 150;
export const MAX_FOLLOWS = 100;

export async function getShelf() {
  const { follows = {}, sheets = {} } = await chrome.storage.local.get(['follows', 'sheets']);
  return { follows, sheets };
}

function change(job) {
  return locked(async () => {
    const shelf = await getShelf();
    const partial = await job(shelf);
    if (partial) await chrome.storage.local.set(partial);
    return { ...shelf, ...partial };
  });
}

function trim(sheets, follows) {
  const extra = Object.keys(sheets).filter((k) => !follows[k]).sort((a, b) => sheets[b].at - sheets[a].at).slice(MAX_SHEETS);
  extra.forEach((k) => delete sheets[k]);
  return sheets;
}

/** Ajoute ce que FreeKeep<3 sait déjà : jeu possédé, bundles, annonces Dealabs, clés Switch ; puis le verdict. */
export function dress(sheet, { deals = [], owned = null, settings = {} } = {}, now = Date.now()) {
  const pc = sheet.platform === 'pc';
  const keys = settings.keyshops !== false;
  const extra = [
    ...dealsAbout(sheet.title, deals.filter((d) => pc || d.platform === sheet.platform || d.platform === 'switch1'), pc ? 'pc' : 'switch'),
    ...(pc ? [] : deals.filter((d) => d.source === 'switchkeys' && d.platform === sheet.platform && sameGameStrict(d.title, sheet.title))
      .map((d) => ({ store: d.merchant, kind: 'key', price: d.price, url: d.url, platform: 'eShop', code: null, approx: false }))),
  ].filter((o) => keys || o.kind !== 'key');
  const offers = mergeOffers(sheet.offers.filter((o) => keys || o.kind !== 'key'), extra);
  const mine = pc && !!owned && (owned.hasApp(sheet.appid) || owned.hasName(sheet.title) || !!owned.hasGogName?.(sheet.title));
  const out = { ...sheet, offers, owned: mine, bundles: pc ? bundlesWith(sheet, deals.filter((d) => d.section === 'bundle'), now) : [] };
  out.verdict = verdict(out, now);
  Object.assign(out.verdict, sayVerdict(out.verdict, out));
  return out;
}

const loading = new Map(); // deux demandes en même temps pour le même jeu : une seule lecture

/** Fiche d'un jeu : la dernière connue si elle est fraîche, sinon relue. Une panne rend l'ancienne fiche. */
export async function sheetOf(key, { maxAge = FRESH, rate, keyshops } = {}) {
  const { sheets } = await getShelf();
  const known = sheets[key];
  if (known && Date.now() - known.at < (known.errors?.length ? Math.min(maxAge, RETRY_AFTER) : maxAge)) return known;
  if (!loading.has(key)) {
    loading.set(key, (async () => {
      const sheet = { ...(await loadGame(key, { rate, keyshops, known })), at: Date.now() };
      // Un site muet cette fois-ci : ses offres d'il y a peu valent mieux que rien.
      if (sheet.errors.length && known && Date.now() - known.at < 24 * HOUR) sheet.offers = mergeOffers(sheet.offers, known.offers);
      if (!sheet.low && known?.low) sheet.low = known.low;
      // Plus bas que tout ce qu'on connaissait : on le retient.
      const best = sheet.offers.find((o) => o.kind === 'official');
      if (best && sheet.low && best.price < sheet.low.price - 0.01) sheet.low = { price: best.price, at: Date.now(), approx: best.approx };
      await change((s) => ({ sheets: trim({ ...s.sheets, [key]: sheet }, s.follows) }));
      return sheet;
    })().finally(() => loading.delete(key)));
  }
  try {
    return await loading.get(key);
  } catch (e) {
    if (known) return { ...known, stale: true };
    throw e;
  }
}

const target = (v) => (v == null || v === '' ? null : Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.round(Number(v) * 100) / 100 : null);

/** Suit un jeu, ou change son prix cible. `target` null = « quand c'est le bon moment ». */
export function follow({ key, title, image, platform, target: wanted, keys, alerted = null }) {
  return change(({ follows }) => {
    if (!/^(steam|eshop):\d+$/.test(key || '')) throw new Error('jeu inconnu');
    if (!follows[key] && Object.keys(follows).length >= MAX_FOLLOWS) throw new Error(`${MAX_FOLLOWS} jeux suivis au maximum`);
    const prev = follows[key];
    follows[key] = {
      key, title: title || prev?.title || '', image: image ?? prev?.image ?? null, platform: platform || prev?.platform || 'pc',
      target: target(wanted), keys: !!keys, addedAt: prev?.addedAt || Date.now(), alerted, // prix déjà vu : pas d'alerte tant qu'il ne baisse pas encore
    };
    return { follows };
  });
}

export const unfollow = (key) => change(({ follows }) => {
  delete follows[key];
  return { follows };
});

/** Jeux suivis d'une sauvegarde : ajoutés sans écraser ceux d'ici. */
export const importFollows = (incoming) => change(({ follows }) => ({
  follows: Object.fromEntries(Object.entries({ ...incoming, ...follows }).slice(0, MAX_FOLLOWS)),
}));

/** Liste affichée : jeux suivis avec leur dernier prix, ceux à acheter maintenant d'abord. */
export function shelfList({ follows, sheets }, context, now = Date.now()) {
  const order = { buy: 0, good: 1, wait: 2, full: 3, none: 4, soon: 4, owned: 5 };
  return Object.values(follows).map((f) => {
    if (!sheets[f.key]) return { ...f, sheet: null, reached: false };
    const s = dress(sheets[f.key], context, now);
    const offer = watchedPrice(s, f.keys);
    return {
      ...f, reached: f.target != null ? !!offer && offer.price <= f.target + 0.001 : s.verdict.level === 'buy', offer,
      sheet: { title: s.title, image: s.image, normal: s.normal, verdict: s.verdict, owned: s.owned, bundles: s.bundles.length, at: s.at, steamEnd: s.steamEnd },
    };
  }).sort((a, b) => Number(b.reached) - Number(a.reached) || (order[a.sheet?.verdict.level] ?? 6) - (order[b.sheet?.verdict.level] ?? 6) || a.title.localeCompare(b.title, 'fr'));
}

/**
 * Relit les prix des jeux suivis et renvoie les alertes à envoyer.
 * Prix Steam : tous, en une seule requête. Les autres stores : les fiches les plus anciennes, quelques-unes à la fois.
 */
export async function checkFollows(context, { rate, now = Date.now(), pause = 400 } = {}) {
  const start = await getShelf();
  const list = Object.values(start.follows);
  if (!list.length) return [];
  const steam = list.filter((f) => f.key.startsWith('steam:')).map((f) => f.key.slice(6));
  let items = {};
  try {
    items = steam.length ? await fetchSteamItems(steam) : {};
  } catch (e) {
    console.warn('[FreeKeep] prix Steam des jeux suivis :', e);
  }
  const due = list.filter((f) => now - (start.sheets[f.key]?.at || 0) > (start.sheets[f.key]?.errors?.length ? RETRY_AFTER : FULL_EVERY)).sort((a, b) => (start.sheets[a.key]?.at || 0) - (start.sheets[b.key]?.at || 0)).slice(0, FULL_PER_RUN);
  for (const f of due) {
    try {
      await sheetOf(f.key, { maxAge: FULL_EVERY, rate });
    } catch (e) {
      console.warn(`[FreeKeep] fiche de ${f.title} :`, e);
    }
    await new Promise((r) => setTimeout(r, pause));
  }
  const alerts = [];
  await change(({ follows, sheets }) => {
    for (const [appid, it] of Object.entries(items)) {
      const sheet = sheets[`steam:${appid}`];
      if (!sheet || !(it.price > 0)) continue;
      const other = sheet.offers.filter((o) => o.store !== 'Steam');
      const url = `https://store.steampowered.com/app/${appid}/`;
      sheet.offers = mergeOffers([{ store: 'Steam', kind: 'official', price: it.price, url, platform: 'Steam', code: null, approx: false }], other);
      Object.assign(sheet, { normal: it.normal || sheet.normal, steamDiscount: it.discount || 0, steamEnd: it.discount ? it.end : null });
    }
    for (const f of Object.values(follows)) {
      if (!sheets[f.key]) continue;
      const sheet = dress(sheets[f.key], context, now);
      if (sheet.owned) continue;
      const { hit, offer, alerted } = checkTarget(f, sheet);
      f.alerted = alerted;
      if (hit) alerts.push({ follow: { ...f }, offer, sheet });
    }
    return { follows, sheets };
  });
  return alerts;
}
