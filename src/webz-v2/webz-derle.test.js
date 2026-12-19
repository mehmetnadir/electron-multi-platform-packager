'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const W = require('./webz-derle');

const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');

function zipKur(dosyalar) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'webz-derle-'));
  const kok = path.join(d, 'icerik');
  for (const [rel, icerik] of Object.entries(dosyalar)) {
    fs.mkdirSync(path.dirname(path.join(kok, rel)), { recursive: true });
    fs.writeFileSync(path.join(kok, rel), icerik);
  }
  const cikti = path.join(d, 'kitap.zip');
  execFileSync('zip', ['-q', '-r', '-X', cikti, '.'], { cwd: kok });
  return cikti;
}

function kitap({ sayfa = 3, degisen = {}, ek = {} } = {}) {
  const f = {
    'data/BookContent.xml': '<book id="9001"/>',
    'thumbs/1.jpg': 'kapak-1',
    'audio/1.mp3': 'ses',
    'htmletk/u1/index.html': '<html></html>',
    'imKeys.dll': 'ANAHTAR',
    'storage.im': 'LISANS',
    '_yedek/eski.txt': 'yedek',
    ...ek,
  };
  for (let i = 1; i <= sayfa; i++) {
    f[`pages/${i}.png`] = `sayfa-${i}`;
    if (i > 1) f[`thumbs/${i}.jpg`] = `kucuk-${i}`;
  }
  return { ...f, ...degisen };
}

/** Bellek içi R2: S3 anlamı (ETag = md5), yazma sırası kaydı, isteğe bağlı sessiz kayıp. */
function sahteR2({ kayip = null } = {}) {
  const nesneler = new Map();
  const yazimlar = [];
  return {
    nesneler, yazimlar,
    async koy(anahtar, veri, { icerikTuru } = {}) {
      assert.ok(anahtar.startsWith('webz/'));
      yazimlar.push(anahtar);
      const etag = md5(veri);
      if (kayip && kayip(anahtar)) return etag;
      nesneler.set(anahtar, { veri: Buffer.from(veri), etag, icerikTuru });
      return etag;
    },
    async kopyala(kaynak, hedef) {
      const n = nesneler.get(kaynak);
      if (!n) throw new Error(`kopya kaynağı yok: ${kaynak}`);
      yazimlar.push(hedef);
      nesneler.set(hedef, { ...n });
      return n.etag;
    },
    async al(anahtar) { const n = nesneler.get(anahtar); return n ? n.veri : null; },
    async listele(onek, { ayrac } = {}) {
      const liste = [...nesneler.keys()].filter((k) => k.startsWith(onek)).sort();
      if (!ayrac) {
        return { nesneler: liste.map((k) => ({ anahtar: k, boyut: nesneler.get(k).veri.length, etag: nesneler.get(k).etag })), onekler: [] };
      }
      const onekler = [...new Set(liste.map((k) => k.slice(onek.length)).filter((r) => r.includes(ayrac))
        .map((r) => onek + r.slice(0, r.indexOf(ayrac) + 1)))];
      return { nesneler: [], onekler };
    },
  };
}

const ORTAK = { yay: 'yds', assetId: '9001', originKok: 'https://o.invalid/Uploads/WebDijitapDosyalar/9001/' };

function originFetch(dosyalar) {
  return async (url) => {
    const yol = decodeURIComponent(new URL(url).pathname.replace('/Uploads/WebDijitapDosyalar/9001/', ''));
    return yol in dosyalar ? Buffer.from(dosyalar[yol]) : null;
  };
}

// ─── Saf kurallar ─────────────────────────────────────────────────────────────

test('zidVeOnek: biçim ve sıkı denetim', () => {
  assert.deepEqual(W.zidVeOnek({ yay: 'yds', assetId: '72378', vs: 29 }), { zid: '72378-29', onek: 'webz/yds/72378/72378-29' });
  for (const k of [{ yay: '../x', assetId: 1, vs: 1 }, { yay: 'yds', assetId: '7a', vs: 1 }, { yay: 'yds', assetId: 1, vs: 0 }, { yay: 'YDS', assetId: 1, vs: 1 }]) {
    assert.throws(() => W.zidVeOnek(k));
  }
});

test('girdileriSec: anahtar kanalı, _ önekli kök ve dizinler dışarıda; güvensiz ad bütün zip\'i reddeder', () => {
  const g = (ad) => [ad, { ad, crc: 1, boyut: 1, bayrak: 0, dizin: ad.endsWith('/') }];
  const secilen = W.girdileriSec(new Map([
    g('pages/1.png'), g('imKeys.dll'), g('x/storage.im'), g('_yedek/a'), g('_surum.json'), g('json/'), g('data/BookContent.xml'),
  ])).map((x) => x.ad);
  assert.deepEqual(secilen, ['data/BookContent.xml', 'pages/1.png']);
  assert.throws(() => W.girdileriSec(new Map([g('../kacak.txt')])), /güvensiz/);
  assert.throws(() => W.girdileriSec(new Map([['a', { ad: 'a', bayrak: 1, dizin: false }]])), /şifreli/);
});

test('a1Kapisi: BookContent, sayfa = küçük resim, alt ağaç düşüşü', () => {
  const tam = ['data/BookContent.xml', 'pages/1.png', 'pages/2.png', 'thumbs/1.jpg', 'thumbs/2.jpg', 'audio/1.mp3'];
  assert.equal(W.a1Kapisi({ yollar: tam }).gecti, true);
  assert.match(W.a1Kapisi({ yollar: tam.slice(1) }).nedenler.join(), /BookContent/);
  assert.match(W.a1Kapisi({ yollar: tam.filter((y) => y !== 'thumbs/2.jpg') }).nedenler.join(), /sayfa 2 ≠ küçük resim 1/);
  const d = W.a1Kapisi({ yollar: tam.filter((y) => y !== 'audio/1.mp3'), oncekiSayilar: { audio: 1, pages: 2 } });
  assert.match(d.nedenler.join(), /alt ağaç düşüşü: audio 1 → 0/);
});

test('a1Kapisi: numarasız artık dosya sayılmaz (GUID jpg, Thumbs.db, eski .swf sayfa)', () => {
  const tam = ['data/BookContent.xml', 'pages/1.jpg', 'pages/2.jpg', 'thumbs/1.jpg', 'thumbs/2.jpg'];
  const artikli = [...tam, 'thumbs/0a789349-8022-49bb-a931-e6b195bc655b.jpg', 'thumbs/Thumbs.db',
    'pages/1.swf', 'pages/2.swf'];
  const k = W.a1Kapisi({ yollar: artikli });
  assert.deepEqual(k.sayfa, { pages: 2, thumbs: 2 });
  assert.equal(k.gecti, true);
  assert.match(W.a1Kapisi({ yollar: [...artikli.filter((y) => y !== 'thumbs/2.jpg')] }).nedenler.join(),
    /sayfa 2 ≠ küçük resim 1/);
});

test('kimlikKarari: önceki sürüm ya da origin; ikisi de tutmazsa red', () => {
  const z = md5('kapak');
  assert.equal(W.kimlikKarari({ zipMd5: z, oncekiMd5_12: z.slice(0, 12) }).gecti, true);
  assert.equal(W.kimlikKarari({ zipMd5: z, oncekiMd5_12: 'ffffffffffff', originMd5: z }).gecti, true);
  assert.equal(W.kimlikKarari({ zipMd5: z, oncekiMd5_12: 'ffffffffffff', originMd5: md5('baska') }).gecti, false);
  assert.equal(W.kimlikKarari({ zipMd5: z }).gecti, false);
  assert.equal(W.kimlikKarari({ zipMd5: null, originMd5: z }).gecti, false);
});

test('kimlikKarari: originsiz yokken tabansız red', () => {
  const z = md5('kapak');
  assert.equal(W.kimlikKarari({ zipMd5: z, originsiz: null }).gecti, false);
  assert.equal(W.kimlikKarari({ zipMd5: z, originsiz: '' }).gecti, false);
});

test('kimlikKarari: originsiz + taban yok → geçer, açıklama nedende', () => {
  const r = W.kimlikKarari({ zipMd5: md5('kapak'), originsiz: 'İmpark API zip' });
  assert.equal(r.gecti, true);
  assert.equal(r.neden, 'originsiz: İmpark API zip (Nadir 19.12)');
});

test('kimlikKarari: originsiz + taban farklı → red', () => {
  const z = md5('kapak');
  assert.equal(W.kimlikKarari({ zipMd5: z, oncekiMd5_12: 'ffffffffffff', originsiz: 'x' }).gecti, false);
  assert.equal(W.kimlikKarari({ zipMd5: z, originMd5: md5('baska'), originsiz: 'x' }).gecti, false);
});

test('kimlikKarari: originsiz + zipMd5 yok → red', () => {
  assert.equal(W.kimlikKarari({ zipMd5: null, originsiz: 'x' }).gecti, false);
});

test('oncekiZidSec: yalnız küçük Vs, büyükten küçüğe, başka kitap yok', () => {
  const o = ['webz/yds/9001/9001-3/', 'webz/yds/9001/9001-10/', 'webz/yds/9001/9001-12/', 'webz/yds/9001/90011-2/', 'webz/yds/9001/x/'];
  assert.deepEqual(W.oncekiZidSec(o, '9001', 12), ['9001-10', '9001-3']);
});

test('a3Kapisi: eksik, fazla, boyut/ETag uyuşmazlığı; meta adları sayılmaz', () => {
  const on = 'webz/y/1/1-2';
  const beklenen = { a: { boyut: 1, md5: 'aa'.repeat(16) }, b: { boyut: 2, md5_12: 'bbbbbbbbbbbb' } };
  const liste = [
    { anahtar: `${on}/a`, boyut: 1, etag: 'aa'.repeat(16) },
    { anahtar: `${on}/b`, boyut: 2, etag: `bbbbbbbbbbbb${'0'.repeat(20)}` },
    { anahtar: `${on}/_surum.json`, boyut: 9, etag: 'x' },
  ];
  assert.equal(W.a3Kapisi(beklenen, liste, on).gecti, true);
  assert.deepEqual(W.a3Kapisi(beklenen, liste.slice(1), on).eksik, ['a']);
  assert.deepEqual(W.a3Kapisi(beklenen, [...liste, { anahtar: `${on}/c`, boyut: 1, etag: 'c' }], on).fazla, ['c']);
  assert.deepEqual(W.a3Kapisi(beklenen, [{ ...liste[0], etag: 'ff' }, liste[1]], on).uyusmaz, ['a']);
});

test('zipAdresiCoz: SMB yolu ve URL\'den id, Vs ve origin kökü', () => {
  assert.deepEqual(
    W.zipAdresiCoz('/Users/n/Impark/Storage7/vhosts/akillitahta.ydspublishing.com/httpdocs/Uploads/ZKitapZipH/72380-16.zip'),
    { assetId: '72380', vs: 16, originKok: 'https://akillitahta.ydspublishing.com/Uploads/WebDijitapDosyalar/72380/' },
  );
  assert.equal(W.zipAdresiCoz('https://h.example/Uploads/ZKitapZipH/1-2.zip').originKok, 'https://h.example/Uploads/WebDijitapDosyalar/1/');
  assert.equal(W.zipAdresiCoz('/x/m-72380-15.zip').vs, 15);
  assert.throws(() => W.zipAdresiCoz('/x/72380.zip'), /<ID>-<Vs>/);
});

test('icerikTuru: Worker tablosuyla aynı; bilinmeyen octet-stream', () => {
  assert.equal(W.icerikTuru('data/BookContent.xml'), 'application/xml; charset=utf-8');
  assert.equal(W.icerikTuru('pages/1.PNG'), 'image/png');
  assert.equal(W.icerikTuru('pages/1_enc'), 'application/octet-stream');
});

// ─── Uçtan uca (gerçek zip + bellek içi R2) ────────────────────────────────────

test('ilk derleme: dışlananlar yok, meta EN SON, md5 ve tür doğru; ikinci koşu imza aynı → DUR', async () => {
  const f = kitap();
  const r2 = sahteR2();
  const kaynak = W.yerelKaynak(zipKur(f));
  const s = await W.derle({ ...ORTAK, vs: 1, kaynak, r2, originGetir: originFetch(f) });
  assert.equal(s.durum, 'yazildi');
  assert.equal(s.dosya, 9);
  assert.equal(s.koy, 9);
  assert.equal(s.kopya, 0);
  assert.deepEqual(r2.yazimlar.slice(-3), ['_dosyalar.json', '_zip.json', '_surum.json'].map((m) => `webz/yds/9001/9001-1/${m}`));
  for (const k of r2.nesneler.keys()) assert.doesNotMatch(k, /imKeys|storage\.im|_yedek/);
  const dosyalar = JSON.parse(r2.nesneler.get('webz/yds/9001/9001-1/_dosyalar.json').veri);
  assert.equal(dosyalar['pages/2.png'], md5('sayfa-2').slice(0, 12));
  assert.equal(r2.nesneler.get('webz/yds/9001/9001-1/data/BookContent.xml').icerikTuru, 'application/xml; charset=utf-8');
  assert.equal(s.a2.gecti, true);
  const surum = JSON.parse(r2.nesneler.get('webz/yds/9001/9001-1/_surum.json').veri);
  assert.equal(surum.kapilar.a3.gecti, true);
  assert.equal(surum.hash, md5(r2.nesneler.get('webz/yds/9001/9001-1/_dosyalar.json').veri).slice(0, 12));

  const once = r2.yazimlar.length;
  const t = await W.derle({ ...ORTAK, vs: 1, kaynak, r2, originGetir: originFetch(f) });
  assert.equal(t.durum, 'atlandi');
  assert.equal(r2.yazimlar.length, once);
});

test('artımlı: yalnız değişen dosya okunur ve yüklenir, kalanı R2 içinde kopyalanır', async () => {
  const r2 = sahteR2();
  const f1 = kitap();
  await W.derle({ ...ORTAK, vs: 1, kaynak: W.yerelKaynak(zipKur(f1)), r2, originGetir: originFetch(f1) });
  const f2 = kitap({ degisen: { 'pages/2.png': 'sayfa-2-yeni' } });
  const k2 = W.yerelKaynak(zipKur(f2));
  const okunan = [];
  const izli = { ...k2, oku: async (g) => { okunan.push(g.ad); return k2.oku(g); } };
  const s = await W.derle({ ...ORTAK, vs: 2, kaynak: izli, r2, originGetir: originFetch(f2) });
  assert.equal(s.durum, 'yazildi');
  assert.equal(s.onceki, '9001-1');
  assert.equal(s.koy, 1);
  assert.equal(s.kopya, 8);
  assert.deepEqual(okunan.filter((a) => a !== 'thumbs/1.jpg'), ['pages/2.png']);
  const d2 = JSON.parse(r2.nesneler.get('webz/yds/9001/9001-2/_dosyalar.json').veri);
  assert.equal(d2['pages/2.png'], md5('sayfa-2-yeni').slice(0, 12));
  assert.equal(d2['pages/1.png'], md5('sayfa-1').slice(0, 12));
  assert.equal(r2.nesneler.get('webz/yds/9001/9001-2/pages/1.png').veri.toString(), 'sayfa-1');
});

test('aynı zid farklı içerik: değişmez önek ezilmez', async () => {
  const r2 = sahteR2();
  const f = kitap();
  await W.derle({ ...ORTAK, vs: 1, kaynak: W.yerelKaynak(zipKur(f)), r2, originGetir: originFetch(f) });
  const f2 = kitap({ degisen: { 'pages/1.png': 'baska' } });
  await assert.rejects(W.derle({ ...ORTAK, vs: 1, kaynak: W.yerelKaynak(zipKur(f2)), r2, originGetir: originFetch(f2) }), /aynı zid farklı içerik/);
});

test('kimlik tutmaz (başka kitabın içeriği): hiçbir şey yazılmaz', async () => {
  const r2 = sahteR2();
  const f1 = kitap();
  await W.derle({ ...ORTAK, vs: 1, kaynak: W.yerelKaynak(zipKur(f1)), r2, originGetir: originFetch(f1) });
  const yabanci = kitap({ degisen: { 'thumbs/1.jpg': 'baska-kitap-kapagi' } });
  const once = r2.yazimlar.length;
  const s = await W.derle({ ...ORTAK, vs: 2, kaynak: W.yerelKaynak(zipKur(yabanci)), r2, originGetir: originFetch(f1) });
  assert.equal(s.durum, 'reddedildi');
  assert.equal(s.kimlik.gecti, false);
  assert.equal(r2.yazimlar.length, once);
});

test('A1 alt ağaç düşüşü: ses dosyası kaybolan sürüm yazılmaz', async () => {
  const r2 = sahteR2();
  const f1 = kitap();
  await W.derle({ ...ORTAK, vs: 1, kaynak: W.yerelKaynak(zipKur(f1)), r2, originGetir: originFetch(f1) });
  const f2 = kitap();
  delete f2['audio/1.mp3'];
  const s = await W.derle({ ...ORTAK, vs: 2, kaynak: W.yerelKaynak(zipKur(f2)), r2, originGetir: originFetch(f2) });
  assert.equal(s.durum, 'reddedildi');
  assert.match(s.a1.nedenler.join(), /audio 1 → 0/);
});

test('A3: sessizce kaybolan PUT meta yazımını durdurur', async () => {
  const r2 = sahteR2({ kayip: (k) => k.endsWith('pages/3.png') });
  const f = kitap();
  const s = await W.derle({ ...ORTAK, vs: 1, kaynak: W.yerelKaynak(zipKur(f)), r2, originGetir: originFetch(f) });
  assert.equal(s.durum, 'a3-gecmedi');
  assert.deepEqual(s.a3.eksik, ['pages/3.png']);
  assert.equal(r2.nesneler.has('webz/yds/9001/9001-1/_surum.json'), false);
});

test('yarım önek: zaten yazılmış nesne yeniden yüklenmez', async () => {
  const f = kitap();
  const r2 = sahteR2({ kayip: (k) => k.endsWith('pages/3.png') });
  const kaynak = W.yerelKaynak(zipKur(f));
  await W.derle({ ...ORTAK, vs: 1, kaynak, r2, originGetir: originFetch(f) });
  const temiz = sahteR2();
  for (const [k, v] of r2.nesneler) temiz.nesneler.set(k, v);
  const s = await W.derle({ ...ORTAK, vs: 1, kaynak, r2: temiz, originGetir: originFetch(f) });
  assert.equal(s.durum, 'yazildi');
  assert.equal(s.atlanan, 8);
  assert.equal(s.yazilan, 1);
  assert.deepEqual(temiz.yazimlar.filter((k) => !k.includes('/_')), ['webz/yds/9001/9001-1/pages/3.png']);
});

test('kuru: plan döner, hiçbir şey yazılmaz', async () => {
  const r2 = sahteR2();
  const f = kitap();
  const s = await W.derle({ ...ORTAK, vs: 1, kaynak: W.yerelKaynak(zipKur(f)), r2, originGetir: originFetch(f), kuru: true });
  assert.equal(s.durum, 'kuru');
  assert.equal(s.koy, 9);
  assert.equal(r2.yazimlar.length, 0);
});

test('A2: origin farkı kayda düşer, yazım yine tamamlanır (karar işaretçinindir)', async () => {
  const r2 = sahteR2();
  const f = kitap();
  const origin = { ...f, 'data/BookContent.xml': '<book id="9001" eski="1"/>' };
  const s = await W.derle({ ...ORTAK, vs: 1, kaynak: W.yerelKaynak(zipKur(f)), r2, originGetir: originFetch(origin) });
  assert.equal(s.durum, 'yazildi');
  assert.equal(s.a2.gecti, false);
  assert.deepEqual(s.a2.farkli, ['data/BookContent.xml']);
  const surum = JSON.parse(r2.nesneler.get('webz/yds/9001/9001-1/_surum.json').veri);
  assert.equal(surum.kapilar.a2.gecti, false);
});

test('uzakKaynak (HTTP Range) yerel okumayla bayt-eşit', async () => {
  const zip = zipKur(kitap());
  const tum = fs.readFileSync(zip);
  const getir = async (url, { yontem = 'GET', araligi } = {}) => {
    if (yontem === 'HEAD') return { status: 200, basliklar: { 'content-length': String(tum.length) }, govde: null };
    const [, a, b] = araligi.match(/bytes=(\d+)-(\d+)/);
    return { status: 206, basliklar: {}, govde: tum.subarray(Number(a), Number(b) + 1) };
  };
  const u = W.uzakKaynak('https://h.invalid/Uploads/ZKitapZipH/9001-1.zip', { getir });
  const y = W.yerelKaynak(zip);
  const du = W.girdileriSec(await u.dizin());
  const dy = W.girdileriSec(await y.dizin());
  assert.deepEqual(du.map((g) => g.ad), dy.map((g) => g.ad));
  for (const g of du) assert.equal(md5(await u.oku(g)), md5(await y.oku(dy.find((x) => x.ad === g.ad))));
});

test('eşzamanlılık: kopya esKopya (varsayılan 32), PUT es ile sınırlı; aşama süreleri sonuçta ve _surum.json\'da', async () => {
  const sayfa = 40;
  const r2 = sahteR2();
  const f1 = kitap({ sayfa });
  await W.derle({ ...ORTAK, vs: 1, kaynak: W.yerelKaynak(zipKur(f1)), r2, originGetir: originFetch(f1) });
  // Artımlı koşu: 1 değişen dosya + çok sayıda kopya. Eşzamanlı açık iş sayısı ölçülür.
  const f2 = kitap({ sayfa, degisen: { 'pages/2.png': 'yeni' } });
  let acik = 0;
  let enCokKopya = 0;
  const yavas = {
    ...r2,
    async kopyala(k, h) {
      acik++; enCokKopya = Math.max(enCokKopya, acik);
      await new Promise((r) => setTimeout(r, 5));
      try { return await r2.kopyala(k, h); } finally { acik--; }
    },
  };
  const s = await W.derle({ ...ORTAK, vs: 2, kaynak: W.yerelKaynak(zipKur(f2)), r2: yavas, originGetir: originFetch(f2) });
  assert.equal(s.durum, 'yazildi');
  assert.ok(s.kopya >= 70, `kopya ${s.kopya}`);
  assert.equal(enCokKopya, 32);
  for (const a of ['dizin', 'onceki', 'a1Kimlik', 'varOlan', 'kopya', 'koy', 'a3', 'a2', 'meta']) {
    assert.equal(typeof s.sureler[a], 'number', a);
  }
  const surum = JSON.parse(r2.nesneler.get('webz/yds/9001/9001-2/_surum.json').veri);
  assert.equal(typeof surum.sureler.kopya, 'number');
  // es verilirse kopya da açıkça verilen esKopya ile sınırlanır.
  const r3 = sahteR2();
  await W.derle({ ...ORTAK, vs: 1, kaynak: W.yerelKaynak(zipKur(f1)), r2: r3, originGetir: originFetch(f1) });
  acik = 0; enCokKopya = 0;
  const yavas3 = { ...r3, async kopyala(k, h) { acik++; enCokKopya = Math.max(enCokKopya, acik); await new Promise((r) => setTimeout(r, 5)); try { return await r3.kopyala(k, h); } finally { acik--; } } };
  await W.derle({ ...ORTAK, vs: 2, kaynak: W.yerelKaynak(zipKur(f2)), r2: yavas3, originGetir: originFetch(f2), esKopya: 4 });
  assert.equal(enCokKopya, 4);
});

// ─── A2: gizli dosya süzgeci ve --a2-yenile ───────────────────────────────────────────────

test('a2Ornekleri: gizli ve artık dosyalar örneklenmez', () => {
  const yollar = [
    'thumbs/1.jpg', 'data/BookContent.xml', 'pages/1.png', 'audio/1.mp3', '.DS_Store', 'htmletk/u1/.DS_Store',
    '__MACOSX/x', 'pages/__MACOSX/y', 'a/Thumbs.DB', 'b/desktop.INI', 'htmletk/u1/index.html',
  ];
  for (let i = 0; i < 30; i++) yollar.push(`x/${i}.js`, `x/.g${i}`, `__MACOSX/m${i}`);
  const o = W.a2Ornekleri(yollar);
  for (const y of o) assert.doesNotMatch(y, /(^|\/)\.|__MACOSX|thumbs\.db|desktop\.ini/i, y);
  assert.ok(o.includes('htmletk/u1/index.html'));
  assert.equal(o.length, 5 + 4);
});

async function a2KirmiziKur() {
  const f = kitap();
  const r2 = sahteR2();
  const kaynak = W.yerelKaynak(zipKur(f));
  const eksik = { ...f };
  delete eksik['data/BookContent.xml'];
  const s = await W.derle({ ...ORTAK, vs: 1, kaynak, r2, originGetir: originFetch(eksik) });
  assert.equal(s.a2.gecti, false);
  return { f, r2, kaynak };
}

test('a2Yenile: A2 red + aynı imza → yalnız _surum.json yeniden yazılır, içerik yazma 0', async () => {
  const { f, r2, kaynak } = await a2KirmiziKur();
  const onek = 'webz/yds/9001/9001-1';
  const once = JSON.parse(r2.nesneler.get(`${onek}/_surum.json`).veri);
  const n = r2.yazimlar.length;
  const s = await W.derle({ ...ORTAK, vs: 1, kaynak, r2, originGetir: originFetch(f), a2Yenile: true });
  assert.equal(s.durum, 'a2-yenilendi');
  assert.equal(s.a2.gecti, true);
  assert.deepEqual(r2.yazimlar.slice(n), [`${onek}/_surum.json`]);
  const son = JSON.parse(r2.nesneler.get(`${onek}/_surum.json`).veri);
  assert.equal(son.kapilar.a2.gecti, true);
  assert.ok(son.a2Yenilendi);
  const { kapilar: ka, a2Yenilendi, ...digerSon } = son;
  const { kapilar: kb, ...digerOnce } = once;
  assert.deepEqual(digerSon, digerOnce);
  assert.deepEqual({ ...ka, a2: null }, { ...kb, a2: null });
});

test('a2Yenile: A2 zaten geçtiyse atlandi, hiç yazma yok', async () => {
  const f = kitap();
  const r2 = sahteR2();
  const kaynak = W.yerelKaynak(zipKur(f));
  await W.derle({ ...ORTAK, vs: 1, kaynak, r2, originGetir: originFetch(f) });
  const n = r2.yazimlar.length;
  const s = await W.derle({ ...ORTAK, vs: 1, kaynak, r2, originGetir: originFetch(f), a2Yenile: true });
  assert.equal(s.durum, 'atlandi');
  assert.equal(r2.yazimlar.length, n);
});

test('a2Yenile bayraksız: A2 red olsa da atlandi', async () => {
  const { f, r2, kaynak } = await a2KirmiziKur();
  const n = r2.yazimlar.length;
  const s = await W.derle({ ...ORTAK, vs: 1, kaynak, r2, originGetir: originFetch(f) });
  assert.equal(s.durum, 'atlandi');
  assert.equal(r2.yazimlar.length, n);
});

// ─── originsiz A2 ─────────────────────────────────────────────────────────────────────────

async function originsizDerle(originGetir, originsiz) {
  const f = kitap();
  const r2 = sahteR2();
  const s = await W.derle({ ...ORTAK, vs: 1, kaynak: W.yerelKaynak(zipKur(f)), r2, originGetir, originsiz });
  return s;
}

test('originsiz A2: hepsi okunamadı → geçer, örnekler kayıtta', async () => {
  const s = await originsizDerle(async () => null, 'web kopyası yok');
  assert.equal(s.durum, 'yazildi');
  assert.equal(s.a2.gecti, true);
  assert.equal(s.a2.neden, 'originsiz: web kopyası yok');
  assert.ok(s.a2.ornek.length > 0);
  assert.equal(s.a2.okunamadi.length, s.a2.ornek.length);
});

test('originsiz A2: biri farklı → red', async () => {
  const f = kitap();
  const ham = originFetch(f);
  const s = await originsizDerle(async (u) => (u.includes('BookContent') ? Buffer.from('FARKLI') : null), 'x');
  assert.equal(s.a2.gecti, false);
  assert.equal(s.a2.farkli.length, 1);
  assert.ok(ham);
});

test('originsiz A2: karışık (kısmı okundu) → red', async () => {
  const f = kitap();
  const ham = originFetch(f);
  const s = await originsizDerle(async (u) => (u.includes('BookContent') ? ham(u) : null), 'x');
  assert.equal(s.a2.gecti, false);
  assert.equal(s.a2.esit, 1);
});

test('originsiz yok: yalnız kapak okunur, öteki örnekler okunamadı → A2 red', async () => {
  const f = kitap();
  const r2 = sahteR2();
  const s = await W.derle({ ...ORTAK, vs: 1, kaynak: W.yerelKaynak(zipKur(f)), r2, originGetir: async (u) => (u.includes('thumbs/1.jpg') ? Buffer.from(f['thumbs/1.jpg']) : null),
  });
  assert.equal(s.a2.gecti, false);
});

// ─── --kucuk-resim-uretildi ───────────────────────────────────────────────────────────────

test('kucukResimUretildi: kimlik pages/1 ile, thumbs/ A2\'da örneklenmez, _surum alanı', async () => {
  const f = kitap({ sayfa: 12 });
  const r2 = sahteR2();
  const sorgu = [];
  const ham = originFetch(f);
  const origin = async (u) => { sorgu.push(decodeURIComponent(new URL(u).pathname)); return ham(u); };
  // origin'de küçük resimler yok (biz ürettik)
  const originThumbsiz = async (u) => (u.includes('/thumbs/') ? (sorgu.push(u), null) : origin(u));
  const s = await W.derle({
    ...ORTAK, vs: 1, kaynak: W.yerelKaynak(zipKur(f)), r2, originGetir: originThumbsiz, kucukResimUretildi: true,
  });
  assert.equal(s.durum, 'yazildi');
  assert.equal(s.kimlik.gecti, true);
  assert.equal(s.kimlik.neden, 'origin ağacıyla eşit (pages/1.png; küçük resim üretildi)');
  assert.equal(s.a2.gecti, true);
  assert.ok(s.a2.ornek.length > 0);
  assert.ok(!s.a2.ornek.some((y) => y.startsWith('thumbs/')), s.a2.ornek.join());
  assert.ok(!sorgu.some((u) => u.includes('thumbs')));
  assert.equal(s.a2.ornek.length, 4 + 4);
  const surum = JSON.parse(r2.nesneler.get('webz/yds/9001/9001-1/_surum.json').veri);
  assert.equal(surum.kucukResimUretildi, true);
});

test('kucukResimUretildi: pages/1 origin ile farklıysa RED', async () => {
  const f = kitap();
  const r2 = sahteR2();
  const bozuk = originFetch({ ...f, 'pages/1.png': 'baska-sayfa' });
  const s = await W.derle({
    ...ORTAK, vs: 1, kaynak: W.yerelKaynak(zipKur(f)), r2, originGetir: bozuk, kucukResimUretildi: true,
  });
  assert.equal(s.durum, 'reddedildi');
  assert.equal(s.kimlik.gecti, false);
  assert.match(s.kimlik.neden, /pages\/1\.png ne önceki sürümle ne origin/);
});

test('kucukResimUretildi yokken: kimlik thumbs/1.jpg, A2 thumbs örnekler, _surum alanı yok', async () => {
  const f = kitap();
  const r2 = sahteR2();
  const s = await W.derle({ ...ORTAK, vs: 1, kaynak: W.yerelKaynak(zipKur(f)), r2, originGetir: originFetch(f) });
  assert.equal(s.kimlik.neden, 'origin ağacıyla eşit');
  assert.ok(s.a2.ornek.includes('thumbs/1.jpg'));
  const surum = JSON.parse(r2.nesneler.get('webz/yds/9001/9001-1/_surum.json').veri);
  assert.equal('kucukResimUretildi' in surum, false);
});

test('ilkSayfaYolu ve a2Ornekleri thumbsYok', () => {
  assert.equal(W.ilkSayfaYolu(['pages/10.jpg', 'pages/2.png', 'pages/x.png', 'thumbs/1.jpg']), 'pages/2.png');
  assert.equal(W.ilkSayfaYolu(['data/a']), null);
  const y = ['thumbs/1.jpg', 'thumbs/2.jpg', 'data/BookContent.xml', 'pages/1.png', 'a.js', 'b.js', 'c.js', 'd.js', 'e.js'];
  assert.ok(!W.a2Ornekleri(y, { thumbsYok: true }).some((x) => x.startsWith('thumbs/')));
  assert.ok(W.a2Ornekleri(y).includes('thumbs/1.jpg'));
});
