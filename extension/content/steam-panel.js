// FreeKeep — encart sur les pages de jeu Steam : verdict, meilleur prix, meilleure clé, plus bas connu.
// Affichage seulement : ne touche ni au panier, ni au compte. Se coupe dans Réglages → Alertes.
(() => {
  if (window.top !== window || window.__freekeepPanel) return;
  window.__freekeepPanel = true;
  const appid = /^\/app\/(\d+)/.exec(location.pathname)?.[1];
  const anchor = document.querySelector('#game_area_purchase');
  if (!appid || !anchor) return;
  const key = `steam:${appid}`;

  const el = (tag, cls, ...children) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    node.append(...children.filter((c) => c != null));
    return node;
  };
  const money = (n, approx) => `${approx ? '≈ ' : ''}${new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(n)}`;

  const host = document.createElement('div');
  const root = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = `
    :host { all: initial; display: block; margin: 0 0 14px; }
    .box { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 18px; padding: 12px 14px; border-radius: 6px; background: #12161e; border: 1px solid #2c3442; border-left: 4px solid #6b7282; color: #eceef3; font: 13px/1.35 "Motiva Sans", system-ui, sans-serif; }
    .buy { border-left-color: #34d399; } .good { border-left-color: #a3e635; } .wait { border-left-color: #fbbf24; }
    .say { flex: 1 1 190px; min-width: 0; } .say b { display: block; font-size: 15px; } .say span { color: #9aa1b1; font-size: 12px; }
    a.price, .price { display: block; color: inherit; text-decoration: none; } .price small { display: block; color: #9aa1b1; font-size: 11px; } .price b { font-size: 16px; }
    a.price:hover b { text-decoration: underline; } .key b { color: #fda4af; }
    .btns { display: flex; gap: 6px; } button { font: inherit; font-size: 12px; font-weight: 600; padding: 6px 11px; border-radius: 6px; border: 1px solid #3a4150; background: #1d212b; color: #eceef3; cursor: pointer; }
    button:hover { border-color: #6b7282; } button.main { background: #34d399; border-color: transparent; color: #04140a; } button:disabled { opacity: .6; cursor: default; }`;
  root.append(style);

  const price = (label, o, sub, cls) => {
    const node = el(o.url ? 'a' : 'div', `price ${cls || ''}`, el('small', '', label), el('b', '', money(o.price, o.approx)), el('small', '', sub));
    if (/^https:\/\//.test(o.url || '')) Object.assign(node, { href: o.url, target: '_blank', rel: 'noopener noreferrer' });
    return node;
  };

  function draw({ sheet, follow }) {
    const v = sheet.verdict;
    const follows = el('button', follow ? '' : 'main', follow ? '✓ Suivi' : 'Suivre');
    follows.addEventListener('click', async () => {
      follows.disabled = true;
      const res = await chrome.runtime.sendMessage(follow ? { type: 'unfollow', key } : { type: 'follow', key, target: null, keys: false }).catch(() => null);
      if (res?.sheet) draw(res);
      else follows.disabled = false;
    });
    const all = el('button', '', 'Tous les prix');
    all.addEventListener('click', () => chrome.runtime.sendMessage({ type: 'openGame', key }).catch(() => {}));
    const box = el('div', `box ${v.level}`,
      el('div', 'say', el('b', '', v.title), el('span', '', v.text || '')),
      v.best ? price('Officiel', v.best, v.best.store) : null,
      v.key && !(v.best && v.key.price >= v.best.price) ? price('Clé', v.key, v.key.code ? `${v.key.store} · ${v.key.code}` : v.key.store, 'key') : null,
      v.low ? price('Plus bas connu', { price: v.low.price, approx: v.low.approx }, v.low.at ? new Date(v.low.at).toLocaleDateString('fr-FR', { month: 'short', year: 'numeric' }) : 'aujourd’hui') : null,
      el('div', 'btns', sheet.owned || sheet.free ? null : follows, all));
    root.replaceChildren(style, box);
    if (!host.isConnected) anchor.before(host);
  }

  chrome.runtime.sendMessage({ type: 'panel', key }).then((res) => { if (res?.sheet) draw(res); }).catch(() => {});
})();
