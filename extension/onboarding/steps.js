// Pages et catégories du tutoriel. Une catégorie = une chose à faire, montrée par la flèche.
// part : { id, title, hint?, optional?, when?(d), valid?(d), invalidMsg?, body?(d, ctx) }
// ask : une seule réponse à donner, la flèche repart aussitôt.
// step.leave(d) : appelé dans le clic qui quitte la page.
// Seulement l'indispensable : bundles, genres, niveau d'exigence et fréquence se règlent plus tard, dans les réglages.
import { STORES, STORE_ORDER, PC_STORE_ORDER, PRIME_STORES } from '../src/config.js';
import { originsFor, requestAccess, siteName } from '../src/access.js';
import { h, toggleCard, storeGrid, yesNo, more, steamProfileField, steamSessionField, gogSessionField } from '../ui/components.js';

// Sites déjà autorisés (tenu à jour par onboarding.js) : une question ne peut pas attendre une réponse du navigateur.
export const allowed = new Set();
export const missing = (d) => originsFor(d).filter((o) => !allowed.has(o));

// Session Steam lue avec succès (page « Tes bibliothèques ») : null = pas encore vérifiée
let steamOk = null;

const anyStore = (d) => PC_STORE_ORDER.some((s) => d.stores[s]) || (d.prime && PRIME_STORES.some((s) => d.stores[s]));
const setStore = (d) => (id, on) => { d.stores[id] = on; };

export const STEPS = [
  {
    id: 'welcome',
    next: 'C’est parti →',
    nudge: true,
    render: () => h('div', { class: 'hero' },
      h('img', { class: 'hero-logo', src: '../icons/logo-512.png', alt: '', width: 120, height: 120 }),
      h('h1', {}, 'Bienvenue dans FreeKeep<3'),
      h('p', { class: 'lead' }, 'Suis la flèche !'),
      h('div', { class: 'features' },
        feature('🔎', 'Le bon prix', 'Un jeu, tous les stores.'),
        feature('🔔', 'Au bon moment', 'Suis un jeu, je te préviens.'),
        feature('🎁', 'Jeux gratuits', 'À garder à vie.'),
      ),
    ),
  },
  {
    id: 'platforms',
    title: 'Tes plateformes',
    parts: [
      {
        id: 'machines',
        title: 'Sur quoi tu joues ?',
        valid: (d) => d.pc || d.switch,
        enough: (d) => d.pc && d.switch, // plus rien à cocher : la flèche passe à la suite
        invalidMsg: 'Choisis au moins une plateforme.',
        body: (d) => h('div', { class: 'tgrid' },
          toggleCard({ icon: '💻', title: 'PC', desc: 'Steam, Epic, GOG…', checked: d.pc, onChange: (v) => { d.pc = v; } }),
          toggleCard({ icon: '🎮', title: 'Nintendo Switch', desc: 'eShop, boîtes et clés', checked: d.switch, accent: '#f87171', onChange: (v) => { d.switch = v; } }),
        ),
      },
      {
        id: 'switch2',
        ask: true,
        key: 'switch2',
        title: 'Les jeux Switch 2 aussi ?',
        when: (d) => d.switch,
        body: (d) => yesNo({
          value: d.switch2,
          no: { desc: 'Seulement les jeux jouables sur Switch 1' },
          onChange: (v) => { d.switch2 = v; },
        }),
      },
    ],
  },
  {
    id: 'stores',
    show: (d) => d.pc,
    title: 'Tes jeux PC',
    valid: anyStore,
    invalidPart: 'stores',
    invalidMsg: 'Choisis au moins une plateforme.',
    parts: [
      {
        id: 'stores',
        title: 'Où as-tu un compte ?',
        hint: 'Décoche les autres : leurs jeux seront masqués.',
        body: (d) => [
          storeGrid(d.stores, setStore(d)),
          more('Les clés vendues par Humble, Fanatical ou Green Man Gaming s’activent presque toujours sur Steam.'),
        ],
      },
      {
        id: 'prime',
        ask: true,
        key: 'prime',
        title: 'Tu as Amazon Prime ?',
        hint: 'Prime (ex-Prime Gaming) offre des jeux chaque mois.',
        body: (d) => yesNo({ value: d.prime, yes: { icon: '👑' }, onChange: (v) => { d.prime = v; } }),
      },
      {
        id: 'primeStores',
        title: 'Où récupérer tes jeux Prime ?',
        when: (d) => d.prime,
        body: (d) => [
          storeGrid(d.stores, setStore(d), PRIME_STORES),
          more('Les jeux Prime à activer sur Epic Games, GOG ou le Microsoft Store suivent tes plateformes. Amazon n’a pas d’API publique : FreeKeep<3 les repère via GamerPower, LootScraper et Dealabs, il peut en manquer.'),
        ],
      },
      {
        id: 'keyshops',
        ask: true,
        key: 'keyshops',
        title: 'Les sites de clés aussi ?',
        hint: 'Eneba, Instant Gaming, G2A… Moins cher, mais pas officiel.',
        body: (d) => yesNo({ value: d.keyshops, yes: { icon: '🔑' }, onChange: (v) => { d.keyshops = v; } }),
      },
    ],
  },
  {
    id: 'steam',
    show: (d) => d.pc && (d.stores.steam || d.stores.gog),
    title: 'Tes bibliothèques',
    skippable: true,
    parts: [
      {
        id: 'steam',
        title: 'Tes jeux Steam',
        hint: 'Si c’est vert, rien à faire.',
        when: (d) => d.stores.steam,
        body: (d, { done, refresh }) => [
          steamSessionField(d.steamOwnedSync, (v) => { d.steamOwnedSync = v; steamOk = null; refresh(); }, {
            autoTest: true, brief: true,
            // Session lue : le profil ne sert plus à rien. Vérifiée d'un clic : la flèche passe à la suite.
            onResult: (ok, manual) => { steamOk = ok; refresh(); if (ok && manual) done(); },
          }),
          more('Aucun mot de passe : il suffit d’être connecté à store.steampowered.com dans ce navigateur.'),
        ],
      },
      {
        id: 'profile',
        title: 'Ton profil Steam',
        optional: true,
        hint: 'Ta session Steam n’a pas pu être lue : ton profil public peut la remplacer. Sinon, continue.',
        when: (d) => d.stores.steam && (!d.steamOwnedSync || steamOk === false),
        body: (d, { done }) => steamProfileField(d.steamProfile, (v) => { d.steamProfile = v; }, { autoTest: true, useSession: () => d.steamOwnedSync, onResult: (ok, manual) => { if (ok && manual) done(); } }),
      },
      {
        id: 'gog',
        title: 'Tes jeux GOG',
        hint: 'Si c’est vert, rien à faire.',
        when: (d) => d.stores.gog,
        body: (d, { done }) => [
          gogSessionField(d.gogSessionSync, (v) => { d.gogSessionSync = v; }, { autoTest: true, brief: true, onResult: (ok, manual) => { if (ok && manual) done(); } }),
          more('Aucun mot de passe : il suffit d’être connecté à gog.com dans ce navigateur.'),
        ],
      },
    ],
  },
  {
    id: 'alerts',
    leave: (d) => requestAccess(missing(d)), // refusé ou passé : redemandé une fois au clic sur « Continuer »
    title: 'Tes alertes',
    parts: [
      {
        id: 'notify',
        title: 'Quand te prévenir ?',
        body: (d) => h('div', { class: 'tgrid' },
          toggleCard({ icon: '🎯', title: 'Un jeu suivi au bon prix', desc: 'Ton prix, ou presque le plus bas connu', checked: d.notifyFollows, onChange: (v) => { d.notifyFollows = v; } }),
          d.pc ? toggleCard({ icon: '🎁', title: 'Nouveau jeu gratuit', desc: 'Et un rappel le dernier jour', checked: d.notifyNew, onChange: (v) => { d.notifyNew = v; d.notifyLastDay = v; } }) : null,
          d.pc && d.stores.steam ? toggleCard({ icon: '❤️', title: 'Liste de souhaits Steam', desc: 'Dès -50 %', checked: d.notifyWishlist, onChange: (v) => { d.notifyWishlist = v; } }) : null,
          toggleCard({ icon: '🔥', title: 'Grosses affaires du moment', desc: 'Même sur des jeux que tu ne suis pas', checked: d.notifyDeals, onChange: (v) => { d.notifyDeals = v; } })),
      },
      {
        id: 'access',
        title: 'Autorise la lecture de ces sites',
        hint: 'Ton navigateur va te demander confirmation.',
        when: (d) => missing(d).length > 0,
        body: (d, { changed }) => {
          const ask = () => requestAccess(missing(d)).then(changed);
          const names = () => originsFor(d).map(siteName).join(', ');
          const list = h('p', {}, names());
          return [h('button', { type: 'button', class: 'btn primary', 'data-manual': true, onclick: ask }, '🔓 Autoriser'),
            h('details', { class: 'help more', ontoggle: () => { list.textContent = names(); } }, h('summary', {}, 'Voir les sites'), list)];
        },
      },
    ],
  },
  {
    id: 'done',
    title: 'Tout est prêt 🎉',
    next: 'Terminer',
    nudge: true,
    render: (d) => [
      h('div', { class: 'done-box' },
        h('p', {}, '👉 Clique sur l’icône FreeKeep<3 en haut à droite, puis tape le nom d’un jeu.', h('br'), 'Épingle-la via l’icône 🧩 ou l’icône des extensions.'),
        d.pc ? h('p', {}, 'Sur Steam, le bon prix s’affiche aussi directement sur la page du jeu.') : null),
      h('details', { class: 'help more' }, h('summary', {}, 'Voir mes choix'), recap(d)),
      h('p', { class: 'note' }, 'Genres à masquer, bundles, fréquence : tout est dans les réglages, où tu peux aussi relancer ce tutoriel.'),
    ],
  },
];

function feature(ico, title, text) {
  return h('div', { class: 'feature' }, h('span', { class: 'ico' }, ico), h('strong', {}, title), h('small', {}, text));
}

function recap(d) {
  const line = (t, v) => [h('dt', {}, t), h('dd', {}, v)];
  const stores = STORE_ORDER.filter((s) => d.stores[s] && (!PRIME_STORES.includes(s) || d.prime)).map((s) => STORES[s].short);
  return h('dl', { class: 'recap' },
    line('Plateformes', [d.pc ? 'PC' : null, d.switch ? (d.switch2 ? 'Switch + Switch 2' : 'Switch') : null].filter(Boolean).join(' · ')),
    d.pc ? line('Stores PC', stores.join(', ') || '—') : null,
    d.pc ? line('Amazon Prime', d.prime ? 'oui' : 'non') : null,
    d.pc ? line('Sites de clés', d.keyshops ? 'oui' : 'non') : null,
    d.pc && d.stores.steam ? line('Bibliothèque Steam', [d.steamOwnedSync ? 'via ta session Steam' : null, d.steamProfile ? 'profil lié' : null].filter(Boolean).join(' · ') || 'non') : null,
    d.pc && d.stores.gog ? line('Bibliothèque GOG', d.gogSessionSync ? 'via ta session gog.com' : 'non') : null,
  );
}
