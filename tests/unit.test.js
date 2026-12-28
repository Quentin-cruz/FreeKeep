import test from 'node:test';
import assert from 'node:assert/strict';
import { parseEpic } from '../extension/src/sources/epic.js';
import { parseGamerPower, detectStore } from '../extension/src/sources/gamerpower.js';
import { parseSteamSearch } from '../extension/src/sources/steam.js';
import { mergeGames } from '../extension/src/merge.js';
import { cleanGamerPowerTitle, titlesMatch, parseUtc, formatDuration } from '../extension/src/util.js';
import { stateFor, patchState, keysForHistory } from '../extension/src/store.js';
import { epicFixture, gamerPowerFixture, steamSearchFixture } from './fixtures.js';
import { lanes, makeLane } from '../extension/src/lanes.js';

for (const lane of Object.values(lanes)) lane.gap = 0; // faux réseau : inutile d'espacer les requêtes

const now = Date.now();
const ALL = ['epic', 'steam', 'gog', 'ubisoft'];

test('Epic : jeux actifs, à venir, payants exclus', () => {
  const items = parseEpic(epicFixture(now), now);
  const byTitle = Object.fromEntries(items.map((i) => [i.title, i]));
  assert.equal(items.length, 4);
  assert.equal(byTitle['Mark of the Deep'].status, 'active');
  assert.equal(byTitle['Mark of the Deep'].url, 'https://store.epicgames.com/fr/p/mark-of-the-deep-f7dc08');
  assert.equal(byTitle['Mark of the Deep'].worth, '19,99 €');
  assert.match(byTitle['Mark of the Deep'].images[0], /motd-wide\.jpg\?w=480/);
  assert.equal(byTitle['Hollow Lantern'].url, 'https://store.epicgames.com/fr/p/hollow-lantern');
  assert.equal(byTitle['Firestone – Idle Clicker Online RPG'].status, 'upcoming');
  assert.equal(byTitle['Mystery Game'].url, 'https://store.epicgames.com/fr/free-games');
  assert.ok(!byTitle['Paid Game On Sale']);
});

test('Epic : réponse invalide -> erreur', () => {
  assert.throws(() => parseEpic({ errors: [] }), /inattendue/);
});

test('GamerPower : stores, expirés, plateformes', () => {
  const items = parseGamerPower(gamerPowerFixture(now), ALL, now);
  const titles = items.map((i) => i.title).sort();
  assert.deepEqual(titles, ['Cozy Farm', 'Ghostrunner', 'Mark of the Deep', 'Neon Abyss', 'Rayman Origins', 'Shadow Tactics']);
  const gog = items.find((i) => i.title === 'Shadow Tactics');
  assert.equal(gog.store, 'gog');
  const ubi = items.find((i) => i.title === 'Rayman Origins');
  assert.equal(ubi.end, null);
  assert.equal(ubi.worth, null);
  assert.deepEqual(parseGamerPower({ status: 0, status_message: 'none' }, ALL), []);
  assert.equal(parseGamerPower(gamerPowerFixture(now), ['epic'], now).length, 1);
  assert.equal(detectStore('PC, DRM-Free, GOG'), 'gog');
  assert.equal(detectStore('PC, Epic Games Store'), 'epic');
});

test('Steam : seuls les -100 % sont retenus', () => {
  const items = parseSteamSearch(steamSearchFixture().results_html);
  assert.equal(items.length, 2);
  assert.equal(items[0].title, 'Cozy Farm™');
  assert.equal(items[0].appid, '555001');
  assert.equal(items[0].worth, '9,99€');
  assert.match(items[0].images[0], /555001\/header\.jpg$/);
  assert.equal(items[1].title, 'Retro Racer: Turbo & Nitro');
});

test('Titres : nettoyage et correspondance', () => {
  assert.equal(cleanGamerPowerTitle('Mark of the Deep (Epic Games) Giveaway'), 'Mark of the Deep');
  assert.equal(cleanGamerPowerTitle('Neon Abyss Steam Key Giveaway'), 'Neon Abyss');
  assert.equal(cleanGamerPowerTitle('Shadow Tactics (GOG) Giveaway'), 'Shadow Tactics');
  assert.ok(titlesMatch('Cozy Farm™', 'Cozy Farm'));
  assert.ok(titlesMatch('Firestone – Idle Clicker Online RPG', 'Firestone Online Idle Clicker RPG'));
  assert.ok(titlesMatch('Control', 'Control'));
  assert.ok(titlesMatch('Death Stranding', 'Death Stranding Director\'s Cut'));
  assert.ok(!titlesMatch('Hades', 'Hades II'));
  assert.ok(!titlesMatch('Far Cry 3', 'Far Cry 5'));
});

test('Fusion multi-sources sans doublons', () => {
  const epic = parseEpic(epicFixture(now), now);
  const steam = parseSteamSearch(steamSearchFixture().results_html);
  const gpw = parseGamerPower(gamerPowerFixture(now), ALL, now);
  const games = mergeGames([epic, steam, gpw], now);

  const motd = games.filter((g) => /mark of the deep/i.test(g.title));
  assert.equal(motd.length, 1, 'Mark of the Deep fusionné');
  assert.deepEqual(motd[0].sources, ['epic', 'gamerpower']);
  assert.equal(motd[0].url, 'https://store.epicgames.com/fr/p/mark-of-the-deep-f7dc08', 'URL officielle prioritaire');

  const cozy = games.find((g) => g.appid === '555001');
  assert.ok(cozy.end, 'date de fin complétée par GamerPower');
  assert.deepEqual(cozy.sources, ['steam', 'gamerpower']);
  assert.equal(cozy.keys.length, 1, 'même titre normalisé -> une seule clé');

  assert.equal(games.filter((g) => g.status === 'upcoming').length, 2);
  assert.equal(games[0].title, 'Hollow Lantern', 'tri : fin la plus proche en premier');
  assert.equal(games.length, 10);
});

test('Jeu à venir qui commence -> actif', () => {
  const later = now + 7 * 86400e3;
  const games = mergeGames([parseEpic(epicFixture(now), now)], later);
  const fs = games.find((g) => g.title.startsWith('Firestone'));
  assert.equal(fs.status, 'active');
});

test('États : clés multiples, historique', () => {
  const states = {};
  const game = { key: 'steam:cozy farm', keys: ['steam:cozy farm', 'steam:cozy farm x'], title: 'Cozy Farm', store: 'steam', url: 'u', images: ['a'] };
  patchState(states, game, { claimed: true, claimedAt: 1 });
  assert.equal(states['steam:cozy farm'].snapshot.title, 'Cozy Farm');
  assert.equal(states['steam:cozy farm x'].alias, 'steam:cozy farm');
  assert.ok(stateFor(states, { keys: ['steam:cozy farm x'] }).claimed);
  assert.deepEqual(keysForHistory(states, 'steam:cozy farm'), ['steam:cozy farm', 'steam:cozy farm x']);
  patchState(states, game, { claimed: false });
  assert.ok(!stateFor(states, game).claimed);
});

test('Utilitaires de date', () => {
  assert.equal(parseUtc('2026-11-27 23:59:59'), Date.UTC(2026, 10, 27, 23, 59, 59));
  assert.equal(parseUtc('N/A'), null);
  assert.equal(formatDuration(2 * 86400e3 + 5 * 3600e3), '2 j 5 h');
  assert.equal(formatDuration(5 * 3600e3 + 7 * 60e3), '5 h 07');
  assert.equal(formatDuration(30e3), '1 min');
});

// ===========================================================================
// v0.1 : giveaways élargis + bons plans
// ===========================================================================
import { DEFAULT_SETTINGS } from '../extension/src/config.js';
import { detectSite } from '../extension/src/sources/gamerpower.js';
import { parseCheapShark, applyHistoricLows } from '../extension/src/sources/cheapshark.js';
import { parseEshop, applyEshopPrices } from '../extension/src/sources/eshop.js';
import { parseRss, classifyDealabs, mergeDealabsItems, mentionsSwitch1 } from '../extension/src/sources/dealabs.js';
import { parsePcKeyName, parseEnebaPc, parseInstantGamingPc, pickSteamRef, buildPcKeyDeals, mergeKeyPrices } from '../extension/src/sources/pckeys.js';
import { parseNexardaFind, parseNexardaPrices, lookupNexarda } from '../extension/src/sources/nexarda.js';
import { normTitle } from '../extension/src/util.js';
import { buildDeals } from '../extension/src/deals.js';
import { parsePrice, titleContains } from '../extension/src/util.js';
import {
  cheapsharkAAAFixture, cheapsharkGemsFixture, cheapsharkGamesFixture, eshopSearchFixture, eshopNintendoFixture,
  eshopPriceFixture, dealabsFeeds, enebaPcFixture, igPcFixture, steamStoreSearchFixture, nexardaFindFixture, nexardaPricesFixture,
} from './fixtures.js';

const S = { ...DEFAULT_SETTINGS, departments: '80', switch: true };
const ALL5 = ['epic', 'steam', 'gog', 'ubisoft', 'ea', 'itch', 'indiegala', 'other'];

test('GamerPower : drops ponctuels (Alienware, itch.io), DLC exclus', () => {
  const items = parseGamerPower(gamerPowerFixture(now), ALL5, now);
  const ghost = items.find((i) => i.title === 'Ghostrunner');
  assert.equal(ghost.store, 'steam');
  assert.equal(ghost.via, 'Alienware Arena');
  const itch = items.find((i) => /Tiny Glade/.test(i.title));
  assert.equal(itch.store, 'itch');
  assert.ok(!items.some((i) => /DLC/.test(i.title)), 'DLC exclu');
  assert.equal(detectSite({ instructions: 'Visit Fanatical and add to cart' }), 'Fanatical');
  assert.equal(parseGamerPower(gamerPowerFixture(now), ['epic', 'steam', 'gog', 'ubisoft'], now).some((i) => i.store === 'itch'), false);
  assert.equal(detectStore('PC, DRM-Free', { instructions: 'Claim it on IndieGala' }), 'indiegala');
  assert.equal(detectStore('PC, Origin'), 'ea');
  assert.equal(detectStore('PC, Battle.net'), 'battlenet');
});

test('Prix et titres : utilitaires', () => {
  assert.equal(parsePrice('3,78€'), 3.78);
  assert.equal(parsePrice('1 299,99 €'), 1299.99);
  assert.equal(parsePrice('Gratuit'), 0);
  assert.equal(parsePrice(''), null);
  assert.ok(titleContains('Hollow Depths sur Nintendo Switch (Dématérialisé)', 'Hollow Depths'));
  assert.ok(!titleContains('Hades II (Steam)', 'Hades'));
  assert.ok(mentionsSwitch1('Metroid Prime 4 sur Nintendo Switch (39.17€ sur Switch 2)'));
  assert.ok(mentionsSwitch1('Mario & Luigi sur Nintendo Switch 1|2'));
  assert.ok(!mentionsSwitch1('Mario Kart World sur Nintendo Switch 2'));
});

test('CheapShark : gros jeux + pépites uniquement, meilleur store, plus bas historique', () => {
  const deals = parseCheapShark([...cheapsharkAAAFixture(), ...cheapsharkGemsFixture()], S);
  const titles = deals.map((d) => d.title).sort();
  assert.deepEqual(titles, ['Cozy Lighthouse', 'Mega Shooter 4', 'Space Saga Remastered']);
  const mega = deals.find((d) => d.title === 'Mega Shooter 4');
  assert.equal(mega.price, 9.89, 'store le moins cher gardé');
  assert.equal(mega.merchant, 'Steam');
  assert.equal(mega.discount, 84);
  assert.ok(mega.flags.aaa);
  assert.match(mega.url, /cheapshark\.com\/redirect\?dealID=deal1011%3D$/, 'dealID déjà encodé non ré-encodé');
  assert.ok(deals.find((d) => d.title === 'Cozy Lighthouse').flags.gem);
  applyHistoricLows(deals, cheapsharkGamesFixture());
  assert.ok(mega.flags.historicLow);
  assert.ok(!deals.find((d) => d.title === 'Space Saga Remastered').flags.historicLow);
  // seuil plus strict
  assert.equal(parseCheapShark(cheapsharkAAAFixture(), { ...S, pcMinDiscount: 80 }).length, 1);
});

test('eShop : pas de shovelware ni de Switch 2, jeux Nintendo dès -20 %, prix exacts', () => {
  const items = parseEshop([eshopSearchFixture(), eshopNintendoFixture()], S);
  const titles = items.map((i) => i.title);
  assert.ok(!titles.includes('Generic Shovelware 3000'));
  assert.ok(!titles.includes('Switch 2 Exclusive Racer'));
  assert.equal(titles[0], 'Super Plumber Odyssey', 'jeu Nintendo en tête');
  assert.match(items[0].url, /^https:\/\/www\.nintendo\.com\/fr-fr\/Jeux\//);
  applyEshopPrices(items, eshopPriceFixture(now));
  const dq = items.find((i) => i.title === 'Dragon Quest Saga XI');
  assert.equal(dq.price, 19.99);
  assert.ok(dq.end > now);
  assert.equal(items.find((i) => i.title === 'Sale Ended Adventure').onSale, false);
});

function dealabsItems(settings = S) {
  const feeds = dealabsFeeds(now);
  const raw = mergeDealabsItems(Object.entries(feeds).flatMap(([feed, xml]) => parseRss(xml).map((it) => ({ ...it, feed }))));
  return raw.map((it) => classifyDealabs(it, settings, now)).filter(Boolean);
}

test('Dealabs : lecture RSS', () => {
  const items = parseRss(dealabsFeeds(now).hot);
  assert.equal(items.length, 7);
  assert.equal(items[0].merchant, 'Amazon');
  assert.equal(items[0].priceText, '41,90€');
  assert.equal(items[0].category, 'Consoles & Jeux vidéo');
  assert.match(items[0].image, /100x100/);
});

test('Dealabs : tri physique / clés / erreur de prix / magasins locaux', () => {
  const items = dealabsItems();
  const byTitle = (re) => items.find((i) => re.test(i.title));
  assert.equal(items.length, 5, items.map((i) => i.title).join(' | '));
  const zelda = byTitle(/Zelda/);
  assert.equal(zelda.section, 'switch');
  assert.equal(zelda.channel, 'physical');
  assert.equal(zelda.price, 41.9);
  assert.match(zelda.images[0], /300x300/);
  assert.equal(byTitle(/SHINOBI/).channel, 'keyshop');
  assert.equal(byTitle(/SHINOBI/).section, 'pc');
  assert.ok(byTitle(/Elden/).flags.priceError, 'erreur de prix gardée même si pas hot');
  assert.ok(byTitle(/Kirby/).flags.local, 'magasin du 80 gardé');
  assert.ok(!byTitle(/Mario Party/), 'magasin du 83 écarté');
  assert.ok(!byTitle(/Mario Kart World/), 'Switch 2 seule écartée');
  assert.ok(!byTitle(/Joy-Con/), 'accessoire écarté');
  assert.ok(!byTitle(/Astro Bot/), 'PS5 écarté');
  assert.ok(!byTitle(/Montre/), 'hors jeux vidéo écarté');
  assert.ok(!byTitle(/Random Game/), 'pas hot -> écarté');
  assert.ok(!byTitle(/Old Deal/), 'trop vieux');
  assert.equal(dealabsItems({ ...S, dealabsOnlyHot: false }).length, 6);
  assert.equal(dealabsItems({ ...S, departments: '80, 83' }).length, 6);
});

// Clés PC lues sur Eneba et Instant Gaming, comparées au prix Steam : aucun compte nécessaire.
const pcKeyRefs = (names, at = now) => Object.fromEntries(names.map((n) => [normTitle(n), { ref: pickSteamRef(steamStoreSearchFixture(n), n), at }]));
const pcKeys = (lows = {}, at = now) => {
  const keys = [...parseEnebaPc(enebaPcFixture()), ...parseInstantGamingPc(igPcFixture())];
  return buildPcKeyDeals(keys, pcKeyRefs(['Mega Shooter 4', 'Open World Epic', 'Indie Gem']), lows, at);
};

test('Clés PC : noms Eneba / Instant Gaming, régions, DLC', () => {
  assert.deepEqual(parsePcKeyName('Elden Ring (PC) Clé Steam EUROPE'), { name: 'Elden Ring' });
  assert.deepEqual(parsePcKeyName('Ready or Not Steam Key (PC) GLOBAL'), { name: 'Ready or Not' });
  assert.deepEqual(parsePcKeyName('Human : Fall Flat clé Steam GLOBAL'), { name: 'Human : Fall Flat' });
  assert.deepEqual(parsePcKeyName('Football Manager 27 - PC & Mac (Steam)'), { name: 'Football Manager 27' });
  assert.equal(parsePcKeyName('Elden Ring Steam Key NORTH AMERICA'), null, 'autre région');
  assert.equal(parsePcKeyName('Elden Ring - PC (Steam) - US'), null, 'autre région');
  assert.equal(parsePcKeyName('Elden Ring - Season Pass Steam Key GLOBAL'), null, 'pas un jeu');
  assert.equal(parsePcKeyName('Elden Ring - Xbox Series X|S'), null, 'pas une clé Steam');

  const en = parseEnebaPc(enebaPcFixture());
  assert.deepEqual(en.map((k) => [k.name, k.price]), [['Mega Shooter 4', 7.49], ['Open World Epic', 17.99]], 'rupture, autre région, DLC et carte écartés');
  const ig = parseInstantGamingPc(igPcFixture());
  assert.deepEqual(ig.map((k) => [k.name, k.price]), [['Open World Epic', 18.49], ['Indie Gem', 4.99]], 'prix JSON ou affiché');
  assert.throws(() => parseEnebaPc('<html></html>'), /Eneba/);

  const ref = pickSteamRef(steamStoreSearchFixture('Open World Epic'), 'Open World Epic');
  assert.deepEqual(ref, { appid: '900301', title: 'Open World Epic', regular: 59.99, now: 59.99, meta: 88 }, 'le jeu, pas sa bande-son');
  assert.equal(pickSteamRef(steamStoreSearchFixture('Inconnu'), 'Inconnu'), null);
});

test('Clés PC : meilleur prix par jeu, vraies affaires seulement, plus bas suivi sans GG.deals', () => {
  const { items, prices } = pcKeys();
  const owe = items.find((d) => d.steamAppID === '900301');
  assert.equal(owe.price, 17.99, 'Eneba moins cher qu’Instant Gaming');
  assert.equal(owe.merchant, 'Eneba');
  assert.equal(owe.discount, 70);
  assert.ok(owe.candidate && !owe.flags.historicLow, 'pas encore assez de suivi pour parler de record');
  assert.equal(owe.rating.metacritic, 88);
  assert.ok(!items.find((d) => d.steamAppID === '900101').candidate, '-24 % : pas une affaire');
  assert.ok(!items.find((d) => d.steamAppID === '900500').candidate, 'à peine moins cher que la promo Steam');
  assert.deepEqual(prices['900101'], { keyshop: 7.49, currency: 'EUR', url: 'https://www.eneba.com/fr/steam-mega', merchant: 'Eneba' });

  // Suivi depuis plus d'un mois, jamais vu aussi bas : plus bas historique
  const lows = { 900301: { price: 18.5, since: now - 40 * 24 * 3600e3 } };
  assert.ok(pcKeys(lows).items.find((d) => d.steamAppID === '900301').flags.historicLow);
  assert.equal(lows['900301'].price, 17.99, 'plus bas mis à jour');
});

test('NEXARDA : meilleure clé Steam, sans compte, code promo compris', () => {
  assert.equal(parseNexardaFind(nexardaFindFixture(900101)), 11);
  assert.equal(parseNexardaFind(nexardaFindFixture(1)), null, 'absent du catalogue');
  assert.throws(() => parseNexardaFind({ success: false, code: 'rate_limited', message: 'Too many requests' }), /Too many/);
  const mega = parseNexardaPrices(nexardaPricesFixture(11));
  assert.deepEqual({ ...mega, url: undefined }, { keyshop: 6.49, currency: 'EUR', url: undefined, merchant: 'Gamivo', code: 'NEXARDA10', shops: 2 });
  assert.ok(mega.url.startsWith('https://nexarda.co/'), 'lien NEXARDA gardé tel quel');
  const owe = parseNexardaPrices(nexardaPricesFixture(31));
  assert.equal(owe.merchant, 'HRK Game', 'Amazon, autre région, Deluxe et rupture écartés');
  assert.equal(owe.keyshop, 12.4);
  assert.equal(parseNexardaPrices(nexardaPricesFixture(99)), null);
  assert.throws(() => parseNexardaPrices({ success: true, prices: { currency: 'GBP', list: [] } }), /GBP/);
});

test('NEXARDA : quelques jeux par vérification, absents retenus, prix relus toutes les 6 h', async () => {
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    const u = new URL(url);
    const body = u.pathname.endsWith('/find') ? nexardaFindFixture(Number(u.searchParams.get('steam'))) : nexardaPricesFixture(Number(u.searchParams.get('id')));
    return new Response(JSON.stringify(body));
  };
  try {
    const limits = { perRun: 3, priceTtl: 6 * 3600e3, foundTtl: 30 * 86400e3, missTtl: 3 * 86400e3 };
    const cache = {};
    const ids = ['900101', '42', '900301', '900101'];
    let out = await lookupNexarda(ids, cache, now, limits);
    assert.equal(calls.length, 3, 'budget respecté');
    assert.deepEqual(Object.keys(out), ['900101']);
    assert.equal(cache.ids['42'].id, null, 'absent retenu');
    out = await lookupNexarda(ids, cache, now + 60e3, limits);
    assert.deepEqual(Object.keys(out).sort(), ['900101', '900301'], 'la suite au passage suivant');
    assert.equal(calls.length, 5, 'ni le jeu absent ni le prix récent ne sont redemandés');
    await lookupNexarda(ids, cache, now + 7 * 3600e3, limits);
    assert.ok(calls.slice(5).every((u) => u.includes('/prices')), 'numéros NEXARDA gardés, prix relus');
  } finally {
    globalThis.fetch = real;
  }
});

test('Clés PC : le prix NEXARDA plus bas remplace celui des meilleures ventes', () => {
  const lows = {};
  const built = pcKeys(lows);
  const found = { 900101: { keyshop: 6.49, currency: 'EUR', url: 'https://nexarda.co/plg/1', merchant: 'Gamivo', code: 'NEXARDA10', shops: 2 }, 900301: { keyshop: 19, currency: 'EUR', url: 'https://nexarda.co/plg/2', merchant: 'HRK Game' } };
  const { items, prices } = mergeKeyPrices(built, found, lows, now);
  assert.equal(prices['900101'].keyshop, 6.49);
  assert.equal(prices['900301'].keyshop, 17.99, 'Eneba reste moins cher');
  const mega = items.find((d) => d.steamAppID === '900101');
  assert.deepEqual([mega.price, mega.merchant, mega.code, mega.discount], [6.49, 'Gamivo', 'NEXARDA10', 34]);
  assert.equal(built.items.find((d) => d.steamAppID === '900101').price, 7.49, 'la liste d’origine n’est pas modifiée');
  assert.equal(lows['900101'].price, 6.49);
});

test('buildDeals : fusion Dealabs ↔ eShop, prix clé, affaires exceptionnelles, chute soudaine', () => {
  const cs = parseCheapShark([...cheapsharkAAAFixture(), ...cheapsharkGemsFixture()], S);
  applyHistoricLows(cs, cheapsharkGamesFixture());
  const es = parseEshop([eshopSearchFixture(), eshopNintendoFixture()], S);
  applyEshopPrices(es, eshopPriceFixture(now));
  const keys = pcKeys();
  const history = {};
  const lists = () => ({
    cheapshark: structuredClone(cs),
    eshop: structuredClone(es.filter((i) => i.onSale !== false)),
    dealabs: dealabsItems(),
    pckeys: structuredClone(keys.items),
  });
  const deals = buildDeals(lists(), history, keys.prices, now);

  const sw = deals.filter((d) => d.section === 'switch');
  const pc = deals.filter((d) => d.section === 'pc');
  assert.equal(sw.length, 5, sw.map((d) => d.title).join(' | '));
  assert.equal(pc.length, 6, pc.map((d) => d.title).join(' | '));
  const hollow = sw.find((d) => d.title === 'Hollow Depths');
  assert.ok(hollow.flags.hot && hollow.dealabsUrl, 'deal eShop marqué hot grâce à Dealabs');
  assert.ok(!sw.some((d) => d.source === 'dealabs' && /Hollow/.test(d.title)), 'pas de doublon');
  assert.ok(hollow.exceptional);
  const mega = pc.find((d) => d.title === 'Mega Shooter 4');
  assert.equal(mega.keyshop.price, 7.49);
  assert.ok(mega.exceptional);
  assert.ok(pc.find((d) => /Elden/.test(d.title)).exceptional);
  assert.ok(!pc.find((d) => d.title === 'Space Saga Remastered').exceptional);
  assert.equal(deals[0].flags.priceError, true, 'erreur de prix en tête');

  // 2e vérification : le prix clé d'Open World Epic chute de 17,99 € à 8,99 €
  const keys2 = structuredClone(keys);
  keys2.items.find((d) => d.steamAppID === '900301').price = 8.99;
  keys2.prices['900301'].keyshop = 8.99;
  const deals2 = buildDeals({ ...lists(), pckeys: keys2.items }, history, keys2.prices, now + 3 * 3600e3);
  const ow = deals2.find((d) => d.title === 'Open World Epic');
  assert.ok(ow.flags.drop && ow.exceptional);
  assert.equal(ow.prevPrice, 17.99);
});


// ===========================================================================
// v0.2 : personnalisation
// ===========================================================================
import { effective, wants, bannedKeyword, sameGameStrict, extractGameName, makeOwnedIndex, hiddenReason } from '../extension/src/prefs.js';
import { genresOf } from '../extension/src/genres.js';
import { parseSteamProfile, parseGamesXml } from '../extension/src/sources/steamlibrary.js';
import { platformOf } from '../extension/src/sources/cheapshark.js';
import { pcPlatformOf } from '../extension/src/sources/dealabs.js';
import { steamGamesXmlFixture } from './fixtures.js';

test('Niveaux d’exigence et sections actives', () => {
  assert.equal(effective({ ...DEFAULT_SETTINGS, level: 'strict' }).pcMinDiscount, 75);
  assert.equal(effective({ ...DEFAULT_SETTINGS, level: 'custom', pcMinDiscount: 55 }).pcMinDiscount, 55);
  assert.deepEqual(wants({ ...DEFAULT_SETTINGS }).sections, ['free', 'pc', 'bundle']);
  assert.deepEqual(wants({ ...DEFAULT_SETTINGS, switch: true }).sections, ['free', 'pc', 'bundle', 'switch']);
  assert.deepEqual(wants({ ...DEFAULT_SETTINGS, pc: false, switch: true }).sections, ['switch']);
  const noStore = { ...DEFAULT_SETTINGS, stores: Object.fromEntries(Object.keys(DEFAULT_SETTINGS.stores).map((k) => [k, false])) };
  assert.deepEqual(wants(noStore).sections, []);
  assert.equal(wants({ ...DEFAULT_SETTINGS, stores: { ...DEFAULT_SETTINGS.stores, epic: false } }).upcoming, false);
});

test('Mots-clés bannis et jeux possédés (correspondance stricte)', () => {
  assert.equal(bannedKeyword('EA SPORTS FC 25 (Steam)', ['EA Sports FC']), 'EA Sports FC');
  assert.equal(bannedKeyword('Assassin’s Creed Mirage', ["Assassin's Creed"]), "Assassin's Creed");
  assert.equal(bannedKeyword('Fifty Shades', ['FIFA']), null);
  assert.equal(extractGameName('DOOM Eternal sur PC (Dématérialisé - Steam)'), 'DOOM Eternal');
  assert.ok(sameGameStrict('The Witcher 3: Wild Hunt', 'The Witcher 3: Wild Hunt GOTY Edition'));
  assert.ok(!sameGameStrict('Hollow Knight', 'Hollow Knight Silksong'));
  assert.ok(!sameGameStrict('DOOM', 'DOOM Eternal'));
  const owned = makeOwnedIndex({ appids: ['900101'], names: ['DOOM', 'Celeste'] });
  assert.ok(owned.hasApp('900101'));
  assert.ok(owned.hasName('Celeste sur PC (Steam)'));
  assert.ok(!owned.hasName('DOOM Eternal sur PC (Steam)'));
});

test('Genres : tags et avertissements Steam, eShop et titre', () => {
  const appInfo = {
    1: { descriptors: [], tags: [19, 701] },
    2: { descriptors: [3], tags: [492] },
    3: { descriptors: [], tags: [1667, 1662] },
    // GTA V : « Racing » n'est que son 12e tag
    4: { descriptors: [5], tags: [1695, 19, 3859, 6378, 1100687, 1697, 3839, 1774, 21, 4182, 3814, 699] },
  };
  assert.ok(genresOf({ title: 'X', steamAppID: '1' }, appInfo).has('sport'));
  assert.ok(genresOf({ title: 'X', steamAppID: '2' }, appInfo).has('adult'));
  assert.ok(genresOf({ title: 'X', steamAppID: '3' }, appInfo).has('horror'));
  assert.ok(genresOf({ title: 'Kart', categories: ['racing', 'action'] }).has('racing'));
  assert.ok(genresOf({ title: 'Resident Evil 4 (Steam)' }).has('horror'));
  assert.ok(!genresOf({ title: 'Celeste' }).size);
  assert.ok(!genresOf({ title: 'GTA V', steamAppID: '4' }, appInfo).has('shooter'));
});

test('hiddenReason : mot-clé > genre > possédé ; la liste de souhaits ignore les genres', () => {
  const settings = { ...DEFAULT_SETTINGS, excludedGenres: ['horror'], bannedKeywords: ['FIFA'] };
  const owned = makeOwnedIndex({ appids: ['10'], names: [] });
  const appInfo = { 20: { descriptors: [], tags: [1667] } };
  assert.equal(hiddenReason({ title: 'FIFA 23', section: 'pc', flags: {} }, settings, { owned }), 'keyword:FIFA');
  assert.equal(hiddenReason({ title: 'Scary', steamAppID: '20', section: 'pc', flags: {} }, settings, { appInfo, owned }), 'genre:horror');
  assert.equal(hiddenReason({ title: 'Scary', steamAppID: '20', section: 'pc', flags: { wishlist: true } }, settings, { appInfo, owned }), null);
  assert.equal(hiddenReason({ title: 'Owned', steamAppID: '10', section: 'pc', flags: {} }, settings, { owned }), 'owned');
  assert.equal(hiddenReason({ title: 'Owned', steamAppID: '10', section: 'pc', flags: {} }, { ...settings, hideOwned: false }, { owned }), null);
});

test('Profil Steam : liens acceptés + lecture de la bibliothèque', () => {
  assert.deepEqual(parseSteamProfile('https://steamcommunity.com/id/quentin_80/'), { kind: 'id', id: 'quentin_80' });
  assert.deepEqual(parseSteamProfile('steamcommunity.com/profiles/76561198000000001/games/?tab=all'), { kind: 'profiles', id: '76561198000000001' });
  assert.deepEqual(parseSteamProfile('76561198000000001'), { kind: 'profiles', id: '76561198000000001' });
  assert.equal(parseSteamProfile('https://example.com/x'), null);
  const lib = parseGamesXml(steamGamesXmlFixture());
  assert.equal(lib.steamID64, '76561198000000001');
  assert.equal(lib.games.length, 3);
  assert.deepEqual(lib.games[0], { appid: '900101', name: 'Mega Shooter 4' });
  assert.throws(() => parseGamesXml('<?xml version="1.0"?><gamesList><error><![CDATA[This profile is private.]]></error></gamesList>'), /privé/);
  assert.throws(() => parseGamesXml('<html>login</html>'), /inattendue/);
});

test('Plateformes PC : CheapShark, Dealabs, filtre des stores', () => {
  assert.equal(platformOf({ storeID: '7', steamAppID: '1' }), 'gog');
  assert.equal(platformOf({ storeID: '15', steamAppID: '1' }), 'steam');
  assert.equal(platformOf({ storeID: '25', steamAppID: null }), 'epic');
  assert.equal(pcPlatformOf('Jeu X sur PC (Dématérialisé - Epic Games)'), 'epic');
  assert.equal(pcPlatformOf('Jeu X sur PC (Dématérialisé)'), null);
  // Sans Steam coché, un jeu vendu en clé Steam disparaît
  const noSteam = { ...S, stores: { ...S.stores, steam: false } };
  assert.equal(parseCheapShark([...cheapsharkAAAFixture(), ...cheapsharkGemsFixture()], noSteam).find((d) => d.title === 'Mega Shooter 4'), undefined);
  // GOG décoché : Space Saga (vendu chez GOG) disparaît
  const noGog = { ...S, stores: { ...S.stores, gog: false } };
  assert.equal(parseCheapShark(cheapsharkAAAFixture(), noGog).find((d) => d.title === 'Space Saga Remastered'), undefined);
});

test('Liste de souhaits : promo gardée dès -20 % même hors critères', () => {
  const wished = [{ ...cheapsharkGemsFixture()[2], salePrice: '3.49', normalPrice: '4.99', savings: '30' }];
  const deals = parseCheapShark([], S, { wished, wishlist: ['900203'] });
  assert.equal(deals.length, 1);
  assert.ok(deals[0].flags.wishlist);
});

test('Switch 2 : tri eShop et Dealabs selon le réglage', () => {
  const sw2 = { ...S, switch2: true };
  const items = parseEshop([eshopSearchFixture(), eshopNintendoFixture()], sw2);
  const racer = items.find((i) => i.title === 'Switch 2 Exclusive Racer');
  assert.equal(racer.platform, 'switch2');
  assert.equal(items.find((i) => i.title === 'Hollow Depths').platform, 'switch1');
  assert.ok(!parseEshop([eshopSearchFixture()], S).some((i) => i.platform === 'switch2'));
  const mk = dealabsItems(sw2).find((i) => /Mario Kart World/.test(i.title));
  assert.equal(mk.platform, 'switch2');
  assert.equal(dealabsItems(S).some((i) => /Mario Kart World/.test(i.title)), false);
});

test('Préférences de canaux : sans sites de clés / sans boîtes', () => {
  assert.equal(dealabsItems({ ...S, keyshops: false }).some((i) => i.channel === 'keyshop'), false);
  assert.equal(dealabsItems({ ...S, physical: false }).some((i) => i.channel === 'physical'), false);
});

// ---------- v0.3 : Amazon Prime, Microsoft Store, Battle.net, bibliothèque GOG ----------
import { isPrimeGiveaway } from '../extension/src/sources/gamerpower.js';
import { dealabsFreebie, freebieName } from '../extension/src/sources/dealabs.js';
import { showsGame } from '../extension/src/prefs.js';
import { parseGogUser, parseGogProducts } from '../extension/src/sources/goglibrary.js';

const gp = (over) => ({
  id: 1, title: 'X Giveaway', type: 'Game', status: 'Active', platforms: 'PC', end_date: 'N/A',
  published_date: '2026-11-01 10:00:00', open_giveaway_url: 'https://www.gamerpower.com/open/x', worth: '$9.99',
  description: '', instructions: '', image: 'i.jpg', ...over,
});

test('GamerPower : avantages Prime répartis par plateforme et réservés aux abonnés', () => {
  const data = [
    gp({ id: 1, title: 'Fallout 3 GOTY (Prime Gaming) Giveaway', platforms: 'PC, GOG', instructions: 'Claim it with Prime Gaming and redeem on GOG.' }),
    gp({ id: 2, title: 'Kingdom Come (Amazon Prime) Giveaway', platforms: 'PC, Epic Games Store' }),
    gp({ id: 3, title: 'Mystery Case Files (Prime Gaming) Giveaway', platforms: 'PC, DRM-Free', instructions: 'Redeem your code on Legacy Games.' }),
    gp({ id: 4, title: 'Star Wars Racer (Prime Gaming) Giveaway', platforms: 'PC, DRM-Free', instructions: 'Download it with the Amazon Games app.' }),
    gp({ id: 5, title: 'Diablo (Battle.net) Giveaway', platforms: 'PC, Battle.net' }),
  ];
  assert.ok(isPrimeGiveaway(data[0]));
  assert.ok(!isPrimeGiveaway(data[4]));
  const stores = ['epic', 'gog', 'amazon', 'legacy', 'battlenet'];
  const withPrime = parseGamerPower(data, stores, now, { prime: true });
  const by = Object.fromEntries(withPrime.map((i) => [i.title, i]));
  assert.equal(by['Fallout 3 GOTY'].store, 'gog');
  assert.equal(by['Kingdom Come'].store, 'epic');
  assert.equal(by['Mystery Case Files'].store, 'legacy');
  assert.equal(by['Star Wars Racer'].store, 'amazon');
  assert.equal(by['Diablo'].store, 'battlenet');
  assert.ok(by['Kingdom Come'].prime && !by['Diablo'].prime);
  // Sans Prime : seuls les jeux hors Prime restent
  assert.deepEqual(parseGamerPower(data, stores, now).map((i) => i.title), ['Diablo']);
  // Prime sur Epic visible seulement si Epic est coché
  assert.ok(!parseGamerPower(data, ['gog', 'amazon'], now, { prime: true }).some((i) => i.store === 'epic'));
});

test('Dealabs : jeux offerts → jeux gratuits (Prime, MS Store, Battle.net), pas les week-ends ni DLC', () => {
  const S2 = { stores: ['steam', 'epic', 'gog', 'microsoft', 'battlenet', 'amazon', 'legacy', 'luna'], prime: true };
  const fb = (title, merchant = '', s = S2) => dealabsFreebie({ title, link: 'https://www.dealabs.com/bons-plans/x-1234567', pubDate: now, merchant }, s, now);
  assert.equal(freebieName('Jeu Mafia offert sur PC (Dématérialisé - GOG)'), 'Mafia');
  assert.equal(fb('Jeu Diablo II offert sur Battle.net').store, 'battlenet');
  assert.equal(fb('Forza Horizon 4 offert sur Xbox PC / Microsoft Store').store, 'microsoft');
  assert.equal(fb('[Prime Gaming] Fallout 3 gratuit (Dématérialisé - Legacy Games)').store, 'legacy');
  const luna = fb('Jeux offerts sur Amazon Luna en cloud avec Prime : Fortnite, Sonic');
  assert.ok(luna.cloud && luna.store === 'luna');
  assert.equal(fb('Week-end gratuit sur Steam : Tekken 8'), null);
  assert.equal(fb('DLC gratuit pour Cyberpunk 2077 sur GOG'), null);
  assert.equal(fb('Jeu Halo offert sur Xbox Series X'), null);
  // Sans Prime ou plateforme non cochée → ignoré
  assert.equal(fb('[Prime Gaming] Fallout 3 gratuit (Legacy Games)', '', { ...S2, prime: false }), null);
  assert.equal(fb('Jeu Diablo II offert sur Battle.net', '', { ...S2, stores: ['steam'] }), null);
  // Un jeu offert ne reste pas dans les promos
  assert.equal(classifyDealabs({ title: 'Jeu Mafia offert sur PC (Dématérialisé - GOG)', link: 'x', pubDate: now, category: 'Jeux PC', feed: 'jeux', merchant: 'GOG', priceText: '0€', hot: true }, { ...DEFAULT_SETTINGS, dealabsOnlyHot: false }, now), null);
});

test('Préférences Prime : plateformes Prime seulement avec Prime ; Battle.net et MS Store', () => {
  const base = { ...DEFAULT_SETTINGS, onboarded: true };
  assert.ok(!wants(base).stores.includes('amazon'));
  assert.ok(wants({ ...base, prime: true }).stores.includes('amazon'));
  assert.ok(wants(base).stores.includes('battlenet') && wants(base).stores.includes('microsoft'));
  const w = wants(base);
  assert.ok(!showsGame({ store: 'epic', prime: true }, w));
  assert.ok(showsGame({ store: 'epic', prime: true }, wants({ ...base, prime: true })));
  assert.equal(platformOf({ storeID: '31' }), 'battlenet');
  assert.equal(pcPlatformOf('Overwatch Collection sur Battle.net'), 'battlenet');
});

test('Bibliothèque GOG : session, produits, jeux possédés masqués', () => {
  assert.throws(() => parseGogUser({ isLoggedIn: false }), /pas connecté/);
  assert.equal(parseGogUser({ isLoggedIn: true, username: 'quentin' }).username, 'quentin');
  const res = parseGogProducts({ totalPages: 2, products: [{ id: 1, title: 'The Witcher 3: Wild Hunt' }, { id: 2, title: 'Disco Elysium' }] });
  assert.equal(res.totalPages, 2);
  assert.equal(res.games.length, 2);
  const owned = makeOwnedIndex({}, { names: res.games.map((g) => g.title) });
  const settings = { ...DEFAULT_SETTINGS };
  assert.equal(hiddenReason({ title: 'Disco Elysium - The Final Cut', section: 'pc', steamAppID: '632470' }, settings, { owned }), 'owned'); // même jeu, autre édition
  assert.equal(hiddenReason({ title: 'The Witcher 2: Assassins of Kings', section: 'pc' }, settings, { owned }), null); // autre épisode
  assert.equal(hiddenReason({ title: 'Disco Elysium', section: 'pc', steamAppID: '632470' }, settings, { owned }), 'owned');
  assert.equal(hiddenReason({ title: 'Hades', section: 'pc' }, settings, { owned }), null);
});

// ===========================================================================
// v0.3.1 : réponses relevées sur les vrais sites
// ===========================================================================
import { parseSteamSession, parseProfileXml, fetchSteamLibrary } from '../extension/src/sources/steamlibrary.js';
import { isExceptional, scoreDeal } from '../extension/src/deals.js';
import { fetchEshop } from '../extension/src/sources/eshop.js';
import {
  steamUserDataFixture, steamUserDataLoggedOut, steamLoginPage, steamProfileXml, steamWishlistFixture,
  eshopRealFixture, dealabsTemperatureFeeds,
} from './fixtures.js';

// Remplace fetch le temps d'un test. `routes` : [morceau d'URL, réponse (texte ou objet)]
async function withFetch(routes, job) {
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), credentials: init.credentials });
    const hit = routes.find(([part]) => String(url).includes(part));
    if (!hit) return new Response('', { status: 404 });
    const body = typeof hit[1] === 'function' ? hit[1](String(url)) : hit[1];
    return new Response(typeof body === 'string' ? body : JSON.stringify(body));
  };
  try {
    return { res: await job(), calls };
  } finally {
    globalThis.fetch = real;
  }
}

test('Filtre adulte : The Witcher 3 et Cyberpunk restent visibles, HuniePop est masqué', () => {
  const appInfo = {
    292030: { descriptors: [1, 5], tags: [1695, 122, 6650] },
    1086940: { descriptors: [1, 2, 5], tags: [122, 12095] },
    339800: { descriptors: [1, 3, 5, 4], tags: [6650, 12095, 9130] },
  };
  assert.ok(!genresOf({ title: 'The Witcher 3', steamAppID: '292030' }, appInfo).has('adult'));
  assert.ok(!genresOf({ title: "Baldur's Gate 3", steamAppID: '1086940' }, appInfo).has('adult'));
  assert.ok(genresOf({ title: 'HuniePop', steamAppID: '339800' }, appInfo).has('adult'));
});

test('Filtre horreur : Plants vs. Zombies reste visible, les autres jeux de zombies sont masqués', () => {
  const horror = (title) => genresOf({ title }).has('horror');
  for (const t of ['Plants vs. Zombies™: Replanted', 'Plants vs. Zombies™ : La Bataille de Neighborville Édition Intégrale', 'Plants vs Zombies GOTY Edition', 'Plantes contre Zombies', 'Plantes contre les zombies', 'PLANTS VS. ZOMBIES Garden Warfare 2 sur PC']) assert.ok(!horror(t), t);
  for (const t of ['Zombie Army 4: Dead War', 'Yet Another Zombie Survivors', 'Call of Duty Zombies', 'Golf VS Zombies', 'Zombie Garden vs Plants Defence', 'Resident Evil 4', 'Plants vs. Zombies + Outlast']) assert.ok(horror(t), t);
});

test('Dealabs : la température ne reste ni dans le titre, ni dans le nom du jeu offert', () => {
  const feeds = dealabsTemperatureFeeds(now);
  const raw = Object.entries(feeds).flatMap(([feed, xml]) => parseRss(xml).map((it) => ({ ...it, feed })));
  const items = mergeDealabsItems(raw);
  assert.equal(items.length, 2);
  assert.ok(items.every((i) => i.hot && !/°/.test(i.title)), items.map((i) => i.title).join(' | '));
  const free = items.find((i) => /Mafia/.test(i.title));
  assert.equal(dealabsFreebie(free, { stores: ['gog'] }, now).title, 'Mafia');
  // Annonce gardée en cache par une ancienne version
  const old = mergeDealabsItems([{ guid: 'x', title: '108° - Hades sur PC', feed: 'hot', hot: true }]);
  assert.equal(old[0].title, 'Hades sur PC');
  // Un titre qui commence par un nombre n'est pas touché
  assert.equal(mergeDealabsItems([{ guid: 'y', title: '7 Days to Die - PC', feed: 'jeux' }])[0].title, '7 Days to Die - PC');
});

test('eShop : les jeux connus passent, pas les inconnus bradés à -90 %', () => {
  const titles = (settings) => parseEshop([eshopRealFixture()], { ...S, switchMinDiscount: 40, ...settings }).map((i) => i.title);
  const got = titles();
  for (const t of ['nPaint', 'Piano: Learn and Play', 'nOS new Operating System', 'Cat Tales', 'Cannon Fodder and Green Game Bundle']) assert.ok(!got.includes(t), t);
  for (const t of ['The Elder Scrolls V: Skyrim®', 'DREDGE', 'Unicorn Overlord']) assert.ok(got.includes(t), t);
  assert.deepEqual(got.slice(0, 2), ['Metroid Dread', 'Xenoblade Chronicles: Definitive Edition'], 'jeux Nintendo devant');
  assert.ok(!got.includes('SPLIT FICTION'));
  assert.ok(titles({ switch2: true }).includes('SPLIT FICTION'));
});

test('eShop : seuls les jeux populaires déclenchent une alerte', () => {
  const deal = (rank, popular) => ({ source: 'eshop', section: 'switch', channel: 'eshop', discount: 90, normalPrice: 49.99, rank, flags: { popular, big: true } });
  assert.ok(isExceptional(deal(158, true)));
  assert.ok(!isExceptional(deal(1200, false)));
  assert.ok(scoreDeal(deal(158, true)) > scoreDeal(deal(1200, false)));
});

test('eShop : recherche par popularité et prix demandés par lots de 50', async () => {
  const docs = Array.from({ length: 70 }, (_, i) => ({
    title: `Jeu ${i}`, nsuid_txt: [`7001000000${1000 + i}`], price_regular_f: 29.99, price_discount_percentage_f: 50,
    downloads_rank_i: i + 1, publisher: 'Autre', playable_on_txt: ['HAC'],
  }));
  const prices = (url) => ({
    prices: new URL(url).searchParams.get('ids').split(',').map((id) => ({ title_id: Number(id), regular_price: { raw_value: '29.99' }, discount_price: { raw_value: '9.99' } })),
  });
  const { res, calls } = await withFetch(
    [['searching.nintendo', (u) => ({ response: u.includes('publisher') && u.includes('Nintendo+') ? { numFound: 0, docs: [] } : { numFound: 70, docs } })], ['/v1/price', prices]],
    () => fetchEshop({ ...S, switchMinDiscount: 40 }),
  );
  assert.equal(res.length, 70);
  assert.ok(res.every((i) => i.price === 9.99), 'prix exact pour tous, pas seulement les 50 premiers');
  const ids = calls.filter((c) => c.url.includes('/v1/price')).map((c) => new URL(c.url).searchParams.get('ids').split(',').length);
  assert.deepEqual(ids, [50, 20]);
  const first = new URL(calls[0].url).searchParams;
  assert.equal(first.get('sort'), 'downloads_rank_i asc');
  assert.match(first.get('fq'), /downloads_rank_i:\[1 TO 1500\]/);
});

test('eShop : promo sur le pack Deluxe quand le jeu seul ne l’est pas, jamais un pack de DLC', () => {
  const p = (id, regular, sale) => ({ title_id: Number(id), regular_price: { raw_value: String(regular) }, ...(sale ? { discount_price: { raw_value: String(sale) } } : {}) });
  const doc = (title, nsuids) => ({ title, nsuid_txt: nsuids, price_regular_f: 59.99, price_discount_percentage_f: 60, downloads_rank_i: 40, publisher: 'Autre', playable_on_txt: ['HAC'] });
  const items = parseEshop([{ response: { docs: [
    doc('Hogwarts Legacy', ['70070000019472', '70010000062277']),
    doc('Overcooked! 2', ['70010000000001', '70070000000001', '70070000000002']),
    doc('DLC en promo', ['70010000000002', '70070000000003', '70050000000003']),
    doc('Bundle seul', ['70070000000004']),
    doc('Jeu avec démo', ['70010000000006', '70010000000005']),
  ] } }], { ...S, switchMinDiscount: 40 });
  applyEshopPrices(items, { prices: [
    p('70070000019472', 69.99, 6.99), p('70010000062277', 59.99),
    p('70010000000001', 24.99, 6.24), p('70070000000001', 16.99, 5.77), p('70070000000002', 42.49, 14.44),
    p('70010000000002', 39.99), p('70070000000003', 11.99, 2.99), p('70050000000003', 9.99, 1.99),
    p('70070000000004', 44.99, 8.99),
    p('70010000000006', 0), p('70010000000005', 49.99, 29.99),
  ] });
  const get = (t) => items.find((i) => i.title === t);
  assert.equal(get('Hogwarts Legacy').price, 6.99);
  assert.equal(get('Hogwarts Legacy').discount, 90);
  assert.match(get('Hogwarts Legacy').merchant, /pack ou Deluxe/);
  assert.equal(get('Overcooked! 2').price, 6.24, 'le jeu seul, pas le pack de DLC moins cher');
  assert.equal(get('Overcooked! 2').merchant, 'Nintendo eShop');
  assert.equal(get('DLC en promo').onSale, false);
  assert.equal(get('Bundle seul').price, 8.99);
  assert.equal(get('Jeu avec démo').price, 29.99);
});

test('Steam : lecture de la session et de la fiche publique', () => {
  assert.throws(() => parseSteamSession(steamUserDataLoggedOut), /pas connecté/);
  assert.throws(() => parseSteamSession({}), /inattendue/);
  assert.deepEqual(parseSteamSession({ rgOwnedApps: [10, 20], rgWishlist: [30] }), { appids: ['10', '20'], wishlist: ['30'] });
  assert.deepEqual(parseProfileXml(steamProfileXml), { steamID64: '76561198000000001', profileName: 'TestProfile' });
  assert.throws(() => parseProfileXml('<response><error><![CDATA[The specified profile could not be found.]]></error></response>'), /introuvable/);
});

test('Bibliothèque Steam : session seule, avec profil, sans connexion', async () => {
  const session = { ...steamUserDataFixture, rgWishlist: [900102] };

  // Session seule, sans lien de profil
  const a = await withFetch([['dynamicstore/userdata', session]], () => fetchSteamLibrary({ useSession: true }));
  assert.deepEqual(a.res.appids, ['555002', '10', '20']);
  assert.deepEqual(a.res.wishlist, ['900102']);
  assert.equal(a.res.error, null);
  assert.equal(a.calls[0].credentials, 'include');

  // Session + profil, Steam renvoie quand même sa page de connexion : les jeux restent lus
  const b = await withFetch(
    [['dynamicstore/userdata', session], ['/games/', steamLoginPage], ['/?xml=1', steamProfileXml]],
    () => fetchSteamLibrary({ input: 'https://steamcommunity.com/id/test', useSession: true }),
  );
  assert.equal(b.res.appids.length, 3);
  assert.equal(b.res.profileName, 'TestProfile');
  assert.equal(b.res.error, null);

  // Session + profil lisible : les noms s'ajoutent
  const c = await withFetch(
    [['dynamicstore/userdata', session], ['/games/', steamGamesXmlFixture()], ['/?xml=1', steamProfileXml]],
    () => fetchSteamLibrary({ input: '76561198000000001', useSession: true }),
  );
  assert.ok(c.res.names.includes('Portal 2'));
  assert.ok(c.res.appids.includes('620') && c.res.appids.includes('10'));

  // Pas connecté : erreur claire, mais la liste de souhaits publique reste lue
  const d = await withFetch(
    [['dynamicstore/userdata', steamUserDataLoggedOut], ['/?xml=1', steamProfileXml], ['IWishlistService', steamWishlistFixture]],
    () => fetchSteamLibrary({ input: 'https://steamcommunity.com/id/test', useSession: true }),
  );
  assert.match(d.res.error, /pas connecté/);
  assert.deepEqual(d.res.wishlist, ['900102', '900203']);

  // Session désactivée : jamais de cookies Steam envoyés
  const e = await withFetch(
    [['/?xml=1', steamProfileXml], ['IWishlistService', steamWishlistFixture]],
    () => fetchSteamLibrary({ input: 'https://steamcommunity.com/id/test', useSession: false }),
  );
  assert.ok(e.calls.every((x) => x.credentials !== 'include'));
  assert.match(e.res.error, /session Steam/);
  assert.equal(e.res.wishlist.length, 2);
});

// ===========================================================================
// v1.1 : launchers, jeux en boîte, départements, filtre adulte
// ===========================================================================
import { localDepartments, parseDepartments } from '../extension/src/sources/dealabs.js';
import { pickSteamApp, resolveSteamIds } from '../extension/src/sources/steamsearch.js';
import { enrichAppInfo } from '../extension/src/sources/steamapps.js';
import { fetchCheapShark } from '../extension/src/sources/cheapshark.js';
import { INTERVALS, LEVELS } from '../extension/src/config.js';
import { KEYWORD_SUGGESTIONS } from '../extension/ui/components.js';

test('Départements : titres réels Dealabs', () => {
  const cases = [
    ['Saros sur PS5 - Auchan Villenave-d’Ornon (33)', ['33']],
    ['Console Nintendo Switch 2 Zelda (batterie amovible) - Cultura Toulouse Gramont (31) (console uniquement)', ['31']],
    ['Console Nintendo Switch 2 (Via 89.80€ sur la carte de fidélité) - Dainville (62) / Templeuve (59) en BA / Rouffiac (31)', ['62', '59', '31']],
    ['Jeu X sur Nintendo Switch - Carrefour (59/62)', ['59', '62']],
    ['Jeu X sur Nintendo Switch - Leclerc Ajaccio (2A)', ['2A']],
    ['Jeu X sur Nintendo Switch - Saint-Denis (974)', ['974']],
    ['Zelda sur Nintendo Switch 2 (via 12,87€ en bon d’achat sur l’app) - Sézanne (51)', ['51']],
    ['The Last Ninja Collection - Édition Limitée (7 jeux rétro sur cartouche) - Amazon / E.Leclerc', []],
    ['Cyberpunk 2077: Ultimate Edition sur Nintendo Switch 2', []],
    ['Jeu EA FC 27 sur Nintendo Switch 2 (+ 10€ fidélité pour les adhérents)', []],
    ['FIFA 23 sur Nintendo Switch (2022)', []],
    ['Console (Via 46,90€ sur carte de fidélité - sélection de magasins)', []],
  ];
  for (const [title, want] of cases) assert.deepEqual(localDepartments(title), want, title);
  assert.deepEqual(parseDepartments('80, 60'), ['80', '60']);
  assert.deepEqual(parseDepartments('1 ; 2a/974'), ['01', '2A', '974']);
  assert.deepEqual(parseDepartments('80000'), ['80']);
  assert.deepEqual(parseDepartments('97410'), ['974']);
  assert.deepEqual(parseDepartments('20'), ['2A', '2B']);
  assert.deepEqual(parseDepartments('Somme, 99'), []);
});

test('Jeux en boîte : nationaux et locaux à égalité, sans exiger « hot »', () => {
  const st = { ...DEFAULT_SETTINGS, switch: true, switch2: true, departments: '80' };
  const deal = (title, merchant, extra = {}, settings = st) => classifyDealabs({ title, merchant, link: 'https://www.dealabs.com/bons-plans/x-1234567', guid: title, pubDate: now, category: 'Consoles & Jeux vidéo', priceText: '24,99€', feed: 'switch', ...extra }, settings, now);
  const national = deal('Hollow Knight sur Nintendo Switch', 'Amazon');
  const local = deal('Kirby sur Nintendo Switch - Leclerc Amiens (80)', 'E.Leclerc');
  assert.equal(national.channel, 'physical');
  assert.equal(national.merchant, 'Amazon');
  assert.equal(local.channel, 'physical');
  assert.equal(scoreDeal(national), scoreDeal(local));
  assert.equal(deal('High on Life 2 sur Nintendo Switch 2', 'Amazon').platform, 'switch2');
  assert.equal(deal('Jeu Nintendo Switch The Last Ninja Collection - Amazon / E.Leclerc', '').merchant, 'Amazon');
  // Ailleurs : écarté, même si le département n'est pas à la fin du titre
  assert.equal(deal('Kirby sur Nintendo Switch - Cultura Toulouse (31) (retrait uniquement)', 'Cultura'), null);
  // Plusieurs magasins dont un chez toi : gardé
  assert.ok(deal('Kirby sur Nintendo Switch - Lille (59) / Amiens (80)', 'Auchan').flags.local);
  // Sites de clés et eShop : « hot » toujours exigé
  assert.equal(deal('Persona 5 Royal sur Nintendo Switch (Dématérialisé)', 'Driffle'), null);
  assert.equal(deal('Moonlighter sur Nintendo Switch (Dématérialisé)', 'Nintendo'), null);
  // Niveau « Que les affaires de fou » : « hot » exigé partout
  const strict = { ...st, level: 'strict', ...LEVELS.strict };
  assert.equal(deal('Hollow Knight sur Nintendo Switch', 'Amazon', {}, strict), null);
  assert.ok(deal('Hollow Knight sur Nintendo Switch', 'Amazon', { hot: true }, strict));
  // Jeux en boîte désactivés
  assert.equal(deal('Hollow Knight sur Nintendo Switch', 'Amazon', {}, { ...st, physical: false }), null);
  // Accessoires et consoles toujours écartés
  assert.equal(deal('Console Nintendo Switch 2 + Mario Kart World', 'Amazon'), null);
});

test('Dealabs : groupe « erreur de prix », jeux vidéo seulement', () => {
  const st = { ...DEFAULT_SETTINGS };
  const it = (title, category, feed) => ({ guid: title, title, category, feed, merchant: 'Fanatical', priceText: '10,79€', link: 'https://www.dealabs.com/bons-plans/x-1234567', pubDate: now });
  const [game] = mergeDealabsItems([it('Helldivers 2 sur PC (Dématérialisé - Steam)', 'Consoles & Jeux vidéo', 'erreur')]);
  assert.ok(classifyDealabs(game, st, now).flags.priceError);
  const [tv] = mergeDealabsItems([it('TV LG OLED sur PC', 'High-Tech', 'erreur')]);
  assert.equal(classifyDealabs(tv, st, now), null);
  // Vu dans le groupe « erreur » ET dans « jeux » : le signalement est gardé
  const [both] = mergeDealabsItems([it('Helldivers 2 sur PC (Dématérialisé - Steam)', 'Consoles & Jeux vidéo', 'erreur'), it('Helldivers 2 sur PC (Dématérialisé - Steam)', 'Consoles & Jeux vidéo', 'jeux')]);
  assert.ok(both.priceError && both.feed === 'jeux');
});

test('Dealabs : launcher d’après le magasin', () => {
  assert.equal(pcPlatformOf('Road 96 sur Xbox One & PC (Dématérialisé)', 'Xbox Store'), 'microsoft');
  assert.equal(pcPlatformOf('Sélection de jeux EA sur PC', 'EA'), 'ea');
  assert.equal(pcPlatformOf('Metro Exodus sur PC (Dématérialisé)', 'Steam'), 'steam');
  assert.equal(pcPlatformOf('Jeu sur PC (Dématérialisé - Steam)', 'Xbox Store'), 'steam');
});

test('CheapShark : une offre par launcher choisi', async () => {
  const d = (storeID, salePrice, dealID) => ({ gameID: '1', title: 'Control', storeID, salePrice, normalPrice: '39.99', savings: String(100 - (salePrice / 39.99) * 100), metacriticScore: '85', steamRatingPercent: '90', steamRatingCount: '9000', steamAppID: '870780', dealID });
  const raw = [d('1', '5.99', 'a'), d('7', '6.99', 'b'), d('25', '7.99', 'c'), d('7', '6.49', 'e')];
  const [item] = parseCheapShark(raw, { ...S, stores: { steam: true, gog: true, epic: true } });
  assert.equal(item.platform, 'steam');
  assert.equal(item.price, 5.99);
  assert.deepEqual(Object.keys(item.offers).sort(), ['epic', 'gog', 'steam']);
  assert.equal(item.offers.gog.price, 6.49);
  assert.match(item.offers.epic.merchant, /Epic/);
  // Launcher non choisi : pas d'offre
  const [only] = parseCheapShark(raw, { ...S, stores: { gog: true } });
  assert.equal(only.platform, 'gog');
  assert.deepEqual(Object.keys(only.offers), ['gog']);
  // Seuls les stores choisis sont interrogés
  const asked = async (stores) => {
    const { calls } = await withFetch([['/deals', []], ['/games', {}]], () => fetchCheapShark({ ...S, stores }));
    return calls.map((c) => new URL(c.url).searchParams.get('storeID')).filter(Boolean).sort();
  };
  assert.deepEqual([...new Set(await asked({ steam: true, gog: true, epic: true }))], ['25'], 'GOG a sa propre source');
  assert.deepEqual(await asked({ steam: true }), []);
});

test('Filtre adulte : hentai et sexe explicite, jamais les PEGI 18', async () => {
  const [NUDITY, SEXUAL, MATURE, VIOLENT, HENTAI, ANIME] = [6650, 12095, 5611, 4667, 9130, 4085];
  const adult = (descriptors, tags = []) => genresOf({ title: 'X', steamAppID: '1' }, { 1: { descriptors, tags } }).has('adult');
  // Avertissements relevés sur Steam : GTA V, Red Dead 2, Call of Duty, Cyberpunk, KCD2, Outlast, Mortal Kombat 11, DOA6
  for (const d of [[1, 2, 5], [5], [2, 5], [1, 5], []]) assert.ok(!adult(d, [NUDITY, SEXUAL, MATURE, VIOLENT]), d.join());
  assert.ok(!adult([1, 2, 4, 5], [NUDITY, MATURE]), 'nudité fréquente sans sexe explicite');
  assert.ok(adult([1, 3, 4, 5]), 'HuniePop, Being a DIK, Subverse');
  assert.ok(adult([1, 5], [HENTAI, ANIME]), 'Miss Neko');
  for (const t of ['Grand Theft Auto V', 'Red Dead Redemption 2', 'Call of Duty: Black Ops (PEGI 18+)', 'Uncensored War']) assert.ok(!genresOf({ title: t }).has('adult'), t);
  assert.ok(genresOf({ title: 'Hentai Puzzle' }).has('adult'));
  // Lecture par lots : 120 jeux en 3 requêtes, aucun n'attend son tour ; l'ancien cache est relu.
  const ids = Array.from({ length: 120 }, (_, i) => String(1000 + i));
  const cache = { 1000: { at: now, genres: ['Action'], tags: ['Hentai'] } };
  const reply = (url) => {
    const asked = JSON.parse(new URL(url).searchParams.get('input_json')).ids.map((x) => x.appid);
    return { response: { store_items: asked.filter((id) => id !== 1119).map((id) => ({ appid: id, success: 1, name: `Jeu ${id}`, type: 0, content_descriptorids: id === 1001 ? [1, 3] : [], tags: id === 1002 ? [{ tagid: HENTAI }] : [] })) } };
  };
  const { calls } = await withFetch([['GetItems', reply]], () => enrichAppInfo(ids, cache, { now }));
  assert.equal(calls.length, 3);
  assert.deepEqual(ids.filter((id) => genresOf({ title: 'X', steamAppID: id }, cache).has('adult')), ['1001', '1002']);
  assert.ok(cache[1119].failed && ids.every((id) => cache[id]));
  const again = await withFetch([['GetItems', reply]], () => enrichAppInfo(ids, cache, { now: now + 1000 }));
  assert.equal(again.calls.length, 0);
});

test('Annonces Dealabs : jeu possédé reconnu par son nom sur Steam', async () => {
  const found = { items: [{ type: 'app', name: 'Battlefield™ 2042', id: 1517290 }, { type: 'app', name: 'Battlefield™ 6', id: 2807960 }] };
  assert.equal(pickSteamApp(found, 'Battlefield 2042 Élite'), null, 'édition inconnue : on ne devine pas');
  assert.equal(pickSteamApp(found, 'Battlefield 2042'), '1517290');
  const deal = () => ({ section: 'pc', source: 'dealabs', title: 'Battlefield 2042 sur PC (Dématérialisé - Steam)' });
  const cache = {};
  const first = deal();
  const a = await withFetch([['storesearch', found]], () => resolveSteamIds([first, { section: 'switch', title: 'Zelda' }, { section: 'pc', steamAppID: '5', title: 'Y' }], cache, now));
  assert.equal(a.calls.length, 1);
  assert.equal(first.steamAppID, '1517290');
  const owned = makeOwnedIndex({ appids: ['1517290'] });
  assert.equal(hiddenReason(first, { ...DEFAULT_SETTINGS }, { owned }), 'owned');
  // En cache : aucune nouvelle requête
  const again = deal();
  const b = await withFetch([], () => resolveSteamIds([again], cache, now));
  assert.equal(b.calls.length, 0);
  assert.equal(again.steamAppID, '1517290');
});

test('Licences à bannir : LEGO masque tous les jeux LEGO, suggestions à jour', () => {
  for (const t of ['LEGO® City Undercover', 'LEGO® Star Wars™ : La Saga Skywalker', 'The LEGO Games Bundle', 'La Grande Aventure LEGO 2 : Le Jeu Vidéo']) assert.equal(bannedKeyword(t, ['LEGO']), 'LEGO', t);
  assert.equal(bannedKeyword('Legolas Adventure', ['LEGO']), null);
  assert.ok(['LEGO', 'Mortal Kombat', 'Hogwarts Legacy'].every((k) => KEYWORD_SUGGESTIONS.includes(k)));
  assert.ok(!KEYWORD_SUGGESTIONS.some((k) => /fifa|five nights/i.test(k)));
});

test('Fréquences : dès 5 minutes', () => {
  const minutes = INTERVALS.map(([v]) => Math.round(v * 60));
  assert.deepEqual(minutes.slice(0, 4), [5, 10, 15, 30]);
  assert.ok(INTERVALS.some(([v]) => v === DEFAULT_SETTINGS.intervalHours));
});

test('Dealabs : jeu Prime reconnu même si Prime n’est cité que dans la description', () => {
  const find = (description, prime, title = 'Jeu Mafia offert sur PC (Dématérialisé - GOG)', merchant = 'GOG') =>
    dealabsFreebie({ title, merchant, description, link: 'https://www.dealabs.com/bons-plans/x-1234567', pubDate: now }, { stores: ['gog', 'epic', 'amazon'], prime }, now);
  const reserved = [
    'Offert aux membres Amazon Prime via Prime Gaming.',
    'Le jeu est offert aux abonnés Prime, clé à activer sur GOG.',
    'Avec votre abonnement Amazon Prime, récupérez le jeu.',
    'À récupérer sur <a href="https://luna.amazon.com/claims/mafia">cette page</a>.',
    'Lien : <a href="https://gaming.amazon.com/mafia">ici</a>',
    'Réservé aux clients Prime',
    'Nécessite Amazon Prime',
  ];
  for (const text of reserved) {
    assert.equal(find(text, false), null, text);
    const got = find(text, true);
    assert.equal(got?.prime, true, text);
    assert.equal(got.store, 'gog', 'activé sur GOG');
    assert.equal(got.via, 'Amazon Prime');
  }
  // Prime cité sans que le jeu lui soit réservé : toujours visible, sans badge Prime
  const open = [
    '', 'Jeu offert par GOG pendant 72 h.',
    'Offert à tous, sans abonnement Amazon Prime.',
    'Pas besoin d’être membre Prime pour en profiter.',
    'Aucun abonnement Prime requis.',
    'Optimus Prime est jouable dans ce jeu.',
    'Metroid Prime sera aussi en promo.',
    'Déjà offert sur Prime Gaming en 2024, cette fois pour tout le monde.',
    'La série est à voir avec Prime Video.',
  ];
  for (const text of open) {
    const got = find(text, false);
    assert.equal(got?.title, 'Mafia', text);
    assert.equal(got.prime, false, text);
  }
});

test('Dealabs : faux jeux PC gratuits écartés (titres réels), vrais jeux gardés', () => {
  const st = { ...DEFAULT_SETTINGS, prime: true, dealabsOnlyHot: true };
  const stores = ['steam', 'epic', 'gog', 'ea', 'ubisoft', 'battlenet', 'microsoft', 'itch', 'amazon'];
  const item = (title, merchant, priceText = '') => ({ guid: title, title, merchant, priceText, description: '', category: 'Consoles & Jeux vidéo', feed: 'jeux', hot: true, link: 'https://www.dealabs.com/bons-plans/x-1234567', pubDate: now });
  const free = (t, m) => dealabsFreebie(item(t, m), { stores, prime: true }, now);
  const deal = (t, m, p) => classifyDealabs(item(t, m, p), st, now);

  const fake = [
    ['Lonesome Village gratuit sur Android / iOS (Dématérialisé)', 'Epic Games Store'],
    ['Chants of Sennaar Gratuit sur Android et iOS (Dématérialisé)', 'Epic Games Store'],
    ['Morpion Jumbo Pro gratuit sur Android (Dématérialisé - Play Store)', 'Google Play'],
    ['[Twitch Drops] Grand Theft Auto VI - Badges GTA 6 offerts en visionnant 6h de stream (Dématérialisé)', 'Prime Gaming'],
    ['World of Warships - Yūbari Pack gratuit sur PC (Dématérialisé)', 'Xbox Store'],
    ['Starter Pack offert pour Warframe sur PC (Dématérialisé - Steam)', 'Steam'],
    ['Emote Mini Pekka offerte sur PC (Dématérialisé - Steam)', 'Steam'],
    ['[Possesseurs Final Fantasy XIV] 30 Jours de Jeu gratuit pour FFXIV Online sur PC (Steam)', 'Square Enix'],
    // déjà écartés avant, et à ne pas retrouver dans les promos
    ['Crusader Kings III Jouable Gratuitement jusqu’au 23 novembre sur PC (Dématérialisé - Steam)', 'Steam'],
    ['Payday 3 jouable gratuitement sur PC jusqu’au 9/11/2026 (Dématérialisé)', 'Steam'],
    ['Legacy - Reawakening sur PC devient Free-to-play (Dématérialisé - Steam)', 'Steam'],
    ['Essai Gratuit du mode DMZ de Call of Duty: Modern Warfare 4 sur PC, Xbox & PS5 (Dématérialisé)', 'Steam'],
  ];
  for (const [t, m] of fake) {
    assert.equal(free(t, m), null, `gratuit : ${t}`);
    assert.equal(deal(t, m), null, `promo : ${t}`);
  }

  const real = [
    ['Bread and Fred Gratuit sur PC (Dématérialisé)', 'Epic Games Store', 'epic', 'Bread and Fred'],
    ['The Ghost Of Solaris gratuit sur PC (Dématérialisé)', 'Steam', 'steam', 'The Ghost Of Solaris'],
    ['Contractor: The Clean Up Part II Gratuit sur PC (Dématérialisé)', 'Epic Games Store', 'epic', 'Contractor: The Clean Up Part II'],
    ['Mark of the Deep Gratuit sur PC (Dématérialisé)', 'Epic Games Store', 'epic', 'Mark of the Deep'],
    ['Knightica Gratuit sur PC, Android et iOS (Dématérialisé)', 'Epic Games Store', 'epic', 'Knightica'],
    ['Fallout: New Vegas gratuit sur PC (Dématérialisé - Steam)', 'Lenovo', 'steam', 'Fallout: New Vegas'],
    ["Letter Quest: Grimm's Journey Remastered gratuit sur PC (Dématérialisé - Steam)", 'Fanatical', 'steam', "Letter Quest: Grimm's Journey Remastered"],
    ['Epic World - Hunt For Quest gratuit sur PC (Dématérialisé)', 'Epic Games Store', 'epic', 'Epic World - Hunt For Quest'],
    ['The Jackbox Party Pack 2 gratuit sur PC (Dématérialisé - Steam)', 'Steam', 'steam', 'The Jackbox Party Pack 2'],
    ['Avatar: Frontiers of Pandora offert sur PC (Dématérialisé)', 'Ubisoft Store', 'ubisoft', 'Avatar: Frontiers of Pandora'],
    ['Streamer Life Simulator gratuit sur PC (Dématérialisé - Steam)', 'Steam', 'steam', 'Streamer Life Simulator'],
  ];
  for (const [t, m, store, name] of real) {
    const got = free(t, m);
    assert.equal(got?.store, store, t);
    assert.equal(got.title, name);
    assert.equal(deal(t, m), null, `pas en double dans les promos : ${t}`);
  }

  // Une vraie promo payante qui contient « offert » ou « gratuit » reste une promo
  assert.equal(deal('Metro Exodus sur PC + extension offerte (Dématérialisé - Steam)', 'Steam', '2,99€').price, 2.99);
  assert.equal(deal('Forza Horizon 6 sur PC + poster offert (Dématérialisé - Steam)', 'Steam', '52,49€').price, 52.49);
  assert.equal(dealabsFreebie(item('Forza Horizon 6 sur PC + poster offert (Dématérialisé - Steam)', 'Steam', '52,49€'), { stores, prime: true }, now), null);
  assert.equal(deal('Hollow Knight sur Nintendo Switch (livraison gratuite)', 'Amazon', '24,99€').channel, 'physical');
});

// ===========================================================================
// v1.2 : euros, nouvelles sources, licences, souhaits
// ===========================================================================
import { parseEcbRate, toEur, worthInEur } from '../extension/src/sources/rates.js';
import { parseSteamItems, wishlistDeals } from '../extension/src/sources/steamstore.js';
import { parseGog } from '../extension/src/sources/gog.js';
import { parseEa } from '../extension/src/sources/ea.js';
import { parseBarter, fanaticalTiers, humbleTiers, buildBundles } from '../extension/src/sources/bundles.js';
import { parseKeyName, parseEneba, parseKinguin, parseInstantGaming, buildKeyDeals } from '../extension/src/sources/switchkeys.js';
import { parseDealabsPage } from '../extension/src/sources/dealabspages.js';
import { applyEuros, mergeLaunchers } from '../extension/src/deals.js';
import { steamOnly } from '../extension/src/prefs.js';

test('Licences bannies : orthographes proches et variantes réelles', () => {
  const hit = [
    ['EA SPORTS FC™ 27', 'EA Sports FC'], ['Jeu EA FC 27 sur Nintendo Switch 2 (+ 10€ fidélité pour les adhérents)', 'EA Sports FC'],
    ['FC 27 sur Nintendo switch', 'EA Sports FC'], ['FC26 sur Nintendo Switch 2 (via de 12,5€ de fidélité)', 'ea sports fc'], ['FIFA 23 Legacy Edition', 'EA Sports FC'],
    ['NBA 2K26 sur Nintendo Switch 2', 'NBA 2K'], ['NBA 2K27 sur Nintendo Switch', 'nba 2k'], ['NBA2K26', 'NBA 2K'], ['NBA 2K 24 Kobe Bryant Edition', 'NBA2K'],
    ['Hogwarts Legacy', "Hogwart's Legacy"], ["Hogwart's Legacy", 'Hogwarts Legacy'], ['Hogwart Legacy', 'Hogwarts Legacy'], ['Hogwarts Legcay', 'Hogwarts Legacy'],
    ['Hogwarts Legacy : L’Héritage de Poudlard', 'Hogwarts Legacy'], ['L’Héritage de Poudlard', 'hogwarts legacy'],
    ['Assassins Creed Odyssey', "Assassin's Creed"], ['Assassin’s Creed: The Ezio Collection', 'Assassins Creed'],
    ['Call of Duty®: Modern Warfare', 'call of duty'], ['The Sims 4', 'Les Sims'], ['LEGO® City Undercover', 'lego'], ['Mortal Kombat 1', 'Mortal Kombat'], ['Mortal Combat 11', 'Mortal Kombat'],
    ['Battlefield 2042', 'Battlefeild'], ['Farming Simulator 26', 'Farming Simulator'],
  ];
  for (const [t, k] of hit) assert.equal(bannedKeyword(t, [k]), k, `${t} / ${k}`);
  const miss = [
    ['Legolas Adventure', 'LEGO'], ['Lego', 'Les Sims'], ['Batman: Arkham Knight', 'Battlefield'], ['Fortnite', 'FIFA'], ['NBA Jam', 'NBA 2K'], ['WWE 2K25', 'NBA 2K'],
    ['Hades II', 'Hogwarts Legacy'], ['Legacy of Kain', 'Hogwarts Legacy'], ['Combat Mission', 'Mortal Kombat'], ['Call of Juarez', 'Call of Duty'], ['Resident Evil 4', 'Battlefield'], ['Simulacra', 'Les Sims'],
    ['Farming Life', 'Farming Simulator'], ['Creed: Rise to Glory', "Assassin's Creed"], ['Half-Life 2', 'EA Sports FC'],
  ];
  for (const [t, k] of miss) assert.equal(bannedKeyword(t, [k]), null, `${t} / ${k}`);
});

test('Prix en euros : taux BCE, prix Steam exacts, conversion signalée', () => {
  assert.ok(Math.abs(parseEcbRate("<Cube currency='USD' rate='1.10'/>") - 1 / 1.1) < 1e-9);
  assert.throws(() => parseEcbRate('<html>'), /illisible/);
  assert.equal(toEur(10, 0.9), 9);
  assert.match(worthInEur('$19.99', 0.9), /^≈ 17,99\s€$/);
  assert.equal(worthInEur('19,50 €', 0.9), '19,50 €');

  const steam = parseSteamItems({ response: { store_items: [
    { appid: 10, success: 1, type: 0, name: 'Jeu A', reviews: { summary_filtered: { percent_positive: 92, review_count: 5000 } }, best_purchase_option: { final_price_in_cents: '299', original_price_in_cents: '5999', discount_pct: 95, active_discounts: [{ discount_end_date: 1796320800 }] } },
    { appid: 11, success: 1, type: 4, name: 'DLC' }, { appid: 12, success: 8 },
  ] } });
  assert.deepEqual(Object.keys(steam), ['10', '11']);
  assert.equal(steam[10].price, 2.99);
  assert.equal(steam[10].end, 1796320800000);

  const offer = (price, normalPrice, merchant) => ({ price, normalPrice, discount: 90, merchant, url: 'x', currency: 'USD' });
  const item = (offers) => ({ steamAppID: '10', section: 'pc', platform: 'steam', title: 'Jeu A', price: 1, currency: 'USD', flags: {}, offers });
  // Steam moins cher que le revendeur : prix officiel, sans « ≈ »
  const [a] = applyEuros([item({ steam: offer(4, 59.99, 'GameBillet'), epic: offer(6, 59.99, 'Epic Games Store') })], steam, 0.9);
  assert.equal(a.price, 2.99);
  assert.equal(a.merchant, 'Steam');
  assert.equal(a.approx, false);
  assert.equal(a.offers.epic.price, 6, 'même remise, appliquée au vrai prix en euros');
  assert.equal(a.offers.epic.approx, true);
  // Revendeur moins cher : sa remise appliquée au vrai prix Steam en euros
  const [b] = applyEuros([item({ steam: offer(2, 59.99, 'GameBillet') })], steam, 0.9);
  assert.equal(b.price, 2);
  assert.equal(b.approx, true);
  assert.equal(b.normalPrice, 59.99);
  assert.equal(b.discount, 97);
  for (const d of [a, b]) for (const o of Object.values(d.offers)) assert.equal(o.currency, 'EUR');
  // Passer du dollar à l'euro n'est pas une « chute soudaine »
  const hist = { 'cs:1': { price: 10, currency: 'USD', at: now - 3600e3 } };
  const [deal] = buildDeals({ cheapshark: [{ id: 'cs:1', section: 'pc', channel: 'official', title: 'Z', price: 6, currency: 'EUR', flags: {} }] }, hist, {}, now);
  assert.ok(!deal.flags.drop);
});

test('GOG et EA : promos officielles en euros', () => {
  const p = (id, title, final, base, rating, count, currency = 'EUR') => ({ id, title, slug: 's', storeLink: `https://www.gog.com/fr/game/${id}`, coverHorizontal: 'https://img', price: { finalMoney: { amount: String(final), currency }, baseMoney: { amount: String(base) } }, reviewsRating: rating, reviewsCount: count, genres: [{ slug: 'strategy' }] });
  const gog = parseGog([p(1, 'Sleeping Dogs', 2.99, 19.99, 46, 2000), p(2, 'Mal noté', 1, 19.99, 30, 900), p(3, 'Trop petit', 0.49, 4.99, 48, 900), p(4, 'Peu remisé', 15, 19.99, 48, 900), p(5, 'En dollars', 2, 19.99, 48, 900, 'USD'), { ...p(6, 'Mafia Trilogy', 5, 59.99, 48, 900), productType: 'pack' }], { ...DEFAULT_SETTINGS });
  assert.deepEqual(gog.map((d) => d.title), ['Sleeping Dogs']);
  assert.equal(gog[0].currency, 'EUR');
  assert.equal(gog[0].platform, 'gog');
  assert.ok(genresOf(gog[0]).has('strategy'));

  const game = (slug, title, total, sale) => ({ slug, title, isFreeToPlay: false, packArt: { ar16X9: 'https://img' }, price: { displayTotal: total, displayTotalWithDiscount: sale, discountPercentage: 50, currency: 'EUR' }, genres: [{ slug: 'sports' }] });
  const html = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { deals: [game('bf', 'Battlefield\n 1', '39,99 €', '1,99 €'), game('x', 'Peu remisé', '39,99 €', '34,99 €'), game('bf', 'Battlefield 1', '39,99 €', '1,99 €')] } })}</script>`;
  const ea = parseEa(html, { ...DEFAULT_SETTINGS });
  assert.equal(ea.length, 1);
  assert.equal(ea[0].title, 'Battlefield 1');
  assert.equal(ea[0].price, 1.99);
  assert.equal(ea[0].platform, 'ea');
  assert.throws(() => parseEa('<html>', DEFAULT_SETTINGS), /inattendue/);
});

test('Launchers : une carte par jeu, un prix par launcher', () => {
  const base = { section: 'pc', channel: 'official', currency: 'EUR', flags: {} };
  const cs = { ...base, id: 'cs:1', title: 'Metro Exodus', steamAppID: '412020', platform: 'steam', price: 3, offers: { steam: { price: 3, merchant: 'Steam' } } };
  const gog = { ...base, id: 'gog:1', title: 'Metro Exodus', platform: 'gog', price: 2.5, merchant: 'GOG', url: 'g' };
  const other = { ...base, id: 'gog:2', title: 'Sleeping Dogs', platform: 'gog', price: 3, merchant: 'GOG', url: 'g' };
  const out = mergeLaunchers([cs], [gog, other]);
  assert.equal(out.length, 2);
  assert.equal(out[0].platform, 'gog', 'le moins cher en premier');
  assert.equal(out[0].offers.steam.price, 3);
  assert.deepEqual(Object.keys(out[1].offers), ['gog']);
});

test('Souhait Steam : proposé sur Steam seulement', () => {
  const offers = { steam: { price: 5, merchant: 'Steam' }, gog: { price: 3, merchant: 'GOG' } };
  const both = steamOnly({ section: 'pc', channel: 'official', platform: 'gog', price: 3, offers });
  assert.equal(both.platform, 'steam');
  assert.equal(both.price, 5);
  assert.deepEqual(Object.keys(both.offers), ['steam']);
  assert.equal(steamOnly({ section: 'pc', channel: 'official', platform: 'gog', price: 3, offers: { gog: offers.gog } }).hiddenBy, 'wishlist');
  assert.equal(steamOnly({ section: 'pc', channel: 'official', platform: 'ea', price: 3 }).hiddenBy, 'wishlist');
  assert.equal(steamOnly({ section: 'pc', channel: 'keyshop', platform: 'steam', price: 3 }).hiddenBy, undefined);
  const w = wishlistDeals(['10', '20'], { 10: { name: 'A', price: 5, normal: 20, discount: 75, end: 1 }, 20: { name: 'B', price: 18, normal: 20, discount: 10 } });
  assert.deepEqual(w.map((d) => [d.title, d.platform, d.currency]), [['A', 'steam', 'EUR']]);
});

test('Bundles : magasins connus, jeux bien notés, prix', () => {
  const soon = Math.round(now / 1000) + 86400;
  const meta = (storename, title, url = 'https://www.humblebundle.com/games/x') => ({ storename, title, url, start: 1, end: soon });
  const games = { 1: { type: 1, id: 10 }, 2: { type: 2, id: 99, included: { 1: 11, 2: 12 } }, 3: { type: 1, id: 13 } };
  const list = parseBarter({ bundles: {
    1: { meta: meta('Humble Bundle', 'Resident Evil'), games },
    2: { meta: meta('DailyIndieGame', 'DIG Bundle'), games },
    3: { meta: meta('Indiegala', 'Lusty Lab Bundle'), games },
    4: { meta: { ...meta('Humble Bundle', 'Fini'), end: 5 }, games },
    5: { meta: meta('Fanatical', 'Build Your Own Capcom Collection', 'https://www.fanatical.com/en/pick-and-mix/capcom-collection?v=1'), games },
  } }, now);
  assert.deepEqual(list.map((b) => b.id), ['1', '5']);
  assert.deepEqual(list[0].appids, ['10', '11', '12', '13']);

  const it = (name, rating = 90, reviews = 5000) => ({ name, game: true, normal: 20, rating, reviews });
  const items = { 10: it('RE2'), 11: it('RE3'), 12: it('RE4'), 13: it('Obscur', 60, 50) };
  const fan = fanaticalTiers({ pickandmix: [{ type: 'bundle', slug: 'capcom-collection', tiers: [{ quantity: 3, price: { EUR: 1899 } }, { quantity: 2, price: { EUR: 1299 } }] }, { type: 'book-bundle', slug: 'livres', tiers: [{ quantity: 1, price: { EUR: 160 } }] }] });
  assert.deepEqual(fan, { 'capcom-collection': [{ n: 2, price: 12.99 }, { n: 3, price: 18.99 }] });
  assert.deepEqual(humbleTiers('aria-label="9 items for €35.80" … "3 items for €8.95" … "9 items for €35.80"'), [{ n: 3, price: 8.95 }, { n: 9, price: 35.8 }]);

  const out = buildBundles(list, items, { 1: [{ n: 3, price: 8.95 }, { n: 9, price: 35.8 }], 5: fan['capcom-collection'] }, { ...DEFAULT_SETTINGS });
  const humble = out.find((d) => d.id === 'bd:1');
  assert.equal(humble.price, 35.8);
  assert.equal(humble.normalPrice, 80);
  assert.equal(humble.bundle.good, 3);
  assert.deepEqual(humble.bundle.highlights, ['RE2', 'RE3', 'RE4']);
  assert.match(humble.priceNote, /dès 8,95/);
  const pick = out.find((d) => d.id === 'bd:5');
  assert.equal(pick.price, 12.99);
  assert.equal(pick.priceNote, '2 jeux au choix');
  assert.equal(pick.discount, null, 'pas de fausse remise sur un bundle à composer');
  assert.equal(buildBundles(list, items, {}, { ...DEFAULT_SETTINGS, level: 'strict' }).length, 0);
});

test('Clés Switch : noms réels, régions, comparaison à l’eShop', () => {
  assert.deepEqual(parseKeyName('Persona 5 Royal (Nintendo Switch) Nintendo eShop Key EUROPE'), { name: 'Persona 5 Royal', platform: 'switch1' });
  assert.deepEqual(parseKeyName('Mario Kart World (Nintendo Switch 2) Clé eShop EUROPE'), { name: 'Mario Kart World', platform: 'switch2' });
  assert.deepEqual(parseKeyName('Borderlands 3 Ultimate Edition EU Nintendo Switch CD Key'), { name: 'Borderlands 3 Ultimate Edition', platform: 'switch1' });
  assert.deepEqual(parseKeyName('Just Dance: Decades of Hits - Switch 2'), { name: 'Just Dance: Decades of Hits', platform: 'switch2' });
  for (const bad of ['Mario Kart 8 Deluxe Nintendo Switch Access', 'Nintendo eShop Prepaid Card €100 EU Key', 'Nintendo Switch Online - 12 Months (365 Days) Individual Membership EU', 'Animal Crossing: New Horizons - Happy Home Paradise DLC EU Nintendo Switch CD Key', 'Wo Long EU Nintendo Switch 2 Gift Card', 'Fortnite - Wildcat Bundle + 2000 V-Bucks (Nintendo Switch) eShop Key EUROPE', 'Hades (Nintendo Switch) eShop Key UNITED STATES', 'Légendes Pokémon : Z-A – Méga Dimension - Switch']) assert.equal(parseKeyName(bad), null, bad);

  const apollo = { a: { __typename: 'Product', name: 'Persona 5 Royal (Nintendo Switch) eShop Key EUROPE', slug: 'p5r', type: { value: 'GAME' }, 'cheapestAuction': { __ref: 'b' } }, b: { __typename: 'Auction', isInStock: true, 'price({"currency":"EUR"})': { amount: 1069 }, 'msrp({"currency":"EUR"})': { amount: 5999 } } };
  const [en] = parseEneba(`<script id="__APOLLO_STATE__" type="application/json">${JSON.stringify(apollo)}</script>`);
  assert.equal(en.price, 10.69);
  assert.equal(en.msrp, 59.99);
  const kg = parseKinguin({ _embedded: { products: [{ name: 'NieR: Automata The End of YoRHa Edition EU Nintendo Switch CD Key', price: { lowestOffer: 1360 }, externalId: '1', attributes: { urlKey: 'nier' } }, { name: 'Rupture EU Nintendo Switch CD Key', price: { lowestOffer: 1000000 } }] } });
  assert.equal(kg.length, 1);
  assert.equal(kg[0].price, 13.6);
  const [ig] = parseInstantGaming('{"item_name":"X","item_id":23715,"price":"22.99","price_eur":"22.99"} <a class="c" href="https://www.instant-gaming.com/fr/23715-acheter-just-dance/" title="acheter Just Dance: Decades of Hits - Switch 2">');
  assert.equal(ig.price, 22.99);
  assert.equal(ig.platform, 'switch2');

  const st = { ...DEFAULT_SETTINGS, switch: true, switch2: true, switchMinDiscount: 40 };
  const ref = (regular, nowPrice = regular, nintendo = false) => ({ at: now, ref: { regular, now: nowPrice, nintendo } });
  const deals = buildKeyDeals([...[en], ...kg, ig, { ...en, merchant: 'Kinguin', price: 9.5, ref: 'k' }], { 'switch1:persona 5 royal': ref(59.99), 'switch1:nier automata the end of yorha edition': ref(39.99, 13.99), 'switch2:just dance decades of hits': ref(49.99) }, st);
  const p5 = deals.filter((d) => d.title === 'Persona 5 Royal');
  assert.equal(p5.length, 1, 'la moins chère seulement');
  assert.equal(p5[0].merchant, 'Kinguin');
  assert.equal(p5[0].channel, 'keyshop');
  assert.ok(!deals.some((d) => /NieR/.test(d.title)), 'eShop en promo au même prix : pas une affaire');
  assert.ok(deals.some((d) => d.platform === 'switch2'));
  assert.ok(!buildKeyDeals([ig], { 'switch2:just dance decades of hits': ref(49.99) }, { ...st, switch2: false }).length);
});

test('Pages Dealabs : température, prix de référence, expirées, locales', () => {
  const thread = (o) => ({ type: 'Deal', threadId: '3438844', titleSlug: 'bravely-default', title: 'Bravely Default Flying Fairy HD Remaster sur Nintendo Switch 2', temperature: 486.2, price: 14.99, nextBestPrice: 29.99, publishedAt: Math.round(now / 1000) - 20 * 86400, merchant: { merchantName: 'Amazon' }, mainGroup: { threadGroupName: 'Consoles & Jeux vidéo' }, mainImage: { path: 'threads/raw/SQ6M7', name: '3438844_1' }, isLocal: false, selectedLocations: { isNational: false }, endDate: null, isExpired: false, ...o });
  const page = (...threads) => threads.map((t) => `<div data-vue3='${JSON.stringify({ name: 'ThreadMainListItemNormalizer', props: { thread: t } }).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll("'", '&#039;')}'></div>`).join('');
  const st = { ...DEFAULT_SETTINGS, switch: true, switch2: true, departments: '80' };
  const read = (o) => classifyDealabs(mergeDealabsItems(parseDealabsPage(page(thread(o)), 'switch'))[0], st, now);
  const d = read({});
  assert.equal(d.price, 14.99);
  assert.equal(d.normalPrice, 29.99);
  assert.equal(d.discount, 50);
  assert.equal(d.temperature, 486);
  assert.equal(d.merchant, 'Amazon');
  assert.equal(d.platform, 'switch2');
  assert.ok(d.flags.hot && isExceptional(d));
  assert.match(d.images[0], /3438844_1\/re\/300x300/);
  assert.equal(read({ isExpired: true }), null);
  assert.equal(read({ temperature: -35 }), null);
  assert.equal(read({ endDate: { timestamp: 5 } }), null);
  assert.equal(read({ title: '[MegaThread] Récap des meilleures offres Nintendo Switch' }), null);
  assert.equal(read({ isLocal: true }), null, 'locale sans département');
  assert.ok(read({ isLocal: true, selectedLocations: { isNational: true } }), 'magasins de toute la France');
  assert.ok(read({ isLocal: true, title: 'Bravely Default sur Nintendo Switch 2 - Amiens (80)' }));
  // RSS + page : une seule annonce, avec les infos de la page
  const rssItem = { guid: 'https://www.dealabs.com/bons-plans/autre-slug-3438844', link: 'https://www.dealabs.com/bons-plans/autre-slug-3438844', title: 'Bravely Default', feed: 'switch', pubDate: now, category: 'Consoles & Jeux vidéo' };
  const merged = mergeDealabsItems([rssItem, ...parseDealabsPage(page(thread({ isExpired: true })), 'switch')]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].expired, true);
});

// ===========================================================================
// v1.3 : doublons, bundles, jeux gratuits, niveaux, recommandations
// ===========================================================================
import { gameKey, titlesMatch as sameTitle, sameGameStrict as sameStrict } from '../extension/src/titles.js';
import { groupDeals, dealKey } from '../extension/src/deals.js';
import { parseLootScraper, primeStoreFromUrl, parseGogGifts } from '../extension/src/sources/lootscraper.js';
import { gmgTiers, indieGalaTiers } from '../extension/src/sources/bundles.js';
import { parsePurchaseOptions, buildSteamBundles, parseGogPacks, parseItch } from '../extension/src/sources/storebundles.js';
import { keepAtLevel, WIDEST } from '../extension/src/levels.js';
import { assembleDeals } from '../extension/src/refresh-deals.js';
import { bundleStoreOf, PC_STORE_ORDER } from '../extension/src/config.js';

test('Doublons : même jeu écrit autrement', () => {
  const same = [
    ['Contractor: The Clean Up Part 2', 'Contractor: The Clean Up Part II'], ['The Last of Us Part Two', 'The Last of Us Part 2'], ['Grand Theft Auto V', 'Grand Theft Auto 5'],
    ['FINAL FANTASY VII REBIRTH', 'Final Fantasy 7 Rebirth'], ['Mortal Kombat11', 'Mortal Kombat 11'], ['Assassins Creed Odyssey', 'Assassin’s Creed® Odyssey'], ['Ratchet & Clank', 'Ratchet and Clank'],
    ['Hades II', 'Hades 2'], ['Super Mega Baseball™ 4', 'Super Mega Baseball 4'], ['The Witcher 3: Wild Hunt', 'Witcher 3 Wild Hunt'], ['Cleanup Crew', 'Clean Up Crew'], ['DOOM Eternal Deluxe Edition', 'DOOM Eternal'],
    ['Dragon Quest I & II', 'Dragon Quest I and 2'],
  ];
  for (const [a, b] of same) {
    assert.ok(sameStrict(a, b), `${a} = ${b}`);
    assert.ok(sameTitle(a, b), `${a} ~ ${b}`);
    assert.equal(gameKey(a), gameKey(b));
  }
  const different = [
    ['Contractor: The Clean Up', 'Contractor: The Clean Up Part 2'], ['Hades', 'Hades II'], ['Mega Man X', 'Mega Man 10'], ['DOOM', 'DOOM Eternal'], ['Hollow Knight', 'Hollow Knight: Silksong'],
    ['Borderlands 2', 'Borderlands 3'], ['Dragon Quest VII Reimagined', 'Dragon Quest XI S'], ['Resident Evil 2', 'Resident Evil Village'], ['FIFA 23', 'FIFA 24'], ['Dark Souls II', 'Dark Souls III'], ['Autumn’s end (Part 1)', 'Autumn’s end (Part 2)'],
  ];
  for (const [a, b] of different) {
    assert.ok(!sameStrict(a, b), `${a} ≠ ${b}`);
    assert.ok(!sameTitle(a, b), `${a} !~ ${b}`);
  }
});

test('Doublons : jeux gratuits vus par plusieurs sources', () => {
  const item = (source, title, o = {}) => ({ source, store: 'epic', title, url: source, images: [], status: 'active', ...o });
  const games = mergeGames([[item('epic', 'Mark of the Deep')], [item('gamerpower', 'Contractor: The Clean Up Part 2'), item('gamerpower', 'Mark of the Deep')], [item('dealabs', 'Contractor: The Clean Up Part II')]]);
  assert.deepEqual(games.map((g) => [g.title, g.sources.length]).sort(), [['Contractor: The Clean Up Part 2', 2], ['Mark of the Deep', 2]]);
  // Un même jeu Prime annoncé sur deux plateformes
  const prime = mergeGames([[item('lootscraper', 'WarBreeds', { store: 'gog', prime: true })], [item('gamerpower', 'WarBreeds', { store: 'amazon', prime: true })]]);
  assert.equal(prime.length, 1);
  assert.equal(prime[0].store, 'gog');
  // Offert séparément sur Epic et GOG : deux vraies offres
  assert.equal(mergeGames([[item('epic', 'Hades')], [item('gog', 'Hades', { store: 'gog' })]]).length, 2);
});

test('Doublons : une carte par jeu dans les promos', () => {
  const dl = (id, title, price, merchant, o = {}) => ({ id, source: 'dealabs', section: 'switch', channel: 'physical', platform: 'switch2', title, price, merchant, currency: 'EUR', url: id, images: [], flags: {}, ...o });
  const out = groupDeals([
    dl('dl:1', 'The Legend of Zelda : Ocarina of Time sur Nintendo Switch 2 (Via Retrait Magasin)', 51.49, 'E.Leclerc', { temperature: 4841, flags: { hot: true } }),
    dl('dl:2', 'Legend of Zelda: Ocarina of Time sur Nintendo Switch 2 - Ormesson (94)', 42.9, 'Courses U', { temperature: 300 }),
    dl('dl:3', 'Dragon Quest VII Reimagined sur Nintendo Switch', 32.46, 'Amazon', { platform: 'switch1' }),
    dl('dl:4', 'Dragon Quest VII: Reimagined sur Nintendo Switch 2', 33.68, 'E.Leclerc'),
    dl('dl:5', 'Sélection de jeux Nintendo Switch en promotion', 9.95, 'Action'),
    dl('dl:6', 'Sélection de jeux Nintendo Switch en promotion', 8, 'Fnac'),
  ]);
  const zelda = out.find((d) => /Zelda/.test(d.title));
  assert.equal(zelda.price, 42.9);
  assert.equal(zelda.temperature, 4841);
  assert.ok(zelda.flags.hot);
  assert.deepEqual(zelda.ids, ['dl:2', 'dl:1']);
  assert.deepEqual(zelda.others.map((o) => [o.merchant, o.price]), [['E.Leclerc', 51.49]]);
  assert.equal(out.length, 5, 'Switch et Switch 2 séparées, sélections laissées à part');
  // Bundles : Humble Choice écrit de deux façons
  const bd = (id, title, price) => ({ id, source: 'bundle', section: 'bundle', channel: 'bundle', store: 'humble', merchant: 'Humble Bundle', title, price, flags: {}, images: [] });
  const choice = groupDeals([bd('bd:1', 'November 2026 Humble Choice (#84)', null), { ...bd('dl:9', 'Humble Bundle Choice - Novembre 2026', 12.99), source: 'dealabs' }]);
  assert.equal(choice.length, 1);
  assert.equal(choice[0].price, 12.99);
  // Promo PC vue sur CheapShark et sur Dealabs : une carte, l'offre Dealabs ajoutée
  const cs = { id: 'cs:1', source: 'cheapshark', section: 'pc', channel: 'official', platform: 'steam', title: 'Metro Exodus', price: 3, currency: 'EUR', flags: {}, offers: { steam: { price: 3, merchant: 'Steam' } } };
  const deals = buildDeals({ cheapshark: [cs], dealabs: [{ id: 'dl:7', source: 'dealabs', section: 'pc', channel: 'official', platform: 'steam', title: 'Metro Exodus sur PC (Dématérialisé)', price: 2.99, currency: 'EUR', merchant: 'Steam', flags: { hot: true } }] }, {}, {}, now);
  assert.equal(deals.length, 1);
  assert.equal(deals[0].price, 2.99);
  assert.ok(deals[0].flags.hot);
  assert.equal(dealKey({ source: 'dealabs', section: 'pc', title: 'Sélection de jeux EA sur PC' }), null);
});

test('LootScraper : Prime, GOG, Ubisoft ; cadeaux GOG', () => {
  const entry = (source, title, url, platform = 'PC', to = '2099-01-08 00:00') => `<entry><title>${source === 'AMAZON' ? 'Amazon Prime' : source} (Game, ${platform}) - ${title}</title><content type="xhtml"><div><img src="https://img/x.jpg" /><ul><li><b>Offer valid from:</b> 2026-10-08 18:00</li><li><b>Offer valid to:</b> ${to}</li><li><b>Recommended price (Steam):</b> 5.99 EUR</li></ul></div></content><link href="${url}"/><category term="source:${source}"/><category term="platform:${platform}"/><category term="type:GAME"/></entry>`;
  const items = parseLootScraper([
    entry('AMAZON', 'WarBreeds', 'https://luna.amazon.com/claims/warbreeds-gog/dp/x?a=1&amp;b=2'), entry('AMAZON', 'Kiborg', 'https://luna.amazon.com/claims/kiborg-aga/dp/x'),
    entry('UBISOFT', 'Watch Dogs', 'https://store.ubisoft.com/x'), entry('EPIC', 'Lonesome Village', 'https://x', 'ANDROID'), entry('GOG', 'Fini', 'https://gog.com/x', 'PC', '2020-01-01 00:00'),
  ].join(''), now);
  assert.deepEqual(items.map((i) => [i.title, i.store, i.prime]), [['WarBreeds', 'gog', true], ['Kiborg', 'amazon', true], ['Watch Dogs', 'ubisoft', false]]);
  assert.equal(items[0].worth, '5,99 €');
  assert.match(items[0].url, /a=1&b=2/);
  assert.equal(primeStoreFromUrl('https://luna.amazon.com/claims/time-travel-escape-room-game-legacy/dp/1'), 'legacy');
  assert.equal(primeStoreFromUrl('https://luna.amazon.com/claims/ad-infinitum-epic/dp/1'), 'epic');
  const gift = (final, base) => ({ title: 'X', storeLink: 'u', price: { finalMoney: { amount: final }, baseMoney: { amount: base } } });
  assert.equal(parseGogGifts({ products: [gift('0.00', '19.99'), gift('0.00', '0.00'), gift('5.00', '9.99')] }).length, 1);
});

test('Bundles : quatre cases, vendeurs suivis et prix GMG', () => {
  assert.deepEqual(Object.keys(DEFAULT_SETTINGS.bundleStores), ['humble', 'keys', 'stores', 'indie']);
  assert.deepEqual(['Humble Bundle', 'Fanatical', 'Green Man Gaming', 'Digiphile', 'Steam', 'GOG', 'Epic Games Store', 'itch.io', 'Indiegala'].map(bundleStoreOf), ['humble', 'keys', 'keys', 'keys', 'stores', 'stores', 'stores', 'indie', 'indie']);
  for (const m of ['Xsolla', 'Planetplay', 'Into Games', 'Tiltify', 'Steamground', '']) assert.equal(bundleStoreOf(m), null, m);
  assert.deepEqual(gmgTiers('Worth €175.93 <span class="price">€5.00</span> <span class="price">€16.00</span> <span class="price">€11.00</span>').map((t) => t.price), [5, 11, 16]);
});

test('Launcher : toujours déduit, jamais « non précisé »', () => {
  const pc = (title, merchant, description = '') => classifyDealabs({ guid: title, title, merchant, description, link: 'https://www.dealabs.com/bons-plans/x-1234567', pubDate: now, category: 'Consoles & Jeux vidéo', priceText: '9,99€', feed: 'pc', hot: true }, { ...DEFAULT_SETTINGS, stores: Object.fromEntries(PC_STORE_ORDER.map((s) => [s, true])) }, now)?.platform;
  assert.equal(pc('Lies of P sur PC (Dématérialisé)', 'Fanatical'), 'steam');
  assert.equal(pc('Lies of P sur PC (Dématérialisé)', 'Gamivo'), 'steam');
  assert.equal(pc('Red Dead Redemption sur PC (Dématérialisé)', '', 'Clé à activer sur Epic Games Store'), 'epic');
  assert.equal(pc('Like a Dragon sur Xbox Series X|S & PC (Dématérialisé)', 'Xbox Store'), 'microsoft');
});

test('Niveaux : lecture au plus large, tri ensuite', () => {
  const at = (level) => ({ ...DEFAULT_SETTINGS, ...LEVELS[level], level });
  const cs = { source: 'cheapshark', crit: { normal: 59.99, meta: 90, steam: 92, count: 9000 }, flags: {}, offers: { steam: { price: 20, discount: 65 }, epic: { price: 25, discount: 45 } }, platform: 'steam', price: 20, discount: 65 };
  const n = (d, level) => keepAtLevel([structuredClone(d)], at(level)).length;
  assert.deepEqual(['strict', 'balanced', 'wide'].map((l) => n(cs, l)), [0, 1, 1]);
  assert.deepEqual(Object.keys(keepAtLevel([structuredClone(cs)], at('balanced'))[0].offers), ['steam']);
  assert.deepEqual(Object.keys(keepAtLevel([structuredClone(cs)], at('wide'))[0].offers), ['steam', 'epic']);
  const es = { source: 'eshop', discount: 45, flags: { popular: false } };
  assert.deepEqual(['strict', 'balanced', 'wide'].map((l) => n(es, l)), [0, 1, 1]);
  const bd = { source: 'bundle', bundle: { good: 4 }, flags: {} };
  assert.deepEqual(['strict', 'balanced', 'wide'].map((l) => n(bd, l)), [0, 1, 1]);
  assert.equal(n({ source: 'gog', discount: 10, flags: { wishlist: true } }, 'strict'), 1, 'souhait toujours gardé');
  for (const l of Object.values(LEVELS)) for (const k of ['pcMinDiscount', 'gemMinDiscount', 'gemMinRating', 'switchMinDiscount']) assert.ok(WIDEST[k] <= l[k], k);
  // Sans réseau, depuis le cache, et sans abîmer le cache
  const cache = { cheapshark: { items: [{ ...cs, id: 'cs:1', section: 'pc', channel: 'official', title: 'A' }], at: now } };
  const copy = structuredClone(cache);
  assert.equal(assembleDeals(at('strict'), cache, {}, now).deals.length, 0);
  assert.equal(assembleDeals(at('wide'), cache, {}, now).deals.length, 1);
  assert.deepEqual(cache, copy);
});

test('Réglages par défaut et listes demandées', () => {
  assert.equal(DEFAULT_SETTINGS.intervalHours, 0.25);
  assert.deepEqual(PC_STORE_ORDER, ['steam', 'epic', 'gog', 'ea', 'ubisoft', 'battlenet', 'microsoft', 'itch', 'indiegala', 'other']);
  for (const k of ['BioShock', 'Borderlands', 'Dead Island', 'Killing Floor', 'Mass Effect', 'Zombie Army']) assert.ok(KEYWORD_SUGGESTIONS.includes(k), k);
});

test('Bundles Steam, GOG et itch.io', () => {
  const options = parsePurchaseOptions({ response: { store_items: [{ purchase_options: [
    { bundleid: 1, purchase_option_name: 'Metro Saga Bundle', final_price_in_cents: '900', included_game_count: 3, active_discounts: [{ discount_end_date: 1796317200 }] },
    { packageid: 9, final_price_in_cents: '299', included_game_count: 1 }, { bundleid: 2, purchase_option_name: 'Cher', final_price_in_cents: '5000', included_game_count: 3 },
    { bundleid: 3, purchase_option_name: 'Mal noté', final_price_in_cents: '100', included_game_count: 2 },
  ] }] } });
  assert.deepEqual(Object.keys(options), ['1', '2', '3']);
  const it = (name, rating = 90, game = true) => ({ name, game, normal: 20, rating, reviews: 5000 });
  const items = { 10: it('Metro 2033'), 11: it('Metro Exodus'), 12: it('Metro DLC', 90, false), 13: it('Bof', 40), 14: it('Bof 2', 45) };
  const steam = buildSteamBundles(options, { 1: [10, 11, 12], 2: [10, 11], 3: [13, 14] }, items);
  assert.deepEqual(steam.map((d) => d.title), ['Metro Saga Bundle']);
  assert.equal(steam[0].normalPrice, 40, 'les DLC ne comptent pas');
  assert.equal(steam[0].discount, 78);
  assert.equal(steam[0].store, 'stores');

  const p = (title, final, base, rating = 0, count = 0) => ({ id: title, title, storeLink: 'u', price: { finalMoney: { amount: String(final), currency: 'EUR' }, baseMoney: { amount: String(base) } }, reviewsRating: rating, reviewsCount: count });
  const gog = parseGogPacks([p('Mafia Trilogy', 11.99, 59.99, 42, 43), p('Fallout Franchise Bundle', 21.95, 109.75), p('Sans note et peu remisé Bundle', 35, 100), p('Fallout 3 GOTY', 4.99, 19.99, 46, 2000), p('Mal noté Collection', 2, 20, 30, 900)]);
  assert.deepEqual(gog.map((d) => d.title), ['Mafia Trilogy', 'Fallout Franchise Bundle']);
  assert.equal(gog[0].platform, 'gog');

  const row = (id, title, label, icons = 'icon-windows8', end = '2099-01-01T00:00:00Z') => `<div data-sale_id="${id}" class="sale_row"><div class="sale_title"><a href="/b/${id}/x">${title}</a></div><div class="game_count">${label}</div><span class="date_format">${end}</span><span class="icon ${icons}"></span><img data-lazy_src="https://img/x.png"/></div>`;
  const soon = new Date(now + 20 * 24 * 3600e3).toISOString();
  const itch = parseItch([
    row(1, 'SpeedJam &amp; co', '7 items for <del>$20.00</del> <strong>$4.00</strong> (save 80%)', 'icon-windows8', soon), row(2, 'Assets', '4 asset packs for $9.99', 'icon-windows8', soon), row(3, 'Livres', '3 books for $18.99', '', soon),
    row(4, 'Trop cher', '6 games for $60.00', 'icon-windows8', soon), row(5, 'Trop petit', '2 games for $1.00', 'icon-windows8', soon), row(6, 'Permanent', '9 games for $5.00'), row(7, 'En euros', '10 games for 8.00€', 'icon-windows8', soon),
  ].join(''), 0.9, now);
  assert.deepEqual(itch.map((d) => d.title), ['En euros', 'SpeedJam & co']);
  assert.equal(itch[0].approx, false);
  assert.equal(itch[1].price, 3.6);
  assert.equal(itch[1].normalPrice, 18);
  assert.match(itch[1].priceNote, /7 jeux, sans DRM/);
  assert.equal(itch[1].store, 'indie');
});

test('Cases de bundles : stores cochés, cases décochées, vendeurs écartés', () => {
  const b = (id, store, platform, merchant) => ({ id, source: 'storebundle', section: 'bundle', channel: 'bundle', store, platform, merchant, title: id, price: 5, discount: 90, currency: 'EUR', flags: {} });
  const cache = {
    storebundles: { at: now, items: [b('Metro Saga', 'stores', 'steam', 'Steam'), b('Mafia Trilogy', 'stores', 'gog', 'GOG')] },
    itchbundles: { at: now, items: [{ ...b('Jam', 'indie', 'itch', 'itch.io'), source: 'itch' }] },
    bundles: { at: now, items: [{ ...b('Resident Evil', 'humble', 'steam', 'Humble Bundle'), source: 'bundle', bundle: { good: 8, games: 9, highlights: [], appids: [] } }, { ...b('Vieux cache', 'other', 'steam', 'Xsolla'), source: 'bundle', store: null, bundle: { good: 9 } }] },
  };
  const titles = (o) => assembleDeals({ ...DEFAULT_SETTINGS, ...LEVELS.balanced, dealabs: false, ...o }, cache, {}, now).deals.map((d) => d.title).sort();
  assert.deepEqual(titles({}), ['Jam', 'Mafia Trilogy', 'Metro Saga', 'Resident Evil']);
  assert.deepEqual(titles({ stores: { ...DEFAULT_SETTINGS.stores, gog: false } }), ['Jam', 'Metro Saga', 'Resident Evil'], 'GOG décoché : pas ses bundles');
  assert.deepEqual(titles({ bundleStores: { humble: true, keys: true, stores: false, indie: false } }), ['Resident Evil']);
  assert.deepEqual(titles({ bundles: false }), []);
  const dl = (merchant) => classifyDealabs({ guid: 'g', title: 'Super Bundle sur PC (Dématérialisé)', merchant, description: '', link: 'https://www.dealabs.com/bons-plans/x-1234567', pubDate: now, category: 'Consoles & Jeux vidéo', priceText: '5€', feed: 'pc', hot: true }, { ...DEFAULT_SETTINGS }, now);
  assert.equal(dl('Humble Bundle').store, 'humble');
  assert.equal(dl('Xsolla'), null);
});

test('Indie sans DRM : bundles IndieGala (notes réelles), adultes et packs de DLC écartés', () => {
  const g = (name, rating, reviews, game = true) => ({ name, rating, reviews, game, normal: 4.9 });
  const items = {
    1: g('Defense high', 83, 112), 2: g('Lab Inspect', 86, 37), 3: g('Power Driver', 96, 25), 4: g('Halt', 70, 60), 5: g('Wanderer', 75, 56),
    11: g('Pixel Puzzles Pack 4', 50, 2, false), 12: g('Pixel Puzzles Pack 5', 50, 2, false), 13: g('Pixel Puzzles Pack 6', 100, 1, false), 14: g('Pixel Puzzles XL', 33, 3, false),
    21: g('Lust Epidemic 18+', 90, 175), 22: g('A', 90, 20), 23: g('B', 90, 20), 24: g('C', 90, 20),
    31: g('Nul 1', 40, 50), 32: g('Nul 2', 45, 50), 33: g('Nul 3', 50, 50), 34: g('Nul 4', 60, 50),
  };
  const b = (id, title, appids) => ({ id, merchant: 'IndieGala', title, url: 'https://www.indiegala.com/bundle/x', start: 1, end: now + 1e9, appids });
  const tiers = indieGalaTiers('Pay <strong class="plt-color-main">$3.49</strong> or more');
  const out = buildBundles([b('1', 'Power Halt Bundle', ['1', '2', '3', '4', '5']), b('2', 'Pixel Traditions', ['11', '12', '13', '14']), b('3', 'Bundle discret', ['21', '22', '23', '24']), b('4', 'Nul', ['31', '32', '33', '34'])], items, { 1: tiers }, { ...DEFAULT_SETTINGS, ...WIDEST }, 0.9);
  assert.deepEqual(out.map((d) => d.title), ['Power Halt Bundle']);
  assert.equal(out[0].store, 'indie');
  assert.equal(out[0].price, 3.14);
  assert.equal(out[0].approx, true);
  assert.equal(out[0].bundle.average, 82);
  assert.match(out[0].priceNote, /clés Steam/);
  const at = (level) => keepAtLevel(structuredClone(out), { ...DEFAULT_SETTINGS, ...LEVELS[level], level }).length;
  assert.deepEqual(['strict', 'balanced', 'wide'].map(at), [0, 1, 1]);
  assert.equal(parseBarter({ bundles: { 9: { meta: { storename: 'Indiegala', title: 'Lusty Lab Bundle', url: 'u', start: 1, end: Math.round(now / 1000) + 9999 }, games: { 1: { type: 1, id: 1 } } } } }, now).length, 0);
});

// ---------- Tutoriel : une catégorie à la fois ----------

const { STEPS } = await import('../extension/onboarding/steps.js');
const flow = await import('../extension/onboarding/flow.js');
const tutoDraft = (o = {}) => ({ ...structuredClone(DEFAULT_SETTINGS), ...o });
const walk = (d) => {
  const seen = [];
  let pos = flow.start(STEPS, d);
  for (let i = 0; i < 100; i++) {
    seen.push(pos.part ? `${pos.step}/${pos.part}` : pos.step);
    const res = flow.forward(STEPS, d, pos);
    if (res.done) return seen;
    assert.equal(res.error, undefined, `bloqué sur ${seen.at(-1)}`);
    pos = res.pos;
  }
  throw new Error('tutoriel sans fin');
};

test('Tutoriel : six pages, seulement l’indispensable, une catégorie à la fois', () => {
  const d = tutoDraft();
  const only = (id) => walk(d).filter((x) => x.startsWith(id));
  assert.deepEqual(STEPS.map((s) => s.id), ['welcome', 'platforms', 'stores', 'steam', 'alerts', 'done']);
  assert.deepEqual(only('stores'), ['stores/stores', 'stores/prime', 'stores/keyshops']);
  d.prime = true;
  assert.deepEqual(only('stores'), ['stores/stores', 'stores/prime', 'stores/primeStores', 'stores/keyshops']);
  assert.deepEqual(only('platforms'), ['platforms/machines']);
  d.switch = true;
  assert.deepEqual(only('platforms'), ['platforms/machines', 'platforms/switch2']);
  assert.ok(walk(tutoDraft({ pc: false, switch: true })).every((x) => !/^(stores|steam)/.test(x)));
});

test('Tutoriel : aller-retour complet, quelles que soient les réponses', () => {
  for (let n = 0; n < 128; n++) {
    const bit = (i) => !!(n & (1 << i));
    const d = tutoDraft({ pc: bit(0) || !bit(1), switch: bit(1), switch2: bit(2), bundles: bit(3), prime: bit(4), physical: bit(5), freeGames: bit(6) || !bit(1) });
    if (bit(2)) d.stores.steam = false;
    const go = walk(d);
    assert.equal(new Set(go).size, go.length);
    // Aller : la barre avance à chaque catégorie. Retour : page par page, tout déjà vu.
    let pos = flow.start(STEPS, d);
    let last = 0;
    for (;;) {
      const { ratio, page, pages } = flow.progress(STEPS, d, pos);
      assert.ok(ratio > last && ratio <= 1 && page <= pages);
      last = ratio;
      const res = flow.forward(STEPS, d, pos);
      if (res.done) break;
      pos = res.pos;
    }
    assert.equal(last, 1);
    const back = [];
    for (; pos; pos = flow.backward(STEPS, d, pos)) {
      back.unshift(pos.step);
      assert.ok(flow.progress(STEPS, d, pos).complete && !flow.follow(STEPS, d, pos));
    }
    assert.deepEqual(back, [...new Set(go.map((x) => x.split('/')[0]))]);
  }
});

test('Tutoriel : réponses impossibles refusées, avec retour à la bonne question', () => {
  const at = ({ step, part }, expected) => assert.deepEqual({ step, part }, expected);
  const seen = STEPS.flatMap((s) => (s.parts || []).map((p) => `${s.id}/${p.id}`));
  const none = tutoDraft({ pc: false, switch: false });
  const r1 = flow.forward(STEPS, none, { step: 'platforms', part: 'machines' });
  assert.match(r1.error, /plateforme/);
  at(r1.pos, { step: 'platforms', part: 'machines' });

  const noStore = tutoDraft({ bundles: false });
  for (const k of Object.keys(noStore.stores)) noStore.stores[k] = false;
  const r2 = flow.forward(STEPS, noStore, { step: 'stores', part: 'prime', seen });
  assert.match(r2.error, /plateforme/);
  at(r2.pos, { step: 'stores', part: 'stores' });

  // « Passer » saute toute la page
  at(flow.forward(STEPS, tutoDraft(), { step: 'steam', part: 'steam' }, { skipPage: true }).pos, { step: 'alerts', part: 'notify' });
});

// Brouillon comme dans le tutoriel : aucune question n'a de réponse cochée d'avance
const blankDraft = (o = {}) => {
  const d = tutoDraft(o);
  for (const p of STEPS.flatMap((s) => s.parts || [])) if (p.key && !(p.key in o)) delete d[p.key];
  return d;
};
const partOf = (pos) => STEPS.find((s) => s.id === pos.step).parts.find((p) => p.id === pos.part);

test('Tutoriel : la flèche avance quand la réponse est complète, jamais par-dessus une catégorie à remplir', () => {
  const d = blankDraft();
  // Répondre « Oui » à chaque question, puis la flèche va à la suivante
  const reply = (pos) => { const k = partOf(pos).key; if (k && d[k] === undefined) d[k] = true; return flow.answer(STEPS, d, pos); };
  const path = (pos) => {
    const out = [pos.part];
    for (let to = pos; (to = flow.follow(STEPS, d, reply(to)));) out.push(to.part);
    return out;
  };
  assert.equal(d.prime, undefined, 'rien de coché d’avance');
  assert.deepEqual(path(flow.select(STEPS, d, { step: 'stores' }, 'stores')), ['stores', 'prime', 'primeStores', 'keyshops']);

  // Pas de saut : une catégorie ne s'ouvre que si celles d'avant sont remplies
  const e = blankDraft();
  const start = flow.select(STEPS, e, { step: 'stores' }, 'stores');
  assert.ok(flow.reachable(STEPS, e, start, 'prime'));
  assert.ok(!flow.reachable(STEPS, e, start, 'keyshops'), 'Prime d’abord');
  const pos = flow.follow(STEPS, e, start);
  assert.equal(pos.part, 'prime');
  assert.ok(!flow.complete(STEPS, e, pos), 'question ouverte mais sans réponse');
  assert.equal(flow.forward(STEPS, e, pos).error, 'Choisis une réponse.', '« Suite » ne choisit pas à ta place');
  e.prime = false;
  assert.ok(flow.complete(STEPS, e, pos), 'Non cliqué : la flèche peut partir');
  assert.ok(flow.reachable(STEPS, e, pos, 'keyshops'));
  assert.equal(flow.firstGap(STEPS, e, pos), 'keyshops');

  // Page 2 : PC seul, on peut encore cocher la Switch ; tout coché, la flèche descend sur « Switch 2 »
  const f = blankDraft();
  const machines = flow.select(STEPS, f, { step: 'platforms' }, 'machines');
  assert.ok(!flow.complete(STEPS, f, machines));
  f.switch = true;
  assert.ok(flow.complete(STEPS, f, machines));
  const sw2 = flow.follow(STEPS, f, machines);
  assert.equal(sw2.part, 'switch2');
  assert.match(flow.forward(STEPS, f, sw2).error, /réponse/);
  f.switch2 = false;
  assert.equal(flow.forward(STEPS, f, sw2).pos.step, 'stores');

  // Question sans réponse : on reprend sur elle, pas plus bas
  assert.equal(flow.resumeAt(STEPS, blankDraft(), { step: 'stores', part: 'keyshops', seen: ['stores/stores', 'stores/prime', 'stores/keyshops'], done: [] }).part, 'prime');
});

// ---------- Santé des sources ----------

const { retryDelay, checkDrop, MAX_AGE } = await import('../extension/src/health.js');
const { fetchDealSources: fetchSources, assembleDeals: assemble } = await import('../extension/src/refresh-deals.js');

test('Source en panne : rappelée de moins en moins souvent, sauf demande explicite', async () => {
  const MIN = 60000;
  assert.deepEqual([1, 2, 3, 4, 10].map((n) => retryDelay(n) / MIN), [10, 20, 40, 80, 360]);
  const cache = {};
  const settings = { ...structuredClone(DEFAULT_SETTINGS), dealabs: false, bundles: false, stores: { steam: true } };
  const at = async (min, force = []) => {
    let shark = 0;
    const { res } = await withFetch([['cheapshark', () => { shark += 1; return 'panne'; }]], () => fetchSources(settings, cache, now + min * MIN, force));
    return { shark, error: res.cheapshark };
  };
  assert.ok((await at(0)).shark > 0);
  const paused = await at(5);
  assert.equal(paused.shark, 0);
  assert.ok(paused.error, 'la panne reste signalée');
  assert.ok((await at(11)).shark > 0);
  assert.equal((await at(25)).shark, 0); // 2e échec : 20 min
  assert.ok((await at(26, ['cheapshark'])).shark > 0);
});

test('Source tombée à zéro d’un coup : ancien résultat gardé et signalé', () => {
  const before = { items: Array(12).fill(1), at: now };
  assert.throws(() => checkDrop(before, { items: [] }, now + 1000), /plus aucun/);
  assert.throws(() => checkDrop({ raw: Array(9), at: now }, { raw: [] }, now), /plus aucun/);
  checkDrop(before, { items: [1] }, now);
  checkDrop({ items: [1, 2], at: now }, { items: [] }, now); // peu de résultats : zéro est plausible
  checkDrop(before, { items: [] }, now + MAX_AGE + 1);       // ça dure : le zéro est accepté
  checkDrop(undefined, { items: [] }, now);
});

test('Vieux prix : une source en panne depuis plus de 24 h n’est plus affichée', () => {
  const deal = { id: 'gog:1', source: 'gog', section: 'pc', channel: 'official', title: 'Vieux Prix', url: 'x', price: 2, normalPrice: 20, currency: 'EUR', discount: 90, merchant: 'GOG', platform: 'gog', rating: { steam: 95, steamCount: 50000 }, flags: {}, images: [], end: null };
  const titles = (age) => assemble({ ...structuredClone(DEFAULT_SETTINGS), level: 'wide' }, { gog: { items: [deal], at: now - age } }, {}, now, { gog: 'HTTP 500' });
  assert.deepEqual(titles(3600e3).deals.map((d) => d.title), ['Vieux Prix']);
  assert.equal(titles(3600e3).status.gog.stale, false);
  assert.deepEqual(titles(MAX_AGE + 1).deals, []);
  assert.equal(titles(MAX_AGE + 1).status.gog.stale, true);
});

// ---------- Récupération ----------

const { isGamePage, matchByUrl, gameInPageTitle, isNextStep, storeOfUrl } = await import('../extension/src/claim.js');

test('Récupération : seulement sur la page du jeu demandé', () => {
  const steam = { store: 'steam', appid: '111', title: 'Jeu A', url: 'https://store.steampowered.com/app/111/' };
  assert.ok(isGamePage(steam, {}, 'https://store.steampowered.com/app/111/Jeu_A/'));
  assert.ok(!isGamePage(steam, {}, 'https://store.steampowered.com/app/999/Autre/', 'Jeu A sur Steam'));
  assert.ok(!isGamePage(steam, {}, 'https://store.epicgames.com/fr/p/jeu-a', 'Jeu A'));
  const epic = { store: 'epic', slug: 'hades', title: 'Hades' };
  assert.ok(isGamePage(epic, {}, 'https://store.epicgames.com/fr/p/hades?lang=fr'));
  assert.ok(!isGamePage(epic, {}, 'https://store.epicgames.com/fr/p/fortnite'));
  // Lien GamerPower : adresse inconnue, le titre de la page doit correspondre
  const gp = { store: 'steam', title: 'Hades', url: 'https://www.gamerpower.com/open/hades' };
  assert.ok(isGamePage(gp, {}, 'https://store.steampowered.com/app/1145360/', 'Save 100% on Hades on Steam'));
  assert.ok(!isGamePage(gp, {}, 'https://store.steampowered.com/app/1/', 'Hades Star on Steam'));
  assert.ok(!isGamePage(gp, {}, 'https://store.steampowered.com/app/1/', 'Hades II on Steam'));
  assert.ok(!isGamePage(gp, {}, 'https://store.steampowered.com/', 'Hades'));
  assert.ok(!isGamePage(gp, { appid: '1145360' }, 'https://store.steampowered.com/app/2/', 'Hades on Steam'));
  const itch = { store: 'itch', title: 'Dual Chroma: Academy Carols', url: 'https://www.gamerpower.com/open/x' };
  assert.ok(isGamePage(itch, {}, 'https://galengames.itch.io/academy-carols', 'Dual Chroma: Academy Carols by Galen Games'));
  assert.ok(!isGamePage(itch, {}, 'https://autre.itch.io/jeu', 'Autre jeu by X'));
  assert.equal(gameInPageTitle('Control Standard Edition | Téléchargez et achetez dès aujourd’hui - Epic Games Store'), 'Control Standard Edition');
  const gala = { store: 'indiegala', title: 'ANCIENT EVIL', url: 'https://www.gamerpower.com/open/y' };
  assert.ok(isGamePage(gala, {}, 'https://freebies.indiegala.com/ancient-evil', 'ANCIENT EVIL - galaFreebies | Indiegala Showcase'));
  assert.ok(!isGamePage(gala, {}, 'https://freebies.indiegala.com/last-room', 'Last Room - galaFreebies | Indiegala Showcase'));
  assert.ok(isGamePage({ store: 'epic', title: 'Mark of the Deep', slug: 'mark-f7' }, {}, 'https://store.epicgames.com/p/mark-f7'));
  assert.equal(gameInPageTitle('-75% Cyberpunk 2077 on GOG.com'), 'Cyberpunk 2077');
  assert.ok(isNextStep('https://store.epicgames.com/purchase?offers=1') && isNextStep('https://a.itch.io/jeu/purchase') && !isNextStep('https://a.itch.io/purchase'));
  assert.equal(storeOfUrl('https://epicgames.com.evil.test/fr/p/hades'), null);
  // Visite normale : uniquement par l'adresse
  assert.equal(matchByUrl([steam, gp], () => ({}), 'https://store.steampowered.com/app/111/'), steam);
  assert.equal(matchByUrl([gp], () => ({}), 'https://store.steampowered.com/app/5/'), null);
});

test('Tutoriel : reprise là où on l’a quitté', () => {
  const d = tutoDraft();
  let pos = flow.start(STEPS, d);
  for (let i = 0; i < 4; i++) pos = flow.forward(STEPS, d, pos).pos;
  assert.deepEqual(flow.resumeAt(STEPS, d, pos), pos);
  // Réponse qui fait disparaître la page ou la question : on repart d'un endroit qui existe
  assert.equal(flow.resumeAt(STEPS, tutoDraft({ pc: false, switch: true }), pos).step, 'welcome');
  assert.equal(flow.resumeAt(STEPS, tutoDraft(), { step: 'stores', part: 'primeStores', seen: ['stores/stores'] }).part, 'prime');
  assert.equal(flow.resumeAt(STEPS, d, null).step, 'welcome');
});

// ---------- Sauvegarde et mise à jour ----------

const { makeBackup, readBackup } = await import('../extension/src/backup.js');
const { isNewer } = await import('../extension/src/update.js');

test('Sauvegarde : aller-retour, sans la clé ; contenu douteux écarté', () => {
  const settings = { ...structuredClone(DEFAULT_SETTINGS), prime: true, bannedKeywords: ['LEGO'], onboarded: true };
  const states = { 'epic:a': { claimed: true, claimedAt: 5, snapshot: { title: 'A', store: 'epic', url: 'https://a.test/', images: ['https://i.test/1.jpg'], worth: '10 €' } } };
  const follows = { 'steam:10': { key: 'steam:10', title: 'Jeu', image: 'https://i.test/a.jpg', platform: 'pc', target: 12.5, keys: true, addedAt: 7, alerted: null } };
  const file = JSON.stringify(makeBackup(settings, { states, dealStates: { d: { hidden: true, at: 1 } }, follows, sheets: { x: 1 } }));
  assert.ok(!file.includes('sheets'), 'les prix lus ne sont pas sauvegardés');
  assert.ok(!file.includes('secret'));
  const back = readBackup(file);
  assert.equal(back.settings.prime, true);
  assert.deepEqual(back.settings.bannedKeywords, ['LEGO']);
  assert.ok(!('onboarded' in back.settings));
  assert.deepEqual(back.states, states);
  assert.deepEqual(back.dealStates, { d: { hidden: true, at: 1 } });
  assert.deepEqual(back.follows, follows);
  const odd = readBackup(JSON.stringify({ ...JSON.parse(file), follows: { 'steam:1': { title: 'A', image: 'javascript:x', target: -4 }, 'http:1': { title: 'B' }, 'steam:2': null } }));
  assert.deepEqual(Object.keys(odd.follows), ['steam:1']);
  assert.deepEqual([odd.follows['steam:1'].image, odd.follows['steam:1'].target], [null, null]);

  const bad = JSON.parse(file);
  Object.assign(bad.settings, { pc: 'oui', level: 'x', intervalHours: 0.0001, inconnu: 1, ggdealsKey: 'volée', bannedKeywords: [1, 'ok'], stores: { steam: 'x', gog: false, pirate: true } });
  bad.states = { 'epic:a': { claimed: 'oui', resolvedUrl: 'javascript:alert(1)', snapshot: { title: 'A', url: 'javascript:alert(1)', images: ['data:x', 'https://ok.test/'] } }, b: null };
  const clean = readBackup(JSON.stringify(bad).replace('"b":null', '"__proto__":{"claimed":true}'));
  assert.ok(!('pc' in clean.settings) && !('level' in clean.settings) && !('intervalHours' in clean.settings) && !('inconnu' in clean.settings) && !('ggdealsKey' in clean.settings));
  assert.deepEqual(clean.settings.bannedKeywords, ['ok']);
  assert.ok(clean.settings.stores.steam === true && clean.settings.stores.gog === false && !('pirate' in clean.settings.stores));
  assert.deepEqual(clean.states, { 'epic:a': { snapshot: { title: 'A', images: ['https://ok.test/'] } } });
  assert.equal({}.claimed, undefined);
  for (const x of ['', '[]', 'null', '{"app":"Autre"}']) assert.throws(() => readBackup(x), /sauvegarde/);
});

test('Nouvelle version : comparaison des numéros', () => {
  assert.ok(isNewer('1.10.0', '1.9.2') && isNewer('2.0', '1.99.99') && isNewer('1.6.1', '1.6'));
  assert.ok(!isNewer('1.6.0', '1.6') && !isNewer('1.5.1', '1.6.0') && !isNewer('', '1.0'));
});

// ---------- Accès aux sites ----------

const { originsFor } = await import('../extension/src/access.js');
const { readFileSync } = await import('node:fs');

test('Accès : seulement les sites utiles aux choix, tous déclarés dans le manifest', () => {
  const manifest = JSON.parse(readFileSync(new URL('../extension/manifest.json', import.meta.url), 'utf8'));
  const has = (s, site) => originsFor(s).some((o) => o.includes(site));
  const sw = tutoDraft({ pc: false, switch: true });
  assert.ok(has(sw, 'nintendo') && has(sw, 'eneba') && has(sw, 'dealabs'));
  for (const x of ['gog', 'ea.com', 'humble', 'itch', 'cheapshark', 'ubisoft', 'gg.deals']) assert.ok(!has(sw, x), x);
  assert.ok(!has(tutoDraft(), 'nintendo') && !has(tutoDraft(), 'kinguin'));
  assert.ok(has(tutoDraft(), 'eneba') && has(tutoDraft(), 'instant-gaming'), 'clés PC sans compte');
  assert.ok(!has(tutoDraft({ keyshops: false }), 'eneba'));
  assert.ok(!has(tutoDraft({ bundles: false }), 'humble'));
  const noGog = tutoDraft();
  noGog.stores.gog = false;
  assert.ok(!has(noGog, 'gog.com'));
  assert.deepEqual(originsFor(tutoDraft({ pc: false, switch: false })), []);
  const all = tutoDraft({ switch: true, prime: true });
  for (const k of Object.keys(all.stores)) all.stores[k] = true;
  const used = originsFor(all);
  for (const o of used) assert.ok(manifest.optional_host_permissions.includes(o), o);
  assert.deepEqual(manifest.optional_host_permissions.filter((o) => !used.includes(o)), [], 'aucun site demandable en trop');
});

test('Accès refusé : la source n’est pas appelée, sans compter comme une panne', async () => {
  const cache = {};
  const settings = { ...structuredClone(DEFAULT_SETTINGS), dealabs: false, bundles: false, stores: { steam: true } };
  const { res, calls } = await withFetch([], () => fetchSources(settings, cache, now, [], { denied: new Set(['cheapshark', 'rate']) }));
  assert.equal(calls.filter((c) => /cheapshark|ecb/.test(c.url)).length, 0, 'ni CheapShark, ni pour les jeux voulus');
  assert.match(res.cheapshark, /accès/);
  assert.equal(cache.health?.cheapshark, undefined);
});

// ===========================================================================
// v1.7 : sélection (jeux voulus, âge, note, votes)
// ===========================================================================
import { judge, selectDeals, minDiscountFor, isAddon, fillReference } from '../extension/src/selection.js';
import { parseTopSellers, buildWanted, applyLows } from '../extension/src/sources/wanted.js';
import { cleanLabel } from '../extension/src/deals.js';

const YEARS = (n) => now - n * 365.25 * 24 * 3600e3;
const ctxOf = (level = 'balanced', extra = {}) => ({ appInfo: {}, ranks: {}, settings: effective({ ...DEFAULT_SETTINGS, level }), now, ...extra });
const pcDeal = (over = {}) => ({ id: 'x', section: 'pc', channel: 'official', source: 'cheapshark', title: 'Jeu', price: 10, normalPrice: 40, discount: 75, flags: {}, ...over });

test('Sélection : un vieux jeu à -95 % passe après un jeu récent très vendu à -40 %', () => {
  const appInfo = {
    1: { v: 3, game: true, rating: 86, reviews: 200000, released: YEARS(13), normal: 39.99 }, // Battlefield 4
    2: { v: 3, game: true, rating: 93, reviews: 30000, released: YEARS(0.7), normal: 79.99 }, // sorti cette année
    3: { v: 3, game: true, rating: 62, reviews: 9000, released: YEARS(2), normal: 59.99 },    // mal noté
    4: { v: 3, game: true, rating: 95, reviews: 300, released: YEARS(1), normal: 19.99 },     // presque personne ne l'a
  };
  const ctx = ctxOf('balanced', { appInfo, ranks: { 2: 17 } });
  const old = judge(pcDeal({ steamAppID: '1', discount: 95 }), ctx);
  const fresh = judge(pcDeal({ steamAppID: '2', discount: 40, source: 'wanted' }), ctx);
  assert.deepEqual([old.good, old.why], [false, 'old']);
  assert.equal(fresh.good, true, 'récent : -40 % suffit');
  assert.ok(fresh.score > old.score);
  assert.equal(judge(pcDeal({ steamAppID: '3' }), ctx).why, 'rating');
  assert.equal(judge(pcDeal({ steamAppID: '4' }), ctx).why, 'rating', 'trop peu d’avis');
  // Le même vieux jeu reste montré s'il est souhaité, très plébiscité ou en erreur de prix
  for (const flags of [{ wishlist: true }, { priceError: true }]) assert.ok(judge(pcDeal({ steamAppID: '1', flags }), ctx).good);
  assert.ok(judge(pcDeal({ steamAppID: '1', temperature: 600, flags: { hot: true } }), ctx).good);
  assert.ok(!judge(pcDeal({ steamAppID: '1', temperature: 150, flags: { hot: true } }), ctx).good);
  // « Large » accepte des jeux plus vieux, « Que les affaires de fou » moins
  const mid = { 5: { v: 3, game: true, rating: 90, reviews: 50000, released: YEARS(5), normal: 39.99 } };
  assert.deepEqual(['strict', 'balanced', 'wide'].map((l) => judge(pcDeal({ steamAppID: '5' }), ctxOf(l, { appInfo: mid })).good), [false, true, true]);
});

test('Sélection : remise mini selon l’âge, petits jeux, DLC, prix de référence', () => {
  assert.deepEqual([0.5, 1.5, 3, 5, null].map((a) => minDiscountFor(a, 60)), [27, 33, 48, 60, 60]);
  assert.equal(minDiscountFor(0.2, 40), 20, 'jamais moins de -20 %');
  const ctx = ctxOf('balanced', { appInfo: { 7: { v: 3, game: true, rating: 95, reviews: 20000, released: YEARS(0.1), normal: 7.79 } } });
  assert.equal(judge(pcDeal({ steamAppID: '7', price: 4.82, normalPrice: 7.79, discount: 38 }), ctx).why, 'price', 'petit jeu, petite remise');
  assert.ok(isAddon({ section: 'pc', channel: 'official', title: 'Les Sims™ 3 Animaux et Cie', flags: {} }, null));
  assert.ok(isAddon({ section: 'pc', channel: 'official', title: 'X', flags: {} }, { game: false }));
  assert.ok(!isAddon({ section: 'pc', channel: 'official', title: 'Les Sims™ 4', flags: {} }, null));
  assert.ok(!isAddon({ section: 'pc', channel: 'official', title: 'Mass Effect Legendary Edition', flags: {} }, null));
  const dl = { section: 'pc', channel: 'official', source: 'dealabs', title: 'Clair Obscur: Expedition 33 sur PC', price: 19.07, discount: null, flags: {} };
  fillReference(dl, { normal: 49.99 });
  assert.deepEqual([dl.normalPrice, dl.discount], [49.99, 62]);
  const deluxe = { ...dl, title: 'Clair Obscur (Deluxe Edition à 28,96€)', discount: null, normalPrice: null };
  fillReference(deluxe, { normal: 49.99 });
  assert.equal(deluxe.discount, null, 'une édition Deluxe n’a pas le prix du jeu seul');
  const deals = selectDeals([pcDeal({ id: 'a', title: 'Les Sims™ 3 Kit Diesel' }), pcDeal({ id: 'b', title: 'Big Game', normalPrice: 59.99 })], ctxOf());
  assert.deepEqual(deals.map((d) => d.id), ['b']);
});

test('Sélection : Switch et bundles', () => {
  const ctx = ctxOf();
  const sw = (over) => ({ section: 'switch', channel: 'eshop', source: 'eshop', discount: 60, flags: {}, ...over });
  assert.ok(judge(sw({ rank: 120, released: YEARS(2) }), ctx).good);
  assert.equal(judge(sw({ rank: 1400 }), ctx).why, 'unknown', 'jeu inconnu bradé');
  assert.equal(judge(sw({ rank: 300, released: YEARS(8) }), ctx).why, 'old');
  assert.ok(judge(sw({ rank: 20, released: YEARS(8) }), ctx).good, 'vieux mais encore très téléchargé');
  assert.ok(judge(sw({ rank: 1400, flags: { nintendo: true } }), ctx).good);
  assert.equal(judge(sw({ source: 'dealabs', channel: 'physical', temperature: 80 }), ctx).why, 'votes');
  assert.ok(judge(sw({ source: 'dealabs', channel: 'physical', temperature: 400 }), ctx).good);

  const info = (age, rating = 90, reviews = 9000) => ({ v: 3, game: true, rating, reviews, released: YEARS(age) });
  const appInfo = { 1: info(1), 2: info(2), 3: info(12), 4: info(13), 5: info(1, 60) };
  const bundle = (appids) => ({ section: 'bundle', channel: 'bundle', source: 'bundle', discount: 90, price: 10, flags: {}, bundle: { appids, good: 4, games: appids.length } });
  const recent = judge(bundle(['1', '2', '3']), { ...ctx, appInfo });
  const dusty = judge(bundle(['3', '4', '5']), { ...ctx, appInfo });
  assert.deepEqual([recent.good, recent.recent, dusty.good, dusty.why], [true, 2, false, 'bundle']);
  const owned = { hasApp: (id) => id === '1' };
  assert.equal(judge(bundle(['1', '2', '3']), { ...ctx, appInfo, owned }).recent, 1, 'jeux déjà possédés non comptés');
});

test('Jeux voulus : ordre des ventes Steam, meilleur prix en euros, stores choisis', () => {
  const html = '<a href="https://store.steampowered.com/app/10/A/" data-ds-appid="10"></a><a href="https://store.steampowered.com/app/20/B/"></a><a href="https://store.steampowered.com/app/10/A/"></a><a href="https://store.steampowered.com/bundle/5/X/"></a><a href="https://store.steampowered.com/app/30/C/"></a>';
  assert.deepEqual(parseTopSellers(html), ['10', '20', '30']);
  const item = (name, price, normal, discount, extra = {}) => ({ name, game: true, price, normal, discount, rating: 92, reviews: 20000, released: YEARS(1), end: null, ...extra });
  const items = { 10: item('Jeu A', 29.99, 59.99, 50), 20: item('Jeu B', 9.99, 19.99, 50, { rating: 55 }), 30: item('Jeu C', 39.99, 49.99, 20) };
  const cs = (storeID, steamAppID, salePrice, normalPrice, gameID = 'g' + steamAppID) => ({ storeID: String(storeID), steamAppID, salePrice: String(salePrice), normalPrice: String(normalPrice), dealID: 'd' + storeID + steamAppID, gameID });
  const offers = [cs(23, '10', 26.99, 59.99), cs(25, '10', 29.5, 59.99), cs(1, '10', 29.99, 59.99), cs(13, '30', 30, 49.99)];
  const out = buildWanted(['10', '20', '30'], items, offers, { stores: { steam: true, epic: true, ubisoft: false } });
  assert.deepEqual(out.map((d) => d.title), ['Jeu A', 'Jeu C'], 'mal noté écarté');
  const a = out[0];
  assert.equal(a.merchant, 'GameBillet');
  assert.equal(a.price, 26.99, 'sa remise appliquée au prix en euros');
  assert.ok(a.approx && a.offers.steam.merchant === 'GameBillet', 'clé Steam moins chère chez un revendeur');
  assert.equal(a.offers.epic.price, 29.5, 'prix Epic gardé pour le filtre « Epic »');
  const [solo] = buildWanted(['10'], items, [cs(23, '10', 29.5, 59.99)], { stores: { steam: true } });
  assert.equal(solo.merchant, 'Steam', 'à peine moins cher qu’un prix exact : ignoré');
  assert.equal(out[1].platform, 'steam', 'Ubisoft non choisi');
  applyLows(out, { g10: { cheapestPriceEver: { price: '26.99' } } });
  assert.ok(a.flags.historicLow && !out[1].flags.historicLow);
  // Niveau : remise mini selon l'âge
  const at = (level) => ({ ...DEFAULT_SETTINGS, ...LEVELS[level], level });
  const w = { source: 'wanted', discount: 33, released: YEARS(0.5), flags: {} };
  assert.deepEqual(['strict', 'balanced', 'wide'].map((l) => keepAtLevel([{ ...w }], at(l)).length), [0, 1, 1]);
});

test('Une carte par jeu PC : promo officielle, annonce Dealabs et clé ensemble', () => {
  const base = { section: 'pc', currency: 'EUR', flags: {} };
  const deals = groupDeals([
    { ...base, id: 'cs:1', source: 'cheapshark', channel: 'official', title: 'Dead Space', price: 5.99, normalPrice: 59.99, merchant: 'Steam' },
    { ...base, id: 'dl:1', source: 'dealabs', channel: 'official', title: 'Dead Space Remake sur PC (Steam)', price: 5.99, merchant: 'Steam', temperature: 366, flags: { hot: true } },
    { ...base, id: 'dl:2', source: 'dealabs', channel: 'keyshop', title: 'Dead Space sur PC (Dématérialisé - Steam)', price: 4.5, merchant: 'Eneba', temperature: 900, flags: { hot: true } },
  ]);
  assert.equal(deals.length, 1);
  assert.equal(deals[0].merchant, 'Steam', 'le store officiel reste devant la clé');
  assert.equal(deals[0].keyshop.price, 4.5);
  assert.equal(deals[0].temperature, 366, 'les votes de la clé ne s’ajoutent pas');
  assert.ok(deals[0].others.some((o) => o.merchant === '🔑 Eneba'));
  assert.equal(groupDeals([{ ...base, id: 'a', source: 'cheapshark', channel: 'official', title: 'Dead Space', price: 3, normalPrice: 19.99 }, { ...base, id: 'b', source: 'dealabs', channel: 'official', title: 'Dead Space Remake sur PC', price: 6 }]).length, 2, 'le jeu de 2008 n’est pas le remake');
  // Titres lisibles
  assert.equal(cleanLabel({ source: 'dealabs', section: 'pc', title: 'Dordogne sur PC (Dématérialisé - Steam)' }), 'Dordogne');
  assert.equal(cleanLabel({ source: 'dealabs', section: 'pc', title: 'Star Wars Outlaws à 11.2€ / Deluxe à 14.4€ sur PC' }), 'Star Wars Outlaws');
  assert.equal(cleanLabel({ source: 'dealabs', section: 'switch', title: 'Paper Mario sur Nintendo Switch (via 22,49€ sur la carte)' }), null, 'prix sous condition : titre complet');
  assert.equal(extractGameName('Final Fantasy VII Rebirth + carte promotionnelle exclusive Micromania'), 'Final Fantasy VII Rebirth');
  assert.equal(extractGameName('Mario + The Lapins Crétins Kingdom Battle'), 'Mario + The Lapins Crétins Kingdom Battle');
  assert.ok(dealKey({ source: 'dealabs', section: 'switch', title: 'Final Fantasy VII Rebirth sur Nintendo Switch 2 + Carte Promotionnelle' }), 'une seule carte pour ce jeu');
});

// ===========================================================================
// v1.9 : recherche, fiche prix, jeux suivis, goûts
// ===========================================================================
import { parseOffers, mergeOffers, flagDoubtful, lowInEuros, bundlesWith, dealsAbout, verdict, sayVerdict, checkTarget } from '../extension/src/compare.js';
import { searchGames, loadGame, cheapsharkOffers } from '../extension/src/sources/lookup.js';
import { buildTaste, affinity } from '../extension/src/taste.js';
import { dress, shelfList } from '../extension/src/shelf.js';

const nxOffer = (name, price, over = {}) => ({ url: `https://nexarda.test/${name}`, store: { name, official: false, type: 'Key Seller' }, edition: 'Standard Edition', region: 'Global', platform: 'Steam', available: true, price, coupon: { available: false, code: '' }, ...over });
const official = (name, price, over = {}) => nxOffer(name, price, { store: { name, official: true, type: 'Official Store' }, ...over });
const nx = (...list) => ({ success: true, prices: { currency: 'EUR', list } });
const off = (store, price, kind = 'official', over = {}) => ({ store, price, kind, url: 'https://x.test/', platform: 'Steam', code: null, approx: false, ...over });

test('Fiche prix : seules les vraies offres PC, une par vendeur', () => {
  const offers = parseOffers(nx(
    official('Fanatical', 34.19), nxOffer('GAMESEAL', 25.71, { coupon: { available: true, code: 'SEAL17' } }),
    nxOffer('Kinguin', 9, { platform: 'Xbox' }), nxOffer('Eneba', 8, { region: 'Latin America' }), nxOffer('G2A', 7, { available: false }),
    nxOffer('Gamivo', 30, { edition: 'Shadow of the Erdtree Edition' }), nxOffer('eBay', 3), nxOffer('Pirate', 1, { url: 'javascript:alert(1)' }),
    official('Green Man Gaming', 13.05, { platform: 'Rockstar Games Launcher' }), official('Argos', -99)));
  assert.deepEqual(offers.map((o) => `${o.store} ${o.kind}`), ['Fanatical official', 'GAMESEAL key', 'Green Man Gaming official']);
  assert.equal(offers[1].code, 'SEAL17');
  assert.throws(() => parseOffers({ success: false }), /inattendue/);
  assert.throws(() => parseOffers({ success: true, prices: { currency: 'USD', list: [] } }), /USD/);

  // Prix Steam exact d'abord ; le même revendeur vu par CheapShark sous un autre launcher n'est pas répété
  const merged = mergeOffers([off('Steam', 14.99)], [off('Steam', 15.5), off('Green Man Gaming', 13.05, 'official', { platform: 'Rockstar Games Launcher' })],
    [off('GreenManGaming', 13.04), off('Epic Games Store', 14, 'official', { platform: 'Epic Games' })]);
  assert.deepEqual(merged.map((o) => `${o.store} ${o.price}`), ['Green Man Gaming 13.05', 'Epic Games Store 14', 'Steam 14.99']);

  // Une clé absurde n'est jamais « la meilleure »
  const keys = flagDoubtful([off('Louche', 2, 'key'), off('A', 20, 'key'), off('B', 21, 'key'), off('C', 22, 'key')]);
  assert.deepEqual(keys.map((o) => !!o.doubt), [true, false, false, false]);
  assert.equal(verdict({ offers: keys }).key.store, 'A');
});

test('Verdict : plus bas connu, bon prix, plein tarif, et ce qu’on ne sait pas', () => {
  const at = now - 90 * 86400e3;
  const v = (price, low, over = {}) => verdict({ offers: price ? [off('Steam', price)] : [], normal: 60, low: low && { price: low, at, approx: true }, ...over }, now);
  assert.equal(v(30, 30).level, 'buy');
  assert.equal(v(31, 30).level, 'buy', 'à 5 % près');
  assert.equal(v(36, 30).level, 'good');
  assert.equal(v(45, 30).level, 'wait');
  assert.equal(v(60, 30).level, 'full');
  assert.equal(v(25, 30).level, 'buy', 'nouveau record');
  assert.deepEqual([v(25, 30).low.price, v(25, 30).low.at], [25, null]);
  assert.equal(v(30, null).level, 'good', '-50 % sans historique');
  assert.equal(v(45, null).level, 'wait');
  assert.equal(verdict({ offers: [off('Steam', 28)], normal: 60, low: { price: 8, at: now - 900 * 86400e3 } }, now).level, 'good', 'un vieux record ne bloque pas tout');
  assert.equal(v(null, 30).level, 'none');
  assert.equal(v(null, null, { released: now + 86400e3 }).level, 'soon');
  assert.equal(v(30, 30, { owned: true }).level, 'owned');

  const key = verdict({ offers: [off('Steam', 40), off('Eneba', 25, 'key')], normal: 60, low: { price: 30, at, approx: true } }, now);
  assert.deepEqual([key.level, key.keySaving], ['wait', 38]);
  assert.match(sayVerdict(key).text, /Déjà vu à ≈ 30,00\s€ en .*En clé : 25,00\s€ \(−38 %\)/);
  assert.equal(sayVerdict(v(30, 30)).title, 'C’est le moment');
  assert.match(sayVerdict(v(30, null)).text, /sans savoir/);
});

test('Plus bas historique et offres CheapShark ramenés au prix en euros', () => {
  const info = { info: { steamAppID: '10' }, cheapestPriceEver: { price: '15.00', date: 1700000000 }, deals: [{ storeID: '1', price: '30', retailPrice: '60', dealID: 'a' }, { storeID: '25', price: '20', retailPrice: '60', dealID: 'b' }, { storeID: '999', price: '1', retailPrice: '60', dealID: 'c' }] };
  assert.deepEqual(lowInEuros(info, 50, 0.9), { price: 12.5, at: 1700000000000, approx: true });
  assert.equal(lowInEuros(info, null, 0.9).price, 13.5, 'sans prix normal : au taux de change');
  assert.equal(lowInEuros({}, 50, 0.9), null);
  const list = cheapsharkOffers(info, 50, 0.9);
  assert.deepEqual(list.map((o) => [o.store, o.platform, o.price, o.approx]), [['Epic Games Store', 'Epic Games', 16.67, true]]);
});

test('Fiche prix : bundles, annonces Dealabs, jeu possédé', () => {
  const bundle = (title, price, appids, end = null) => ({ section: 'bundle', title, price, url: 'https://b.test', merchant: 'Humble Bundle', end, bundle: { appids, games: appids.length } });
  const deals = [
    bundle('Cher', 20, ['10', '11']), bundle('Pas cher', 9, ['10']), bundle('Fini', 1, ['10'], now - 1), bundle('Autre', 2, ['99']),
    { source: 'dealabs', section: 'pc', channel: 'keyshop', title: 'Hades II sur PC (Steam)', price: 11, merchant: 'Loaded', url: 'https://d.test', temperature: 400 },
    { source: 'dealabs', section: 'pc', channel: 'official', title: 'Hades sur PC', price: 5, merchant: 'Epic', url: 'https://d.test' },
  ];
  assert.deepEqual(bundlesWith({ appid: '10' }, deals.filter((d) => d.bundle), now).map((b) => b.title), ['Pas cher', 'Cher']);
  assert.deepEqual(dealsAbout('Hades II', deals).map((o) => o.store), ['Loaded'], 'pas Hades 1');
  const sheet = { key: 'steam:10', appid: '10', platform: 'pc', title: 'Hades II', offers: [off('Steam', 17)], normal: 29, low: null, errors: [], at: now };
  const full = dress(sheet, { deals, settings: { keyshops: true }, owned: makeOwnedIndex({ appids: ['10'] }) }, now);
  assert.equal(full.verdict.level, 'owned');
  assert.equal(full.bundles.length, 2);
  assert.ok(full.offers.some((o) => o.store === 'Loaded' && o.kind === 'key'));
  assert.ok(!dress(sheet, { deals, settings: { keyshops: false } }, now).offers.some((o) => o.kind === 'key'), 'sites de clés refusés');
  assert.equal(sheet.offers.length, 1, 'la fiche gardée reste intacte');
});

test('Alerte d’un jeu suivi : une fois par baisse, puis réarmée quand le prix remonte', () => {
  const sheet = (price, key, low = 20) => ({ verdict: verdict({ offers: [off('Steam', price), ...(key ? [off('Eneba', key, 'key')] : [])], normal: 60, low: { price: low, at: now } }, now) });
  const f = { target: 25, keys: false, alerted: null };
  const step = (s) => { const r = checkTarget(f, s); f.alerted = r.alerted; return r.hit; };
  assert.equal(step(sheet(30)), false);
  assert.equal(step(sheet(30, 10)), false, 'clé ignorée si non demandée');
  assert.equal(step(sheet(25)), true);
  assert.equal(step(sheet(25)), false, 'pas de répétition');
  assert.equal(step(sheet(22)), true, 'encore plus bas');
  assert.equal(step(sheet(60)), false);
  assert.equal(step(sheet(24)), true, 'nouvelle promo');
  assert.equal(checkTarget({ target: 25, keys: true, alerted: null }, sheet(30, 10)).offer.store, 'Eneba');
  assert.equal(checkTarget({ target: null, keys: false, alerted: null }, sheet(20)).hit, true, 'au bon moment');
  assert.equal(checkTarget({ target: null, keys: false, alerted: null }, sheet(40)).hit, false);
  assert.equal(checkTarget({ target: 0, keys: false, alerted: null }, { verdict: { best: null, key: null, level: 'none' } }).hit, false);
});

test('Mes jeux : ceux à acheter d’abord', () => {
  const sheet = (key, price, low) => ({ key, appid: key.slice(6), platform: 'pc', title: key, offers: [off('Steam', price)], normal: 60, low: { price: low, at: now }, errors: [], at: now });
  const f = (key, target = null) => ({ key, title: key, target, keys: false });
  const list = shelfList({ follows: { 'steam:1': f('steam:1'), 'steam:2': f('steam:2', 50), 'steam:3': f('steam:3'), 'steam:4': f('steam:4') }, sheets: { 'steam:1': sheet('steam:1', 60, 20), 'steam:2': sheet('steam:2', 45, 20), 'steam:3': sheet('steam:3', 20, 20) } }, { settings: {} }, now);
  assert.deepEqual(list.map((x) => [x.key, x.reached]), [['steam:3', true], ['steam:2', true], ['steam:1', false], ['steam:4', false]]);
  assert.equal(list[3].sheet, null, 'prix pas encore lu');
});

test('Recherche : Steam et Switch, sans DLC, sans hors-sujet, une panne n’arrête pas l’autre', async () => {
  const steam = [['storesearch', { items: [{ type: 'app', id: 10, name: 'Zelda-like' }, { type: 'app', id: 11, name: 'DLC' }, { type: 'app', id: 12, name: 'Adulte' }, { type: 'bundle', id: 5 }] }],
    ['GetItems', { response: { store_items: [{ appid: 10, success: 1, type: 0, name: 'Zelda-like™', best_purchase_option: { final_price_in_cents: '999', original_price_in_cents: '1999', discount_pct: 50 } }, { appid: 11, success: 1, type: 4, name: 'DLC' }, { appid: 12, success: 1, type: 0, name: 'Adulte', content_descriptorids: [3] }] } }]];
  const doc = (title, nsuid) => ({ title, nsuid_txt: [nsuid], price_regular_f: 69.99, playable_on_txt: ['HAC'], url: '/fr/x' });
  const eshop = ['nintendo-europe', { response: { docs: [doc('The Legend of Zelda: Breath of the Wild', '70010000000023'), doc('They Breathe', '70010000000099')] } }];
  const settings = { pc: true, switch: true, excludedGenres: ['adult'] };
  const { res } = await withFetch([...steam, eshop], () => searchGames('zelda', settings));
  assert.deepEqual(res.map((g) => [g.key, g.title]), [['steam:10', 'Zelda-like'], ['eshop:70010000000023', 'The Legend of Zelda: Breath of the Wild']]);
  assert.equal((await withFetch([eshop], () => searchGames('zelda', settings))).res.length, 1, 'Steam en panne');
  await assert.rejects(withFetch([], () => searchGames('zelda', { pc: true })));
  assert.deepEqual((await withFetch([], () => searchGames(' z ', settings))).res, []);
});

test('Fiche d’un jeu : titre cherché si NEXARDA ne connaît pas la page Steam ; site en panne signalé', async () => {
  {
    const item = ['GetItems', { response: { store_items: [{ appid: 1174180, success: 1, type: 0, name: 'Red Dead Redemption 2', best_purchase_option: { final_price_in_cents: '1499', original_price_in_cents: '5999', discount_pct: 75 } }] } }];
    const routes = [item, ['/find', { success: false, code: 'game_not_found' }], ['v3/search', { success: true, results: { items: [{ game_info: { id: 7, name: 'Red Dead Redemption' } }, { game_info: { id: 147, name: 'Red Dead Redemption 2' } }] } }],
      ['id=147', nx(nxOffer('Gamivo', 11.5, { platform: 'Rockstar Games Launcher' }))]];
    const { res } = await withFetch(routes, () => loadGame('steam:1174180'));
    assert.deepEqual(res.offers.map((o) => `${o.store} ${o.price}`), ['Gamivo 11.5', 'Steam 14.99']);
    assert.deepEqual(res.errors, ['CheapShark']);
    const cs = [['/deals', [{ gameID: '5' }]], ['id=5', { info: { steamAppID: '1174180' }, cheapestPriceEver: { price: '12', date: 1700000000 }, deals: [{ storeID: '25', price: '15', retailPrice: '60', dealID: 'z' }] }]];
    const ok = await withFetch([...cs, ...routes], () => loadGame('steam:1174180'));
    assert.deepEqual([ok.res.low.price, ok.res.csId, ok.res.errors], [12, '5', []]);
    assert.ok(ok.res.offers.some((o) => o.store === 'Epic Games Store' && o.price === 15));
    const again = await withFetch([...cs, ...routes], () => loadGame('steam:1174180', { known: ok.res }));
    assert.equal(again.calls.filter((c) => /cheapshark/.test(c.url)).length, 1, 'numéro déjà connu : une requête de moins');
    assert.equal(res.normal, 59.99);
    assert.throws(() => loadGame('steam:x'), /inconnu/);
    await assert.rejects(withFetch([['GetItems', { response: { store_items: [] } }]], () => loadGame('steam:1')), /introuvable/);
  }
});

test('File d’attente d’un site : l’écran passe devant, et on s’arrête dès que le site refuse', async () => {
  const lane = makeLane(0);
  const { calls } = await withFetch([['ok', { ok: true }]], () => Promise.all([lane.json('https://ok/1'), lane.json('https://ok/2'), lane.json('https://ok/3', { urgent: true })]));
  assert.deepEqual(calls.map((c) => c.url.at(-1)), ['1', '3', '2']);
  const real = globalThis.fetch;
  let n = 0;
  globalThis.fetch = async () => { n += 1; return new Response('', { status: 429 }); };
  try {
    const results = await Promise.allSettled([lane.json('https://x/1'), lane.json('https://x/2')]);
    assert.ok(results.every((r) => r.status === 'rejected'));
    await assert.rejects(lane.json('https://x/3', { urgent: true }), /occupé/);
    assert.equal(n, 1, 'plus aucun appel après le refus');
  } finally {
    globalThis.fetch = real;
  }
});

test('Goûts : l’ordre du fil suit tes jeux, sans rien masquer', () => {
  const g = (...tags) => ({ tags });
  const all = [...Array.from({ length: 20 }, () => g(19, 122, 3)), ...Array.from({ length: 20 }, () => g(19, 699, 4))];
  const taste = buildTaste(Array.from({ length: 15 }, () => g(19, 122, 3)), all);
  assert.ok(affinity([19, 122, 3], taste) > 0.2 && affinity([19, 699, 4], taste) < -0.2);
  assert.ok(Math.abs(taste.tags[19] || 0) < 0.15, '« Action » est partout : ne dit rien');
  assert.equal(buildTaste([g(1, 2, 3)], all), null, 'trop peu de jeux');
  assert.equal(affinity([19, 122, 3], null), null);
  const info = (tags) => ({ v: 3, game: true, rating: 90, reviews: 20000, released: YEARS(1), normal: 40, tags });
  const deals = () => [pcDeal({ id: 'course', steamAppID: '1' }), pcDeal({ id: 'rpg', steamAppID: '2' })];
  const ctx = ctxOf('balanced', { appInfo: { 1: info([19, 699, 4]), 2: info([19, 122, 3]) } });
  assert.deepEqual(selectDeals(deals(), { ...ctx, taste }).map((d) => d.id), ['rpg', 'course']);
  assert.equal(selectDeals(deals(), { ...ctx, taste }).length, 2);
});
