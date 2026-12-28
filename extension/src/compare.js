// Fiche prix d'un jeu : trier les offres, situer le prix par rapport au plus bas connu, dire si c'est le moment.
// Aucun accès réseau ici (voir sources/lookup.js).
import { sameGameStrict, extractGameName } from './titles.js';
import { formatPrice, formatShortDate } from './util.js';

const CONSOLE = /playstation|nintendo|switch|^xbox$|xbox (?:one|series|360)/i;
const GOOD_REGION = /^(global|europe|eu|france|world ?wide)?$/i;
// Places de marché généralistes : objets d'occasion ou physiques, pas des clés.
const NOT_KEYS = /^(amazon|ebay|aliexpress|temu|cex|back market|facebook marketplace|gumtree|newegg|onbuy|musicmagpie|itemku|argos)$/i;
const OTHER_EDITION = /deluxe|ultimate|gold|premium|collector|bundle|season pass|dlc|complete|expansion|erdtree/i;
const cents = (n) => Math.round(n * 100) / 100;

const link = (url) => (/^https:\/\//.test(url || '') ? url : null);
const shopKey = (name) => String(name || '').toLowerCase().replace(/\bstore\b|\bshop\b/g, '').replace(/[^a-z0-9]/g, '');

/** Offres PC d'une réponse NEXARDA : édition standard, Europe ou monde, une par vendeur et launcher. */
export function parseOffers(data) {
  const list = data?.prices?.list;
  if (!data?.success || !Array.isArray(list)) throw new Error(data?.message || 'réponse NEXARDA inattendue');
  if (data.prices.currency && data.prices.currency !== 'EUR') throw new Error(`prix NEXARDA en ${data.prices.currency}`);
  const offers = [];
  for (const o of list) {
    if (!o?.available || !(o.price > 0) || !o.store?.name || !link(o.url)) continue;
    if (CONSOLE.test(o.platform || '') || !GOOD_REGION.test(o.region || '') || NOT_KEYS.test(o.store.name)) continue;
    if (o.edition && !/^standard/i.test(o.edition) && OTHER_EDITION.test(o.edition)) continue;
    offers.push({
      store: o.store.name,
      kind: o.store.official ? 'official' : 'key',
      price: cents(o.price),
      url: o.url,
      platform: o.platform || 'PC',
      code: o.coupon?.available && o.coupon.code ? o.coupon.code : null,
      approx: false,
    });
  }
  return offers;
}

/** Réunit plusieurs listes d'offres : une par vendeur et launcher. La première liste gagne (prix exacts d'abord). */
export function mergeOffers(...lists) {
  const seen = new Map();
  lists.forEach((list, rank) => {
    for (const o of list || []) {
      const shop = `${shopKey(o.store)}|${o.kind}`;
      const id = `${shop}|${String(o.platform).toLowerCase()}`;
      const prev = seen.get(id);
      // Vendeur déjà lu par une source plus précise : le même prix sous un autre launcher est un doublon.
      if (!prev && [...seen.entries()].some(([k, x]) => x.rank < rank && k.startsWith(`${shop}|`))) continue;
      if (!prev || (prev.rank === rank && o.price < prev.o.price)) seen.set(id, { o, rank });
    }
  });
  return flagDoubtful([...seen.values()].map((x) => x.o).sort((a, b) => a.price - b.price));
}

/** Une clé bien moins chère que toutes les autres est souvent un autre produit (compte, DLC, mauvaise région). */
export function flagDoubtful(offers) {
  const keys = offers.filter((o) => o.kind === 'key').sort((a, b) => a.price - b.price);
  if (keys.length < 4) return offers;
  const middle = keys[Math.floor(keys.length / 2)].price;
  return offers.map((o) => (o.kind === 'key' && o.price < middle * 0.4 ? { ...o, doubt: true } : o));
}

const cheapest = (offers, kind) => offers.filter((o) => o.kind === kind && !o.doubt).sort((a, b) => a.price - b.price)[0] || null;

/** Plus bas historique (CheapShark, en dollars) ramené au prix en euros : même remise sur le prix normal. */
export function lowInEuros(info, normal, rate) {
  const low = Number(info?.cheapestPriceEver?.price);
  if (!(low > 0)) return null;
  const retail = Math.max(0, ...(info.deals || []).map((d) => Number(d.retailPrice) || 0));
  const price = normal > 0 && retail > 0 && low <= retail ? normal * (low / retail) : low * rate;
  return { price: cents(price), at: Number(info.cheapestPriceEver.date) * 1000 || null, approx: true };
}

/** Bundles en cours qui contiennent ce jeu, le moins cher d'abord. */
export function bundlesWith(game, bundles = [], now = Date.now()) {
  return bundles
    .filter((b) => b.bundle?.appids?.includes(String(game.appid)) && (!b.end || b.end > now))
    .sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity))
    .slice(0, 3)
    .map((b) => ({ title: b.title, price: b.price ?? null, url: b.url, merchant: b.merchant, games: b.bundle.games, end: b.end || null, note: b.priceNote || null }));
}

/** Annonces Dealabs en cours sur ce jeu (les plus votées d'abord). */
export function dealsAbout(title, deals = [], section = 'pc') {
  return deals
    .filter((d) => d.source === 'dealabs' && d.section === section && d.price > 0 && sameGameStrict(extractGameName(d.title), title))
    .sort((a, b) => (b.temperature || 0) - (a.temperature || 0))
    .slice(0, 4)
    .map((d) => ({ store: d.merchant, kind: d.channel === 'keyshop' ? 'key' : 'official', price: d.price, url: d.url, platform: d.channel === 'physical' ? 'Boîte' : d.platform, code: null, approx: false, temperature: d.temperature ?? null, via: 'Dealabs' }));
}

const OLD_LOW = 18 * 30 * 24 * 3600 * 1000; // un record vieux de 18 mois ne reviendra pas forcément
const near = (price, low, margin) => low > 0 && price <= low * margin + 0.01;

/**
 * Est-ce le moment d'acheter ? Jugé sur les stores officiels ; les clés sont signalées à part.
 * @returns { level: 'owned'|'buy'|'good'|'wait'|'full'|'soon'|'none', best, key, low, keySaving }
 */
export function verdict({ offers = [], normal = null, low = null, owned = false, released = null }, now = Date.now()) {
  const best = cheapest(offers, 'official');
  const key = cheapest(offers, 'key');
  // Le prix du jour peut être un nouveau record.
  const floor = low && best ? Math.min(low.price, best.price) : low?.price ?? null;
  const discount = best && normal > best.price ? Math.round((1 - best.price / normal) * 100) : 0;
  const keySaving = key && best ? Math.round((1 - key.price / best.price) * 100) : null;
  let level;
  if (owned) level = 'owned';
  else if (!best) level = released && released > now ? 'soon' : 'none';
  else if (floor && discount >= 15 && near(best.price, floor, 1.05)) level = 'buy';
  else if (floor && discount >= 20 && near(best.price, floor, 1.25)) level = 'good';
  else if (!floor ? discount >= 40 : discount >= 50 && low.at && now - low.at > OLD_LOW) level = 'good';
  else if (discount < 5) level = 'full';
  else level = 'wait';
  return { level, best, key, low: floor ? (best && best.price < low.price - 0.01 ? { price: best.price, at: null, approx: best.approx } : { ...low }) : null, discount, keySaving: keySaving > 0 ? keySaving : null };
}

const month = (at) => new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(at);

/** Le verdict en mots : { title, text }. */
export function sayVerdict(v, { released = null, free = false } = {}) {
  const seen = v.low ? `${v.low.approx ? '≈ ' : ''}${formatPrice(v.low.price)}${v.low.at ? ` en ${month(v.low.at)}` : ''}` : null;
  const lowest = v.low && v.best && v.best.price <= v.low.price + 0.01;
  const official = {
    owned: ['Tu l’as déjà', ''],
    buy: ['C’est le moment', lowest ? 'Au plus bas connu.' : `Presque au plus bas connu (${seen}).`],
    good: ['Bon prix', seen ? `−${v.discount} %. Déjà vu à ${seen}.` : `−${v.discount} %, sans savoir s’il est déjà descendu plus bas.`],
    wait: ['Attends encore', seen ? `Déjà vu à ${seen}.` : `Seulement −${v.discount} %.`],
    full: ['Plein tarif', seen ? `Attends une promo : déjà vu à ${seen}.` : 'Pas de promo en ce moment.'],
    soon: ['Pas encore sorti', released ? `Sortie le ${formatShortDate(released)}.` : ''],
    none: free ? ['Jeu gratuit', ''] : ['Aucun prix officiel trouvé', ''],
  }[v.level];
  const key = v.key && v.keySaving >= 10 && v.level !== 'owned' ? ` En clé : ${formatPrice(v.key.price)} (−${v.keySaving} %).` : '';
  return { title: official[0], text: `${official[1]}${key}`.trim() };
}

/** Prix qui compte pour l'alerte : store officiel, ou clé si l'utilisateur les accepte pour ce jeu. */
export function watchedPrice(sheet, keys) {
  const pool = [sheet.verdict?.best, keys ? sheet.verdict?.key : null].filter(Boolean);
  return pool.sort((a, b) => a.price - b.price)[0] || null;
}

/**
 * Faut-il prévenir ? Une seule fois par baisse : on se tait tant que le prix ne descend pas encore,
 * et on se réarme quand il est remonté.
 * @param follow { target, keys, alerted } — target null = « préviens-moi quand c'est le bon moment »
 * @returns { hit, offer, alerted }
 */
export function checkTarget(follow, sheet) {
  const offer = watchedPrice(sheet, follow.keys);
  if (!offer) return { hit: false, offer: null, alerted: follow.alerted ?? null };
  const reached = follow.target != null ? offer.price <= follow.target + 0.001 : sheet.verdict.level === 'buy';
  if (!reached) return { hit: false, offer, alerted: null };
  const hit = follow.alerted == null || offer.price < follow.alerted - 0.01;
  return { hit, offer, alerted: hit ? offer.price : follow.alerted };
}
