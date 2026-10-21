'use strict';

/**
 * Canlı yenileme + G köprüsü testlerinin ORTAK sahteleri (2026-10-21): sahte saat (ilerle),
 * küçük sahte DOM ve `vm` bağlamlı renderer penceresi. Renderer parçaları bu bağlamda METİN
 * olarak koşar — dış değişkene bağımlı işlev düşer.
 */

const vm = require('node:vm');

/* ------------------------------------------------------------ sahte saat */

function sahteSaat() {
  const s = { t: Date.now(), isler: [], sira: 0 };
  s.simdi = () => s.t;
  s.zamanla = (f, ms) => { s.isler.push({ at: s.t + Math.max(0, ms | 0), f, n: s.sira++ }); };
  s.akit = async () => { for (let i = 0; i < 20; i++) await new Promise((c) => setImmediate(c)); };
  s.ilerle = async (ms) => {
    const hedef = s.t + ms;
    await s.akit();
    for (;;) {
      s.isler.sort((a, b) => a.at - b.at || a.n - b.n);
      const is = s.isler[0];
      if (!is || is.at > hedef) break;
      s.isler.shift();
      s.t = is.at;
      try { is.f(); } catch (e) { /* sahte zamanlayıcı */ }
      await s.akit();
    }
    s.t = hedef;
    await s.akit();
  };
  return s;
}

/* --------------------------------------------------- küçük sahte DOM + pencere */

function sahteEleman(D, ad) {
  const el = {
    tagName: String(ad).toUpperCase(), cocuklar: [], parentNode: null, ozellik: {}, dinleyici: {},
    id: '', className: '', type: '', textContent: '', disabled: false, kutu: { width: 100, height: 100 },
    appendChild(c) { c.parentNode = el; el.cocuklar.push(c); return c; },
    removeChild(c) { el.cocuklar = el.cocuklar.filter((x) => x !== c); c.parentNode = null; return c; },
    setAttribute(k, v) { el.ozellik[k] = String(v); if (k === 'id') el.id = String(v); },
    getAttribute(k) { return el.ozellik[k] == null ? null : el.ozellik[k]; },
    addEventListener(t, f) { (el.dinleyici[t] = el.dinleyici[t] || []).push(f); },
    click() { (el.dinleyici.click || []).forEach((f) => f({})); },
    getBoundingClientRect() { return el.kutu; },
  };
  return el;
}

function hepsi(kok) {
  const l = [];
  const gez = (e) => { for (const c of e.cocuklar) { l.push(c); gez(c); } };
  gez(kok);
  return l;
}

/**
 * Sahte renderer penceresi. `durum`: zkitapState; `adres`: location.href.
 * Dönen `W` vm bağlamıdır; `W.__yer` kayıtları test için.
 */
function sahteRenderer(saat, o = {}) {
  const D = { hidden: !!o.gizli };
  D.documentElement = sahteEleman(D, 'html');
  D.head = sahteEleman(D, 'head');
  D.body = sahteEleman(D, 'body');
  D.documentElement.appendChild(D.head);
  D.documentElement.appendChild(D.body);
  D.createElement = (ad) => sahteEleman(D, ad);
  D.getElementById = (id) => hepsi(D.documentElement).find((e) => e.id === id) || null;
  D.querySelectorAll = (sec) => {
    const etiketler = new Set(['iframe', 'dialog']);
    return hepsi(D.documentElement).filter((e) => {
      const t = e.tagName.toLowerCase();
      if (t === 'iframe' && sec.includes('iframe')) return true;
      if (t === 'dialog' && e.getAttribute('open') != null && sec.includes('dialog[open]')) return true;
      if (e.getAttribute('role') === 'dialog' && sec.includes('[role="dialog"]')) return true;
      if (e.getAttribute('aria-modal') === 'true' && sec.includes('[aria-modal="true"]')) return true;
      if ((t === 'video' || t === 'audio') && sec.split(',').map((x) => x.trim()).includes(t)) return true;
      return etiketler.has('__yok__');
    });
  };
  const yer = { replace: [], env: {}, git: [], kapat: 0, ls: new Map(), dinleyici: {} };
  D.addEventListener = (t, f) => { (yer.dinleyici[t] = yer.dinleyici[t] || []).push(f); };
  const konum = { href: o.adres || 'file:///paket/app.asar/book1/index.html?bookId=72378' };
  Object.defineProperty(konum, 'search', { get() { const i = konum.href.indexOf('?'); return i < 0 ? '' : konum.href.slice(i).split('#')[0]; } });
  konum.replace = (u) => { yer.git.push(u); };
  const W = {
    document: D,
    location: konum,
    URL,
    zkitapState: o.durum,
    process: { env: yer.env },
    history: {
      state: { s: 1 },
      replaceState(st, baslik, u) { yer.replace.push(u); konum.href = u; },
    },
    setInterval(f, ms) {
      const kimlik = { iptal: false };
      const tur = () => { if (kimlik.iptal) return; f(); saat.zamanla(tur, ms); };
      saat.zamanla(tur, ms);
      return kimlik;
    },
    clearInterval(k) { if (k) k.iptal = true; },
    Promise,
    JSON,
    Math,
    String,
    Number,
    __yer: yer,
    close() { yer.kapat += 1; },
    localStorage: {
      getItem: (k) => (yer.ls.has(k) ? yer.ls.get(k) : null),
      setItem: (k, v) => { yer.ls.set(k, String(v)); },
      removeItem: (k) => { yer.ls.delete(k); },
    },
  };
  W.window = W;
  W.top = W;
  vm.createContext(W);
  return W;
}

function rozet(W) { return W.document.getElementById('empp-g-surum'); }
function rozetMetni(W) { const r = rozet(W); return r ? r.cocuklar[0].textContent : null; }
function rozetDugme(W, i) { return rozet(W).cocuklar[i]; }

module.exports = { sahteSaat, sahteEleman, hepsi, sahteRenderer, rozet, rozetMetni, rozetDugme };
