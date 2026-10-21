'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const os = require('os');
const fs = require('fs-extra');
const M = require('../src/packaging/motor-surumu');
const { cikisKodu, olc, asarCikar } = require('./motor-kapisi');

const r = (m, md, k, kd) => ({ kapi: { gecti: m }, damgaTutarli: md, kabuk: { gecti: k }, kabukDamgaTutarli: kd });

test('cikisKodu: motor/kabuk ayrımı', () => {
  assert.equal(cikisKodu(r(true, true, true, true)), 0);
  assert.equal(cikisKodu(r(false, true, true, true)), 1);
  assert.equal(cikisKodu(r(true, true, false, true)), 3);
  assert.equal(cikisKodu(r(true, true, true, false)), 3, 'damga eksikse kabuk düşer');
  assert.equal(cikisKodu(r(false, false, false, false)), 4);
  assert.equal(cikisKodu(r(null, false, true, true)), 2);
  assert.equal(cikisKodu(r(true, true, null, true)), 2);
});

// ---------------------------------------------------------------------------
// EŞLİK DENETİMİ (21.10): kancalı kanonikte katman motoru her ANA kopyanın yanında olmalı.
// ---------------------------------------------------------------------------
const ESLIK_AD = M.ESLIK_AD_VARSAYILAN;
const KANONIK_ICERIK = `TABAN\n;var __q8h=1,m="${ESLIK_AD}";`;
const ESLIK_ICERIK = 'KATMAN-MOTORU-v1';

async function alanKur() {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'motor-kapisi-test-'));
  const kdir = path.join(tmp, 'kanonik');
  await fs.ensureDir(kdir);
  await fs.writeFile(path.join(kdir, M.MOTOR_DOSYA_ADI), KANONIK_ICERIK);
  await fs.writeFile(path.join(kdir, ESLIK_AD), ESLIK_ICERIK);
  await fs.writeFile(path.join(kdir, 'kanonik.json'), JSON.stringify({
    sha12: M.sha12Hesapla(KANONIK_ICERIK), surum: '2026.10.21', surumler: {},
    eslik: [{ ad: ESLIK_AD, sha12: M.sha12Hesapla(ESLIK_ICERIK), boyut: ESLIK_ICERIK.length }],
  }));
  const paket = path.join(tmp, 'paket');
  await fs.ensureDir(path.join(paket, 'book1'));
  await fs.writeFile(path.join(paket, 'book1', M.MOTOR_DOSYA_ADI), KANONIK_ICERIK);
  return { tmp, paket, motor: path.join(kdir, 'kanonik.json'), kabuk: path.join(tmp, 'kabuk-yok.json') };
}

test('olc: eşlik yoksa motor kapısı DÜŞER; eşlik konunca GEÇER (kanonik motor aynı kalsa bile)', async () => {
  const a = await alanKur();
  try {
    const yollar = { motor: a.motor, kabuk: a.kabuk };
    const once = await olc(a.paket, yollar);
    assert.equal(once.kapi.gecti, false);
    assert.deepEqual(once.kapi.eslik.eksik, [{ dosya: `book1/${ESLIK_AD}`, durum: 'yok' }]);
    await fs.writeFile(path.join(a.paket, 'book1', ESLIK_AD), ESLIK_ICERIK);
    const sonra = await olc(a.paket, yollar);
    assert.equal(sonra.kapi.gecti, true, sonra.kapi.sebep);
    assert.deepEqual(sonra.kapi.eslik.eksik, []);
  } finally { await fs.remove(a.tmp); }
});

test('olc: kancalı kopya + kancasız kanonik → kapı düşer (neden kancali), kanonik yoksa gecti=null', async () => {
  const a = await alanKur();
  try {
    // kanonik kancasız yap: eslik kaydını ve kanca ekini kaldır
    const kancasiz = 'TABAN-KANCASIZ';
    await fs.writeFile(path.join(path.dirname(a.motor), M.MOTOR_DOSYA_ADI), kancasiz);
    await fs.writeFile(a.motor, JSON.stringify({ sha12: M.sha12Hesapla(kancasiz), surum: '2026.10.21', surumler: {} }));
    const r = await olc(a.paket, { motor: a.motor, kabuk: a.kabuk }); // paketteki kopya KANCALI
    assert.equal(r.kapi.gecti, false);
    assert.equal(r.kapi.kopyalar[0].neden, 'kancali');
    const yok = await olc(a.paket, { motor: path.join(a.tmp, 'yok.json'), kabuk: a.kabuk });
    assert.equal(yok.kapi.gecti, null);
    assert.equal(cikisKodu(yok), 2);
  } finally { await fs.remove(a.tmp); }
});

test('asarCikar: eşlik adları verilirse eşlik dosyası da çıkarılır; verilmezse çıkarılmaz', async () => {
  const asar = require('@electron/asar');
  const a = await alanKur();
  try {
    await fs.writeFile(path.join(a.paket, 'book1', ESLIK_AD), ESLIK_ICERIK);
    await fs.writeFile(path.join(a.paket, 'book1', 'index.html'), '<html></html>');
    const arsiv = path.join(a.tmp, 'app.asar');
    await asar.createPackage(a.paket, arsiv);
    const ile = asarCikar(arsiv, [ESLIK_AD]);
    const olmadan = asarCikar(arsiv);
    try {
      assert.equal(await fs.readFile(path.join(ile, 'book1', ESLIK_AD), 'utf8'), ESLIK_ICERIK);
      assert.equal(await fs.pathExists(path.join(ile, 'book1', M.MOTOR_DOSYA_ADI)), true);
      assert.equal(await fs.pathExists(path.join(olmadan, 'book1', ESLIK_AD)), false);
    } finally { await fs.remove(ile); await fs.remove(olmadan); }
  } finally { await fs.remove(a.tmp); }
});

// ---------------------------------------------------------------------------
// A1 DÜZENİ + app.asar (21.10, B4): asarCikar A1 işaret dosyalarını (kapak/index.html, app.config.js,
// classlibraries/ImWin32.dll) çıkarmayınca a1Durumu 'degil' dönüyor, kabuk birimi köke düşüyor ve düzenli
// A1 paketi yanlış rc 3 (kabuk düştü) veriyordu.
// ---------------------------------------------------------------------------
const A1 = require('../src/packaging/a1-duzen');
const KABUK_MAIN = '0123456789abcdef0123.main.js';
const KABUK_SURUM = '1.13.14';
const TABAN_MOTOR = 'TABAN-MOTOR-v2';

async function a1AlanKur() {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'motor-kapisi-a1-'));
  // kanonik motor (kancasız) + kanonik kabuk (manifestli)
  const kdir = path.join(tmp, 'kanonik');
  await fs.ensureDir(kdir);
  await fs.writeFile(path.join(kdir, M.MOTOR_DOSYA_ADI), TABAN_MOTOR);
  await fs.writeFile(path.join(kdir, 'kanonik.json'), JSON.stringify({
    sha12: M.sha12Hesapla(TABAN_MOTOR), surum: '2026.10.21', surumler: {},
  }));
  const kabukDizin = path.join(tmp, 'kabuk', KABUK_SURUM);
  const mainIcerik = `e.exports={i8:"${KABUK_SURUM}"}`;
  await fs.ensureDir(kabukDizin);
  await fs.writeFile(path.join(kabukDizin, KABUK_MAIN), mainIcerik);
  await fs.writeFile(path.join(kabukDizin, 'manifest.json'), JSON.stringify({
    surum: KABUK_SURUM, main: KABUK_MAIN,
    dosyalar: [{ ad: KABUK_MAIN, sha12: M.sha12Hesapla(mainIcerik), bayt: mainIcerik.length }],
  }));
  await fs.writeFile(path.join(tmp, 'kabuk', 'kanonik.json'), JSON.stringify({ surum: KABUK_SURUM, dizin: KABUK_SURUM }));
  // A1 paketi: kökte kart kabuğu (sf425, okuyucu rozeti YOK), kapak/index.html = A1 işaretli motor sayfası
  const paket = path.join(tmp, 'paket');
  await fs.ensureDir(path.join(paket, 'kapak'));
  await fs.ensureDir(path.join(paket, 'classlibraries'));
  await fs.writeFile(path.join(paket, 'index.html'), '<html><body>kartlar</body></html>');
  await fs.writeFile(path.join(paket, 'kapak', 'index.html'),
    `<html><head><base href="../"><script ${A1.A1_ISARET}>1</script>`
    + `<script src="${KABUK_MAIN}"></script></head></html>`);
  await fs.writeFile(path.join(paket, 'app.config.js'), 'module.exports={}');
  await fs.writeFile(path.join(paket, 'classlibraries', 'ImWin32.dll'), 'DLL');
  await fs.writeFile(path.join(paket, KABUK_MAIN), mainIcerik);
  await fs.writeFile(path.join(paket, M.MOTOR_DOSYA_ADI), TABAN_MOTOR);
  await fs.writeFile(path.join(paket, 'paket.json'), JSON.stringify({
    motorSurumu: { durum: 'guncel', kanonikSha12: M.sha12Hesapla(TABAN_MOTOR) },
    kabukSurumu: { durum: 'guncel', kanonikSurum: KABUK_SURUM },
  }));
  return {
    tmp, paket, motor: path.join(kdir, 'kanonik.json'), kabuk: path.join(tmp, 'kabuk', 'kanonik.json'),
  };
}

test('asarCikar: A1 düzeninin işaret dosyaları (kapak/index.html, app.config.js, ImWin32.dll) çıkarılır → a1Durumu "a1"', async () => {
  const asar = require('@electron/asar');
  const a = await a1AlanKur();
  try {
    const arsiv = path.join(a.tmp, 'app.asar');
    await asar.createPackage(a.paket, arsiv);
    const cikti = asarCikar(arsiv);
    try {
      assert.equal(await fs.pathExists(path.join(cikti, 'kapak', 'index.html')), true, 'kapak/index.html');
      assert.equal(await fs.pathExists(path.join(cikti, 'app.config.js')), true, 'app.config.js');
      assert.equal(await fs.pathExists(path.join(cikti, 'classlibraries', 'ImWin32.dll')), true, 'ImWin32.dll');
      assert.equal(A1.a1Durumu(cikti).durum, 'a1');
    } finally { await fs.remove(cikti); }
  } finally { await fs.remove(a.tmp); }
});

test('olc(app.asar): düzenli A1 paketi rc 0 (eskiden kabuk "bilinmiyor" → rc 3); dizin girdisiyle aynı karar', async () => {
  const asar = require('@electron/asar');
  const a = await a1AlanKur();
  try {
    const yollar = { motor: a.motor, kabuk: a.kabuk };
    const dizinSonuc = await olc(a.paket, yollar);
    assert.equal(cikisKodu(dizinSonuc), 0, JSON.stringify(dizinSonuc.kabuk));
    const arsiv = path.join(a.tmp, 'app.asar');
    await asar.createPackage(a.paket, arsiv);
    const sonuc = await olc(arsiv, yollar);
    assert.equal(sonuc.kabuk.kitaplar[0].duzen, 'a1', JSON.stringify(sonuc.kabuk));
    assert.equal(sonuc.kabuk.kitaplar[0].surum, KABUK_SURUM);
    assert.equal(cikisKodu(sonuc), 0, `asar rc: ${JSON.stringify(sonuc.kabuk)}`);
    await fs.remove(sonuc.kok);
  } finally { await fs.remove(a.tmp); }
});
