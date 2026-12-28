// Recherche d'un jeu précis et lecture de sa fiche prix, à la demande.
//  - Steam : recherche, prix exact, note, date de sortie
//  - NEXARDA : stores officiels et sites de clés, en euros, code promo compris (sans compte)
//  - CheapShark : plus bas historique, et stores absents de NEXARDA (Epic, GOG…)
//  - Nintendo eShop : jeux Switch
// Steam, NEXARDA et CheapShark répondent à tous : aucune autorisation n'est nécessaire pour chercher un jeu PC.
import { ENDPOINTS } from '../config.js';
import { fetchJson, normText } from '../util.js';
import { lanes } from '../lanes.js';
import { sameGameStrict } from '../titles.js';
import { fetchSteamItems } from './steamstore.js';
import { CHEAPSHARK_STORES, platformOf, dealLink } from './cheapshark.js';
import { parseNexardaFind } from './nexarda.js';
import { DEFAULT_USD_EUR } from './rates.js';
import { parseOffers, mergeOffers, lowInEuros } from '../compare.js';

const MAX_RESULTS = 8;
const clean = (s) => String(s || '').replace(/[™®©]/g, '').replace(/\s+/g, ' ').trim();
const STORE_LABEL = { GreenManGaming: 'Green Man Gaming', DreamGame: 'Dreamgame' };
const PC_LABEL = { steam: 'Steam', gog: 'GOG', epic: 'Epic Games', ubisoft: 'Ubisoft Connect', ea: 'EA app', battlenet: 'Battle.net' };

const nexarda = (url) => lanes.nexarda.json(url, { urgent: true, timeout: 12000 });
const cheapshark = (url) => lanes.cheapshark.json(url, { urgent: true, timeout: 12000 });

const ADULT_ONLY = 3; // avertissement Steam « contenu sexuel réservé aux adultes »

/** Jeux Steam qui correspondent à la recherche (pas les DLC ni les bandes-son). */
export async function searchSteam(term, { adult = false } = {}) {
  const data = await fetchJson(`${ENDPOINTS.steamStoreSearch}?${new URLSearchParams({ term, cc: 'fr', l: 'french' })}`);
  const ids = (data?.items || []).filter((i) => i?.type === 'app').map((i) => String(i.id));
  if (!ids.length) return [];
  const items = await fetchSteamItems(ids, { assets: true, release: true });
  return ids.filter((id) => items[id]?.game && (adult || !items[id].descriptors?.includes(ADULT_ONLY))).slice(0, MAX_RESULTS).map((id) => {
    const it = items[id];
    return { key: `steam:${id}`, title: clean(it.name), image: it.header || null, price: it.price, discount: it.discount || 0, platform: 'pc' };
  });
}

const eshopQuery = (params) => fetchJson(`${ENDPOINTS.eshopSearch}?${new URLSearchParams({
  start: '0', wt: 'json', fl: 'title,url,nsuid_txt,price_regular_f,price_lowest_f,price_discount_percentage_f,image_url_h2x1_s,image_url,playable_on_txt,date_from,publisher', ...params,
})}`);

function eshopGame(doc) {
  const nsuid = (doc?.nsuid_txt || []).map(String).find((n) => n.startsWith('7001'));
  if (!nsuid || !doc.title) return null;
  const platform = (doc.playable_on_txt || []).some((p) => /HAC/i.test(p)) ? 'switch1' : 'switch2';
  return {
    key: `eshop:${nsuid}`, title: clean(doc.title), image: doc.image_url_h2x1_s || doc.image_url || null, price: Number(doc.price_lowest_f) || Number(doc.price_regular_f) || null,
    normal: Number(doc.price_regular_f) || null, discount: Math.round(Number(doc.price_discount_percentage_f) || 0), platform, released: Date.parse(doc.date_from) || null,
    url: doc.url?.startsWith('http') ? doc.url : `https://www.nintendo.com${doc.url || ''}`,
  };
}

/** Jeux Switch qui correspondent à la recherche. */
export async function searchEshop(term, { switch2 = false } = {}) {
  const platform = switch2 ? '(playable_on_txt:HAC OR playable_on_txt:BEE)' : 'playable_on_txt:HAC';
  const data = await eshopQuery({ q: term.replace(/[^\p{L}\p{N} ]+/gu, ' '), fq: `type:GAME AND ${platform}`, rows: String(MAX_RESULTS) });
  // L'eShop renvoie aussi des jeux qui n'ont qu'un mot en commun : tous les mots tapés doivent y être.
  const words = normText(term).split(' ').filter(Boolean);
  return (data?.response?.docs || []).map(eshopGame).filter((g) => g && words.every((w) => normText(g.title).includes(w)));
}

/** Recherche partout où l'utilisateur joue. Une source en panne n'empêche pas l'autre. */
export async function searchGames(term, settings) {
  const q = String(term || '').trim();
  if (q.length < 2) return [];
  const jobs = [];
  if (settings.pc !== false) jobs.push(searchSteam(q, { adult: !(settings.excludedGenres || []).includes('adult') }));
  if (settings.switch) jobs.push(searchEshop(q, { switch2: settings.switch2 }));
  const results = await Promise.allSettled(jobs);
  const ok = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  if (!ok.length) throw results[0]?.reason || new Error('recherche impossible');
  return ok.flat();
}

// NEXARDA ne relie pas tous les jeux à leur page Steam (Red Dead Redemption 2…) : on cherche alors par le titre exact.
async function nexardaId(appid, title) {
  const id = parseNexardaFind(await nexarda(`${ENDPOINTS.nexardaFind}?steam=${encodeURIComponent(appid)}&output=json`));
  if (id) return id;
  const data = await nexarda(`${ENDPOINTS.nexardaSearch}?${new URLSearchParams({ type: 'games', q: title })}`);
  const hit = (data?.results?.items || []).find((i) => i?.game_info?.id && sameGameStrict(i.game_info.name, title));
  return hit ? Number(hit.game_info.id) : null;
}

async function nexardaOffers(appid, title) {
  const id = await nexardaId(appid, title);
  if (!id) return [];
  return parseOffers(await nexarda(`${ENDPOINTS.nexardaPrices}?type=game&id=${id}&currency=EUR`));
}

/** Offres CheapShark (dollars) ramenées au prix normal en euros. */
export function cheapsharkOffers(info, normal, rate) {
  return (info?.deals || []).filter((d) => CHEAPSHARK_STORES[d.storeID] && Number(d.price) > 0 && String(d.storeID) !== '1').map((d) => {
    const usd = Number(d.price);
    const retail = Number(d.retailPrice);
    const price = normal > 0 && retail > 0 ? normal * (usd / retail) : usd * rate;
    return {
      store: STORE_LABEL[CHEAPSHARK_STORES[d.storeID]] || CHEAPSHARK_STORES[d.storeID], kind: 'official', price: Math.round(price * 100) / 100, url: dealLink(d.dealID),
      platform: PC_LABEL[platformOf({ ...d, steamAppID: info.info?.steamAppID })] || 'PC', code: null, approx: true,
    };
  });
}

// `known` : numéro CheapShark déjà trouvé pour ce jeu, pour ne pas le redemander.
// (`games?steamAppID=` est refusé aux navigateurs ; la liste des offres donne le même numéro.)
async function cheapsharkInfo(appid, known) {
  const id = known || (await cheapshark(`${ENDPOINTS.cheapsharkDeals}?steamAppID=${encodeURIComponent(appid)}&pageSize=1`))?.[0]?.gameID;
  return id ? { ...(await cheapshark(`${ENDPOINTS.cheapsharkGames}?id=${encodeURIComponent(id)}`)), id } : null;
}

const settle = async (errors, name, job) => {
  try {
    return await job();
  } catch (e) {
    errors.push(name);
    console.warn(`[FreeKeep] fiche prix, ${name} :`, e);
    return null;
  }
};

/** Fiche d'un jeu Steam, sans verdict (il dépend de ta bibliothèque : voir background). */
export async function loadSteamGame(appid, { rate = DEFAULT_USD_EUR, keyshops = true, known = null } = {}) {
  const it = (await fetchSteamItems([appid], { assets: true, release: true }))[appid];
  if (!it) throw new Error('jeu introuvable sur Steam');
  const title = clean(it.name);
  const url = `https://store.steampowered.com/app/${appid}/`;
  const errors = [];
  const [all, info] = await Promise.all([
    settle(errors, 'NEXARDA', () => nexardaOffers(appid, title)),
    settle(errors, 'CheapShark', () => cheapsharkInfo(appid, known?.csId)),
  ]);
  const steam = it.price > 0 ? [{ store: 'Steam', kind: 'official', price: it.price, url, platform: 'Steam', code: null, approx: false }] : [];
  const offers = mergeOffers(steam, all, cheapsharkOffers(info, it.normal, rate)).filter((o) => keyshops || o.kind !== 'key');
  return {
    key: `steam:${appid}`, appid: String(appid), platform: 'pc', title, url, image: it.header || null, normal: it.normal || null, released: it.released || null,
    rating: it.rating ?? null, reviews: it.reviews || 0, steamEnd: it.discount ? it.end : null, steamDiscount: it.discount || 0, free: it.price === 0,
    offers, low: lowInEuros(info, it.normal, rate), csId: info?.id || known?.csId || null, errors,
  };
}

/** Fiche d'un jeu Switch : prix eShop exact et date de fin. Les autres offres viennent des annonces déjà lues. */
export async function loadEshopGame(nsuid) {
  const data = await eshopQuery({ q: '*', fq: `type:GAME AND nsuid_txt:${nsuid}`, rows: '1' });
  const g = eshopGame(data?.response?.docs?.[0]);
  if (!g) throw new Error('jeu introuvable sur l’eShop');
  const errors = [];
  const priced = await settle(errors, 'prix eShop', () => fetchJson(`${ENDPOINTS.eshopPrice}?country=FR&lang=fr&ids=${nsuid}`));
  const p = priced?.prices?.[0];
  const normal = Number(p?.regular_price?.raw_value) || g.normal;
  const price = Number(p?.discount_price?.raw_value) || (p ? normal : g.price);
  return {
    key: `eshop:${nsuid}`, appid: null, platform: g.platform, title: g.title, url: g.url, image: g.image, normal, released: g.released, rating: null, reviews: 0,
    steamEnd: Date.parse(p?.discount_price?.end_datetime) || null, steamDiscount: normal > price ? Math.round((1 - price / normal) * 100) : 0, free: price === 0,
    offers: price > 0 ? [{ store: 'Nintendo eShop', kind: 'official', price, url: g.url, platform: 'eShop', code: null, approx: false }] : [], low: null, errors,
  };
}

export function loadGame(key, options) {
  const [kind, id] = String(key).split(':');
  if (!/^\d+$/.test(id || '')) throw new Error('jeu inconnu');
  if (kind === 'steam') return loadSteamGame(id, options);
  if (kind === 'eshop') return loadEshopGame(id);
  throw new Error('jeu inconnu');
}
