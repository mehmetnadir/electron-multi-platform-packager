'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const fs = require('fs-extra');
const M = require('./motor-surumu');

/** Sentetik SET ağacı kurar: kök + book1/book2 + node_modules çöplüğü, hepsi motoru taşır. */
async function sentetikAgacKur(icerik = 'MOTOR-v1') {
  const kok = await fs.mkdtemp(path.join(os.tmpdir(), 'motor-surumu-'));
  await fs.writeFile(path.join(kok, M.MOTOR_DOSYA_ADI), icerik);
  await fs.ensureDir(path.join(kok, 'book1'));
  await fs.writeFile(path.join(kok, 'book1', M.MOTOR_DOSYA_ADI), icerik);
  await fs.ensureDir(path.join(kok, 'book2'));
  await fs.writeFile(path.join(kok, 'book2', M.MOTOR_DOSYA_ADI), icerik);
  // node_modules altına da aynı ada sahip bir dosya koy — taramaya GİRMEMELİ.
  await fs.ensureDir(path.join(kok, 'node_modules', 'x'));
  await fs.writeFile(path.join(kok, 'node_modules', 'x', M.MOTOR_DOSYA_ADI), 'baska-bir-sey');
  return kok;
}

function sha12(icerik) {
  return crypto.createHash('sha256').update(icerik).digest('hex').slice(0, 12);
}

test('motorDosyalariniBul: kök + her alt-kitapta bulur, node_modules ATLANIR', async () => {
  const kok = await sentetikAgacKur();
  try {
    const bulunanlar = await M.motorDosyalariniBul(kok);
    assert.deepEqual(bulunanlar, [M.MOTOR_DOSYA_ADI, `book1/${M.MOTOR_DOSYA_ADI}`, `book2/${M.MOTOR_DOSYA_ADI}`]);
  } finally {
    await fs.remove(kok);
  }
});

test('motorDamgasi: kanonik verilmezse (opts.kanonik ile enjekte) sha12/boyut/mtime dolu, durum AYNI', async () => {
  const icerik = 'MOTOR-v1';
  const kok = await sentetikAgacKur(icerik);
  try {
    const beklenenSha = sha12(icerik);
    const damgalar = await M.motorDamgasi(kok, { kanonik: { sha12: beklenenSha } });
    assert.equal(damgalar.length, 3, 'kök + 2 alt-kitap = 3 kayıt');
    for (const d of damgalar) {
      assert.equal(d.sha12, beklenenSha);
      assert.equal(d.boyut, Buffer.byteLength(icerik));
      assert.ok(typeof d.mtime === 'string' && !Number.isNaN(Date.parse(d.mtime)));
      assert.equal(d.durum, 'ayni');
      assert.equal(d.kanonikSha12, beklenenSha);
    }
  } finally {
    await fs.remove(kok);
  }
});

test('GÜVENLİK: kanonik yokken (null) durum "bilinmiyor" — sahte yeşil YOK', async () => {
  const kok = await sentetikAgacKur('MOTOR-v1');
  try {
    const damgalar = await M.motorDamgasi(kok, { kanonik: null });
    assert.ok(damgalar.length > 0);
    for (const d of damgalar) {
      assert.equal(d.durum, 'bilinmiyor');
      assert.equal(d.kanonikSha12, null);
    }
  } finally {
    await fs.remove(kok);
  }
});

test('MUTASYON: motor dosyasında bir bayt değişince sha12 değişir ve durum FARKLI olur', async () => {
  const kok = await sentetikAgacKur('MOTOR-v1');
  try {
    const kanonikSha = sha12('MOTOR-v1');
    // Kökteki motoru bir bayt bozarak "eski/farklı sürüm" simüle et.
    await fs.writeFile(path.join(kok, M.MOTOR_DOSYA_ADI), 'MOTOR-v2');
    const damgalar = await M.motorDamgasi(kok, { kanonik: { sha12: kanonikSha } });
    const kokKaydi = damgalar.find((d) => d.dosya === M.MOTOR_DOSYA_ADI);
    const altKaydi = damgalar.find((d) => d.dosya === `book1/${M.MOTOR_DOSYA_ADI}`);
    assert.notEqual(kokKaydi.sha12, kanonikSha, 'bozulan dosyanın hash\'i kanonikten farklı olmalı');
    assert.equal(kokKaydi.durum, 'farkli');
    assert.equal(kokKaydi.kanonikSha12, kanonikSha);
    // book1 dokunulmadı — hâlâ kanonikle aynı olmalı.
    assert.equal(altKaydi.durum, 'ayni');
  } finally {
    await fs.remove(kok);
  }
});

test('kanonikOku: dosya yoksa null (fırlatmaz)', async () => {
  const yol = path.join(os.tmpdir(), `olmayan-kanonik-${Date.now()}.json`);
  const sonuc = await M.kanonikOku(yol);
  assert.equal(sonuc, null);
});

test('kanonikOku: bozuk JSON null döner', async () => {
  const dosya = path.join(await fs.mkdtemp(path.join(os.tmpdir(), 'kanonik-bozuk-')), 'kanonik.json');
  await fs.writeFile(dosya, '{ bu gecerli json degil');
  const sonuc = await M.kanonikOku(dosya);
  assert.equal(sonuc, null);
});

test('kanonikOku: geçerli sha12 içeren dosya okunur', async () => {
  const dizin = await fs.mkdtemp(path.join(os.tmpdir(), 'kanonik-gecerli-'));
  const dosya = path.join(dizin, 'kanonik.json');
  await fs.writeFile(dosya, JSON.stringify({ sha12: 'abcdef012345', boyut: 10, mtime: '2026-01-01T00:00:00.000Z' }));
  const sonuc = await M.kanonikOku(dosya);
  assert.equal(sonuc.sha12, 'abcdef012345');
});

test('kanonikOku: sha12 alanı eksik/geçersizse null', async () => {
  const dizin = await fs.mkdtemp(path.join(os.tmpdir(), 'kanonik-eksik-'));
  const dosya = path.join(dizin, 'kanonik.json');
  await fs.writeFile(dosya, JSON.stringify({ boyut: 10 }));
  const sonuc = await M.kanonikOku(dosya);
  assert.equal(sonuc, null);
});

test('paketJsonDamgasi: SAF — girdi nesnesi mutasyona uğramaz, yeni alan eklenir', () => {
  const orijinal = Object.freeze({ setId: 'SET-abc', kitapSayisi: 2 });
  const damga = [{ dosya: 'x', sha12: 'aaa', durum: 'ayni' }];
  const yeni = M.paketJsonDamgasi(orijinal, damga);
  assert.equal(yeni.motorSurumu, damga);
  assert.equal(yeni.setId, 'SET-abc');
  assert.equal(orijinal.motorSurumu, undefined, 'orijinal nesneye alan eklenmemiş olmalı');
});

test('rozet: AYNI durumu', () => {
  const metin = M.rozet({ sha12: 'abcdef012345', durum: 'ayni', kanonikSha12: 'abcdef012345' });
  assert.equal(metin, 'motor: abcdef012345 (kanonikle AYNI)');
});

test('rozet: FARKLI durumu kanonik sha12\'yi de gösterir', () => {
  const metin = M.rozet({ sha12: '111111111111', durum: 'farkli', kanonikSha12: '222222222222' });
  assert.equal(metin, 'motor: 111111111111 (FARKLI: kanonik 222222222222)');
});

test('rozet: bilinmiyor durumu', () => {
  const metin = M.rozet({ sha12: 'abcdef012345', durum: 'bilinmiyor', kanonikSha12: null });
  assert.equal(metin, 'motor: abcdef012345 (bilinmiyor)');
});

test('rozet: liste verilirse her kayıt için satır üretir, boş listede "bulunamadı"', () => {
  assert.equal(M.rozet([]), 'motor: bulunamadı');
  const liste = [
    { sha12: 'aaaaaaaaaaaa', durum: 'ayni', kanonikSha12: 'aaaaaaaaaaaa' },
    { sha12: 'bbbbbbbbbbbb', durum: 'farkli', kanonikSha12: 'aaaaaaaaaaaa' },
  ];
  assert.equal(
    M.rozet(liste),
    'motor: aaaaaaaaaaaa (kanonikle AYNI); motor: bbbbbbbbbbbb (FARKLI: kanonik aaaaaaaaaaaa)',
  );
});

test('acikMi: varsayılan AÇIK, EMPP_MOTOR_SURUMU=0 kapatır', () => {
  assert.equal(M.acikMi({}), true);
  assert.equal(M.acikMi({ EMPP_MOTOR_SURUMU: '0' }), false);
  assert.equal(M.acikMi({ EMPP_MOTOR_SURUMU: '1' }), true);
});

// ---------------------------------------------------------------------------
// İKİ PARDUS ŞERİDİ (2026-09-26, kanıt E3 / T6 / D-1): ANA kopya sha12'si, senkron kanonik
// okuma (nabız + şerit denetçisi), makine-okur damga satırı.
// ---------------------------------------------------------------------------

/** Doğrulanabilir kanonik önbellek kurar: <dizin>/{43e23…js, kanonik.json}. */
async function kanonikKur(icerik = 'KANONIK-MOTOR-v2', ek = {}) {
  const dizin = await fs.mkdtemp(path.join(os.tmpdir(), 'motor-kanonik-'));
  await fs.writeFile(path.join(dizin, M.MOTOR_DOSYA_ADI), icerik);
  const json = { sha12: sha12(icerik), surum: '2026.9.12', surumler: {}, ...ek };
  await fs.writeFile(path.join(dizin, 'kanonik.json'), JSON.stringify(json));
  return { dizin, yol: path.join(dizin, 'kanonik.json'), sha12: sha12(icerik) };
}

test('anaKopyaMi: kök ve doğrudan bookN/ ANA; htmletk/etk iç kopyası ANA DEĞİL', () => {
  assert.equal(M.anaKopyaMi(M.MOTOR_DOSYA_ADI), true);
  assert.equal(M.anaKopyaMi(`book3/${M.MOTOR_DOSYA_ADI}`), true);
  assert.equal(M.anaKopyaMi(`book1/htmletk/u1/etk/${M.MOTOR_DOSYA_ADI}`), false);
  assert.equal(M.anaKopyaMi('book1/baska.js'), false);
  assert.equal(M.anaSha12([{ dosya: `book1/${M.MOTOR_DOSYA_ADI}`, sonraSha12: 'a' },
    { dosya: `book2/${M.MOTOR_DOSYA_ADI}`, sonraSha12: 'b' }]), null, 'karışık ANA → null');
  assert.equal(M.anaSha12([]), null);
});

test('T6 kod tarafı: kanonik görünürse paket.json.motorSurumu.sha12 = kanonik (ANA kopyalar)', async () => {
  const kok = await sentetikAgacKur('YAYINCI-ESKI');
  const k = await kanonikKur();
  try {
    const d = await M.motorDegistir(kok, k.yol);
    assert.equal(d.durum, 'guncel');
    assert.equal(d.sha12, k.sha12);
    const pj = JSON.parse(await fs.readFile(path.join(kok, 'paket.json'), 'utf8'));
    assert.equal(pj.motorSurumu.sha12, k.sha12);
    assert.equal(pj.motorSurumu.kanonikSha12, k.sha12);
  } finally {
    await fs.remove(kok);
    await fs.remove(k.dizin);
  }
});

test('T6 negatif: kanonik GÖRÜNMEZSE durum bilinmiyor, motor değişmez, sha12 = eski ANA motor', async () => {
  const kok = await sentetikAgacKur('YAYINCI-ESKI');
  try {
    const d = await M.motorDegistir(kok, path.join(kok, 'yok', 'kanonik.json'));
    assert.equal(d.durum, 'bilinmiyor');
    assert.equal(d.degisen, 0);
    assert.equal(d.sha12, sha12('YAYINCI-ESKI'), 'değişmemiş motorun izi pakette kalır');
    const pj = JSON.parse(await fs.readFile(path.join(kok, 'paket.json'), 'utf8'));
    assert.equal(pj.motorSurumu.durum, 'bilinmiyor');
    assert.equal(pj.motorSurumu.kanonikSha12, null);
  } finally {
    await fs.remove(kok);
  }
});

test('kanonikOzetEsz: doğrulanmış {sha12, surum}; hash tutmazsa / dosya yoksa / sürüm bozuksa null', async () => {
  const k = await kanonikKur();
  try {
    assert.deepEqual(M.kanonikOzetEsz(k.yol), { sha12: k.sha12, surum: '2026.9.12' });
    await fs.writeFile(path.join(k.dizin, M.MOTOR_DOSYA_ADI), 'BASKA-ICERIK');
    assert.equal(M.kanonikOzetEsz(k.yol), null, 'json sha12 ≠ dosya → null');
    await fs.remove(path.join(k.dizin, M.MOTOR_DOSYA_ADI));
    assert.equal(M.kanonikOzetEsz(k.yol), null, 'motor dosyası yok → null');
    assert.equal(M.kanonikOzetEsz(path.join(k.dizin, 'yok.json')), null);
  } finally {
    await fs.remove(k.dizin);
  }
  const b = await kanonikKur('X', { surum: 'eski' });
  try {
    assert.equal(M.kanonikOzetEsz(b.yol), null, 'geçersiz sürüm → null (kanonikYukle ile aynı ölçüt)');
    assert.equal(await M.kanonikYukle(b.yol), null);
  } finally {
    await fs.remove(b.dizin);
  }
});

test('damgaSatiri ↔ damgaSatiriAyristir gidiş-dönüş; null damga = kapı kapalı; son satır kazanır', () => {
  const s = M.damgaSatiri({ durum: 'guncel', sha12: '03e8af70a0f3', kanonikSha12: '03e8af70a0f3', kanonikSurum: '2026.9.12', degisen: 5 });
  assert.equal(s, 'EMPP_MOTOR durum=guncel sha12=03e8af70a0f3 kanonik=03e8af70a0f3 surum=2026.9.12 degisen=5');
  assert.equal(M.damgaSatiri(null), 'EMPP_MOTOR durum=kapali sha12=- kanonik=YOK');
  const o = M.damgaSatiriAyristir(`[io] x\n${M.damgaSatiri({ durum: 'bilinmiyor', sha12: 'f44371530000' })}\n${s}\n`);
  assert.equal(o.durum, 'guncel');
  assert.equal(o.sha12, '03e8af70a0f3');
  assert.equal(M.damgaSatiriAyristir('EMPP_MOTORX durum=a\nhiçbir şey'), null);
});

test('packagingService motor adımından sonra makine-okur damga satırını basar (Pardus betikleri okur)', async () => {
  const src = await fs.readFile(path.join(__dirname, 'packagingService.js'), 'utf8');
  assert.match(src, /console\.log\(motorSurumu\.damgaSatiri\(motorDamgasiSonucu\)\);/);
  const motorBlok = src.indexOf('motorSurumu.motorDegistir(workingPath');
  const satir = src.indexOf('motorSurumu.damgaSatiri(motorDamgasiSonucu)');
  const manifest = src.indexOf('paketManifesti.paketeUygula(workingPath');
  assert.ok(motorBlok > 0 && satir > motorBlok && satir < manifest, 'motor adımından sonra, manifestten önce');
});

test('rozetSurumuOkuEsz: eski kabuk (.main EKSİZ giriş, 45550 book4) rozeti okunur; .main\'li aynen', async () => {
  const H = (c) => c.repeat(20);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rozet-eksiz-'));
  try {
    await fs.writeFile(path.join(dir, `${H('6')}.js`), `x={336:"${H('f')}"}`);
    await fs.writeFile(path.join(dir, `${H('f')}.336.js`), 'e.exports={i8:"1.9.12.5"}');
    await fs.writeFile(path.join(dir, 'index.html'),
      `<script src="43e23fce2b7009474555a77.js"></script><script defer src="./${H('6')}.js"></script>`);
    assert.deepEqual(M.rozetSurumuOkuEsz(dir), { surum: '1.9.12.5', main: `${H('6')}.js`, parca: `${H('f')}.336.js` });
    assert.equal((await M.rozetSurumuOku(dir)).surum, '1.9.12.5');
    // .main'li giriş öncelikli (eski davranış)
    await fs.writeFile(path.join(dir, `${H('a')}.main.js`), `x={923:"${H('b')}"}`);
    await fs.writeFile(path.join(dir, `${H('b')}.923.js`), 'e.exports={i8:"1.13.14"}');
    await fs.writeFile(path.join(dir, 'index.html'),
      `<script src="./${H('6')}.js"></script><script src="./${H('a')}.main.js"></script>`);
    assert.equal(M.rozetSurumuOkuEsz(dir).surum, '1.13.14');
    // yalnız webpack parçası referansı → ana giriş YOK
    await fs.writeFile(path.join(dir, 'index.html'), `<script src="./${H('f')}.336.js"></script>`);
    assert.deepEqual(M.rozetSurumuOkuEsz(dir), { surum: null, main: null, parca: null });
    // iki eksiz aday → belirsiz, okunmaz
    await fs.writeFile(path.join(dir, 'index.html'),
      `<script src="./${H('6')}.js"></script><script src="./${H('7')}.js"></script>`);
    assert.equal(M.rozetSurumuOkuEsz(dir).surum, null);
  } finally { await fs.remove(dir); }
});

// ---------------------------------------------------------------------------
// KANCA + EŞLİK (2026-10-21, k-kanalı 2b111): kancalı 43e23 kancasız kanonikle SESSİZCE ezilmesin;
// kancalı kanonik eşlik dosyasını (katman motoru) okuyucu köküne taşısın.
// ---------------------------------------------------------------------------

const ESLIK_AD = M.ESLIK_AD_VARSAYILAN;
const KANCASIZ = 'TABAN-MOTOR-v2';
// Kancalı 43e23 = taban + kanca eki (kanca eşlik adını ve kanca nesnesini anar).
const kancali = (taban) => `${taban}\n;var __q8h=1,m="${ESLIK_AD}";`;
const ESLIK_ICERIK = 'KATMAN-MOTORU-v1';

// <tmp>/paket (kök + book1 + book2 + kitap-içi etk/ gömülü kopya, hepsi `paketMotoru`) ve
// <tmp>/kanonik (kancalıysa eşlikle). Kök, book1, book2 ANA; gömülü ANA DEĞİL.
async function kancaAlani({ paketMotoru, kanonikKancali, eslikYaz = true, eslikBildir = true }) {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'motor-kanca-'));
  const kok = path.join(tmp, 'paket');
  const gomulu = `book1/assets/73454/htmletk/u1/etk/${M.MOTOR_DOSYA_ADI}`;
  for (const d of ['', 'book1', 'book2']) {
    await fs.ensureDir(path.join(kok, d));
    await fs.writeFile(path.join(kok, d, M.MOTOR_DOSYA_ADI), paketMotoru);
  }
  await fs.ensureDir(path.dirname(path.join(kok, gomulu)));
  await fs.writeFile(path.join(kok, gomulu), paketMotoru);
  const kdir = path.join(tmp, 'kanonik');
  await fs.ensureDir(kdir);
  const kanonikIcerik = kanonikKancali ? kancali(KANCASIZ) : KANCASIZ;
  await fs.writeFile(path.join(kdir, M.MOTOR_DOSYA_ADI), kanonikIcerik);
  const json = { sha12: sha12(kanonikIcerik), surum: '2026.10.21', surumler: {} };
  if (eslikYaz) await fs.writeFile(path.join(kdir, ESLIK_AD), ESLIK_ICERIK);
  if (eslikBildir) json.eslik = [{ ad: ESLIK_AD, sha12: sha12(ESLIK_ICERIK), boyut: ESLIK_ICERIK.length }];
  await fs.writeFile(path.join(kdir, 'kanonik.json'), JSON.stringify(json));
  return { tmp, kok, gomulu, kYol: path.join(kdir, 'kanonik.json'), kdir, kanonikIcerik };
}

test('kancaVarMi: eşlik adı ya da kanca nesnesi imzadır; kancasız taban değil; ekAdlar eklenir', () => {
  assert.equal(M.kancaVarMi(Buffer.from(kancali(KANCASIZ))), true);
  assert.equal(M.kancaVarMi(`x;${ESLIK_AD}`), true);
  assert.equal(M.kancaVarMi('x;var __q8h=1'), true);
  assert.equal(M.kancaVarMi(KANCASIZ), false);
  assert.equal(M.kancaVarMi('baska-eslik.js', ['baska-eslik.js']), true);
  assert.equal(M.kancaVarMi('baska-eslik.js'), false);
});

test('eslikAdGecerli: düz .js adı; yol ayracı, motor adı, .json reddedilir', () => {
  assert.equal(M.eslikAdGecerli(ESLIK_AD), true);
  for (const kotu of ['../x.js', 'a/b.js', M.MOTOR_DOSYA_ADI, 'kanonik.json', '', null, 7]) {
    assert.equal(M.eslikAdGecerli(kotu), false, String(kotu));
  }
});

test('degistirmeKarari: kopya KANCALI + kanonik KANCASIZ → bilinmiyor/kancali; kanonik kancalıysa ya da bağlam yoksa eski', () => {
  const k = { sha12: 'aaaaaaaaaaaa', surum: '2026.10.21', surumler: {} };
  assert.deepEqual(M.degistirmeKarari('bbbbbbbbbbbb', k, { kancali: true }),
    { karar: 'bilinmiyor', kopyaSurumu: null, neden: 'kancali' });
  assert.equal(M.degistirmeKarari('bbbbbbbbbbbb', k, { kancali: false }).karar, 'eski');
  assert.equal(M.degistirmeKarari('bbbbbbbbbbbb', k).karar, 'eski', 'bağlamsız çağrı eski davranış');
  assert.equal(M.degistirmeKarari('bbbbbbbbbbbb', { ...k, kancali: true }, { kancali: true }).karar, 'eski',
    'kanonik de kancalıysa farklı kancalı kopya değiştirilir (kanca korunur)');
  assert.equal(M.degistirmeKarari('aaaaaaaaaaaa', k, { kancali: true }).karar, 'ayni');
});

test('kanonikYukle: eşlik dosyası sha12 ile doğrulanır; kancalı=true, eslikDosyalar dolu', async () => {
  const a = await kancaAlani({ paketMotoru: 'X', kanonikKancali: true });
  try {
    const k = await M.kanonikYukle(a.kYol);
    assert.equal(k.kancali, true);
    assert.equal(k.eslikDosyalar.length, 1);
    assert.equal(k.eslikDosyalar[0].ad, ESLIK_AD);
    assert.equal(k.eslikDosyalar[0].sha12, sha12(ESLIK_ICERIK));
    assert.equal(k.eslikDosyalar[0].dosya, path.join(a.kdir, ESLIK_AD));
  } finally { await fs.remove(a.tmp); }
});

test('kanonikYukle: kancasız kanonik eşliksiz geçerli (kancali=false, eslikDosyalar boş)', async () => {
  const a = await kancaAlani({ paketMotoru: 'X', kanonikKancali: false, eslikYaz: false, eslikBildir: false });
  try {
    const k = await M.kanonikYukle(a.kYol);
    assert.equal(k.kancali, false);
    assert.deepEqual(k.eslikDosyalar, []);
  } finally { await fs.remove(a.tmp); }
});

test('GÜVENLİK: kanonikYukle şüphede null — eşlik bozuk/eksik/yol geçişli/eşliksiz kancalı', async () => {
  const a = await kancaAlani({ paketMotoru: 'X', kanonikKancali: true });
  try {
    // 1) eşlik dosyası bozuldu — AYNI boyutta (boyut denetimi sha12 denetimini gizlemesin)
    await fs.writeFile(path.join(a.kdir, ESLIK_AD), 'X'.repeat(ESLIK_ICERIK.length));
    assert.equal(await M.kanonikYukle(a.kYol), null, 'eşlik sha12 tutmuyor');
    // 2) eşlik dosyası yok
    await fs.remove(path.join(a.kdir, ESLIK_AD));
    assert.equal(await M.kanonikYukle(a.kYol), null, 'eşlik dosyası yok');
    // 3) yol geçişli ad
    const j = JSON.parse(await fs.readFile(a.kYol, 'utf8'));
    await fs.writeFile(a.kYol, JSON.stringify({ ...j, eslik: [{ ad: '../kaçak.js', sha12: sha12(ESLIK_ICERIK) }] }));
    assert.equal(await M.kanonikYukle(a.kYol), null, 'ad yol ayracı içeriyor');
    // 4) eşlik dizi değil
    await fs.writeFile(a.kYol, JSON.stringify({ ...j, eslik: 'x' }));
    assert.equal(await M.kanonikYukle(a.kYol), null, 'eslik dizi değil');
    // 5) kancalı kanonik ama eşlik bildirilmemiş
    const { eslik, ...eslikSiz } = j;
    await fs.writeFile(a.kYol, JSON.stringify(eslikSiz));
    assert.equal(await M.kanonikYukle(a.kYol), null, 'eşliksiz kancalı kanonik = sessiz kapanma');
  } finally { await fs.remove(a.tmp); }
});

test('EMNİYET (21.10 bulgusu): kancalı 43e23 + kancasız kanonik → HİÇBİR kopya ezilmez, durum karışık, kapı düşer', async () => {
  const KANCALI_YDS = kancali('YDS-TABAN-6346e3d9');
  const a = await kancaAlani({ paketMotoru: KANCALI_YDS, kanonikKancali: false, eslikYaz: false, eslikBildir: false });
  try {
    const damga = await M.motorDegistir(a.kok, a.kYol);
    assert.equal(damga.degisen, 0, 'kancalı kopya değiştirilmedi');
    assert.equal(damga.kancaliKorunan, 4, 'kök + book1 + book2 + gömülü');
    assert.equal(damga.durum, 'karisik', 'sahte "guncel" YOK');
    assert.ok(damga.kopyalar.every((k) => k.karar === 'bilinmiyor' && k.neden === 'kancali'));
    for (const rel of [M.MOTOR_DOSYA_ADI, `book1/${M.MOTOR_DOSYA_ADI}`, a.gomulu]) {
      assert.equal(await fs.readFile(path.join(a.kok, rel), 'utf8'), KANCALI_YDS, rel);
    }
    assert.equal(await fs.pathExists(path.join(a.tmp, '.empp-eski')), false, 'yedek bile açılmadı');
    assert.match(M.damgaSatiri(damga), /kancali-korunan=4/);
    const kapi = await M.motorKapisi(a.kok, await M.kanonikYukle(a.kYol));
    assert.equal(kapi.gecti, false);
    assert.match(kapi.sebep, /kancalı, kanonik kancasız/);
  } finally { await fs.remove(a.tmp); }
});

test('EMNİYET kapsamı dar: KANCASIZ yabancı kopya kancasız kanonikle yine değiştirilir (eski davranış)', async () => {
  const a = await kancaAlani({ paketMotoru: 'YAYINCI-ESKI-KANCASIZ', kanonikKancali: false,
    eslikYaz: false, eslikBildir: false });
  try {
    const damga = await M.motorDegistir(a.kok, a.kYol);
    assert.equal(damga.durum, 'guncel');
    assert.equal(damga.degisen, 4);
    assert.equal(damga.kancaliKorunan, 0);
  } finally { await fs.remove(a.tmp); }
});

test('EŞLİK: kancalı kanonik → ANA kopyaların (kök, book1, book2) yanına yazılır; etk/ gömülüye YAZILMAZ', async () => {
  const a = await kancaAlani({ paketMotoru: 'YAYINCI-ESKI', kanonikKancali: true });
  try {
    const damga = await M.motorDegistir(a.kok, a.kYol);
    assert.equal(damga.durum, 'guncel');
    assert.equal(damga.degisen, 4, '4 motor kopyası kanonikle değişti');
    assert.equal(damga.eslik.eklenen, 3);
    assert.equal(damga.eslik.hata, 0);
    for (const d of ['', 'book1', 'book2']) {
      assert.equal(await fs.readFile(path.join(a.kok, d, ESLIK_AD), 'utf8'), ESLIK_ICERIK, `${d}/eşlik`);
    }
    assert.equal(await fs.pathExists(path.join(path.dirname(path.join(a.kok, a.gomulu)), ESLIK_AD)), false,
      'kitap-içi etk/ klasörüne eşlik YAZILMAZ');
    // gömülü motor yine kanonikle değişti (sürüm tutarlı kalır)
    assert.equal(await fs.readFile(path.join(a.kok, a.gomulu), 'utf8'), a.kanonikIcerik);
    const pj = JSON.parse(await fs.readFile(path.join(a.kok, 'paket.json'), 'utf8'));
    assert.equal(pj.motorSurumu.eslik.eklenen, 3);
    assert.match(M.damgaSatiri(damga), /eslik=3/);
    const kapi = await M.motorKapisi(a.kok, await M.kanonikYukle(a.kYol));
    assert.equal(kapi.gecti, true, kapi.sebep);
    assert.deepEqual(kapi.eslik.eksik, []);
  } finally { await fs.remove(a.tmp); }
});

test('EŞLİK: kancalı eski kopya (farklı kancalı soy) kancalı kanonikle değişir; eşlik gelir', async () => {
  const a = await kancaAlani({ paketMotoru: kancali('YDS-TABAN-6346e3d9'), kanonikKancali: true });
  try {
    const damga = await M.motorDegistir(a.kok, a.kYol);
    assert.equal(damga.degisen, 4);
    assert.equal(damga.kancaliKorunan, 0, 'kanonik kancalıysa kancalı kopya korunmaz, kanonikle değişir');
    assert.equal(await fs.readFile(path.join(a.kok, M.MOTOR_DOSYA_ADI), 'utf8'), a.kanonikIcerik);
    assert.equal(damga.eslik.eklenen, 3);
  } finally { await fs.remove(a.tmp); }
});

test('EŞLİK: aynı sha dokunulmaz (mtime sabit); farklı içerik ağaç DIŞINA yedeklenip değişir', async () => {
  const a = await kancaAlani({ paketMotoru: 'YAYINCI-ESKI', kanonikKancali: true });
  try {
    await M.motorDegistir(a.kok, a.kYol);
    const eYol = path.join(a.kok, ESLIK_AD);
    const mt = (await fs.stat(eYol)).mtimeMs;
    const ikinci = await M.motorDegistir(a.kok, a.kYol);
    assert.equal(ikinci.eslik.ayni, 3);
    assert.equal(ikinci.eslik.eklenen + ikinci.eslik.degisen, 0);
    assert.equal((await fs.stat(eYol)).mtimeMs, mt, 'eşlik yeniden yazılmadı');
    // yayıncının eski/farklı eşliği
    await fs.writeFile(path.join(a.kok, 'book1', ESLIK_AD), 'ESKI-KATMAN');
    const ucuncu = await M.motorDegistir(a.kok, a.kYol);
    assert.equal(ucuncu.eslik.degisen, 1);
    assert.equal(await fs.readFile(path.join(a.kok, 'book1', ESLIK_AD), 'utf8'), ESLIK_ICERIK);
    const yedek = ucuncu.eslik.kayitlar.find((k) => k.karar === 'degisti').yedek;
    assert.equal(await fs.readFile(yedek, 'utf8'), 'ESKI-KATMAN', 'eski eşlik silinmedi, taşındı');
    assert.equal(yedek.startsWith(path.join(a.tmp, '.empp-eski')), true, 'yedek ağaç dışında');
    assert.equal(await fs.pathExists(path.join(a.kok, '.empp-eski')), false);
  } finally { await fs.remove(a.tmp); }
});

test('KAPI: eşlik eksik ya da farklıysa düşer (motor kendisi kanonikle aynı olsa bile)', async () => {
  const a = await kancaAlani({ paketMotoru: 'YAYINCI-ESKI', kanonikKancali: true });
  try {
    await M.motorDegistir(a.kok, a.kYol);
    const k = await M.kanonikYukle(a.kYol);
    await fs.remove(path.join(a.kok, 'book1', ESLIK_AD));
    await fs.writeFile(path.join(a.kok, 'book2', ESLIK_AD), 'FARKLI');
    const kapi = await M.motorKapisi(a.kok, k);
    assert.equal(kapi.gecti, false);
    assert.deepEqual(kapi.eslik.eksik.map((e) => `${e.dosya}:${e.durum}`).sort(),
      [`book1/${ESLIK_AD}:yok`, `book2/${ESLIK_AD}:farkli`]);
    assert.match(kapi.sebep, /2 eşlik dosyası eksik\/farklı/);
    assert.ok(kapi.kopyalar.every((c) => c.karar === 'ayni'), 'motor sha12\'leri tamam, kapıyı eşlik düşürdü');
  } finally { await fs.remove(a.tmp); }
});

test('EŞLİK hata yolu: kaynak eşlik okunamazsa kayıt hata, durum karışık, ağaçta yarım dosya KALMAZ', async () => {
  const a = await kancaAlani({ paketMotoru: 'YAYINCI-ESKI', kanonikKancali: true });
  try {
    const k = await M.kanonikYukle(a.kYol);
    k.eslikDosyalar[0].dosya = path.join(a.tmp, 'yok', 'kaynak.js'); // yükleme sonrası kaynak kayboldu
    const damga = await M.motorDegistir(a.kok, a.kYol, { kanonik: k });
    assert.equal(damga.eslik.hata, 3);
    assert.equal(damga.durum, 'karisik');
    assert.equal(await fs.pathExists(path.join(a.kok, ESLIK_AD)), false);
    assert.equal(await fs.pathExists(path.join(a.kok, `${ESLIK_AD}.empp-gecici`)), false);
  } finally { await fs.remove(a.tmp); }
});

test('damgaSatiri: eslik ve kancali-korunan yalnız varsa basılır; ayrıştırıcı okur', () => {
  const s = M.damgaSatiri({ durum: 'guncel', sha12: 'a', kanonikSha12: 'a', kanonikSurum: '2026.10.21',
    degisen: 2, eslik: { eklenen: 2, degisen: 1 }, kancaliKorunan: 0 });
  assert.equal(s, 'EMPP_MOTOR durum=guncel sha12=a kanonik=a surum=2026.10.21 degisen=2 eslik=3');
  const o = M.damgaSatiriAyristir(M.damgaSatiri({ durum: 'karisik', kancaliKorunan: 4 }));
  assert.equal(o['kancali-korunan'], '4');
  assert.equal(o.durum, 'karisik');
});

test('kanonikOzetEsz: eşlik doğrulanır (imza = motor+eşlik); eşlik bozuksa ya da eşliksiz kancalıysa null (kanonikYukle ile aynı ölçüt)', async () => {
  const a = await kancaAlani({ paketMotoru: 'X', kanonikKancali: true });
  try {
    const o = M.kanonikOzetEsz(a.kYol);
    assert.equal(o.sha12, sha12(a.kanonikIcerik));
    assert.equal(o.surum, '2026.10.21');
    assert.deepEqual(o.eslik, [sha12(ESLIK_ICERIK)]);
    assert.equal(o.imza, `${o.sha12}+${sha12(ESLIK_ICERIK)}`);
    assert.equal((await M.kanonikYukle(a.kYol)).sha12, o.sha12);
    assert.equal(M.kanonikDogrulaEsz(a.kYol).kancali, true);

    await fs.writeFile(path.join(a.kdir, ESLIK_AD), 'BOZULDU');
    assert.equal(M.kanonikOzetEsz(a.kYol), null, 'eşlik sha12 tutmaz → null (nabız/ProBook "doğrulandı" demez)');
    assert.equal(await M.kanonikYukle(a.kYol), null);

    await fs.remove(path.join(a.kdir, ESLIK_AD));
    assert.equal(M.kanonikOzetEsz(a.kYol), null, 'eşlik dosyası yok → null');

    await fs.writeFile(path.join(a.kdir, ESLIK_AD), ESLIK_ICERIK);
    const j = JSON.parse(await fs.readFile(a.kYol, 'utf8'));
    delete j.eslik;
    await fs.writeFile(a.kYol, JSON.stringify(j));
    assert.equal(M.kanonikOzetEsz(a.kYol), null, 'kancalı motor eşliksiz bildirildi → null');
  } finally { await fs.remove(a.tmp); }
});

test('kanonikOzetEsz: kancasız eşliksiz kanonik eski biçimde döner ({sha12, surum}; eslik/imza alanı YOK)', async () => {
  const a = await kancaAlani({ paketMotoru: 'X', kanonikKancali: false, eslikYaz: false, eslikBildir: false });
  try {
    assert.deepEqual(M.kanonikOzetEsz(a.kYol), { sha12: sha12(a.kanonikIcerik), surum: '2026.10.21' });
  } finally { await fs.remove(a.tmp); }
});

test('TEK KANONİK (K155): kancalı kanonik varken kaynaktaki kancalı ve kancasız her kopya kanonikle değişir; surumler\'de YÜKSEK olan korunur', async () => {
  const YENI = kancali('SONRAKI-DERLEME');
  for (const [ad, paketMotoru, beklenenKarar] of [
    ['kancasız yabancı', 'YAYINCI-ESKI', 'degisti'],
    ['kancalı yabancı (başka taban + kanca)', kancali('BASKA-TABAN'), 'degisti'],
    ['surumler\'de yüksek sürüm', YENI, 'yeni'],
  ]) {
    const a = await kancaAlani({ paketMotoru, kanonikKancali: true });
    try {
      const j = JSON.parse(await fs.readFile(a.kYol, 'utf8'));
      j.surumler = { [sha12(YENI)]: '2026.11.5' };
      await fs.writeFile(a.kYol, JSON.stringify(j));
      const damga = await M.motorDegistir(a.kok, a.kYol);
      const kopyaKararlari = [...new Set(damga.kopyalar.map((k) => k.karar))];
      assert.deepEqual(kopyaKararlari, [beklenenKarar], ad);
      assert.equal(damga.durum, 'guncel', ad);
      const kapi = await M.motorKapisi(a.kok, await M.kanonikYukle(a.kYol));
      assert.equal(kapi.gecti, true, `${ad}: ${kapi.sebep}`);
      const ana = await fs.readFile(path.join(a.kok, M.MOTOR_DOSYA_ADI), 'utf8');
      assert.equal(ana, beklenenKarar === 'yeni' ? YENI : a.kanonikIcerik, ad);
    } finally { await fs.remove(a.tmp); }
  }
});

test('paketJsonaDamgaYaz: yazım ATOMİK (geçici ad + rename) — yarım paket.json hiçbir okuyucuya görünmez, iz kalmaz', async () => {
  const kok = await fs.mkdtemp(path.join(os.tmpdir(), 'motor-pj-atomik-'));
  const hedef = path.join(kok, 'paket.json');
  await fs.writeFile(hedef, JSON.stringify({ eski: 1 }));
  const yazilan = [];
  const orijinal = fs.writeFile;
  fs.writeFile = async (yol, ...a) => { yazilan.push(String(yol)); return orijinal.call(fs, yol, ...a); };
  try {
    await M.paketJsonaDamgaYaz(kok, { durum: 'guncel', sha12: 'a'.repeat(12) });
  } finally { fs.writeFile = orijinal; }
  assert.ok(yazilan.length > 0 && yazilan.every((y) => y !== hedef), `nihai ada doğrudan yazılmamalı: ${yazilan}`);
  const j = JSON.parse(await fs.readFile(hedef, 'utf8'));
  assert.equal(j.eski, 1, 'diğer alanlar korunur');
  assert.equal(j.motorSurumu.durum, 'guncel');
  assert.deepEqual((await fs.readdir(kok)).sort(), ['paket.json'], 'geçici dosya kalmadı');
  await fs.remove(kok);
});
