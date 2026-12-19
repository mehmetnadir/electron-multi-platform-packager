'use strict';

/**
 * webz-derle — İmpark H zip'ini (`ZKitapZipH/<ID>-<Vs>.zip`) R2'de değişmez, sürümlü bir öneke yazar.
 * (2026-10-21, Web-Z kendi kova planı Faz 1.4; plan §6.2, sözleşme Kapı A1–A3, K-B düzeltmesi 21.10.)
 *
 * Düzen: `webz/<yay>/<assetId>/<zid>/<zip içi yol>` (kova `ydsdigital`), zid = `<assetId>-<Vs>`.
 * İçerik zip'le BAYT-EŞİT (şifreli sayfalar aynen). Son üç nesne EN SON yazılır:
 *   `_dosyalar.json` {yol: md5 ilk 12}   — Worker manifesti + PWA fark yolu (Gold ayna biçimi)
 *   `_zip.json`      {yol: "crc32:boyut"} — bir sonraki derlemenin fark tabanı (zip okumadan)
 *   `_surum.json`    özet + kapılar        — varsa önek TAMAMDIR
 *
 * Hesaplamadan önce 3 soru (kural):
 *  1) Daha önce işledik mi? `_surum.json` varsa ve zip imzası (merkez dizin ad+crc+boyut) aynıysa DUR.
 *     Aynı zid farklı imzayla gelirse REDDET (değişmez önek ezilmez).
 *  2) İşlenmiş başka veride var mı? Önceki tam sürümün `_zip.json`'unda crc+boyut aynı olan dosya
 *     zip'ten OKUNMAZ, R2 içinde CopyObject ile taşınır (md5 önceki `_dosyalar.json`'dan).
 *  3) Yarım kalmış önek: zaten yazılmış nesne (ETag = md5) yeniden yüklenmez.
 *
 * Kapılar: A1 (yükleme öncesi) — güvenli adlar, `data/BookContent.xml`, sayfa = küçük resim sayısı,
 * show.xml (varsa), alt ağaç düşüşü yok (önceki sürüme göre), kimlik (`thumbs/1.jpg` md5 önceki
 * sürümle YA DA origin ağacıyla eşit). A3 (yükleme sonrası) — ListObjectsV2 ile nesne kümesi, boyut
 * ve ETag = md5 birebir. A2 (örneklem, origin ↔ zip bayt eşliği) sonucu `_surum.json`'a yazılır;
 * işaretçi (webz-surum) A2 geçmeden çevrilmez.
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const merdiven = require('../agent/icerik-merdiven');
const ig = require('../runtime/icerik-guncelleme');
const uzak = require('./uzak-zip');
const { showXmlDogrula, altAgacDususuBul } = require('./kaynak');

const DISLANAN_ADLAR = new Set(['imKeys.dll', 'storage.im']);
const META = Object.freeze({ dosyalar: '_dosyalar.json', zip: '_zip.json', surum: '_surum.json' });
const BUYUK_TAVAN = 1024 * 1024 * 1024; // tek girdi belleğe en çok 1 GB (tek parça PUT sınırı 5 GB)
const TARAYICI_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 '
  + '(KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 YDSAkilliTahta/1.0 (webz-derle)';

// Worker `mime-types.ts` ile aynı tablo (Worker sunarken uzantıdan yeniden düzeltir).
const MIME = {
  html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8',
  js: 'application/javascript; charset=utf-8', mjs: 'application/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8', xml: 'application/xml; charset=utf-8', svg: 'image/svg+xml',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  avif: 'image/avif', ico: 'image/x-icon', apng: 'image/apng', bmp: 'image/bmp', woff: 'font/woff',
  woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', eot: 'application/vnd.ms-fontobject',
  mp3: 'audio/mpeg', mp4: 'video/mp4', webm: 'video/webm', ogg: 'audio/ogg', wav: 'audio/wav',
  pdf: 'application/pdf', zip: 'application/zip', wasm: 'application/wasm', txt: 'text/plain; charset=utf-8',
};

const md5hex = (b) => crypto.createHash('md5').update(b).digest('hex');

// ─── Saf kurallar ───────────────────────────────────────────────────────────────────────────

function icerikTuru(yol) {
  const uz = path.posix.extname(String(yol)).slice(1).toLowerCase();
  return MIME[uz] || 'application/octet-stream';
}

/** zid ve önek. Girdiler sıkı biçimde denetlenir (önek R2 anahtarına girer). SAF. */
function zidVeOnek({ yay, assetId, vs }) {
  if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(String(yay || ''))) throw new Error(`geçersiz yayınevi kodu: ${yay}`);
  if (!/^\d{1,9}$/.test(String(assetId || ''))) throw new Error(`geçersiz assetId: ${assetId}`);
  if (!/^\d{1,6}$/.test(String(vs || '')) || Number(vs) < 1) throw new Error(`geçersiz Vs: ${vs}`);
  const zid = `${assetId}-${Number(vs)}`;
  return { zid, onek: `webz/${yay}/${assetId}/${zid}` };
}

/**
 * Zip dizininden yüklenecek girdiler (sıralı). Güvensiz ad → FIRLATIR (bütün zip reddedilir).
 * Dışlanan: dizin girdileri, `imKeys.dll`/`storage.im` (anahtar kanalı), `_` önekli kök (yedek ve
 * bizim meta adlarımızla çakışma). SAF.
 */
function girdileriSec(dizin) {
  const secilen = [];
  for (const g of dizin.values()) {
    const rel = ig.girdiGoreli(path, g.ad);
    if (rel == null || rel !== g.ad.replace(/\/+$/, '')) throw new Error(`güvensiz girdi adı ${JSON.stringify(g.ad)}`);
    if (g.dizin) continue;
    if (g.bayrak & 1) throw new Error(`şifreli zip girdisi: ${g.ad}`);
    if (DISLANAN_ADLAR.has(path.posix.basename(g.ad))) continue;
    if (g.ad.split('/')[0].startsWith('_')) continue;
    secilen.push(g);
  }
  return secilen.sort((a, b) => (a.ad < b.ad ? -1 : a.ad > b.ad ? 1 : 0));
}

/** İçerik imzası: seçilen girdilerin ad+crc+boyut listesi (sıkıştırmadan bağımsız). SAF. */
function zipImzasi(girdiler) {
  const h = crypto.createHash('sha256');
  for (const g of girdiler) h.update(`${g.ad}\t${(g.crc >>> 0).toString(16)}\t${g.boyut}\n`);
  return h.digest('hex').slice(0, 16);
}

const crcBoyut = (g) => `${(g.crc >>> 0).toString(16).padStart(8, '0')}:${g.boyut}`;

/** Kök dizin başına dosya sayısı (alt ağaç düşüşü için). SAF. */
function kokSayilari(yollar) {
  const s = {};
  for (const y of yollar) {
    const k = y.includes('/') ? y.split('/')[0] : '.';
    s[k] = (s[k] || 0) + 1;
  }
  return s;
}

/**
 * pages/ ve thumbs/ altındaki numaralı görsel sayısı (`1.jpg … N.jpg`). SAF.
 * Oynatıcı yalnız numaralı adı ister. Artık dosya sayılmaz: GUID adlı jpg, Windows `Thumbs.db`,
 * eski Flash sayfası `N.swf` (19.12: 16031, 25815, 1545, 3112, 16030, 25814 tam kitapken A1'de düştü).
 */
const NUMARALI_GORSEL = /^\d+\.(?:jpe?g|png|webp)$/i;
function sayfaSayilari(yollar) {
  const say = (k) => yollar.filter((y) => y.startsWith(`${k}/`) && NUMARALI_GORSEL.test(y.slice(k.length + 1))).length;
  return { pages: say('pages'), thumbs: say('thumbs') };
}

/**
 * A1 (kimlik hariç). SAF.
 * @returns {{gecti: boolean, nedenler: string[], sayilar: object, sayfa: object, showXml: object}}
 */
function a1Kapisi({ yollar, showXmlHam = null, oncekiSayilar = null }) {
  const nedenler = [];
  if (!yollar.includes('data/BookContent.xml')) nedenler.push('data/BookContent.xml yok');
  const sayfa = sayfaSayilari(yollar);
  if (sayfa.pages === 0) nedenler.push('pages/ boş');
  if (sayfa.pages !== sayfa.thumbs) nedenler.push(`sayfa ${sayfa.pages} ≠ küçük resim ${sayfa.thumbs}`);
  const showXml = showXmlDogrula(showXmlHam, sayfa.pages);
  if (!showXml.gecti) nedenler.push(showXml.not);
  const sayilar = kokSayilari(yollar);
  if (oncekiSayilar) {
    for (const d of altAgacDususuBul(oncekiSayilar, sayilar)) nedenler.push(`alt ağaç düşüşü: ${d}`);
  }
  return { gecti: nedenler.length === 0, nedenler, sayilar, sayfa, showXml };
}

/**
 * Kimlik: zip `thumbs/1.jpg` md5'i önceki R2 sürümüyle YA DA origin ağacıyla eşit olmalı
 * (45551 dersi: yanlış kitabın içeriği). İkisi de yoksa ölçülemedi → geçmez. SAF.
 */
function kimlikKarari({
  zipMd5, oncekiMd5_12 = null, originMd5 = null, originsiz = null, dosya = 'thumbs/1.jpg', kucukUretildi = false,
}) {
  // Küçük resmi biz ürettiysek kimlik dosyası ilk sayfadır; neden metni hangi dosyayla geçtiğini söyler.
  const ek = kucukUretildi ? ` (${dosya}; küçük resim üretildi)` : '';
  if (!zipMd5) return { gecti: false, neden: `zip içinde ${dosya} yok` };
  if (oncekiMd5_12 && zipMd5.slice(0, 12) === oncekiMd5_12) {
    return { gecti: true, neden: `önceki R2 sürümüyle eşit${ek}` };
  }
  if (originMd5 && zipMd5 === originMd5) return { gecti: true, neden: `origin ağacıyla eşit${ek}` };
  if (originsiz && !oncekiMd5_12 && !originMd5) {
    return { gecti: true, neden: `originsiz: ${originsiz} (Nadir 19.12)` };
  }
  if (!oncekiMd5_12 && !originMd5) return { gecti: false, neden: 'kıyas tabanı yok (önceki sürüm ve origin okunamadı)' };
  return { gecti: false, neden: `${dosya} ne önceki sürümle ne origin ile eşit` };
}

/**
 * Fark planı: önceki tam sürümde crc+boyut aynı ve md5'i bilinen dosya → kopya; diğerleri → koy. SAF.
 * @returns {{kopya: Array<{g, md5_12}>, koy: Array<{g}>}}
 */
function farkPlani(girdiler, onceki) {
  const kopya = [];
  const koy = [];
  for (const g of girdiler) {
    const m = onceki && onceki.zip[g.ad] === crcBoyut(g) ? onceki.dosyalar[g.ad] : null;
    if (m) kopya.push({ g, md5_12: m });
    else koy.push({ g });
  }
  return { kopya, koy };
}

/** Önceki sürüm seçimi: Vs'si bizden küçük, `_surum.json`'u olan en büyük zid. SAF. */
function oncekiZidSec(onekler, assetId, vs) {
  const adaylar = onekler
    .map((o) => o.replace(/\/$/, '').split('/').pop())
    .map((z) => ({ z, v: z.startsWith(`${assetId}-`) ? Number(z.slice(String(assetId).length + 1)) : NaN }))
    .filter((x) => Number.isInteger(x.v) && x.v < Number(vs))
    .sort((a, b) => b.v - a.v);
  return adaylar.map((x) => x.z);
}

/**
 * A3: R2 listesi ↔ beklenen {yol: {boyut, md5 (tam) | md5_12}} birebir. SAF.
 * @returns {{gecti: boolean, nesne: number, bayt: number, eksik: string[], fazla: string[], uyusmaz: string[]}}
 */
function a3Kapisi(beklenen, liste, onek) {
  const bas = `${onek}/`;
  const gercek = new Map();
  for (const n of liste) {
    const yol = n.anahtar.slice(bas.length);
    if (Object.values(META).includes(yol)) continue;
    gercek.set(yol, n);
  }
  const eksik = [];
  const uyusmaz = [];
  let bayt = 0;
  for (const [yol, b] of Object.entries(beklenen)) {
    const n = gercek.get(yol);
    if (!n) { eksik.push(yol); continue; }
    bayt += n.boyut;
    const etagUyar = b.md5 ? n.etag === b.md5 : n.etag.slice(0, 12) === b.md5_12;
    if (n.boyut !== b.boyut || !etagUyar) uyusmaz.push(yol);
  }
  const fazla = [...gercek.keys()].filter((y) => !(y in beklenen));
  return {
    gecti: !eksik.length && !uyusmaz.length && !fazla.length,
    nesne: gercek.size, bayt, eksik, fazla, uyusmaz,
  };
}

/** A2'de örneklenmez: gizli (`.` başlı ad parçası), `__MACOSX`, `Thumbs.db`, `desktop.ini`. SAF. */
function a2Temiz(yol) {
  const parcalar = yol.split('/');
  if (parcalar.some((p) => p.startsWith('.') || p === '__MACOSX')) return false;
  return !['thumbs.db', 'desktop.ini'].includes(parcalar[parcalar.length - 1].toLowerCase());
}

/** A2 örneklemi: kimlik + kitap verisi + ilk sayfa + ilk ses + ad özetine göre 4 dosya. SAF. */
function a2Ornekleri(tumYollar, { thumbsYok = false } = {}) {
  const yollar = tumYollar.filter((y) => a2Temiz(y) && !(thumbsYok && y.startsWith('thumbs/')));
  const sabit = ['thumbs/1.jpg', 'data/BookContent.xml'];
  const ilk = (onek) => yollar.filter((y) => y.startsWith(onek)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))[0];
  for (const o of ['pages/', 'audio/', 'htmletk/']) { const y = ilk(o); if (y) sabit.push(y); }
  const kalan = yollar.filter((y) => !sabit.includes(y))
    .map((y) => ({ y, h: md5hex(y) })).sort((a, b) => (a.h < b.h ? -1 : 1)).slice(0, 4).map((x) => x.y);
  return [...new Set([...sabit.filter((y) => yollar.includes(y)), ...kalan])];
}

// ─── Zip kaynakları (yerel dosya / uzak URL — Range) ──────────────────────────────────────────

function girdiCoz(girdi, ham) {
  let veri;
  if (girdi.yontem === 0) veri = ham;
  else if (girdi.yontem === 8) veri = zlib.inflateRawSync(ham, { maxOutputLength: BUYUK_TAVAN });
  else throw new Error(`desteklenmeyen sıkıştırma ${girdi.yontem}: ${girdi.ad}`);
  if (veri.length !== girdi.boyut || merdiven.crc32(veri) !== girdi.crc) {
    throw new Error(`zip girdisi CRC/boyut tutmuyor: ${girdi.ad}`);
  }
  return veri;
}

function yerelKaynak(zipYolu) {
  const okuFd = (fd, uzunluk, konum) => {
    const b = Buffer.alloc(uzunluk);
    let n = 0;
    while (n < uzunluk) {
      const r = fs.readSync(fd, b, n, uzunluk - n, konum + n);
      if (r === 0) throw new Error(`zip beklenenden kısa: ${zipYolu}`);
      n += r;
    }
    return b;
  };
  return {
    ad: zipYolu,
    async dizin() { return merdiven.zipDizini(zipYolu); },
    async oku(g) {
      if (g.boyut > BUYUK_TAVAN || g.sikisik > BUYUK_TAVAN) throw new Error(`girdi 1 GB tavanını aşıyor: ${g.ad}`);
      const fd = fs.openSync(zipYolu, 'r');
      try {
        const lh = okuFd(fd, 30, g.yerelOfs);
        if (lh.readUInt32LE(0) !== 0x04034b50) throw new Error(`yerel başlık bozuk: ${g.ad}`);
        const veriOfs = g.yerelOfs + 30 + lh.readUInt16LE(26) + lh.readUInt16LE(28);
        return girdiCoz(g, okuFd(fd, g.sikisik, veriOfs));
      } finally {
        fs.closeSync(fd);
      }
    },
  };
}

async function uaGetir(url, { yontem = 'GET', araligi } = {}) {
  const basliklar = { 'User-Agent': TARAYICI_UA };
  if (araligi) basliklar.Range = araligi;
  const r = await fetch(url, { method: yontem, headers: basliklar, redirect: 'follow', signal: AbortSignal.timeout(120000) });
  const cevapBasliklari = {};
  r.headers.forEach((v, k) => { cevapBasliklari[k.toLowerCase()] = v; });
  if (yontem === 'HEAD') return { status: r.status, basliklar: cevapBasliklari, govde: null };
  if (araligi && r.status !== 206) {
    if (r.body && typeof r.body.cancel === 'function') await r.body.cancel().catch(() => {});
    return { status: r.status, basliklar: cevapBasliklari, govde: null };
  }
  return { status: r.status, basliklar: cevapBasliklari, govde: Buffer.from(await r.arrayBuffer()) };
}

function uzakKaynak(url, { getir = uaGetir } = {}) {
  return {
    ad: url,
    async dizin() { return uzak.uzakZipDizini(url, { getir }); },
    async oku(g) {
      if (g.boyut > BUYUK_TAVAN || g.sikisik > BUYUK_TAVAN) throw new Error(`girdi 1 GB tavanını aşıyor: ${g.ad}`);
      const lh = await uzak.araligiOku(url, g.yerelOfs, 30, { getir });
      if (lh.readUInt32LE(0) !== 0x04034b50) throw new Error(`yerel başlık bozuk: ${g.ad}`);
      const veriOfs = g.yerelOfs + 30 + lh.readUInt16LE(26) + lh.readUInt16LE(28);
      const ham = g.sikisik ? await uzak.araligiOku(url, veriOfs, g.sikisik, { getir }) : Buffer.alloc(0);
      return girdiCoz(g, ham);
    },
  };
}

/** Origin ağacından tek dosya (A2/kimlik). 200 değilse null. */
async function originOku(url, { getir = uaGetir } = {}) {
  const r = await getir(url);
  return r.status === 200 && r.govde ? r.govde : null;
}

// ─── Akış ───────────────────────────────────────────────────────────────────────────────────

async function havuz(isler, es, fn) {
  let i = 0;
  const hatalar = [];
  const calis = async () => {
    while (i < isler.length) {
      const is = isler[i++];
      try { await fn(is); } catch (e) { hatalar.push(e); }
    }
  };
  await Promise.all(Array.from({ length: Math.min(es, isler.length) }, calis));
  if (hatalar.length) {
    const e = new Error(`${hatalar.length} iş düştü; ilki: ${hatalar[0].message}`);
    e.hatalar = hatalar;
    throw e;
  }
}

async function jsonAl(r2, anahtar) {
  const b = await r2.al(anahtar);
  return b ? JSON.parse(b.toString('utf8')) : null;
}

/** Numaralı en küçük sayfa (`pages/1.png` gibi, uzantı zip'teki). Yoksa null. SAF. */
function ilkSayfaYolu(yollar) {
  const s = yollar.map((y) => ({ y, m: y.match(/^pages\/(\d+)\.[A-Za-z0-9]+$/) })).filter((x) => x.m)
    .sort((a, b) => Number(a.m[1]) - Number(b.m[1]));
  return s.length ? s[0].y : null;
}

/** A2 ölçümü: origin ↔ `dosyalarMd5` ({yol: md5_12}) örnekleri. */
async function a2Olc({
  originKok, yollar, dosyalarMd5, originGetir, originsiz = null, thumbsYok = false,
}) {
  const a2 = { taban: originKok, ornek: [], esit: 0, farkli: [], okunamadi: [] };
  if (originKok || originsiz) {
    for (const yol of a2Ornekleri(yollar, { thumbsYok })) {
      const b = originKok
        ? await originGetir(`${originKok}${yol.split('/').map(encodeURIComponent).join('/')}?_wd=${Date.now()}`)
        : null;
      a2.ornek.push(yol);
      if (!b) a2.okunamadi.push(yol);
      else if (md5hex(b).slice(0, 12) === dosyalarMd5[yol]) a2.esit++;
      else a2.farkli.push(yol);
    }
  }
  a2.gecti = Boolean(originKok) && a2.farkli.length === 0 && a2.okunamadi.length === 0;
  // Web kopyası olmayan kitap: yalnız TÜM örnekler okunamadıysa geçer; karışık durum RED kalır.
  if (originsiz && a2.esit === 0 && a2.farkli.length === 0 && a2.ornek.length > 0
    && a2.okunamadi.length === a2.ornek.length) {
    a2.gecti = true;
    a2.neden = 'originsiz: web kopyası yok';
  }
  return a2;
}

/**
 * Bir kitabı derler.
 * @param {object} o
 * @param {string} o.yay yayınevi kodu (önek parçası, ör. `yds`)
 * @param {string|number} o.assetId
 * @param {number} o.vs İmpark ZipVersiyon
 * @param {{ad: string, dizin: Function, oku: Function}} o.kaynak `yerelKaynak` / `uzakKaynak`
 * @param {object} o.r2 `r2-s3.istemci()`
 * @param {string|null} o.originKok `https://<host>/Uploads/WebDijitapDosyalar/<id>/` (A2 + kimlik)
 * @param {boolean} [o.kuru] true → hiçbir şey yazılmaz, plan döner
 * @param {boolean} [o.kucukResimUretildi] küçük resimleri biz ürettik: kimlik pages/1 ile, A2 thumbs/ örneklemez
 * @param {string|null} [o.originsiz] açıklama → web kopyası yok: kıyas tabanı yoksa kimlik geçer, A2 hepsi okunamazsa geçer
 * @param {boolean} [o.a2Yenile] true + R2'de aynı imzalı `_surum.json` A2 red → yalnız A2 yeniden ölçülür
 * @param {number} [o.es] PUT eşzamanlılığı (bant genişliği; 8)
 * @param {number} [o.esKopya] sunucu tarafı kopya eşzamanlılığı (bayt aktarmaz; 32). 21.10 72380-18:
 *   636 kopya es=8 ile derlemenin büyük kısmını aldı.
 */
async function derle({
  yay, assetId, vs, kaynak, r2, originKok = null, kuru = false, es = 8, esKopya = 32, originsiz = null,
  kucukResimUretildi = false,
  a2Yenile = false,
  originGetir = (u) => originOku(u), log = () => {}, simdi = () => new Date(),
}) {
  const t0 = Date.now();
  // Aşama süreleri (ms): hangi adımın beklettiği ölçülür (21.10: 175 sn koşunun 106 sn'si son PUT).
  const sureler = {};
  let tA = t0;
  const asama = (ad) => { const t = Date.now(); sureler[ad] = t - tA; tA = t; };
  const { zid, onek } = zidVeOnek({ yay, assetId, vs });
  const girdiler = girdileriSec(await kaynak.dizin());
  const imza = zipImzasi(girdiler);
  const yollar = girdiler.map((g) => g.ad);
  asama('dizin');

  // 1) Daha önce işledik mi?
  const mevcut = await jsonAl(r2, `${onek}/${META.surum}`);
  if (mevcut) {
    if (mevcut.imza === imza && a2Yenile && mevcut.kapilar && mevcut.kapilar.a2 && mevcut.kapilar.a2.gecti === false) {
      const dosyalarMd5 = await jsonAl(r2, `${onek}/${META.dosyalar}`);
      if (!dosyalarMd5) throw new Error(`a2-yenile: ${onek}/${META.dosyalar} okunamadı`);
      const a2 = await a2Olc({
        originKok, yollar: Object.keys(dosyalarMd5), dosyalarMd5, originGetir, originsiz,
        thumbsYok: kucukResimUretildi || mevcut.kucukResimUretildi === true,
      });
      const yeni = { ...mevcut, kapilar: { ...mevcut.kapilar, a2 }, a2Yenilendi: simdi().toISOString() };
      await r2.koy(`${onek}/${META.surum}`, Buffer.from(JSON.stringify(yeni, null, 1)), { icerikTuru: MIME.json });
      return { durum: 'a2-yenilendi', a2, zid, onek };
    }
    if (mevcut.imza === imza) return { durum: 'atlandi', neden: 'imza aynı', zid, onek, imza };
    throw new Error(`aynı zid farklı içerik: ${zid} R2 imzası ${mevcut.imza}, zip ${imza} — değişmez önek ezilmez`);
  }

  // 2) Önceki tam sürüm (fark tabanı).
  const kitapKok = `webz/${yay}/${assetId}/`;
  const { onekler } = await r2.listele(kitapKok, { ayrac: '/' });
  let onceki = null;
  for (const z of oncekiZidSec(onekler, assetId, vs)) {
    const s = await jsonAl(r2, `${kitapKok}${z}/${META.surum}`);
    if (!s) continue;
    const dosyalar = await jsonAl(r2, `${kitapKok}${z}/${META.dosyalar}`);
    const zip = await jsonAl(r2, `${kitapKok}${z}/${META.zip}`);
    if (dosyalar && zip) { onceki = { zid: z, onek: `${kitapKok}${z}`, dosyalar, zip, surum: s }; break; }
  }
  asama('onceki');

  // A1 (kimlik hariç) — yüklemeden ÖNCE.
  const showG = girdiler.find((g) => g.ad === 'data/show.xml');
  const a1 = a1Kapisi({
    yollar,
    showXmlHam: showG ? await kaynak.oku(showG) : null,
    oncekiSayilar: onceki ? kokSayilari(Object.keys(onceki.dosyalar)) : null,
  });
  const kimlikDosya = kucukResimUretildi ? ilkSayfaYolu(yollar) || 'pages/1' : 'thumbs/1.jpg';
  const kapakG = girdiler.find((g) => g.ad === kimlikDosya);
  const kapakMd5 = kapakG ? md5hex(await kaynak.oku(kapakG)) : null;
  let originKapakMd5 = null;
  if (originKok && !(onceki && kapakMd5 && onceki.dosyalar[kimlikDosya] === kapakMd5.slice(0, 12))) {
    const b = await originGetir(`${originKok}${kimlikDosya.split('/').map(encodeURIComponent).join('/')}?_wd=${Date.now()}`);
    originKapakMd5 = b ? md5hex(b) : null;
  }
  const kimlik = kimlikKarari({
    zipMd5: kapakMd5,
    oncekiMd5_12: onceki ? onceki.dosyalar[kimlikDosya] || null : null,
    originMd5: originKapakMd5,
    originsiz: originsiz || null,
    dosya: kimlikDosya,
    kucukUretildi: kucukResimUretildi,
  });
  asama('a1Kimlik');
  if (!a1.gecti || !kimlik.gecti) {
    return { durum: 'reddedildi', zid, onek, imza, a1, kimlik, sureler };
  }

  const plan = farkPlani(girdiler, onceki);
  const ozet = {
    zid, onek, imza, onceki: onceki ? onceki.zid : null, dosya: girdiler.length,
    bayt: girdiler.reduce((t, g) => t + g.boyut, 0),
    kopya: plan.kopya.length, koy: plan.koy.length,
    koyBayt: plan.koy.reduce((t, x) => t + x.g.boyut, 0),
  };
  if (kuru) return { durum: 'kuru', ...ozet, a1, kimlik };

  // 3) Yarım kalmış önek: var olanı yeniden yazma.
  const varOlan = new Map((await r2.listele(`${onek}/`)).nesneler.map((n) => [n.anahtar.slice(onek.length + 1), n]));
  const beklenen = {};
  const dosyalarMd5 = {};
  let yazilan = 0;
  let atlanan = 0;
  asama('varOlan');

  await havuz(plan.kopya, esKopya, async ({ g, md5_12 }) => {
    beklenen[g.ad] = { boyut: g.boyut, md5_12 };
    dosyalarMd5[g.ad] = md5_12;
    const v = varOlan.get(g.ad);
    if (v && v.boyut === g.boyut && v.etag.slice(0, 12) === md5_12) { atlanan++; return; }
    const etag = await r2.kopyala(`${onceki.onek}/${g.ad}`, `${onek}/${g.ad}`);
    if (etag.slice(0, 12) !== md5_12) throw new Error(`kopya ETag tutmuyor: ${g.ad}`);
    yazilan++;
  });
  asama('kopya');
  await havuz(plan.koy, es, async ({ g }) => {
    const veri = await kaynak.oku(g);
    const m = md5hex(veri);
    beklenen[g.ad] = { boyut: g.boyut, md5: m };
    dosyalarMd5[g.ad] = m.slice(0, 12);
    const v = varOlan.get(g.ad);
    if (v && v.boyut === g.boyut && v.etag === m) { atlanan++; return; }
    const etag = await r2.koy(`${onek}/${g.ad}`, veri, { icerikTuru: icerikTuru(g.ad), md5hex: m });
    if (etag && etag !== m) throw new Error(`PUT ETag tutmuyor: ${g.ad}`);
    yazilan++;
  });
  asama('koy');
  log(`yükleme: ${yazilan} yazıldı, ${atlanan} zaten vardı`);

  // A3 — meta yazılmadan ÖNCE.
  const a3 = a3Kapisi(beklenen, (await r2.listele(`${onek}/`)).nesneler, onek);
  asama('a3');
  if (!a3.gecti) {
    return { durum: 'a3-gecmedi', ...ozet, a1, kimlik, a3, sureler };
  }

  // A2 örneklemi (origin ↔ zip). Sonuç kayda girer; işaretçi kararı webz-surum'undur.
  const a2 = await a2Olc({
    originKok, yollar, dosyalarMd5, originGetir, originsiz, thumbsYok: kucukResimUretildi,
  });
  asama('a2');

  const sirali = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));
  const zipHaritasi = sirali(Object.fromEntries(girdiler.map((g) => [g.ad, crcBoyut(g)])));
  const dosyalarJson = Buffer.from(JSON.stringify(sirali(dosyalarMd5)));
  const hash = md5hex(dosyalarJson).slice(0, 12);
  const surum = {
    assetId: String(assetId), yay, zid, vs: Number(vs), hash, imza, imzaTuru: 'cd-ad-crc32-boyut',
    dosyaSayisi: girdiler.length, bayt: ozet.bayt, kaynak: kaynak.ad, onceki: ozet.onceki,
    kopya: ozet.kopya, koy: ozet.koy, kapilar: { a1, kimlik, a2, a3: { gecti: true, nesne: a3.nesne, bayt: a3.bayt } },
    ...(kucukResimUretildi ? { kucukResimUretildi: true } : {}),
    yazildi: simdi().toISOString(), sureSn: Math.round((Date.now() - t0) / 100) / 10, sureler,
  };
  await r2.koy(`${onek}/${META.dosyalar}`, dosyalarJson, { icerikTuru: MIME.json });
  await r2.koy(`${onek}/${META.zip}`, Buffer.from(JSON.stringify(zipHaritasi)), { icerikTuru: MIME.json });
  await r2.koy(`${onek}/${META.surum}`, Buffer.from(JSON.stringify(surum, null, 1)), { icerikTuru: MIME.json });
  asama('meta');
  return { durum: 'yazildi', ...ozet, yazilan, atlanan, hash, a1, kimlik, a2, a3, sureler };
}

module.exports = {
  META, icerikTuru, zidVeOnek, girdileriSec, zipImzasi, crcBoyut, kokSayilari, sayfaSayilari,
  a1Kapisi, kimlikKarari, farkPlani, oncekiZidSec, a3Kapisi, a2Ornekleri, a2Temiz, ilkSayfaYolu,
  yerelKaynak, uzakKaynak, uaGetir, originOku, derle, zipAdresiCoz, ana,
};

// ─── CLI ────────────────────────────────────────────────────────────────────────────────────

/** `--zip` yerel yol ya da URL → {assetId, vs, originKok}. SAF. */
function zipAdresiCoz(zip) {
  const ad = String(zip).split('?')[0].split('/').pop();
  // İmpark yeni sürüm gelince eskisini `m-<ID>-<Vs>.zip` adına çevirir; o da aynı kitabın sürümüdür.
  const m = ad.match(/^(?:m-)?(\d+)-(\d+)\.zip$/);
  if (!m) throw new Error(`zip adı <ID>-<Vs>.zip değil: ${ad}`);
  let host = null;
  if (/^https:\/\//.test(zip)) host = new URL(zip).host;
  else {
    const h = String(zip).match(/\/vhosts\/([a-z0-9.-]+)\/httpdocs\/Uploads\/ZKitapZipH\//);
    if (h) host = h[1];
  }
  return {
    assetId: m[1], vs: Number(m[2]),
    originKok: host ? `https://${host}/Uploads/WebDijitapDosyalar/${m[1]}/` : null,
  };
}

function argumanlar(argv) {
  const a = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (!k.startsWith('--')) throw new Error(`beklenmeyen argüman: ${k}`);
    const ad = k.slice(2);
    if (ad === 'kuru') a.kuru = true;
    else if (ad === 'a2-yenile') a.a2Yenile = true;
    else if (ad === 'kucuk-resim-uretildi') a.kucukResimUretildi = true;
    else a[ad] = argv[++i];
  }
  return a;
}

async function ana(argv) {
  const a = argumanlar(argv);
  if (!a.yay || !a.zip) {
    throw new Error('kullanım: webz-derle --yay <kod> --zip <yol|https-url> [--origin <kök/>] [--es 8] [--es-kopya 32] [--kuru] [--originsiz <açıklama>] [--a2-yenile] [--kucuk-resim-uretildi]');
  }
  const c = zipAdresiCoz(a.zip);
  const kaynak = /^https:\/\//.test(a.zip) ? uzakKaynak(a.zip) : yerelKaynak(a.zip);
  const log = (m) => console.error(m);
  const r2 = require('./r2-s3').istemci({ log });
  const sonuc = await derle({
    yay: a.yay, assetId: c.assetId, vs: c.vs, kaynak, r2, originKok: a.origin || c.originKok,
    kuru: Boolean(a.kuru), originsiz: a.originsiz || null, a2Yenile: Boolean(a.a2Yenile), kucukResimUretildi: Boolean(a.kucukResimUretildi), es: a.es ? Number(a.es) : 8, esKopya: a['es-kopya'] ? Number(a['es-kopya']) : 32, log,
  });
  console.log(JSON.stringify(sonuc, null, 1));
  if (sonuc.durum === 'a2-yenilendi') return sonuc.a2.gecti ? 0 : 5;
  return { yazildi: 0, atlandi: 0, kuru: 0, reddedildi: 3, 'a3-gecmedi': 4 }[sonuc.durum] ?? 1;
}

if (require.main === module) {
  require('dns').setDefaultResultOrder('ipv4first');
  ana(process.argv.slice(2)).then(
    (k) => process.exit(k),
    (e) => { console.error(`HATA: ${e.message}`); process.exit(1); },
  );
}
