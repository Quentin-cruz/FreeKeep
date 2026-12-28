// Une file d'attente par site fragile : une requête à la fois, espacées, et on s'arrête net s'il se plaint.
// Ce que tu demandes à l'écran passe devant les vérifications de fond.
import { fetchJson } from './util.js';

const BLOCK = 30 * 60 * 1000; // après un refus (HTTP 429), on laisse le site tranquille une demi-heure

export function makeLane(gap) {
  const waiting = [];
  let busy = false;
  let last = 0;
  const lane = { gap, blockedUntil: 0 };
  const blocked = () => Date.now() < lane.blockedUntil;
  const refuse = () => new Error('site occupé, nouvel essai plus tard');

  async function pump() {
    if (busy) return;
    busy = true;
    while (waiting.length) {
      const { url, options, resolve, reject } = waiting.shift();
      if (blocked()) {
        reject(refuse());
        continue;
      }
      const wait = last + lane.gap - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      last = Date.now();
      try {
        resolve(await fetchJson(url, options));
      } catch (e) {
        if (/HTTP 429/.test(e?.message)) lane.blockedUntil = Date.now() + BLOCK;
        reject(e);
      }
    }
    busy = false;
  }

  /** @param urgent demandé à l'écran : passe avant ce qui attend déjà */
  lane.json = (url, { urgent = false, ...options } = {}) => new Promise((resolve, reject) => {
    if (blocked()) return reject(refuse());
    const job = { url, options, urgent, resolve, reject };
    const i = urgent ? waiting.findIndex((x) => !x.urgent) : -1;
    if (i >= 0) waiting.splice(i, 0, job);
    else waiting.push(job);
    return pump();
  });
  return lane;
}

export const lanes = {
  cheapshark: makeLane(1200), // refuse les clients trop pressés
  nexarda: makeLane(1000),    // une par seconde : le délai demandé dans leur robots.txt
};
