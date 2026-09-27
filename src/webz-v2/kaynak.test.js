'use strict';

/**
 * WEB-Z v2 kaynak modülü — saf fonksiyon testleri + küçük sahte zip fikstürüyle A1 geç/kal +
 * uçtan uca `cozSetKaynaklari` (İmpark'a, R2'ye, panele istek GİTMEZ; her şey os.tmpdir() altında).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const ig = require('../runtime/icerik-guncelleme');
const merdiven = require('../agent/icerik-merdiven');
const K = require('./kaynak');

const MENU = ig.MENU_GORELI;
const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');
const tmp = (ad) => fs.mkdtempSync(path.join(os.tmpdir(), `webzv2-kaynak-${ad}-`));

function yaz(kok, rel, icerik) {
  const p = path.join(kok, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, icerik);
}

function zipla(dizin, cikti) {
  fs.mkdirSync(path.dirname(cikti), { recursive: true });
  execFileSync('zip', ['-q', '-r', '-X', cikti, '.'], { cwd: dizin });
  return cikti;
}

/** mod1: TÜM baytı (256 − x) ile çevirir (show.xml gövdesi TAM buffer üzerinde şifreli). */
function mod1Tam(buf) {
  const out = Buffer.from(buf);
  for (let i = 0; i < out.length; i++) out[i] = (256 - out[i]) & 0xff;
  return out;
}

function showXmlSifrele(itemPages) {
  const govde = itemPages.map((p) => `<item><page>${p}</page></item>`).join('');
  return mod1Tam(Buffer.from(`<?xml version="1.0" encoding="utf-8"?><swfItem>${govde}</swfItem>`));
}

// ─── setSurumOzeti ───────────────────────────────────────────────────────────────────────────

test('setSurumOzeti: girdi sırasından bağımsız (kararlı)', () => {
  const a = K.setSurumOzeti([{ id: 1001, vs: 3 }, { id: 1002, vs: 5 }, { id: 1003, vs: 1 }]);
  const b = K.setSurumOzeti([{ id: 1003, vs: 1 }, { id: 1001, vs: 3 }, { id: 1002, vs: 5 }]);
  const c = K.setSurumOzeti([{ id: '1002', vs: 5 }, { id: '1003', vs: 1 }, { id: '1001', vs: 3 }]);
  assert.equal(a, b);
  assert.equal(a, c);
  assert.match(a, /^[0-9a-f]{12}$/);
});

test('setSurumOzeti: bir kitabın Vs\'si değişince özet değişir', () => {
  const a = K.setSurumOzeti([{ id: 1001, vs: 3 }, { id: 1002, vs: 5 }]);
  const b = K.setSurumOzeti([{ id: 1001, vs: 4 }, { id: 1002, vs: 5 }]);
  assert.notEqual(a, b);
});

test('setSurumOzeti: boş liste → sabit özet, çökmez', () => {
  assert.match(K.setSurumOzeti([]), /^[0-9a-f]{12}$/);
});

// ─── haricTutulur (dışlama listesi) ─────────────────────────────────────────────────────────────

test('haricTutulur: dışlanan kalıplar', () => {
  assert.equal(K.haricTutulur('_eski/book1.zip'), true, '_ önekli kök dizin');
  assert.equal(K.haricTutulur('_yedek'), true, '_ önekli kök dosya');
  assert.equal(K.haricTutulur('imKeys.dll'), true, 'anahtar kanalı kök');
  assert.equal(K.haricTutulur('book1/temp/data/storage.im'), true, 'anahtar kanalı — iç içe');
  assert.equal(K.haricTutulur('core/a.js'), true, 'masaüstü kabuğu kökü');
  assert.equal(K.haricTutulur('i18n/tr.json'), true, 'masaüstü kabuğu kökü (i18n)');
});

test('haricTutulur: kitap içeriği dışlanmaz', () => {
  assert.equal(K.haricTutulur('book1/assets/1001/pages/1.png'), false);
  assert.equal(K.haricTutulur('data/BookContent.xml'), false);
  assert.equal(K.haricTutulur('thumbs/1.jpg'), false);
});

test('haricTutulur: boş/geçersiz ad → dışlanır (güvenli varsayılan)', () => {
  assert.equal(K.haricTutulur(''), true);
  assert.equal(K.haricTutulur(null), true);
});

// ─── showXmlDogrula ──────────────────────────────────────────────────────────────────────────

test('showXmlDogrula: dosya yok → geçer (çoğu kitapta yok)', () => {
  const r = K.showXmlDogrula(null, 96);
  assert.equal(r.varMi, false);
  assert.equal(r.gecti, true);
});

test('showXmlDogrula: boş <swfItem></swfItem> → geçer', () => {
  const bos = mod1Tam(Buffer.from('<swfItem></swfItem>'));
  const r = K.showXmlDogrula(bos, 192);
  assert.equal(r.varMi, true);
  assert.equal(r.gecti, true);
  assert.equal(r.maxSayfa, 0);
});

test('showXmlDogrula: referans sayfa aralığında → geçer', () => {
  const buf = showXmlSifrele([2, 40, 64]);
  const r = K.showXmlDogrula(buf, 64);
  assert.equal(r.gecti, true);
  assert.equal(r.maxSayfa, 64);
});

test('showXmlDogrula: referans kitabın sayfa sayısını aşıyor → KALIR', () => {
  const buf = showXmlSifrele([2, 40, 65]);
  const r = K.showXmlDogrula(buf, 64);
  assert.equal(r.gecti, false);
  assert.match(r.not, /aşıyor/);
});

// ─── altAgacDususuBul ────────────────────────────────────────────────────────────────────────

test('altAgacDususuBul: hiçbir tip düşmemiş → boş liste', () => {
  assert.deepEqual(K.altAgacDususuBul({ pages: 96, thumbs: 96 }, { pages: 96, thumbs: 96 }), []);
  assert.deepEqual(K.altAgacDususuBul({ pages: 96 }, { pages: 100 }), []);
});

test('altAgacDususuBul: htmletk/audio düşüşü yakalanır (58237 v7→v14 tipi kayıp)', () => {
  const ihlaller = K.altAgacDususuBul(
    { pages: 120, thumbs: 120, htmletk: 529, audio: 25, data: 2 },
    { pages: 120, thumbs: 120, htmletk: 0, audio: 0, data: 4 },
  );
  assert.deepEqual(ihlaller.sort(), ['audio 25 → 0', 'htmletk 529 → 0'].sort());
});

test('altAgacDususuBul: yeni tip yoksa (0 sayılır) ama eskisi 0 değilse düşüş sayılır', () => {
  assert.deepEqual(K.altAgacDususuBul({ video: 3 }, {}), ['video 3 → 0']);
});

// ─── A1 fikstürü: SET build zip + ZKitapZipH zip'i ───────────────────────────────────────────────

const UC_SABLONU = 'http://127.0.0.1:0/TestlerMobil/GetKitapGuncellemeBilgi'
  + '?id={bookId}&setMi={isSet}&versiyon={version}';

function menu(kapaklar) {
  const cov = kapaklar.map((c) => `<cover guId="" ID="${c.id}" etkID="${c.id}" `
    + `source="assets/${c.id}/cover.png" corpID="60" actName="kitap-${c.id}" `
    + `URL="https://example.invalid/Uploads/ZKitapZipH/${c.id}-${c.v}.zip" version="${c.v}"/>`)
    .join('\n');
  return ig.menuKodla('<?xml version="1.0" encoding="UTF-8"?>\n<main activation="false" key="" '
    + `version="1.0" type="1">\n<Group ID="0"><Tab ID="0">\n${cov}\n</Tab></Group>\n</main>`);
}

/** SET build zip'i: tek kitap (book1/<id>), referans içerik `book1/assets/<id>/...`. */
function setBuildZipKur(id, versiyon, { thumbsAdet = 3, sayfaAdet = 3, htmletkAdet = 1, audioAdet = 1 } = {}) {
  const d = tmp('setbuild');
  yaz(d, 'index.html', '<html>SET</html>');
  yaz(d, 'book1/index.html', '<html>book1</html>');
  yaz(d, 'book1/app.config.js', `var AppConfig={xml:{desktop:{updateBookEndPoint: "${UC_SABLONU}"}}};`);
  yaz(d, 'book1/classlibraries/ImWin32.dll', menu([{ id, v: versiyon }]));
  for (let i = 1; i <= thumbsAdet; i++) yaz(d, `book1/assets/${id}/thumbs/${i}.jpg`, `thumb-${id}-${i}-eski`);
  for (let i = 1; i <= sayfaAdet; i++) yaz(d, `book1/assets/${id}/pages/${i}.png`, `sayfa-${id}-${i}-eski`);
  for (let i = 1; i <= htmletkAdet; i++) yaz(d, `book1/assets/${id}/htmletk/u1/${i}.html`, `etk-${i}`);
  for (let i = 1; i <= audioAdet; i++) yaz(d, `book1/assets/${id}/audio/${i}.mp3`, `ses-${i}`);
  yaz(d, `book1/assets/${id}/data/BookContent.xml`, `<bc id="${id}"/>`);
  return zipla(d, path.join(tmp('setbuildzip'), 'build.zip'));
}

/** ZKitapZipH içeriği (kökte data/pages/thumbs/...). */
function zkitapZipKur(id, {
  thumbsAdet = 3, sayfaAdet = 3, htmletkAdet = 1, audioAdet = 1,
  thumbKapakIcerik = null, showXmlPages = null, ekstra = null,
} = {}) {
  const d = tmp('zkitap');
  for (let i = 1; i <= thumbsAdet; i++) {
    yaz(d, `thumbs/${i}.jpg`, i === 1 && thumbKapakIcerik != null ? thumbKapakIcerik : `thumb-${id}-${i}-eski`);
  }
  for (let i = 1; i <= sayfaAdet; i++) yaz(d, `pages/${i}.png`, `sayfa-${id}-${i}-eski`);
  for (let i = 1; i <= htmletkAdet; i++) yaz(d, `htmletk/u1/${i}.html`, `etk-${i}`);
  for (let i = 1; i <= audioAdet; i++) yaz(d, `audio/${i}.mp3`, `ses-${i}`);
  yaz(d, 'data/BookContent.xml', `<bc id="${id}" v="yeni"/>`);
  if (showXmlPages) yaz(d, 'data/show.xml', showXmlSifrele(showXmlPages));
  if (ekstra) for (const [rel, icerik] of Object.entries(ekstra)) yaz(d, rel, icerik);
  return zipla(d, path.join(tmp('zkitapzip'), `${id}.zip`));
}

/** Kaynak arşivi (`agent/kaynak-arsivi.js`) kaydını kurar: `<kok>/<setId>/kaynak.json` + zip. */
function arsivKur(setId, buildZip) {
  const kok = tmp('arsiv');
  const dizin = path.join(kok, String(setId));
  fs.mkdirSync(dizin, { recursive: true });
  const hedefZip = path.join(dizin, 'build.zip');
  fs.copyFileSync(buildZip, hedefZip);
  const boyut = fs.statSync(hedefZip).size;
  const md5Deger = md5(fs.readFileSync(hedefZip));
  fs.writeFileSync(path.join(dizin, 'kaynak.json'), JSON.stringify({
    dosya: 'build.zip', md5: md5Deger, boyut, etiket: 'test-fixture',
  }));
  return kok;
}

// ─── Web-Z KV sahte kaydı (27.09 ikinci tur — set tanımının TEK kaynağı) ────────────────────────
// `cozSetKaynaklari` artık alt kitap listesini ARŞİVDEN DEĞİL KV'den okur — her test kendi sahte
// `kvTekGetir`ını verir (ağa/wrangler'a HİÇ gidilmez). `sc` doğrudan verildiği için `panelIdIleBul`
// (liste+bulk get) hiçbir testte tetiklenmez; o yol `webz-kv.test.js`de ayrıca test edilir.

/** `idler` sırasıyla book1, book2, … olarak bir KV `books` haritasına döner. */
function kvKaydiKur(idler, ekstra = {}) {
  const books = {};
  idler.forEach((id, i) => { books[`book${i + 1}`] = { assetId: String(id), title: `kitap-${id}` }; });
  return { type: 'webz-set', books, ...ekstra };
}

/** Sabit bir KV kaydı döndüren sahte `kvTekGetir`. */
function kvTekGetirSahte(kayit) {
  return async () => JSON.stringify(kayit);
}

// ─── A1 GEÇTİ senaryosu ──────────────────────────────────────────────────────────────────────

test('A1: alt ağaç düşmedi, sayfa=thumbs, kapak eşit → GEÇTİ', async () => {
  const id = 90001;
  const buildZip = setBuildZipKur(id, 3, { thumbsAdet: 3, sayfaAdet: 3, htmletkAdet: 1, audioAdet: 1 });
  // Referanstaki kapak içeriğiyle AYNI kapak — kimlik eşleşsin (setBuildZipKur'un ürettiği desen).
  const referansKapak = `thumb-${id}-1-eski`;
  const yeniZip = zkitapZipKur(id, {
    thumbsAdet: 3, sayfaAdet: 3, htmletkAdet: 2, audioAdet: 2, thumbKapakIcerik: referansKapak,
    showXmlPages: [1, 3],
  });
  const arsivKok = arsivKur('90001-set', buildZip);

  const getir = async () => ({ status: 200, govde: JSON.stringify({
    Success: true, Data: `https://example.invalid/Uploads/ZKitapZipH/${id}-3.zip`, Vs: 3,
  }) });
  const indir = async (url, hedef) => { fs.mkdirSync(path.dirname(hedef), { recursive: true }); fs.copyFileSync(yeniZip, hedef); };

  const sonuc = await K.cozSetKaynaklari('90001-set', {
    arsivKok, getir, indir, onbellek: tmp('onbellek'), log: () => {},
    sc: 'sc90001', kvTekGetir: kvTekGetirSahte(kvKaydiKur([id])),
  });

  assert.equal(sonuc.kitaplar.length, 1);
  const [k] = sonuc.kitaplar;
  assert.deepEqual(k.nedenler, [], JSON.stringify(k));
  assert.equal(k.gecti, true);
  assert.equal(k.sayfa, 3);
  assert.equal(k.thumbs, 3);
  assert.equal(k.vs, 3);
  assert.equal(sonuc.gectiTumu, true);
  assert.equal(sonuc.kaynak, 'ZKitapZipH');
  assert.match(sonuc.setSurum, /^[0-9a-f]{12}$/);
});

// ─── A1 KALDI senaryoları ────────────────────────────────────────────────────────────────────

test('A1: alt ağaç düşüşü (htmletk/audio kaybı) → KALDI', async () => {
  const id = 90002;
  const buildZip = setBuildZipKur(id, 7, { thumbsAdet: 3, sayfaAdet: 3, htmletkAdet: 5, audioAdet: 4 });
  const yeniZip = zkitapZipKur(id, {
    thumbsAdet: 3, sayfaAdet: 3, htmletkAdet: 0, audioAdet: 0,
    thumbKapakIcerik: `thumb-${id}-1-eski`,
  });
  const arsivKok = arsivKur('90002-set', buildZip);
  const getir = async () => ({ status: 200, govde: JSON.stringify({
    Success: true, Data: `https://example.invalid/Uploads/ZKitapZipH/${id}-14.zip`, Vs: 14,
  }) });
  const indir = async (url, hedef) => { fs.mkdirSync(path.dirname(hedef), { recursive: true }); fs.copyFileSync(yeniZip, hedef); };

  const sonuc = await K.cozSetKaynaklari('90002-set', {
    arsivKok, getir, indir, onbellek: tmp('onbellek'), sc: 'sc90002', kvTekGetir: kvTekGetirSahte(kvKaydiKur([id])),
  });
  const [k] = sonuc.kitaplar;
  assert.equal(k.gecti, false);
  assert.ok(k.nedenler.some((n) => /alt ağaç düşüşü: htmletk/.test(n)), k.nedenler.join(' | '));
  assert.ok(k.nedenler.some((n) => /alt ağaç düşüşü: audio/.test(n)), k.nedenler.join(' | '));
  assert.equal(sonuc.gectiTumu, false);
});

test('A1: sayfa ≠ thumbs → KALDI', async () => {
  const id = 90003;
  const buildZip = setBuildZipKur(id, 1, { thumbsAdet: 3, sayfaAdet: 3, htmletkAdet: 1, audioAdet: 1 });
  const yeniZip = zkitapZipKur(id, {
    thumbsAdet: 3, sayfaAdet: 2, htmletkAdet: 1, audioAdet: 1, thumbKapakIcerik: `thumb-${id}-1-eski`,
  });
  const arsivKok = arsivKur('90003-set', buildZip);
  const getir = async () => ({ status: 200, govde: JSON.stringify({
    Success: true, Data: `https://example.invalid/Uploads/ZKitapZipH/${id}-2.zip`, Vs: 2,
  }) });
  const indir = async (url, hedef) => { fs.mkdirSync(path.dirname(hedef), { recursive: true }); fs.copyFileSync(yeniZip, hedef); };

  const sonuc = await K.cozSetKaynaklari('90003-set', {
    arsivKok, getir, indir, onbellek: tmp('onbellek'), sc: 'sc90003', kvTekGetir: kvTekGetirSahte(kvKaydiKur([id])),
  });
  const [k] = sonuc.kitaplar;
  assert.equal(k.gecti, false);
  assert.ok(k.nedenler.some((n) => /sayfa\(2\) ≠ thumbs\(3\)/.test(n)), k.nedenler.join(' | '));
});

test('A1: kapak thumbs/1.jpg farklı (kimlik tutmuyor) → KALDI', async () => {
  const id = 90004;
  const buildZip = setBuildZipKur(id, 1, { thumbsAdet: 3, sayfaAdet: 3 });
  const yeniZip = zkitapZipKur(id, { thumbsAdet: 3, sayfaAdet: 3, thumbKapakIcerik: 'BASKA-KITABIN-KAPAGI' });
  const arsivKok = arsivKur('90004-set', buildZip);
  const getir = async () => ({ status: 200, govde: JSON.stringify({
    Success: true, Data: `https://example.invalid/Uploads/ZKitapZipH/${id}-2.zip`, Vs: 2,
  }) });
  const indir = async (url, hedef) => { fs.mkdirSync(path.dirname(hedef), { recursive: true }); fs.copyFileSync(yeniZip, hedef); };

  const sonuc = await K.cozSetKaynaklari('90004-set', {
    arsivKok, getir, indir, onbellek: tmp('onbellek'), sc: 'sc90004', kvTekGetir: kvTekGetirSahte(kvKaydiKur([id])),
  });
  const [k] = sonuc.kitaplar;
  assert.equal(k.gecti, false);
  assert.ok(k.nedenler.some((n) => /^kimlik:/.test(n)), k.nedenler.join(' | '));
});

test('A1: show.xml referansı sayfa aralığını aşıyor → KALDI', async () => {
  const id = 90005;
  const buildZip = setBuildZipKur(id, 1, { thumbsAdet: 2, sayfaAdet: 2 });
  const yeniZip = zkitapZipKur(id, {
    thumbsAdet: 2, sayfaAdet: 2, thumbKapakIcerik: `thumb-${id}-1-eski`, showXmlPages: [1, 99],
  });
  const arsivKok = arsivKur('90005-set', buildZip);
  const getir = async () => ({ status: 200, govde: JSON.stringify({
    Success: true, Data: `https://example.invalid/Uploads/ZKitapZipH/${id}-2.zip`, Vs: 2,
  }) });
  const indir = async (url, hedef) => { fs.mkdirSync(path.dirname(hedef), { recursive: true }); fs.copyFileSync(yeniZip, hedef); };

  const sonuc = await K.cozSetKaynaklari('90005-set', {
    arsivKok, getir, indir, onbellek: tmp('onbellek'), sc: 'sc90005', kvTekGetir: kvTekGetirSahte(kvKaydiKur([id])),
  });
  const [k] = sonuc.kitaplar;
  assert.equal(k.gecti, false);
  assert.ok(k.nedenler.some((n) => /show\.xml azami sayfa 99/.test(n)), k.nedenler.join(' | '));
});

// ─── --kuru (indirmeden Vs + URL + HEAD boyutu) ─────────────────────────────────────────────────

test('kuru koşu: indirmez, Vs + URL + HEAD boyutu döner', async () => {
  const id = 90006;
  const buildZip = setBuildZipKur(id, 1);
  const arsivKok = arsivKur('90006-set', buildZip);
  let indirCagrildi = false;
  const getir = async () => ({ status: 200, govde: JSON.stringify({
    Success: true, Data: `https://example.invalid/Uploads/ZKitapZipH/${id}-9.zip`, Vs: 9,
  }) });
  const indir = async () => { indirCagrildi = true; };
  const headGetir = async (url) => ({ boyut: 123456789, status: 200 });

  const sonuc = await K.cozSetKaynaklari('90006-set', {
    arsivKok, getir, indir, headGetir, kuru: true, sc: 'sc90006', kvTekGetir: kvTekGetirSahte(kvKaydiKur([id])),
  });
  const [k] = sonuc.kitaplar;
  assert.equal(indirCagrildi, false, 'kuru koşuda indirme YAPILMAZ');
  assert.equal(k.kuru, true);
  assert.equal(k.vs, 9);
  assert.equal(k.boyut, 123456789);
  assert.equal(k.gecti, true);
  assert.match(k.url, /90006|9\.zip$/);
});

// ─── İçerik önbelleği (icerik-merdiven.icerikZipiGetir İTHAL) ───────────────────────────────────

test('içerik önbellekte varsa yeniden indirilmez (icerikZipiGetir cache-hit)', async () => {
  const id = 90007;
  const buildZip = setBuildZipKur(id, 1, { thumbsAdet: 2, sayfaAdet: 2 });
  const yeniZip = zkitapZipKur(id, { thumbsAdet: 2, sayfaAdet: 2, thumbKapakIcerik: `thumb-${id}-1-eski` });
  const arsivKok = arsivKur('90007-set', buildZip);
  const onbellek = tmp('onbellek');
  fs.mkdirSync(path.join(onbellek, String(id)), { recursive: true });
  fs.copyFileSync(yeniZip, path.join(onbellek, String(id), `${id}-5.zip`));

  let indirCagrildi = false;
  const getir = async () => ({ status: 200, govde: JSON.stringify({
    Success: true, Data: `https://example.invalid/Uploads/ZKitapZipH/${id}-5.zip`, Vs: 5,
  }) });
  const indir = async () => { indirCagrildi = true; };

  const sonuc = await K.cozSetKaynaklari('90007-set', {
    arsivKok, getir, indir, onbellek, sc: 'sc90007', kvTekGetir: kvTekGetirSahte(kvKaydiKur([id])),
  });
  assert.equal(indirCagrildi, false, 'önbellekte geçerli zip varken indirme çağrılmaz');
  assert.equal(sonuc.kitaplar[0].gecti, true);
});

// ─── Ölçülemedi / kitap bulunamadı ───────────────────────────────────────────────────────────────

test('İmpark 404 → OLCULEMEDI, kitap GEÇTİ sayılmaz ama iş çökmez', async () => {
  const id = 90008;
  const buildZip = setBuildZipKur(id, 1);
  const arsivKok = arsivKur('90008-set', buildZip);
  const getir = async () => ({ status: 404, govde: 'yok' });
  const sonuc = await K.cozSetKaynaklari('90008-set', {
    arsivKok, getir, indir: async () => {}, sc: 'sc90008', kvTekGetir: kvTekGetirSahte(kvKaydiKur([id])),
  });
  const [k] = sonuc.kitaplar;
  assert.equal(k.gecti, false);
  assert.equal(sonuc.gectiTumu, false);
  assert.equal(sonuc.setSurum, null, 'vs bilinmeyen kitap varken setSürüm hesaplanmaz');
});

// ─── KV — set tanımının TEK kaynağı (2026-09-27 ikinci tur) ─────────────────────────────────────

test('--sc verilen ama KV\'de o sc yoksa anlaşılır hata fırlatır (arşiv artık aranmaz)', async () => {
  await assert.rejects(
    () => K.cozSetKaynaklari(undefined, { sc: 'yok-boyle-bir-sc', kvTekGetir: async () => null }),
    /Web-Z KV'de page:yok-boyle-bir-sc yok/,
  );
});

test('--set (panelId) KV\'de hiçbir kayıtla eşleşmezse anlaşılır hata fırlatır', async () => {
  const listele = async () => ['page:baska-sc'];
  const topluGetir = async () => ({ 'page:baska-sc': JSON.stringify(kvKaydiKur([1, 2], { bookId: '99999999' })) });
  await assert.rejects(
    () => K.cozSetKaynaklari('45540', { kvListele: listele, kvTopluGetir: topluGetir }),
    /bookId=45540 eşleşen bir set/,
  );
});

test('--set (panelId) KV\'deki üst-düzey bookId alanıyla sc\'ye çözülür (panelIdIleBul gerçekten çağrılır)', async () => {
  const id = 90009;
  const buildZip = setBuildZipKur(id, 1);
  const arsivKok = arsivKur('90009-set', buildZip);
  const listele = async () => ['page:baska-sc', 'page:sc90009'];
  const topluGetir = async () => ({
    'page:baska-sc': JSON.stringify(kvKaydiKur([1, 2], { bookId: '11111' })),
    'page:sc90009': JSON.stringify(kvKaydiKur([id], { bookId: '90009-set' })),
  });
  const getir = async () => ({ status: 200, govde: JSON.stringify({
    Success: true, Data: `https://example.invalid/Uploads/ZKitapZipH/${id}-1.zip`, Vs: 1,
  }) });
  const yeniZip = zkitapZipKur(id, { thumbsAdet: 3, sayfaAdet: 3, thumbKapakIcerik: `thumb-${id}-1-eski` });
  const indir = async (url, hedef) => { fs.mkdirSync(path.dirname(hedef), { recursive: true }); fs.copyFileSync(yeniZip, hedef); };

  const sonuc = await K.cozSetKaynaklari('90009-set', {
    arsivKok, getir, indir, onbellek: tmp('onbellek'), kvListele: listele, kvTopluGetir: topluGetir,
  });
  assert.equal(sonuc.sc, 'sc90009');
  assert.equal(sonuc.set_id, '90009-set');
  assert.equal(sonuc.kitaplar[0].gecti, true);
});

test('arşiv HİÇ yoksa (KV-yalnız set) yine de çalışır — A2 atlanır, VARSAYILAN_UC_SABLONU ile İmpark sorgulanır', async () => {
  const id = 90010;
  const bosArsiv = tmp('bos-arsiv-90010'); // '90010-set' klasörü HİÇ yok
  let soruUrl = null;
  const getir = async (url) => {
    soruUrl = url;
    return { status: 200, govde: JSON.stringify({
      Success: true, Data: `https://example.invalid/Uploads/ZKitapZipH/${id}-1.zip`, Vs: 1,
    }) };
  };
  const yeniZip = zkitapZipKur(id, { thumbsAdet: 2, sayfaAdet: 2 });
  const indir = async (url, hedef) => { fs.mkdirSync(path.dirname(hedef), { recursive: true }); fs.copyFileSync(yeniZip, hedef); };

  const sonuc = await K.cozSetKaynaklari('90010-set', {
    arsivKok: bosArsiv, getir, indir, onbellek: tmp('onbellek'),
    sc: 'sc90010', kvTekGetir: kvTekGetirSahte(kvKaydiKur([id])),
  });
  const [k] = sonuc.kitaplar;
  assert.equal(k.gecti, true, JSON.stringify(k.nedenler));
  assert.match(k.a2Atlandi, /A2\/eşlik kıyası atlandı/);
  assert.match(soruUrl, /sorucoz\.tv/, 'arşiv yokken VARSAYILAN_UC_SABLONU kullanılmalı');
});

test('arşivde ID bulunursa KENDİ app.config.js şablonu VARSAYILANA TERCİH EDİLİR', async () => {
  const id = 90011;
  const kendiSablon = 'http://ozel-arsiv-sablonu.invalid/TestlerMobil/GetKitapGuncellemeBilgi'
    + '?id={bookId}&setMi={isSet}&versiyon={version}';
  const d = tmp('setbuild-ozel-sablon');
  fs.mkdirSync(path.join(d, 'book1/classlibraries'), { recursive: true });
  yaz(d, 'index.html', '<html>SET</html>');
  yaz(d, 'book1/index.html', '<html>book1</html>');
  yaz(d, 'book1/app.config.js', `var AppConfig={xml:{desktop:{updateBookEndPoint: "${kendiSablon}"}}};`);
  yaz(d, 'book1/classlibraries/ImWin32.dll', menu([{ id, v: 1 }]));
  yaz(d, `book1/assets/${id}/thumbs/1.jpg`, `thumb-${id}-1-eski`);
  yaz(d, `book1/assets/${id}/pages/1.png`, `sayfa-${id}-1-eski`);
  yaz(d, `book1/assets/${id}/data/BookContent.xml`, `<bc id="${id}"/>`);
  const buildZip = zipla(d, path.join(tmp('setbuildzip-ozel'), 'build.zip'));
  const arsivKok = arsivKur('90011-set', buildZip);

  let soruUrl = null;
  const getir = async (url) => {
    soruUrl = url;
    return { status: 200, govde: JSON.stringify({
      Success: true, Data: `https://example.invalid/Uploads/ZKitapZipH/${id}-1.zip`, Vs: 1,
    }) };
  };
  const yeniZip = zkitapZipKur(id, { thumbsAdet: 1, sayfaAdet: 1, thumbKapakIcerik: `thumb-${id}-1-eski` });
  const indir = async (url, hedef) => { fs.mkdirSync(path.dirname(hedef), { recursive: true }); fs.copyFileSync(yeniZip, hedef); };

  const sonuc = await K.cozSetKaynaklari('90011-set', {
    arsivKok, getir, indir, onbellek: tmp('onbellek'), sc: 'sc90011', kvTekGetir: kvTekGetirSahte(kvKaydiKur([id])),
  });
  assert.match(soruUrl, /ozel-arsiv-sablonu\.invalid/, 'arşivin KENDİ şablonu kullanılmalı, varsayılan DEĞİL');
  assert.equal(sonuc.kitaplar[0].gecti, true);
  assert.equal(sonuc.kitaplar[0].a2Atlandi, null, 'arşivde ID bulundu — A2 atlanmaz');
});

// ─── kitapIdler (SET içinde tek/birkaç kitaba daraltma — derle adımının kısıtlı koşusu için) ────

/** İki kitaplık SET build zip'i (book1=id1, book2=id2). */
function setBuildZipKurIki(id1, v1, id2, v2) {
  const d = tmp('setbuild2');
  yaz(d, 'index.html', '<html>SET</html>');
  for (const [kitap, id, v] of [['book1', id1, v1], ['book2', id2, v2]]) {
    yaz(d, `${kitap}/index.html`, `<html>${kitap}</html>`);
    yaz(d, `${kitap}/app.config.js`, `var AppConfig={xml:{desktop:{updateBookEndPoint: "${UC_SABLONU}"}}};`);
    yaz(d, `${kitap}/classlibraries/ImWin32.dll`, menu([{ id, v }]));
    yaz(d, `${kitap}/assets/${id}/thumbs/1.jpg`, `thumb-${id}-1-eski`);
    yaz(d, `${kitap}/assets/${id}/pages/1.png`, `sayfa-${id}-1-eski`);
    yaz(d, `${kitap}/assets/${id}/data/BookContent.xml`, `<bc id="${id}"/>`);
  }
  return zipla(d, path.join(tmp('setbuildzip2'), 'build.zip'));
}

test('kitapIdler: yalnız belirtilen kitap işlenir, diğeri atlanır (kısmi koşu)', async () => {
  const buildZip = setBuildZipKurIki(90101, 1, 90102, 1);
  const arsivKok = arsivKur('90101-set', buildZip);
  const getir = async (url) => {
    const id = /[?&]id=(\d+)/.exec(url)[1];
    return { status: 200, govde: JSON.stringify({
      Success: true, Data: `https://example.invalid/Uploads/ZKitapZipH/${id}-2.zip`, Vs: 2,
    }) };
  };
  const yeniZip1 = zkitapZipKur(90101, { thumbsAdet: 1, sayfaAdet: 1, thumbKapakIcerik: 'thumb-90101-1-eski' });
  const indir = async (url, hedef) => { fs.mkdirSync(path.dirname(hedef), { recursive: true }); fs.copyFileSync(yeniZip1, hedef); };

  const sonuc = await K.cozSetKaynaklari('90101-set', {
    arsivKok, getir, indir, onbellek: tmp('onbellek'), kitapIdler: ['90101'],
    sc: 'sc90101', kvTekGetir: kvTekGetirSahte(kvKaydiKur([90101, 90102])),
  });
  assert.equal(sonuc.kismi, true);
  assert.equal(sonuc.kitaplar.length, 1, 'yalnız 90101 işlendi, 90102 atlandı');
  assert.equal(sonuc.kitaplar[0].id, '90101');
});

test('kitapIdler: SET içinde eşleşen ID yoksa anlaşılır hata fırlatır', async () => {
  const buildZip = setBuildZipKurIki(90103, 1, 90104, 1);
  const arsivKok = arsivKur('90103-set', buildZip);
  await assert.rejects(
    () => K.cozSetKaynaklari('90103-set', {
      arsivKok, getir: async () => ({ status: 200, govde: '{}' }), kitapIdler: ['99999'],
      sc: 'sc90103', kvTekGetir: kvTekGetirSahte(kvKaydiKur([90103, 90104])),
    }),
    /belirtilen kitap ID'leri bulunamadı/,
  );
});

// ─── manifestYaz ─────────────────────────────────────────────────────────────────────────────

test('manifestYaz: <kok>/<set_id>/<setSürüm>.json yazar ve okunabilir', async () => {
  const kok = tmp('manifest');
  const sonuc = { set_id: '59835', setSurum: 'abc123def456', kaynak: 'ZKitapZipH', kitaplar: [] };
  const dosya = await K.manifestYaz(sonuc, { kok });
  assert.equal(dosya, path.join(kok, '59835', 'abc123def456.json'));
  const okunan = JSON.parse(fs.readFileSync(dosya, 'utf8'));
  assert.deepEqual(okunan, sonuc);
});

test('manifestYaz: setSürüm yoksa (kuru/başarısız) damgalı ad kullanır', async () => {
  const kok = tmp('manifest2');
  const dosya = await K.manifestYaz({ set_id: '1', setSurum: null, kitaplar: [] }, { kok });
  assert.match(path.basename(dosya), /^kuru-\d+\.json$/);
});
