'use strict';

/**
 * uzak-zip.js — sahte `getir` (HTTP olmadan) ile EOCD/merkezi dizin ayrıştırma + Range güvenlik
 * testleri. Gerçek bir zip (`zip` cli) belleğe okunup elle dilimlenerek sunucu taklit edilir —
 * gerçek ZIP bayt düzeni üzerinde test (uydurma buffer değil). Ağa istek GİTMEZ.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const U = require('./uzak-zip');

const tmp = (ad) => fs.mkdtempSync(path.join(os.tmpdir(), `uzak-zip-${ad}-`));

function yaz(kok, rel, icerik) {
  const p = path.join(kok, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, icerik);
}

function ornekZipOlustur() {
  const d = tmp('kaynak');
  yaz(d, 'data/BookContent.xml', '<bc/>');
  yaz(d, 'pages/1.png', 'sayfa-1-icerigi-biraz-daha-uzun-olsun');
  yaz(d, 'pages/2.png', 'sayfa-2');
  yaz(d, 'thumbs/1.jpg', 'thumb-1');
  yaz(d, 'thumbs/2.jpg', 'thumb-2');
  yaz(d, 'htmletk/u1/a.html', '<html></html>');
  const cikti = path.join(tmp('ciktizip'), 'ornek.zip');
  fs.mkdirSync(path.dirname(cikti), { recursive: true });
  execFileSync('zip', ['-q', '-r', '-X', cikti, '.'], { cwd: d });
  return fs.readFileSync(cikti);
}

/** Bellekteki zip buffer'ını sunucu gibi taklit eden `getir`. */
function sahteSunucu(buf, { rangeYoksay = false } = {}) {
  return async (url, { yontem, araligi } = {}) => {
    if (yontem === 'HEAD') {
      return { status: 200, basliklar: { 'content-length': String(buf.length) }, govde: null };
    }
    if (!araligi) throw new Error('test: Range beklenmiyordu');
    const m = /^bytes=(\d+)-(\d+)$/.exec(araligi);
    const start = Number(m[1]);
    const end = Number(m[2]);
    if (rangeYoksay) {
      // Sunucu Range'i yok sayıp TAM gövdeyi 200 ile döndürüyor gibi davran.
      return { status: 200, basliklar: { 'content-length': String(buf.length) }, govde: buf };
    }
    const dilim = buf.subarray(start, end + 1);
    return {
      status: 206,
      basliklar: { 'content-range': `bytes ${start}-${end}/${buf.length}` },
      govde: dilim,
    };
  };
}

// ─── uçtan uca: gerçek zip bayt düzeni üzerinde ──────────────────────────────────────────────

test('uzakZipDizini: gerçek zip üzerinde tam girdi listesini indirmeden çıkarır', async () => {
  const buf = ornekZipOlustur();
  const getir = sahteSunucu(buf);
  const dizin = await U.uzakZipDizini('https://x.invalid/ornek.zip', { getir });

  const adlar = [...dizin.keys()].filter((a) => !dizin.get(a).dizin).sort();
  assert.deepEqual(adlar, [
    'data/BookContent.xml', 'htmletk/u1/a.html', 'pages/1.png', 'pages/2.png',
    'thumbs/1.jpg', 'thumbs/2.jpg',
  ]);

  const g = dizin.get('pages/1.png');
  assert.equal(g.boyut, Buffer.byteLength('sayfa-1-icerigi-biraz-daha-uzun-olsun'));
  assert.equal(g.dizin, false);
});

test('uzakZipDizini: iki Range GET + bir HEAD ötesinde ekstra istek atmaz (kaç kez çağrıldığını say)', async () => {
  const buf = ornekZipOlustur();
  let cagriSayisi = 0;
  const gercekGetir = sahteSunucu(buf);
  const sayanGetir = async (...a) => { cagriSayisi += 1; return gercekGetir(...a); };
  await U.uzakZipDizini('https://x.invalid/ornek.zip', { getir: sayanGetir });
  assert.equal(cagriSayisi, 3, '1 HEAD (boyut) + 1 Range (kuyruk/EOCD) + 1 Range (merkezi dizin)');
});

// ─── Range güvenliği — tam indirmeye asla düşülmez ───────────────────────────────────────────

test('araligiOku: sunucu 206 dönmezse (Range yok sayılıp 200 tam gövde) FIRLAR, tam gövde OKUNMAZ', async () => {
  const buf = ornekZipOlustur();
  const getir = sahteSunucu(buf, { rangeYoksay: true });
  await assert.rejects(
    () => U.araligiOku('https://x.invalid/ornek.zip', 0, 100, { getir }),
    /Range desteklenmiyor.*206.*tam indirme YAPILMADI/s,
  );
});

test('uzakZipDizini: sunucu Range\'i yok sayarsa TÜM işlem güvenli şekilde düşer (indirme değil hata)', async () => {
  const buf = ornekZipOlustur();
  const getir = sahteSunucu(buf, { rangeYoksay: true });
  await assert.rejects(() => U.uzakZipDizini('https://x.invalid/ornek.zip', { getir }));
});

test('uzakBoyutOgren: HEAD 200 değilse FIRLAR', async () => {
  const getir = async () => ({ status: 404, basliklar: {}, govde: null });
  await assert.rejects(() => U.uzakBoyutOgren('https://x.invalid/yok.zip', { getir }), /HEAD 404/);
});

test('uzakBoyutOgren: content-length okunamazsa FIRLAR', async () => {
  const getir = async () => ({ status: 200, basliklar: {}, govde: null });
  await assert.rejects(
    () => U.uzakBoyutOgren('https://x.invalid/x.zip', { getir }),
    /content-length okunamadı/,
  );
});

test('araligiOku: dönen gövde boyutu istenenle tutmuyorsa FIRLAR', async () => {
  const getir = async () => ({ status: 206, basliklar: {}, govde: Buffer.from('kısa') });
  await assert.rejects(
    () => U.araligiOku('https://x.invalid/x.zip', 0, 999, { getir }),
    /Range boyutu tutmuyor/,
  );
});

// ─── EOCD / bozuk zip ─────────────────────────────────────────────────────────────────────────

test('eocdCoz: EOCD imzası yoksa (zip değil) anlaşılır hata verir', async () => {
  const buf = Buffer.alloc(100); // sıfırlarla dolu, EOCD imzası yok
  const getir = sahteSunucu(buf);
  await assert.rejects(() => U.eocdCoz('https://x.invalid/x', buf.length, { getir }), /merkez dizin sonu yok/);
});

// ─── cdAyristir (SAF — elle üretilmiş minimal merkezi dizin) ─────────────────────────────────

test('cdAyristir: tek girdili elle üretilmiş merkezi dizini doğru ayrıştırır', () => {
  const ad = 'a.txt';
  const cd = Buffer.alloc(46 + ad.length);
  cd.writeUInt32LE(0x02014b50, 0); // imza
  cd.writeUInt16LE(0, 8); // bayrak
  cd.writeUInt16LE(0, 10); // yöntem (stored)
  cd.writeUInt32LE(0xdeadbeef >>> 0, 16); // crc
  cd.writeUInt32LE(5, 20); // sıkışık boyut
  cd.writeUInt32LE(5, 24); // açık boyut
  cd.writeUInt16LE(ad.length, 28); // ad boyu
  cd.writeUInt16LE(0, 30); // ek boyu
  cd.writeUInt16LE(0, 32); // yorum boyu
  cd.writeUInt32LE(0, 42); // yerel ofset
  cd.write(ad, 46, 'utf8');

  const girdiler = U.cdAyristir(cd, 1);
  assert.equal(girdiler.size, 1);
  const g = girdiler.get('a.txt');
  assert.equal(g.boyut, 5);
  assert.equal(g.sikisik, 5);
  assert.equal(g.yontem, 0);
  assert.equal(g.dizin, false);
  assert.equal(g.crc, 0xdeadbeef >>> 0);
});

test('cdAyristir: dizin girdisi (ad "/" ile biter) dizin:true işaretlenir', () => {
  const ad = 'klasor/';
  const cd = Buffer.alloc(46 + ad.length);
  cd.writeUInt32LE(0x02014b50, 0);
  cd.writeUInt16LE(ad.length, 28);
  cd.write(ad, 46, 'utf8');
  const girdiler = U.cdAyristir(cd, 1);
  assert.equal(girdiler.get('klasor/').dizin, true);
});

test('cdAyristir: imza bozuksa anlaşılır hata verir', () => {
  const cd = Buffer.alloc(46);
  cd.writeUInt32LE(0x12345678, 0); // yanlış imza
  assert.throws(() => U.cdAyristir(cd, 1), /merkez dizini bozuk/);
});
