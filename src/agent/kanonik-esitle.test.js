'use strict';
// KANONİK EŞİTLEME (21.10) — kasa Windows üretiminden önce motoru CDN'den eşitler; olmazsa üretim
// durur. Ağ ve motor-kanonik-doldur sahte (getir/doldur enjekte); gerçek CDN'e istek GİTMEZ.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const K = require('./kanonik-esitle');

const MOTOR = Buffer.from('/* motor */ var x = 1; /* kanca: 2b111a3aee86ed32e95ac48.js */\n');
const ESLIK = Buffer.from('/* eşlik */ var y = 2;\n');
const ESKI_MOTOR = Buffer.from('/* eski motor 2026.9.12 */ var x = 0;\n');
const sha12 = (b) => crypto.createHash('sha256').update(b).digest('hex').slice(0, 12);
const TABAN = 'https://cdn.example.invalid/set/72378/dosya/book1';

/** Hedef dizine doğrulanabilir kanonik yazar (doldur'un sahte eşi). */
function kanonikYaz(d, motor, eslik, surum, onceki = {}) {
  fs.writeFileSync(path.join(d, '43e23fce2b7009474555a77.js'), motor);
  const j = { sha12: sha12(motor), surum, boyut: motor.length, surumler: onceki };
  if (eslik) {
    fs.writeFileSync(path.join(d, K.ESLIK_AD), eslik);
    j.eslik = [{ ad: K.ESLIK_AD, sha12: sha12(eslik), boyut: eslik.length }];
  }
  fs.writeFileSync(path.join(d, 'kanonik.json'), JSON.stringify(j));
}

function ortam({ eski = true } = {}) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'kanonik-esitle-'));
  if (eski) kanonikYaz(d, ESKI_MOTOR, null, '2026.9.12');
  return { d, ayar: { acik: true, taban: TABAN, kanonikYol: path.join(d, 'kanonik.json') } };
}

const cdn = (harita) => async (url) => {
  if (!Object.prototype.hasOwnProperty.call(harita, url)) throw new Error(`HTTP 404 ${url}`);
  return harita[url];
};
const CDN = { [`${TABAN}/43e23fce2b7009474555a77.js`]: MOTOR, [`${TABAN}/${K.ESLIK_AD}`]: ESLIK };

test('ayarlar: varsayılan KAPALI; EMPP_WIN_KANONIK_ESITLE=1 açar; taban LL2 G kabuğu', () => {
  assert.equal(K.ayarlar({}).acik, false);
  assert.equal(K.ayarlar({ EMPP_WIN_KANONIK_ESITLE: '1' }).acik, true);
  assert.equal(K.ayarlar({}).taban, 'https://cdn.ydspublishing.com/guncelleme/set/72378/dosya/book1');
  assert.equal(K.ayarlar({ EMPP_WIN_KANONIK_TABAN: 'https://x.invalid/b/' }).taban, 'https://x.invalid/b');
});

test('D2: eşlik adı tek kaynaktan (motor-surumu.js ESLIK_AD_VARSAYILAN)', () => {
  assert.equal(K.ESLIK_AD, require('../packaging/motor-surumu').ESLIK_AD_VARSAYILAN);
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, 'kanonik-esitle.js'), 'utf8'), /'2b111a3aee86ed32e95ac48\.js'/);
});

test('kapalı → hiçbir şey yapılmaz (ağ yok)', async () => {
  const r = await K.esitle({ ayar: { acik: false }, getir: () => assert.fail('ağ'), doldur: () => assert.fail('doldur') });
  assert.deepEqual(r, { durum: 'kapali' });
});

test('CDN erişilemez → "dogrulanamadi", doldur ÇAĞRILMAZ (eski motorla üretim yok) [GERİLEME]', async () => {
  const o = ortam();
  const r = await K.esitle({ ayar: o.ayar, getir: cdn({}), doldur: () => assert.fail('doldur') });
  assert.equal(r.durum, 'dogrulanamadi');
  assert.match(r.sebep, /CDN'e ulaşılamadı: HTTP 404/);
});

test('yerel kanonik CDN çiftiyle aynı → "guncel", doldur çağrılmaz', async () => {
  const o = ortam({ eski: false });
  kanonikYaz(o.d, MOTOR, ESLIK, '2026.10.21.3');
  const r = await K.esitle({ ayar: o.ayar, getir: cdn(CDN), doldur: () => assert.fail('doldur') });
  assert.deepEqual(r, { durum: 'guncel', sha12: sha12(MOTOR) });
});

test('motor aynı ama eşlik farklı → güncel SAYILMAZ, doldur çağrılır', async () => {
  const o = ortam({ eski: false });
  kanonikYaz(o.d, MOTOR, Buffer.from('/* eski eşlik */ var y = 1;\n'), '2026.10.21');
  let cagrildi = 0;
  const r = await K.esitle({ ayar: o.ayar, getir: cdn(CDN), simdi: () => new Date(2026, 9, 22),
    doldur: async () => { cagrildi++; kanonikYaz(o.d, MOTOR, ESLIK, '2026.10.21'); return ''; } });
  assert.equal(cagrildi, 1);
  assert.equal(r.durum, 'esitlendi');
});

test('bayat yerel (2026.9.12) → doldur CDN adresleriyle + tarih sürümüyle çağrılır → "esitlendi"', async () => {
  const o = ortam();
  const cagri = [];
  const r = await K.esitle({
    ayar: o.ayar, getir: cdn(CDN), simdi: () => new Date(2026, 9, 21, 16, 0),
    doldur: async (arg) => { cagri.push(arg); kanonikYaz(o.d, MOTOR, ESLIK, '2026.10.21'); return 'tamam'; },
  });
  assert.equal(r.durum, 'esitlendi');
  assert.equal(r.surum, '2026.10.21');
  assert.deepEqual(cagri, [['--kaynak-url', `${TABAN}/43e23fce2b7009474555a77.js`, '--eslik-url', `${TABAN}/${K.ESLIK_AD}`,
    '--surum', '2026.10.21', '--hedef', o.d]]);
});

test('kanonik yok (ilk kurulum) → yine eşitlenir', async () => {
  const o = ortam({ eski: false });
  const r = await K.esitle({
    ayar: o.ayar, getir: cdn(CDN), simdi: () => new Date(2026, 9, 21),
    doldur: async () => { kanonikYaz(o.d, MOTOR, ESLIK, '2026.10.21'); return ''; },
  });
  assert.equal(r.durum, 'esitlendi');
});

test('doldur hata verir → "dogrulanamadi"', async () => {
  const o = ortam();
  const r = await K.esitle({ ayar: o.ayar, getir: cdn(CDN), doldur: async () => { throw new Error('HATA: eşlik node --check'); } });
  assert.equal(r.durum, 'dogrulanamadi');
  assert.match(r.sebep, /motor-kanonik-doldur: HATA: eşlik/);
});

test('doldur "başarılı" ama kanonik değişmedi / farklı motor → "dogrulanamadi"', async () => {
  const o = ortam();
  const r1 = await K.esitle({ ayar: o.ayar, getir: cdn(CDN), doldur: async () => 'yazmadım' });
  assert.equal(r1.durum, 'dogrulanamadi');
  assert.match(r1.sebep, /≠ CDN/);
  const r2 = await K.esitle({ ayar: o.ayar, getir: cdn(CDN), doldur: async () => { fs.writeFileSync(o.ayar.kanonikYol, '{'); return ''; } });
  assert.equal(r2.durum, 'dogrulanamadi');
  assert.match(r2.sebep, /doğrulanmadı/);
});

test('CDN boş dosya → "dogrulanamadi"', async () => {
  const o = ortam();
  const bos = { ...CDN, [`${TABAN}/${K.ESLIK_AD}`]: Buffer.alloc(0) };
  const r = await K.esitle({ ayar: o.ayar, getir: cdn(bos), doldur: () => assert.fail('doldur') });
  assert.equal(r.durum, 'dogrulanamadi');
});

test('runner: eşitleme Windows planında, KAYNAKTAN ve hazır kısa devreden ÖNCE; doğrulanamazsa kira bırakılır', () => {
  const src = fs.readFileSync(path.join(__dirname, 'runner.js'), 'utf8');
  const i = src.indexOf('kanonikEsitle.esitle(');
  assert.ok(i > 0, 'kanca yok');
  const w = src.indexOf("const winPlan = packagerPlatform === 'windows'");
  assert.ok(w > 0 && i > w, 'winPlan sonrası');
  assert.ok(i < src.indexOf('windowsHazir.hazirBul(CONFIG, job.bookId, winPlan.surum)', w), 'hazır kısa devreden önce');
  assert.ok(i < src.indexOf('const imparkBilgiUrl', w), 'kaynak kararından önce');
  const blok = src.slice(i, i + 900);
  assert.match(blok, /kanonik doğrulanamadı/);
  assert.match(blok, /releaseJob\(auth, job, sebep\)/);
  assert.match(blok, /return \{ ertelendi: true, sebep \}/);
});

test('kasa ortam.ps1 eşitlemeyi AÇMAZ (E2: imzalı manifest doğrulaması gelene kadar)', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', '..', 'tools/windows/kasa-ajan/ortam.ps1'), 'utf8');
  assert.doesNotMatch(s, /^\s*\$env:EMPP_WIN_KANONIK_ESITLE\s*=/m);
});
