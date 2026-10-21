'use strict';

/**
 * WEB-Z v2 derle modülü — düzen, dışlama, üzerine yazma reddi, pages2X var/yok. Fikstür zip'ler
 * ile (İmpark'a, R2'ye, panele istek GİTMEZ; her şey os.tmpdir() altında).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const D = require('./derle');
const K = require('./kaynak');

const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');
const tmp = (ad) => fs.mkdtempSync(path.join(os.tmpdir(), `webzv2-derle-${ad}-`));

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

/** ZKitapZipH içeriği: kökte data/pages/thumbs/htmletk/audio + _yedek + imKeys.dll (dışlama testi). */
function zkitapZipKur(id, { dislaEkle = false } = {}) {
  const d = tmp('zkitap');
  yaz(d, 'data/BookContent.xml', `<bc id="${id}"/>`);
  yaz(d, 'pages/1.png', `sayfa-${id}-1`);
  yaz(d, 'pages/2.png', `sayfa-${id}-2`);
  yaz(d, 'thumbs/1.jpg', `thumb-${id}-1`);
  yaz(d, 'thumbs/2.jpg', `thumb-${id}-2`);
  yaz(d, 'htmletk/u1/a.html', 'etk');
  yaz(d, 'audio/1.mp3', 'ses');
  if (dislaEkle) {
    yaz(d, '_yedek/eski.zip', 'eski-arsiv-artigi');
    yaz(d, 'imKeys.dll', 'ANAHTAR-SIZDIRILMAMALI');
  }
  return zipla(d, path.join(tmp('zkitapzip'), `${id}.zip`));
}

/** Adım-1 manifesti (kaynak.js'in ürettiği ŞEKİLDE) — gerçek indirmeden, elle üretilmiş. */
function adim1ManifestiYaz({
  manifestKok, setId, setSurum, kitaplar,
}) {
  const dizin = path.join(manifestKok, String(setId));
  fs.mkdirSync(dizin, { recursive: true });
  const dosya = path.join(dizin, `${setSurum}.json`);
  fs.writeFileSync(dosya, JSON.stringify({
    set_id: String(setId), setSurum, kaynak: 'ZKitapZipH', set: true, kitaplar, gectiTumu: kitaplar.every((k) => k.gecti),
  }));
  return dosya;
}

// ─── dosyaManifestiOzet (SAF) ────────────────────────────────────────────────────────────────

test('dosyaManifestiOzet: toplam nesne + toplam boyut', () => {
  const ozet = D.dosyaManifestiOzet([{ yol: 'a', boyut: 10, md5: 'x' }, { yol: 'b', boyut: 25, md5: 'y' }]);
  assert.deepEqual(ozet, { toplamNesne: 2, toplamBoyut: 35 });
});

test('dosyaManifestiOzet: boş liste → sıfır', () => {
  assert.deepEqual(D.dosyaManifestiOzet([]), { toplamNesne: 0, toplamBoyut: 0 });
  assert.deepEqual(D.dosyaManifestiOzet(undefined), { toplamNesne: 0, toplamBoyut: 0 });
});

// ─── pages2XUrl (SAF) ────────────────────────────────────────────────────────────────────────

test('pages2XUrl: origin ZKitapZipH URL\'inden türetilir', () => {
  const u = D.pages2XUrl('https://akillitahta.ydspublishing.com/Uploads/ZKitapZipH/58237-14.zip', 58237, 3);
  assert.equal(u, 'https://akillitahta.ydspublishing.com/Uploads/WebDijitapDosyalar/58237/pages2X/3.png');
});

// ─── pages2XIsle ─────────────────────────────────────────────────────────────────────────────

test('pages2XIsle: HEAD 200 değilse varMi=false, dosya yazılmaz', async () => {
  const hedefKitapKok = tmp('p2x-yok');
  const r = await D.pages2XIsle({
    url: 'https://x.invalid/Uploads/ZKitapZipH/1-1.zip', id: 1, sayfaSayisi: 3, hedefKitapKok,
    headGetir: async () => ({ status: 404 }), sayfaGetir: async () => { throw new Error('çağrılmamalıydı'); },
  });
  assert.equal(r.varMi, false);
  assert.deepEqual(r.dosyalar, []);
  assert.equal(fs.existsSync(path.join(hedefKitapKok, 'pages2X')), false);
});

test('pages2XIsle: var → sayfa sayısı kadar indirir + yazar', async () => {
  const hedefKitapKok = tmp('p2x-var');
  const icerikler = { 1: 'p2x-1', 2: 'p2x-2', 3: 'p2x-3' };
  const r = await D.pages2XIsle({
    url: 'https://x.invalid/Uploads/ZKitapZipH/1-1.zip', id: 1, sayfaSayisi: 3, hedefKitapKok,
    headGetir: async () => ({ status: 200 }),
    sayfaGetir: async (u) => {
      const n = Number(/pages2X\/(\d+)\.png$/.exec(u)[1]);
      return { status: 200, veri: Buffer.from(icerikler[n]) };
    },
  });
  assert.equal(r.varMi, true);
  assert.equal(r.dosyalar.length, 3);
  assert.deepEqual(r.dosyalar.map((d) => d.yol), ['pages2X/1.png', 'pages2X/2.png', 'pages2X/3.png']);
  assert.equal(fs.readFileSync(path.join(hedefKitapKok, 'pages2X', '2.png'), 'utf8'), 'p2x-2');
  assert.equal(r.dosyalar[0].md5, md5(Buffer.from('p2x-1')));
});

test('pages2XIsle: ortada bir sayfa eksikse orada durur (sessiz eksik yok)', async () => {
  const hedefKitapKok = tmp('p2x-eksik');
  const r = await D.pages2XIsle({
    url: 'https://x.invalid/Uploads/ZKitapZipH/1-1.zip', id: 1, sayfaSayisi: 5, hedefKitapKok,
    headGetir: async () => ({ status: 200 }),
    sayfaGetir: async (u) => {
      const n = Number(/pages2X\/(\d+)\.png$/.exec(u)[1]);
      if (n >= 3) return { status: 404, veri: null };
      return { status: 200, veri: Buffer.from(`p-${n}`) };
    },
  });
  assert.equal(r.varMi, true);
  assert.equal(r.dosyalar.length, 2, 'yalnız 1 ve 2 gerçekten indi');
});

// ─── derleSet: düzen + dışlama + üzerine yazma reddi ─────────────────────────────────────────

test('derleSet: düzen <cikti>/webz/<set>/<setSurum>/<id>/**, dışlama uygulanır, MANIFEST yazılır', async () => {
  const setId = '77001-set';
  const manifestKok = tmp('manifest');
  const onbellek = tmp('onbellek');
  const cikti = tmp('cikti');
  const zip = zkitapZipKur(77001, { dislaEkle: true });

  adim1ManifestiYaz({
    manifestKok,
    setId,
    setSurum: 'deadbeef0001',
    kitaplar: [{
      kitap: 'book1', kok: 'book1/', id: '77001', vs: 5,
      url: 'https://x.invalid/Uploads/ZKitapZipH/77001-5.zip', md5: 'irrelevant', boyut: 999,
      sayfa: 2, thumbs: 2, kimlik_md5: 'irrelevant', gecti: true, nedenler: [],
    }],
  });

  const indir = async (url, hedef) => { fs.mkdirSync(path.dirname(hedef), { recursive: true }); fs.copyFileSync(zip, hedef); };
  const sonuc = await D.derleSet(setId, {
    cikti, manifestKok, onbellek, indir,
    headGetir: async () => ({ status: 404 }), // pages2X yok
    log: () => {},
  });

  const hedefKok = path.join(cikti, 'webz', setId, 'deadbeef0001');
  assert.equal(sonuc.hedefKok, hedefKok);
  assert.equal(sonuc.hepsiTamam, true);
  assert.equal(fs.existsSync(path.join(hedefKok, '77001', 'data', 'BookContent.xml')), true);
  assert.equal(fs.existsSync(path.join(hedefKok, '77001', 'pages', '1.png')), true);
  assert.equal(fs.readFileSync(path.join(hedefKok, '77001', 'pages', '1.png'), 'utf8'), 'sayfa-77001-1');

  // Dışlananlar YAZILMADI
  assert.equal(fs.existsSync(path.join(hedefKok, '77001', '_yedek')), false, '_ önekli dizin yazılmadı');
  assert.equal(fs.existsSync(path.join(hedefKok, '77001', 'imKeys.dll')), false, 'anahtar dosyası yazılmadı');

  // Yerel dosya manifesti
  const manifest = JSON.parse(fs.readFileSync(path.join(hedefKok, 'MANIFEST.json'), 'utf8'));
  assert.equal(manifest.setSurum, 'deadbeef0001');
  assert.equal(manifest.toplamNesne, 7, 'data+2 pages+2 thumbs+htmletk+audio = 7 (dışlananlar hariç)');
  assert.ok(manifest.toplamBoyut > 0);
  assert.equal(manifest.kitaplar[0].pages2X, false);
  assert.ok(manifest.kitaplar[0].dosyalar.every((d) => d.yol.startsWith('77001/')));
});

test('derleSet: A1 GEÇMEYEN kitap atlanır, içerik YAZILMAZ, neden raporlanır', async () => {
  const setId = '77002-set';
  const manifestKok = tmp('manifest');
  const cikti = tmp('cikti');

  adim1ManifestiYaz({
    manifestKok,
    setId,
    setSurum: 'deadbeef0002',
    kitaplar: [{
      kitap: 'book1', kok: 'book1/', id: '77002', gecti: false,
      nedenler: ['kimlik: kapak thumbs/1.jpg md5 farklı', 'alt ağaç düşüşü: htmletk 5 → 0'],
    }],
  });

  let indirCagrildi = false;
  const sonuc = await D.derleSet(setId, {
    cikti, manifestKok, indir: async () => { indirCagrildi = true; }, log: () => {},
  });

  assert.equal(indirCagrildi, false, 'A1 geçmeyen kitap için ZİP HİÇ İNDİRİLMEZ');
  assert.equal(sonuc.hepsiTamam, false);
  const [k] = sonuc.kitaplar;
  assert.equal(k.atlandi, true);
  assert.match(k.neden, /A1 GEÇMEDİ/);
  assert.match(k.neden, /kimlik/);
  assert.equal(fs.existsSync(path.join(cikti, 'webz', setId, 'deadbeef0002', '77002')), false);
});

test('derleSet: aynı sürüm öneki zaten varsa ÜZERİNE YAZMAZ, hata fırlatır', async () => {
  const setId = '77003-set';
  const manifestKok = tmp('manifest');
  const cikti = tmp('cikti');
  const hedefKok = path.join(cikti, 'webz', setId, 'deadbeef0003');
  fs.mkdirSync(hedefKok, { recursive: true });
  fs.writeFileSync(path.join(hedefKok, 'onceden-vardi.txt'), 'DOKUNMA');

  adim1ManifestiYaz({
    manifestKok,
    setId,
    setSurum: 'deadbeef0003',
    kitaplar: [{
      kitap: 'book1', id: '77003', vs: 1, url: 'https://x.invalid/Uploads/ZKitapZipH/77003-1.zip',
      gecti: true, nedenler: [], sayfa: 1, thumbs: 1,
    }],
  });

  await assert.rejects(
    () => D.derleSet(setId, { cikti, manifestKok, log: () => {} }),
    /ZATEN VAR, üzerine YAZILMAZ/,
  );
  // Var olan dosya DOKUNULMAMIŞ
  assert.equal(fs.readFileSync(path.join(hedefKok, 'onceden-vardi.txt'), 'utf8'), 'DOKUNMA');
  const icerik = fs.readdirSync(hedefKok);
  assert.deepEqual(icerik, ['onceden-vardi.txt'], 'başka hiçbir şey yazılmadı');
});

test('derleSet: setSürüm taşımayan (kısmi/başarısız) manifest ile başlatılmaz', async () => {
  const setId = '77004-set';
  const manifestKok = tmp('manifest');
  adim1ManifestiYaz({
    manifestKok, setId, setSurum: null, kitaplar: [{ kitap: 'book1', id: '77004', gecti: false, nedenler: ['x'] }],
  });
  // setSurum: null → dosya adı 'null.json' olur; adim1ManifestiYaz bunu farklı isimlendirsin diye
  // burada doğrudan enSonGercekManifestiOku çağrısını taklit ediyoruz: setSurum alanı boş JSON.
  const dizin = path.join(manifestKok, setId);
  fs.writeFileSync(path.join(dizin, 'ozel.json'), JSON.stringify({ set_id: setId, setSurum: null, kitaplar: [] }));
  await assert.rejects(
    () => D.derleSet(setId, { manifestKok, manifestYolu: path.join(dizin, 'ozel.json'), log: () => {} }),
    /setSürüm taşımıyor/,
  );
});

test('derleSet: --manifest ile açık dosya verilirse manifestKok\'tan ARAMA yapılmaz', async () => {
  const setId = '77005-set';
  const cikti = tmp('cikti');
  const disaridakiManifestYolu = path.join(tmp('disarida'), 'ozel-manifest.json');
  fs.writeFileSync(disaridakiManifestYolu, JSON.stringify({
    set_id: setId,
    setSurum: 'deadbeef0005',
    kaynak: 'ZKitapZipH',
    kitaplar: [{ kitap: 'book1', id: '77005', gecti: false, nedenler: ['test'] }],
  }));
  const sonuc = await D.derleSet(setId, { cikti, manifestYolu: disaridakiManifestYolu, log: () => {} });
  assert.equal(sonuc.setSurum, 'deadbeef0005');
});

// ─── enSonGercekManifestiOku ─────────────────────────────────────────────────────────────────

test('enSonGercekManifestiOku: kuru-*.json dosyaları elenir, yalnız gerçek manifest okunur', async () => {
  const manifestKok = tmp('manifest');
  const setId = '77006-set';
  const dizin = path.join(manifestKok, setId);
  fs.mkdirSync(dizin, { recursive: true });
  fs.writeFileSync(path.join(dizin, 'kuru-1000.json'), JSON.stringify({ setSurum: null, kuru: true }));
  fs.writeFileSync(path.join(dizin, 'gercek0001.json'), JSON.stringify({ setSurum: 'gercek0001', kitaplar: [] }));
  const m = await D.enSonGercekManifestiOku(setId, manifestKok);
  assert.equal(m.setSurum, 'gercek0001');
});

test('enSonGercekManifestiOku: hiç GERÇEK manifest yoksa (yalnız kuru) anlaşılır hata verir', async () => {
  const manifestKok = tmp('manifest');
  const setId = '77007-set';
  const dizin = path.join(manifestKok, setId);
  fs.mkdirSync(dizin, { recursive: true });
  // kaynak.js'in ürettiği gerçek şekil: kuru koşuda Vs bilinirse setSürüm de hesaplanır ve dosya
  // adı `kuru-` ÖNEKİ ALMAZ — ayırt edici İÇERİKTEKİ `kuru:true` bayrağıdır, ad DEĞİL.
  fs.writeFileSync(path.join(dizin, 'a1b2c3d4e5f6.json'), JSON.stringify({ setSurum: 'a1b2c3d4e5f6', kuru: true }));
  await assert.rejects(() => D.enSonGercekManifestiOku(setId, manifestKok), /GERÇEK \(kuru olmayan\)/);
});

test('enSonGercekManifestiOku: kuru manifest DOSYA ADIYLA gerçekten ayrılamaz — İÇERİKTEKİ '
  + "kuru bayrağına bakılır (setSürüm bilinen kuru koşu 'kuru-' öneki ALMAZ)", async () => {
  const manifestKok = tmp('manifest');
  const setId = '77008-set';
  const dizin = path.join(manifestKok, setId);
  fs.mkdirSync(dizin, { recursive: true });
  // Daha YENİ ama KURU (setSürüm biliniyor diye normal ad almış) — okunmamalı.
  fs.writeFileSync(path.join(dizin, 'yenikuru0001.json'), JSON.stringify({ setSurum: 'yenikuru0001', kuru: true, kitaplar: [] }));
  // Daha ESKİ ama GERÇEK — bu döner.
  const eskiYol = path.join(dizin, 'eskigercek01.json');
  fs.writeFileSync(eskiYol, JSON.stringify({ setSurum: 'eskigercek01', kitaplar: [{ id: '1', gecti: true }] }));
  fs.utimesSync(eskiYol, new Date(Date.now() - 60000), new Date(Date.now() - 60000));

  const m = await D.enSonGercekManifestiOku(setId, manifestKok);
  assert.equal(m.setSurum, 'eskigercek01', 'kuru olan (daha yeni) ATLANDI, gerçek (daha eski) döndü');
});

test('enSonGercekManifestiOku: SET dizini hiç yoksa anlaşılır hata verir', async () => {
  await assert.rejects(
    () => D.enSonGercekManifestiOku('yok-boyle-set', tmp('bos')),
    /adım-1 manifesti bulunamadı/,
  );
});
