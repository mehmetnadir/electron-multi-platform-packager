'use strict';

/**
 * anahtarli-set-denetimi.js — TÜMÜ sahte okuyucularla (KV listele/topluGetir, İmpark getir,
 * uzak zip getir, BookContent.xml getir, origin HEAD). Ağa HİÇ istek GİTMEZ. Gerçek zip bayt
 * düzeni `uzak-zip.test.js`teki gibi `zip` cli ile kurulur (sahte Range dilimleme).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const A = require('./anahtarli-set-denetimi');

const tmp = (ad) => fs.mkdtempSync(path.join(os.tmpdir(), `anahtarli-${ad}-`));

function yaz(kok, rel, icerik) {
  const p = path.join(kok, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, icerik);
}

function ornekZipOlustur(id, { htmletkVar = false, audioVar = false } = {}) {
  const d = tmp('zkitap');
  yaz(d, 'thumbs/1.jpg', `thumb-${id}`);
  yaz(d, 'pages/1.png', `sayfa-${id}`);
  yaz(d, 'data/BookContent.xml', `<bc id="${id}"/>`);
  if (htmletkVar) yaz(d, 'htmletk/u1/index.html', '<html>etkinlik</html>');
  if (audioVar) yaz(d, 'audio/1.mp3', 'ses-icerigi');
  const cikti = path.join(tmp('ciktizip'), `${id}.zip`);
  fs.mkdirSync(path.dirname(cikti), { recursive: true });
  execFileSync('zip', ['-q', '-r', '-X', cikti, '.'], { cwd: d });
  return fs.readFileSync(cikti);
}

function sahteUzakSunucu(buf) {
  return async (url, { yontem, araligi } = {}) => {
    if (yontem === 'HEAD') return { status: 200, basliklar: { 'content-length': String(buf.length) }, govde: null };
    const m = /^bytes=(\d+)-(\d+)$/.exec(araligi);
    const start = Number(m[1]);
    const end = Number(m[2]);
    return {
      status: 206, basliklar: { 'content-range': `bytes ${start}-${end}/${buf.length}` }, govde: buf.subarray(start, end + 1),
    };
  };
}

const BC_HTMLETK_AUDIO = '<Book><Page><trigger type="htmletk" value="htmletk/u1/index.html"/></Page>'
  + '<Page><trigger type="audio" value="audio/1.mp3"/></Page></Book>';
const BC_HICBIRI_YOK = '<Book><Page><content id="0">pages/1.png</content></Page></Book>';

// ─── beklentiCoz / ornekYolCoz (SAF) ─────────────────────────────────────────────────────────

test('beklentiCoz: type="htmletk"/"audio" varsa bekleniyor sayılır (gerçek örnek: 5907, 58123)', () => {
  assert.deepEqual(A.beklentiCoz(BC_HTMLETK_AUDIO), { htmletkBekleniyor: true, audioBekleniyor: true });
});

test('beklentiCoz: hiçbiri yoksa (33574 Influence Grammar tipi — meşru salt-sayfa kitap) bekleniyor DEĞİL', () => {
  assert.deepEqual(A.beklentiCoz(BC_HICBIRI_YOK), { htmletkBekleniyor: false, audioBekleniyor: false });
});

test('beklentiCoz: boş/null metin çökmez', () => {
  assert.deepEqual(A.beklentiCoz(null), { htmletkBekleniyor: false, audioBekleniyor: false });
});

test('ornekYolCoz: htmletk yolunu çıkarır', () => {
  assert.equal(A.ornekYolCoz(BC_HTMLETK_AUDIO, 'htmletk'), 'htmletk/u1/index.html');
});

test('ornekYolCoz: audio yolunu çıkarır', () => {
  assert.equal(A.ornekYolCoz(BC_HTMLETK_AUDIO, 'audio'), 'audio/1.mp3');
});

test('ornekYolCoz: bulunamazsa null döner', () => {
  assert.equal(A.ornekYolCoz(BC_HICBIRI_YOK, 'htmletk'), null);
});

// ─── setiDenetle: uçtan uca (KV + İmpark + uzak zip + BookContent.xml, hepsi sahte) ────────────

test('setiDenetle: BookContent.xml htmletk bekliyor ama zip\'te 0 → düşüş + origin HEAD', async () => {
  const id = 45479;
  const listele = async () => ['page:6hl0e'];
  const topluGetir = async () => ({
    'page:6hl0e': JSON.stringify({
      type: 'webz-set', bookId: '45479', setTitle: 'Influence Grade 11', books: { book1: { assetId: String(id) } },
    }),
  });
  const getir = async () => ({ status: 200, govde: JSON.stringify({
    Success: true, Data: `https://example.invalid/Uploads/ZKitapZipH/${id}-9.zip`, Vs: 9,
  }) });
  const buf = ornekZipOlustur(id, { htmletkVar: false, audioVar: false });
  const uzakGetir = sahteUzakSunucu(buf);
  const bookContentGetir = async () => ({ status: 200, metin: BC_HTMLETK_AUDIO });
  const headCagrilari = [];
  const headGetir = async (url) => { headCagrilari.push(url); return { status: 404 }; };

  const sonuc = await A.setiDenetle(45479, {
    kvListele: listele, kvTopluGetir: topluGetir, getir, uzakGetir, bookContentGetir, headGetir,
  });
  assert.equal(sonuc.sc, '6hl0e');
  assert.equal(sonuc.kitaplar.length, 1);
  const [k] = sonuc.kitaplar;
  assert.deepEqual(k.dususler.sort(), [
    'audio bekleniyor (BookContent.xml) ama zip\'te 0',
    'htmletk bekleniyor (BookContent.xml) ama zip\'te 0',
  ].sort());
  assert.ok(k.ornek, 'düşüş bulundu, örnek dosyaya HEAD atılmalı');
  assert.equal(k.ornek.status, 404);
  assert.equal(headCagrilari.length, 1);
});

test('setiDenetle: zip\'te htmletk/audio VARSA (BookContent.xml bekliyor olsa da) düşüş YOK', async () => {
  const id = 58123;
  const listele = async () => ['page:sf425'];
  const topluGetir = async () => ({
    'page:sf425': JSON.stringify({
      type: 'webz-set', bookId: '59834', setTitle: 'Shall We 5 Maarif', books: { book1: { assetId: String(id) } },
    }),
  });
  const getir = async () => ({ status: 200, govde: JSON.stringify({
    Success: true, Data: `https://example.invalid/Uploads/ZKitapZipH/${id}-16.zip`, Vs: 16,
  }) });
  const buf = ornekZipOlustur(id, { htmletkVar: true, audioVar: true });
  const uzakGetir = sahteUzakSunucu(buf);
  const bookContentGetir = async () => ({ status: 200, metin: BC_HTMLETK_AUDIO });
  let headCagrildi = false;
  const headGetir = async () => { headCagrildi = true; return { status: 200 }; };

  const sonuc = await A.setiDenetle(59834, {
    kvListele: listele, kvTopluGetir: topluGetir, getir, uzakGetir, bookContentGetir, headGetir,
  });
  const [k] = sonuc.kitaplar;
  assert.deepEqual(k.dususler, []);
  assert.equal(k.ornek, null);
  assert.equal(headCagrildi, false);
});

test('setiDenetle: BookContent.xml hiçbir şey beklemiyorsa (33574 Grammar Book tipi) zip\'te 0 olması düşüş SAYILMAZ', async () => {
  const id = 33574;
  const listele = async () => ['page:6hl0e'];
  const topluGetir = async () => ({
    'page:6hl0e': JSON.stringify({
      type: 'webz-set', bookId: '45479', setTitle: 'Influence Grade 11', books: { book1: { assetId: String(id) } },
    }),
  });
  const getir = async () => ({ status: 200, govde: JSON.stringify({
    Success: true, Data: `https://example.invalid/Uploads/ZKitapZipH/${id}-2.zip`, Vs: 2,
  }) });
  const buf = ornekZipOlustur(id, { htmletkVar: false, audioVar: false });
  const uzakGetir = sahteUzakSunucu(buf);
  const bookContentGetir = async () => ({ status: 200, metin: BC_HICBIRI_YOK });
  let headCagrildi = false;
  const headGetir = async () => { headCagrildi = true; return { status: 200 }; };

  const sonuc = await A.setiDenetle(45479, {
    kvListele: listele, kvTopluGetir: topluGetir, getir, uzakGetir, bookContentGetir, headGetir,
  });
  const [k] = sonuc.kitaplar;
  assert.deepEqual(k.dususler, [], 'BookContent.xml htmletk/audio istemiyor — meşru salt-sayfa kitap');
  assert.equal(headCagrildi, false);
});

test('setiDenetle: Vs/dosya adı uyuşmazlığı (ÖLÇÜLEMEDİ) ayrı sınıf, düşüş sayılmaz, uzak zip\'e HİÇ gidilmez', async () => {
  const id = 44286;
  const listele = async () => ['page:ogby8'];
  const topluGetir = async () => ({
    'page:ogby8': JSON.stringify({
      type: 'webz-set', bookId: '45481', setTitle: 'English Up 8 Set', books: { book2: { assetId: String(id) } },
    }),
  });
  // Data URL'sindeki dosya adı (7) Vs (8) ile TUTMUYOR — teklifYorumla bunu OLCULEMEDI sayar.
  const getir = async () => ({ status: 200, govde: JSON.stringify({
    Success: true, Data: `https://example.invalid/Uploads/ZKitapZipH/${id}-7.zip`, Vs: 8,
  }) });
  let uzakCagrildi = false;
  const uzakGetir = async () => { uzakCagrildi = true; return { status: 200, basliklar: {}, govde: null }; };

  const sonuc = await A.setiDenetle(45481, { kvListele: listele, kvTopluGetir: topluGetir, getir, uzakGetir });
  const [k] = sonuc.kitaplar;
  assert.equal(k.olculemedi, true);
  assert.equal(uzakCagrildi, false, 'ölçülemedi durumunda uzak zip\'e HİÇ gidilmemeli');
});

test('setiDenetle: KV\'de panelId eşleşmezse anlaşılır hata (kitaplar boş, çökmez)', async () => {
  const listele = async () => [];
  const topluGetir = async () => ({});
  const sonuc = await A.setiDenetle(99999999, { kvListele: listele, kvTopluGetir: topluGetir });
  assert.match(sonuc.hata, /eşleşen set yok/);
  assert.deepEqual(sonuc.kitaplar, []);
});

// ─── raporYaz (SAF) ──────────────────────────────────────────────────────────────────────────

test('raporYaz: temiz + düşüşlü + ölçülemedi setler birlikte — tablo + üç bölüm doğru ayrışır', () => {
  const sonuclar = [
    {
      panelId: '45540', sc: '5cnam', etiket: 'English Up 6 Set',
      kitaplar: [{
        kitap: 'book1', id: '5907', vs: 10, boyut: 150000000, uzakAlt: { htmletk: 1275 },
        beklenti: { htmletkBekleniyor: true, audioBekleniyor: false }, dususler: [], ornek: null, olculemedi: false,
      }],
    },
    {
      panelId: '45479', sc: '6hl0e', etiket: 'Influence Grade 11',
      kitaplar: [{
        kitap: 'book1', id: '33575', vs: 9, boyut: 90000000, uzakAlt: { htmletk: 0 },
        beklenti: { htmletkBekleniyor: true, audioBekleniyor: false },
        dususler: ['htmletk bekleniyor (BookContent.xml) ama zip\'te 0'],
        ornek: { yol: 'htmletk/u1/index.html', url: 'https://x.invalid/Uploads/WebDijitapDosyalar/33575/htmletk/u1/index.html', status: 404 },
        olculemedi: false,
      }],
    },
    {
      panelId: '45481', sc: 'ogby8', etiket: 'English Up 8 Set',
      kitaplar: [{ kitap: 'book2', id: '44286', olculemedi: true, nedenler: ['Vs (8) zip adıyla (7) tutmuyor'] }],
    },
  ];
  const rapor = A.raporYaz(sonuclar);
  assert.match(rapor, /\| 45540 \(English Up 6 Set\) \| 5cnam \| 1 \| Temiz \| 150\.0 MB \|/);
  assert.match(rapor, /\| 45479 \(Influence Grade 11\) \| 6hl0e \| 1 \| Düşüş \(1 kitap\) \| 90\.0 MB \|/);
  assert.match(rapor, /\| 45481 \(English Up 8 Set\) \| ogby8 \| 1 \| Temiz · 1 ölçülemedi \| 0\.0 MB \|/);
  assert.match(rapor, /SET 45479 \(Influence Grade 11, sc=6hl0e\) book1 33575:.*htmletk\/u1\/index\.html → HTTP 404/);
  assert.match(rapor, /SET 45481 \(English Up 8 Set, sc=ogby8\) book2 44286: Vs \(8\) zip adıyla \(7\) tutmuyor/);
  assert.match(rapor, /En küçük temiz anahtarlı set \(0K dalgası önerisi\):\*\* 45540/);
});

test('raporYaz: hiç temiz anahtarlı set yoksa açıkça söyler', () => {
  const rapor = A.raporYaz([{
    panelId: '1', sc: 'x', etiket: 'y',
    kitaplar: [{ kitap: 'book1', id: '1', boyut: 100, dususler: ['htmletk bekleniyor (BookContent.xml) ama zip\'te 0'], ornek: null, olculemedi: false }],
  }]);
  assert.match(rapor, /Hiçbir anahtarlı set tamamen temiz çıkmadı/);
});

test('raporYaz: set seviyesinde hata satırı üretir', () => {
  const rapor = A.raporYaz([{ panelId: '1', hata: 'Web-Z KV\'de bu panelId ile eşleşen set yok', kitaplar: [] }]);
  assert.match(rapor, /HATA: Web-Z KV'de bu panelId ile eşleşen set yok/);
});

// ─── mb (SAF) ────────────────────────────────────────────────────────────────────────────────

test('mb: bayt → "X.X MB" biçimi', () => {
  assert.equal(A.mb(1000000), '1.0 MB');
  assert.equal(A.mb(0), '0.0 MB');
});
