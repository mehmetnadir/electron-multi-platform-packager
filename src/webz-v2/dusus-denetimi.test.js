'use strict';

/**
 * dusus-denetimi.js — saf fonksiyonlar + sahte arşiv/İmpark/uzak-zip ile uçtan uca (58237
 * v7→v14 senaryosunun küçük bir taklidi: htmletk/audio İmpark'ta 0, arşivde >0). Ağa istek
 * GİTMEZ, hiçbir zip indirilmez (yalnız sahte Range dilimleri).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const ig = require('../runtime/icerik-guncelleme');
const D = require('./dusus-denetimi');

const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');
const tmp = (ad) => fs.mkdtempSync(path.join(os.tmpdir(), `dusus-${ad}-`));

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

/** Arşiv SET build zip'i — tek kitap, htmletk+audio İÇEREN eski (v7 tipi) içerik. */
function arsivSetKur(id, versiyon) {
  const d = tmp('setbuild');
  yaz(d, 'index.html', '<html>SET</html>');
  yaz(d, 'book1/index.html', '<html>book1</html>');
  yaz(d, 'book1/app.config.js', `var AppConfig={xml:{desktop:{updateBookEndPoint: "${UC_SABLONU}"}}};`);
  yaz(d, 'book1/classlibraries/ImWin32.dll', menu([{ id, v: versiyon }]));
  yaz(d, `book1/assets/${id}/thumbs/1.jpg`, `thumb-${id}-1`);
  yaz(d, `book1/assets/${id}/pages/1.png`, `sayfa-${id}-1`);
  yaz(d, `book1/assets/${id}/htmletk/u1/a.html`, '<html>etkinlik</html>');
  yaz(d, `book1/assets/${id}/audio/1.mp3`, 'ses-icerigi');
  yaz(d, `book1/assets/${id}/data/BookContent.xml`, `<bc id="${id}"/>`);
  return zipla(d, path.join(tmp('setbuildzip'), 'build.zip'));
}

/** İmpark'ın GÜNCEL zip'i — htmletk/audio DÜŞMÜŞ (58237 v14 tipi), sayfa/thumb aynı. */
function uzakZipOlustur(id) {
  const d = tmp('uzak');
  yaz(d, 'thumbs/1.jpg', `thumb-${id}-1`);
  yaz(d, 'pages/1.png', `sayfa-${id}-1`);
  yaz(d, 'data/BookContent.xml', `<bc id="${id}" v="yeni"/>`);
  const zip = zipla(d, path.join(tmp('uzakzip'), `${id}.zip`));
  return fs.readFileSync(zip);
}

/** uzak-zip.test.js'teki ile aynı desende sahte sunucu (bellekteki buffer'ı Range ile dilimler). */
function sahteUzakSunucu(buf) {
  return async (url, { yontem, araligi } = {}) => {
    if (yontem === 'HEAD') return { status: 200, basliklar: { 'content-length': String(buf.length) }, govde: null };
    const m = /^bytes=(\d+)-(\d+)$/.exec(araligi);
    const start = Number(m[1]);
    const end = Number(m[2]);
    return {
      status: 206,
      basliklar: { 'content-range': `bytes ${start}-${end}/${buf.length}` },
      govde: buf.subarray(start, end + 1),
    };
  };
}

/** Kaynak arşivi düzeni: `<kok>/<setId>/kaynak.json` + build.zip. */
function arsivKur(setId, buildZip) {
  const kok = tmp('arsiv');
  const dizin = path.join(kok, String(setId));
  fs.mkdirSync(dizin, { recursive: true });
  const hedefZip = path.join(dizin, 'build.zip');
  fs.copyFileSync(buildZip, hedefZip);
  fs.writeFileSync(path.join(dizin, 'kaynak.json'), JSON.stringify({
    dosya: 'build.zip', md5: md5(fs.readFileSync(hedefZip)), boyut: fs.statSync(hedefZip).size, etiket: 'test-fixture',
  }));
  return kok;
}

// ─── dususlariBul (SAF) ──────────────────────────────────────────────────────────────────────

test('dususlariBul: İmpark 0, arşiv >0 → düşüş', () => {
  const d = D.dususlariBul(
    { pages: 120, thumbs: 120, htmletk: 529, audio: 25, data: 2 },
    { pages: 120, thumbs: 120, htmletk: 0, audio: 0, data: 4 },
  );
  assert.deepEqual(d.sort(), ['audio 25→0', 'htmletk 529→0'].sort());
});

test('dususlariBul: sayfa/thumbs sayısı FARKLI olsa da düşüş sayılmaz (ayrı raporlanır)', () => {
  const d = D.dususlariBul({ pages: 100, thumbs: 100 }, { pages: 90, thumbs: 95 });
  assert.deepEqual(d, []);
});

test('dususlariBul: İmpark\'ta da >0 ise düşüş değil (ör. htmletk azalmış ama sıfır değil)', () => {
  const d = D.dususlariBul({ htmletk: 10 }, { htmletk: 3 });
  assert.deepEqual(d, [], 'sıfıra düşüş DEĞİL — koordinatörün tanımı yalnız 0 hedefli');
});

test('dususlariBul: her ikisi de 0 → düşüş değil (zaten yok)', () => {
  assert.deepEqual(D.dususlariBul({ video: 0 }, { video: 0 }), []);
});

// ─── webDijitapUrl (SAF) ─────────────────────────────────────────────────────────────────────

test('webDijitapUrl: origin ZKitapZipH URL\'inden türetilir', () => {
  const u = D.webDijitapUrl('https://akillitahta.ydspublishing.com/Uploads/ZKitapZipH/58237-14.zip', 58237, 'htmletk/u1/index.html');
  assert.equal(u, 'https://akillitahta.ydspublishing.com/Uploads/WebDijitapDosyalar/58237/htmletk/u1/index.html');
});

// ─── setiDenetle: 58237 tipi senaryonun küçük taklidi ────────────────────────────────────────

test('setiDenetle: htmletk/audio düşüşü tespit edilir + origin örneğine HEAD atılır', async () => {
  const id = 90201;
  const buildZip = arsivSetKur(id, 7);
  const kok = arsivKur('90201-set', buildZip);
  const uzakBuf = uzakZipOlustur(id);

  const getir = async () => ({ status: 200, govde: JSON.stringify({
    Success: true, Data: `https://example.invalid/Uploads/ZKitapZipH/${id}-14.zip`, Vs: 14,
  }) });
  const uzakGetir = sahteUzakSunucu(uzakBuf);
  const headCagrilari = [];
  const headGetir = async (url) => { headCagrilari.push(url); return { status: 404 }; };

  const sonuc = await D.setiDenetle('90201-set', kok, { getir, uzakGetir, headGetir });
  assert.equal(sonuc.setId, '90201-set');
  assert.equal(sonuc.kitaplar.length, 1);
  const [k] = sonuc.kitaplar;
  assert.equal(k.id, String(id));
  assert.equal(k.vs, 14);
  assert.deepEqual(k.dususler.sort(), ['audio 1→0', 'htmletk 1→0']);
  assert.equal(k.sayfaFarki, null, 'sayfa sayısı aynı (1=1)');
  assert.ok(k.ornek, 'düşüş bulundu, örnek dosya seçilmeli');
  assert.equal(k.ornek.status, 404, 'origin\'de de yok');
  assert.equal(headCagrilari.length, 1, 'yalnız DÜŞEN kitap için 1 HEAD atılır');
  assert.match(headCagrilari[0], new RegExp(`WebDijitapDosyalar/${id}/`));
});

test('setiDenetle: düşüş yoksa origin\'e HİÇ HEAD atılmaz', async () => {
  const id = 90202;
  const buildZip = arsivSetKur(id, 7);
  const kok = arsivKur('90202-set', buildZip);
  // Uzak zip'te htmletk/audio de VAR — düşüş yok.
  const d = tmp('uzak-temiz');
  yaz(d, 'thumbs/1.jpg', `thumb-${id}-1`);
  yaz(d, 'pages/1.png', `sayfa-${id}-1`);
  yaz(d, `htmletk/u1/a.html`, '<html></html>');
  yaz(d, `audio/1.mp3`, 'ses');
  yaz(d, 'data/BookContent.xml', `<bc id="${id}"/>`);
  const uzakBuf = fs.readFileSync(zipla(d, path.join(tmp('uzakzip2'), `${id}.zip`)));

  const getir = async () => ({ status: 200, govde: JSON.stringify({
    Success: true, Data: `https://example.invalid/Uploads/ZKitapZipH/${id}-8.zip`, Vs: 8,
  }) });
  const uzakGetir = sahteUzakSunucu(uzakBuf);
  let headCagrildi = false;
  const headGetir = async () => { headCagrildi = true; return { status: 200 }; };

  const sonuc = await D.setiDenetle('90202-set', kok, { getir, uzakGetir, headGetir });
  const [k] = sonuc.kitaplar;
  assert.deepEqual(k.dususler, []);
  assert.equal(k.ornek, null);
  assert.equal(headCagrildi, false);
});

test('setiDenetle: arşivde eşleşen ID yoksa (menü ID ile assets/<id>/ eşleşmiyor) '
  + '"yerelBos" ile işaretlenir, İmpark düşüşü sanılmaz', async () => {
  const menuId = 99999; // menüdeki kapak ID'si
  const d = tmp('setbuild-yerelbos');
  yaz(d, 'index.html', '<html>SET</html>');
  yaz(d, 'book1/index.html', '<html>book1</html>');
  yaz(d, 'book1/app.config.js', `var AppConfig={xml:{desktop:{updateBookEndPoint: "${UC_SABLONU}"}}};`);
  yaz(d, 'book1/classlibraries/ImWin32.dll', menu([{ id: menuId, v: 3 }]));
  // KASITLI: book1/assets/99999/ HİÇ YOK — başka bir ID altında içerik var (kimlik kayması taklidi).
  yaz(d, 'book1/assets/11111/pages/1.png', 'baska-kitabin-sayfasi');
  const buildZip = zipla(d, path.join(tmp('setbuildzip-yb'), 'build.zip'));
  const kok = arsivKur('90203-set', buildZip);

  const uzakBuf = uzakZipOlustur(menuId); // İmpark'ta normal içerik (pages/thumbs/data = 1'er)
  const getir = async () => ({ status: 200, govde: JSON.stringify({
    Success: true, Data: `https://example.invalid/Uploads/ZKitapZipH/${menuId}-3.zip`, Vs: 3,
  }) });
  const uzakGetir = sahteUzakSunucu(uzakBuf);
  let headCagrildi = false;
  const headGetir = async () => { headCagrildi = true; return { status: 200 }; };

  const sonuc = await D.setiDenetle('90203-set', kok, { getir, uzakGetir, headGetir });
  const [k] = sonuc.kitaplar;
  assert.equal(k.yerelBos, true);
  assert.deepEqual(k.yerelAlt, {});
  assert.deepEqual(k.dususler, [], 'dususlariBul boş yerel için hiçbir şey üretmez — bilerek ayrı işaretlendi');
  assert.equal(headCagrildi, false, 'bu anomali "düşüş" HEAD kontrolünü tetiklemez');
});

// ─── gercekAssetOneki (SAF) — 27.09 ikinci tur: "assets/<id>/" varsayımı her kitapta doğru değil ──

test('gercekAssetOneki: xmlSource kitap-adı slug\'ı ise GERÇEK klasörü döner (ID DEĞİL)', () => {
  const etiket = '<cover guId="" ID="3358" etkID="3358" etkAdi="Classmate-A1-WorkBook" '
    + 'source="assets/Classmate-A1-WorkBook/cover.png" URL="https://x.invalid/Uploads/ZKitapZipH/3358-3.zip" '
    + 'version="3" xmlSource="assets/Classmate-A1-WorkBook/data/BookContent.xml"/>';
  assert.equal(D.gercekAssetOneki(etiket, 'book2/', '3358'), 'book2/assets/Classmate-A1-WorkBook/');
});

test('gercekAssetOneki: xmlSource normal ID-klasörlü kitapta da doğru döner', () => {
  const etiket = '<cover ID="1545" xmlSource="assets/1545/data/BookContent.xml"/>';
  assert.equal(D.gercekAssetOneki(etiket, 'book1/', '1545'), 'book1/assets/1545/');
});

test('gercekAssetOneki: xmlSource yoksa eski varsayıma (assets/<id>/) düşer', () => {
  const etiket = '<cover ID="42" source="assets/42/cover.png"/>';
  assert.equal(D.gercekAssetOneki(etiket, 'book1/', '42'), 'book1/assets/42/');
});

// ─── setiDenetle: "slug klasör" gerçek vakası (45695/3358 tipi) — kayma DEĞİL, xmlSource çözer ──

test('setiDenetle: arşiv klasörü kitap-adı slug\'ıysa (ID DEĞİL) xmlSource ile bulunur, '
  + 'yerelBos YANLIŞ ALARM VERMEZ (27.09 gerçek vaka: 45695/3358, 11859/25377, 45538/6376)', async () => {
  const id = 3358;
  const slug = 'Classmate-A1-WorkBook';
  const d = tmp('setbuild-slug');
  yaz(d, 'index.html', '<html>SET</html>');
  yaz(d, 'book1/index.html', '<html>book1</html>');
  yaz(d, 'book1/app.config.js', `var AppConfig={xml:{desktop:{updateBookEndPoint: "${UC_SABLONU}"}}};`);
  const cov = `<cover guId="" ID="${id}" etkID="${id}" etkAdi="${slug}" `
    + `source="assets/${slug}/cover.png" corpID="60" actName="${slug}" `
    + `URL="https://example.invalid/Uploads/ZKitapZipH/${id}-3.zip" version="3" `
    + `xmlSource="assets/${slug}/data/BookContent.xml"/>`;
  const menuXml = ig.menuKodla('<?xml version="1.0" encoding="UTF-8"?>\n<main activation="false" key="" '
    + `version="1.0" type="1">\n<Group ID="0"><Tab ID="0">\n${cov}\n</Tab></Group>\n</main>`);
  yaz(d, 'book1/classlibraries/ImWin32.dll', menuXml);
  // Gerçek arşiv düzeni: klasör ID DEĞİL, kitap adı slug'ı (KASITLI — gerçek vakanın taklidi).
  yaz(d, `book1/assets/${slug}/thumbs/1.jpg`, `thumb-${id}-1`);
  yaz(d, `book1/assets/${slug}/pages/1.png`, `sayfa-${id}-1`);
  yaz(d, `book1/assets/${slug}/htmletk/u1/a.html`, '<html>etkinlik</html>');
  yaz(d, `book1/assets/${slug}/data/BookContent.xml`, `<bc id="${id}"/>`);
  const buildZip = zipla(d, path.join(tmp('setbuildzip-slug'), 'build.zip'));
  const kok = arsivKur('90204-set', buildZip);

  // İmpark'ta güncel içerik htmletk'i de içeriyor (düşüş yok senaryosu — anomali testinin odağı
  // yerelBos'un TETİKLENMEMESİ, düşüş mantığı ayrı testlerde zaten kapsanıyor).
  const u = tmp('uzak-slug');
  yaz(u, 'thumbs/1.jpg', `thumb-${id}-1`);
  yaz(u, 'pages/1.png', `sayfa-${id}-1`);
  yaz(u, 'htmletk/u1/a.html', '<html></html>');
  yaz(u, 'data/BookContent.xml', `<bc id="${id}"/>`);
  const uzakBuf = fs.readFileSync(zipla(u, path.join(tmp('uzakzip-slug'), `${id}.zip`)));

  const getir = async () => ({ status: 200, govde: JSON.stringify({
    Success: true, Data: `https://example.invalid/Uploads/ZKitapZipH/${id}-3.zip`, Vs: 3,
  }) });
  const uzakGetir = sahteUzakSunucu(uzakBuf);
  let headCagrildi = false;
  const headGetir = async () => { headCagrildi = true; return { status: 200 }; };

  const sonuc = await D.setiDenetle('90204-set', kok, { getir, uzakGetir, headGetir });
  const [k] = sonuc.kitaplar;
  assert.equal(k.yerelBos, false, 'xmlSource ile gerçek slug klasörü bulunmalı — kayma DEĞİL');
  assert.deepEqual(k.yerelAlt, { thumbs: 1, pages: 1, htmletk: 1, data: 1 });
  assert.deepEqual(k.dususler, [], 'İmpark\'ta da htmletk var — düşüş yok');
  assert.equal(headCagrildi, false);
});

test('raporYaz: yerelBos anomalisi olan set "temiz" listesinden ÇIKARILIR, ayrı bölümde raporlanır', () => {
  const rapor = D.raporYaz([{
    setId: 'C', etiket: 'kayma-set', kitaplar: [{
      kitap: 'book1', id: '99999', vs: 3, boyut: 500000,
      yerelAlt: {}, uzakAlt: { pages: 1, thumbs: 1, data: 1 },
      dususler: [], sayfaFarki: '0→1', ornek: null, yerelBos: true,
    }],
  }]);
  assert.match(rapor, /ANOMALİ: arşivde eşleşen içerik yok/);
  assert.match(rapor, /AÇIK ANOMALİ.*\n\n.*\n\n- SET C \(kayma-set\) book1 99999/s);
  assert.doesNotMatch(rapor, /- C \(kayma-set\)/, '"temiz setler" listesinde GÖRÜNMEMELİ');
});

test('setiDenetle: kaynak.json yoksa/bozuksa anlaşılır hata ile döner, çökmez', async () => {
  const kok = tmp('bos-arsiv');
  fs.mkdirSync(path.join(kok, 'yok-set'), { recursive: true });
  const sonuc = await D.setiDenetle('yok-set', kok, {});
  assert.match(sonuc.hata, /kaynak\.json okunamadı/);
  assert.deepEqual(sonuc.kitaplar, []);
});

// ─── raporYaz (SAF) ──────────────────────────────────────────────────────────────────────────

test('raporYaz: temiz set + düşüşlü set birlikte — özet doğru ayrışır', () => {
  const sonuclar = [
    {
      setId: 'A', etiket: 'temiz-set', set: false,
      kitaplar: [{
        kitap: 'book1', id: '1', vs: 5, boyut: 1000000,
        yerelAlt: { pages: 10, thumbs: 10 }, uzakAlt: { pages: 10, thumbs: 10 },
        dususler: [], sayfaFarki: null, ornek: null,
      }],
    },
    {
      setId: 'B', etiket: 'dususlu-set', set: false,
      kitaplar: [{
        kitap: 'book1', id: '2', vs: 14, boyut: 2000000,
        yerelAlt: { pages: 120, thumbs: 120, htmletk: 529 }, uzakAlt: { pages: 120, thumbs: 120, htmletk: 0 },
        dususler: ['htmletk 529→0'], sayfaFarki: null,
        ornek: { yol: 'htmletk/u1/a.html', url: 'https://x.invalid/Uploads/WebDijitapDosyalar/2/htmletk/u1/a.html', status: 404 },
      }],
    },
  ];
  const rapor = D.raporYaz(sonuclar);
  assert.match(rapor, /En küçük temiz aday[\s\S]*?:\*\* A /);
  assert.match(rapor, /SET B \(dususlu-set\) book1 2: htmletk 529→0/);
  assert.match(rapor, /htmletk\/u1\/a\.html → HTTP 404/);
});

test('raporYaz: hiçbir set temiz değilse açıkça söyler', () => {
  const rapor = D.raporYaz([{
    setId: 'A', etiket: 'x', kitaplar: [{
      kitap: 'book1', id: '1', vs: 1, boyut: 100,
      yerelAlt: { htmletk: 5 }, uzakAlt: { htmletk: 0 }, dususler: ['htmletk 5→0'], sayfaFarki: null, ornek: null,
    }],
  }]);
  assert.match(rapor, /Hiçbir set tamamen temiz çıkmadı/);
});

test('raporYaz: set seviyesinde hata satırı üretir', () => {
  const rapor = D.raporYaz([{ setId: 'X', hata: 'arşiv zip\'i okunamadı: yok', kitaplar: [] }]);
  assert.match(rapor, /HATA: arşiv zip'i okunamadı: yok/);
});

// ─── mb (SAF) ────────────────────────────────────────────────────────────────────────────────

test('mb: bayt → "X.X MB" biçimi', () => {
  assert.equal(D.mb(1000000), '1.0 MB');
  assert.equal(D.mb(0), '0.0 MB');
  assert.equal(D.mb(undefined), '0.0 MB');
});
