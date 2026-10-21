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
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const KOK = 'https://cdn.example.invalid/set/72378';
const TABAN = `${KOK}/dosya/book1`;
// İmzalı G manifesti (E2): test anahtar çifti; açık anahtar G istemcisiyle aynı biçim (spki der b64).
const { publicKey: ACIK, privateKey: OZEL } = crypto.generateKeyPairSync('ed25519');
const ACIK_B64 = ACIK.export({ type: 'spki', format: 'der' }).toString('base64');
/** `<kök>/manifest.json` + `.sig` (CDN haritası parçası). */
function manifestKur({ motor = MOTOR, eslik = ESLIK, set = '72378', ozel = OZEL, surum = '2.0.20',
  onceki = '2.0.19', uretim = '2026-10-21T09:29:39.522Z', kabuk = null } = {}) {
  const man = { sema: 1, kanal: 'G', setKimligi: set, surum, onceki, uretim, kitaplar: [],
    kabuk: kabuk || [
      { yol: `book1/${K.ESLIK_AD}`, sha256: sha256(eslik), boyut: eslik.length },
      { yol: 'book1/43e23fce2b7009474555a77.js', sha256: sha256(motor), boyut: motor.length },
    ] };
  const ham = Buffer.from(JSON.stringify(man));
  return { [`${KOK}/manifest.json`]: ham, [`${KOK}/manifest.json.sig`]: Buffer.from(crypto.sign(null, ham, ozel).toString('base64')) };
}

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
  return { d, ayar: { acik: true, taban: TABAN, kanonikYol: path.join(d, 'kanonik.json'), acikAnahtar: ACIK_B64 } };
}

const cdn = (harita) => async (url) => {
  if (!Object.prototype.hasOwnProperty.call(harita, url)) throw new Error(`HTTP 404 ${url}`);
  return harita[url];
};
const CDN = { [`${TABAN}/43e23fce2b7009474555a77.js`]: MOTOR, [`${TABAN}/${K.ESLIK_AD}`]: ESLIK, ...manifestKur() };

test('ayarlar: varsayılan KAPALI; EMPP_WIN_KANONIK_ESITLE=1 açar; taban LL2 G kabuğu', () => {
  assert.equal(K.ayarlar({}).acik, false);
  assert.equal(K.ayarlar({ EMPP_WIN_KANONIK_ESITLE: '1' }).acik, true);
  assert.equal(K.ayarlar({}).taban, 'https://cdn.ydspublishing.com/guncelleme/set/72378/dosya/book1');
  assert.equal(K.ayarlar({ EMPP_WIN_KANONIK_TABAN: 'https://x.invalid/b/' }).taban, 'https://x.invalid/b');
  assert.equal(K.ayarlar({ EMPP_GUNCELLEME_ACIK_ANAHTAR: ' MCow= ' }).acikAnahtar, 'MCow=');
  assert.deepEqual(K.tabanCoz(K.ayarlar({}).taban),
    { kok: 'https://cdn.ydspublishing.com/guncelleme/set/72378', setKimligi: '72378', kitap: 'book1' });
  for (const t of ['http://x.invalid/set/1/dosya/book1', 'https://x.invalid/set/1/book1', 'https://x.invalid/b']) {
    assert.equal(K.tabanCoz(t), null, t);
  }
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

// ---- E2 (GÜVENLİK): CDN'e yazabilen saldırgan Windows paketlerine kod sokamaz ----
const SALDIRGAN = Buffer.from('/* KOTU motor */ var x = 666; /* kanca: 2b111a3aee86ed32e95ac48.js */\n');
for (const [ad, harita, beklenen] of [
  ['motor değiştirildi, manifest dokunulmadı', { ...CDN, [`${TABAN}/43e23fce2b7009474555a77.js`]: SALDIRGAN },
    /imzalı manifest: book1\/43e23fce2b7009474555a77\.js sha256 .* ≠ imzalı manifest/],
  ['eşlik değiştirildi', { ...CDN, [`${TABAN}/${K.ESLIK_AD}`]: Buffer.from('/* KOTU eşlik */\n') },
    /book1\/2b111a3aee86ed32e95ac48\.js sha256 .* ≠ imzalı manifest/],
  ['motor + manifest değiştirildi, başka anahtarla imzalı', { ...CDN, [`${TABAN}/43e23fce2b7009474555a77.js`]: SALDIRGAN,
    ...manifestKur({ motor: SALDIRGAN, ozel: crypto.generateKeyPairSync('ed25519').privateKey }) }, /manifest imzası geçersiz/],
  ['manifest gövdesi değişti, eski imza', { ...CDN, [`${KOK}/manifest.json`]: Buffer.from(String(CDN[`${KOK}/manifest.json`]).replace('2.0.20', '2.0.99')) },
    /manifest imzası geçersiz/],
  ['başka setin imzalı manifesti', { ...CDN, ...manifestKur({ set: '99999' }) }, /manifest seti 99999 ≠ taban seti 72378/],
  ['manifestte eşlik satırı yok', { ...CDN, ...manifestKur({ kabuk: [{ yol: 'book1/43e23fce2b7009474555a77.js', sha256: sha256(MOTOR) }] }) },
    /imzalı manifestte book1\/2b111a3aee86ed32e95ac48\.js yok/],
  ['imza dosyası yok', Object.fromEntries(Object.entries(CDN).filter(([u]) => !u.endsWith('.sig'))), /CDN'e ulaşılamadı: HTTP 404 .*manifest\.json\.sig/],
]) {
  test(`E2: ${ad} → "dogrulanamadi", doldur ÇAĞRILMAZ [GÜVENLİK]`, async () => {
    const o = ortam();
    const r = await K.esitle({ ayar: o.ayar, getir: cdn(harita), doldur: () => assert.fail('doldur') });
    assert.equal(r.durum, 'dogrulanamadi');
    assert.match(r.sebep, beklenen);
  });
}

test('E2: açık anahtar yoksa doğrulanamadi (imzasız kabul yok); taban biçim dışıysa ağa çıkılmaz', async () => {
  const o = ortam();
  const r = await K.esitle({ ayar: { ...o.ayar, acikAnahtar: '' }, getir: cdn(CDN), doldur: () => assert.fail('doldur') });
  assert.equal(r.durum, 'dogrulanamadi');
  assert.match(r.sebep, /açık anahtar yok/);
  const r2 = await K.esitle({ ayar: { ...o.ayar, taban: 'https://x.invalid/b' }, getir: () => assert.fail('ağ'), doldur: () => assert.fail('doldur') });
  assert.equal(r2.durum, 'dogrulanamadi');
  assert.match(r2.sebep, /biçiminde değil/);
});

test('E2: yerel kanonik indirilenle aynı olsa da manifest imzası tutmazsa "guncel" DEĞİL', async () => {
  const o = ortam({ eski: false });
  kanonikYaz(o.d, MOTOR, ESLIK, '2026.10.21.3');
  const r = await K.esitle({ ayar: o.ayar, getir: cdn({ ...CDN, ...manifestKur({ ozel: crypto.generateKeyPairSync('ed25519').privateKey }) }),
    doldur: () => assert.fail('doldur') });
  assert.equal(r.durum, 'dogrulanamadi');
});

test('yerel kanonik CDN çiftiyle aynı → "guncel", doldur çağrılmaz', async () => {
  const o = ortam({ eski: false });
  kanonikYaz(o.d, MOTOR, ESLIK, '2026.10.21.3');
  const r = await K.esitle({ ayar: o.ayar, getir: cdn(CDN), doldur: () => assert.fail('doldur') });
  assert.deepEqual(r, { durum: 'guncel', sha12: sha12(MOTOR), merkezSha12: sha12(MOTOR), gYayin: 'G 72378 2.0.20' });
});

test('motor aynı ama eşlik farklı → güncel SAYILMAZ, doldur çağrılır', async () => {
  const o = ortam({ eski: false });
  kanonikYaz(o.d, MOTOR, Buffer.from('/* eski eşlik */ var y = 1;\n'), '2026.10.21');
  let cagrildi = 0;
  const r = await K.esitle({ ayar: o.ayar, getir: cdn(CDN),
    doldur: async () => { cagrildi++; kanonikYaz(o.d, MOTOR, ESLIK, '2026.10.21'); return ''; } });
  assert.equal(cagrildi, 1);
  assert.equal(r.durum, 'esitlendi');
});

test('bayat yerel (2026.9.12) → doldur İNDİRİLEN baytlarla (--kaynak/--eslik dosyası) + sürümle çağrılır → "esitlendi" [D3]', async () => {
  const o = ortam();
  const cagri = [];
  const indirilen = [];
  const r = await K.esitle({
    ayar: o.ayar, getir: async (u) => { indirilen.push(u); return cdn(CDN)(u); },
    doldur: async (arg) => {
      const al = (b) => arg[arg.indexOf(b) + 1];
      cagri.push({ arg, motor: fs.readFileSync(al('--kaynak')), eslik: fs.readFileSync(al('--eslik')) });
      kanonikYaz(o.d, MOTOR, ESLIK, '2026.10.21'); return 'tamam';
    },
  });
  assert.equal(r.durum, 'esitlendi');
  assert.equal(r.surum, '2026.10.21');
  assert.equal(cagri.length, 1);
  const { arg } = cagri[0];
  assert.ok(!arg.includes('--kaynak-url') && !arg.includes('--eslik-url'), 'doldur yeniden indirmez');
  assert.deepEqual(cagri[0].motor, MOTOR, 'doldur kıyaslanan motoru alır');
  assert.deepEqual(cagri[0].eslik, ESLIK, 'doldur kıyaslanan eşliği alır');
  assert.equal(path.basename(arg[arg.indexOf('--kaynak') + 1]), '43e23fce2b7009474555a77.js');
  assert.deepEqual(arg.slice(arg.indexOf('--surum')), ['--surum', '2026.10.21', '--hedef', o.d]);
  assert.equal(indirilen.filter((u) => u.endsWith('43e23fce2b7009474555a77.js')).length, 1, 'motor bir kez indirilir');
  assert.ok(!fs.existsSync(path.dirname(arg[arg.indexOf('--kaynak') + 1])), 'geçici dizin kalmaz');
});

test('kanonik yok (ilk kurulum) → yine eşitlenir', async () => {
  const o = ortam({ eski: false });
  const r = await K.esitle({
    ayar: o.ayar, getir: cdn(CDN),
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
  assert.match(r1.sebep, /≠ merkez [0-9a-f]{12}\/[0-9a-f]{12} \(G 72378 2\.0\.20; CDN /);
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
  const blok = src.slice(i, src.indexOf('return { ertelendi: true, sebep }', i) + 40);
  assert.match(blok, /kanonik doğrulanamadı/);
  assert.match(blok, /releaseJob\(auth, job, sebep\)/);
  assert.match(blok, /return \{ ertelendi: true, sebep \}/);
  // O1: görünür bildirim, tür başına soğumalı.
  assert.match(blok, /if \(kanonikEsitle\.bildirimGerekirMi\(ke\.tur\)\) \{\s*bildirGonder\(\{ basarili: false,/);
});

test('O1: her doğrulanamadı sonucu gerekçe türü taşır (ayar/cdn/imza/uyusmazlik/doldur)', async () => {
  const o = ortam();
  const kos = (ek, harita = CDN, doldur = () => assert.fail('doldur')) => K.esitle({ ayar: { ...o.ayar, ...ek }, getir: cdn(harita), doldur });
  assert.equal((await kos({ taban: 'https://x.invalid/b' })).tur, 'ayar');
  assert.equal((await kos({}, {})).tur, 'cdn');
  assert.equal((await kos({}, { ...CDN, [`${TABAN}/${K.ESLIK_AD}`]: Buffer.alloc(0) })).tur, 'cdn');
  assert.equal((await kos({ acikAnahtar: '' })).tur, 'imza');
  assert.equal((await kos({}, { ...CDN, [`${TABAN}/43e23fce2b7009474555a77.js`]: Buffer.from('x') })).tur, 'uyusmazlik');
  assert.equal((await kos({}, { ...CDN, ...manifestKur({ set: '1' }) })).tur, 'uyusmazlik');
  assert.equal((await kos({}, CDN, async () => { throw new Error('HATA'); })).tur, 'doldur');
  assert.equal((await kos({}, CDN, async () => 'yazmadım')).tur, 'uyusmazlik');
});

test('O1: bildirim tür başına 24 sa\'da bir; bozuk durum dosyası sessizlik değil bildirim', () => {
  const yol = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ke-bildirim-')), 'alt', 'durum.json');
  const t0 = Date.UTC(2026, 9, 21, 12);
  assert.equal(K.bildirimGerekirMi('cdn', { simdi: t0, yol }), true, 'ilk');
  assert.equal(K.bildirimGerekirMi('cdn', { simdi: t0 + 3600e3, yol }), false, '1 sa sonra aynı tür');
  assert.equal(K.bildirimGerekirMi('imza', { simdi: t0 + 3600e3, yol }), true, 'başka tür');
  assert.equal(K.bildirimGerekirMi('cdn', { simdi: t0 + K.BILDIRIM_SOGUMA_MS - 1, yol }), false, '24 sa dolmadan');
  assert.equal(K.bildirimGerekirMi('cdn', { simdi: t0 + K.BILDIRIM_SOGUMA_MS, yol }), true, '24 sa sonra');
  fs.writeFileSync(yol, '{bozuk');
  assert.equal(K.bildirimGerekirMi('cdn', { simdi: t0 + K.BILDIRIM_SOGUMA_MS + 1, yol }), true, 'bozuk dosya');
  assert.equal(K.BILDIRIM_SOGUMA_MS, 24 * 3600 * 1000);
});

test('O3: sonuç imzalı merkez yayınıyla kıyaslanır; geçiş sırası belgede', async () => {
  const o = ortam();
  const r = await K.esitle({ ayar: o.ayar, getir: cdn(CDN),
    doldur: async () => { kanonikYaz(o.d, MOTOR, ESLIK, '2026.10.21'); return ''; } });
  assert.equal(r.durum, 'esitlendi');
  assert.equal(r.merkezSha12, sha12(MOTOR));
  assert.equal(r.gYayin, 'G 72378 2.0.20');
  const md = K.manifestDogrula({ manHam: CDN[`${KOK}/manifest.json`], imza: String(CDN[`${KOK}/manifest.json.sig`]),
    acikAnahtar: ACIK_B64, setKimligi: '72378', kitap: 'book1', motor: MOTOR, eslik: ESLIK });
  assert.deepEqual(md.merkez, { sha12: sha12(MOTOR), eslikSha12: sha12(ESLIK) });
  const belge = fs.readFileSync(path.join(__dirname, '..', '..', '.claude/docs/windows-paketleme-sozlesmesi.md'), 'utf8');
  assert.match(belge, /merkez \(Mac[^\n]*\n\s*→ G yayını[^\n]*\n\s*→ kasa/);
  assert.match(belge, /src\/runtime\/kitap-guncelleyici\.js/, 'kasaya giden dosyalar listesinde E2 bağımlılığı');
});

test('O4: eski imzalı manifest yeniden oynatılırsa dogrulanamadi; aynı/yeni manifest geçer; zincir kanonikte', async () => {
  const o = ortam();
  const V2 = Buffer.from('/* motor v2 */ var x = 2; /* kanca: 2b111a3aee86ed32e95ac48.js */\n');
  const yeni = { [`${TABAN}/43e23fce2b7009474555a77.js`]: V2, [`${TABAN}/${K.ESLIK_AD}`]: ESLIK,
    ...manifestKur({ motor: V2, surum: '2.0.21', onceki: '2.0.20', uretim: '2026-11-05T10:00:00Z' }) };
  const doldur = (m) => async () => { kanonikYaz(o.d, m, ESLIK, '2026.11.5'); return ''; };
  const r1 = await K.esitle({ ayar: o.ayar, getir: cdn(yeni), doldur: doldur(V2) });
  assert.equal(r1.durum, 'esitlendi');
  assert.equal(r1.surum, '2026.11.5', 'etiket tabanı manifestin uretim tarihi (yerel saat değil)');
  const oku = () => JSON.parse(fs.readFileSync(o.ayar.kanonikYol, 'utf8'));
  assert.deepEqual(oku().gManifest, { set: '72378', surum: '2.0.21', onceki: '2.0.20' });
  // Saldırgan CDN'e eski (2.0.20) imzalı manifest + eski motoru geri koyar.
  const r2 = await K.esitle({ ayar: o.ayar, getir: cdn(CDN), doldur: () => assert.fail('doldur') });
  assert.equal(r2.durum, 'dogrulanamadi');
  assert.equal(r2.tur, 'yeniden-oynatma');
  assert.match(r2.sebep, /2\.0\.20 kayıtlı 2\.0\.21'dan düşük/);
  assert.equal(oku().sha12, sha12(V2), 'kanonik geri sarılmadı');
  // Aynı manifest → guncel; aynı motorla daha yeni yayın → guncel + zincir ilerler.
  assert.equal((await K.esitle({ ayar: o.ayar, getir: cdn(yeni), doldur: () => assert.fail('doldur') })).durum, 'guncel');
  const dahaYeni = { ...yeni, ...manifestKur({ motor: V2, surum: '2.0.22', onceki: '2.0.21' }) };
  assert.equal((await K.esitle({ ayar: o.ayar, getir: cdn(dahaYeni), doldur: () => assert.fail('doldur') })).durum, 'guncel');
  assert.deepEqual(oku().gManifest, { set: '72378', surum: '2.0.22', onceki: '2.0.21' });
  assert.ok(require('../packaging/motor-surumu').kanonikDogrulaEsz(o.ayar.kanonikYol), 'gManifest kanonik doğrulamasını bozmaz');
});

test('O4: manifestte uretim yok ya da sürüm G3 değil → dogrulanamadi (imza)', async () => {
  const o = ortam();
  for (const ek of [{ uretim: '' }, { surum: 'x' }]) {
    const r = await K.esitle({ ayar: o.ayar, getir: cdn({ ...CDN, ...manifestKur(ek) }), doldur: () => assert.fail('doldur') });
    assert.equal(r.durum, 'dogrulanamadi', JSON.stringify(ek));
    assert.equal(r.tur, 'imza');
  }
});

test('kasa ortam.ps1 eşitlemeyi AÇMAZ (E2: imzalı manifest doğrulaması gelene kadar)', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', '..', 'tools/windows/kasa-ajan/ortam.ps1'), 'utf8');
  assert.doesNotMatch(s, /^\s*\$env:EMPP_WIN_KANONIK_ESITLE\s*=/m);
});

// ---------------------------------------------------------------------------
// 2. inceleme Ö1 + Ö2 (21.10): çapa elle doldurmada korunur; yazım doğrulanamazsa önceki kanonik geri.
// ---------------------------------------------------------------------------
const MOTOR_SURUMU = require('../packaging/motor-surumu');
const MOTOR_AD = '43e23fce2b7009474555a77.js';

test('Ö1: kasada elle doldurmadan sonra aynı günün eski imzalı manifesti yeniden oynatılamaz [GÜVENLİK]', async () => {
  const o = ortam();
  const { ana } = require('../../scripts/motor-kanonik-doldur');
  const SIM = 'var s="createKeyboardWriteActivity kbwrite completionAction regions answerKeysVisible";';
  const kancali = (n) => Buffer.from(`${SIM}\n;var __q8h=${n},m="${K.ESLIK_AD}";\n`);
  const E = Buffer.from('var katman=1;\n');
  const [V0, V1, V2] = [kancali(0), kancali(1), kancali(2)];
  const cdnKur = (motor, surum, onceki) => ({ [`${TABAN}/${MOTOR_AD}`]: motor, [`${TABAN}/${K.ESLIK_AD}`]: E,
    ...manifestKur({ motor, eslik: E, surum, onceki, uretim: '2026-11-05T10:00:00Z' }) });
  const gercekDoldur = async (arg) => { ana(arg); return ''; };
  const oku = () => JSON.parse(fs.readFileSync(o.ayar.kanonikYol, 'utf8'));
  const r1 = await K.esitle({ ayar: o.ayar, getir: cdn(cdnKur(V1, '2.0.21', '2.0.20')), doldur: gercekDoldur });
  assert.equal(r1.durum, 'esitlendi', r1.sebep);
  assert.deepEqual(oku().gManifest, { set: '72378', surum: '2.0.21', onceki: '2.0.20' });
  // Kasada elle doldurma (aynı gün, başka motor).
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'elle-doldur-'));
  fs.writeFileSync(path.join(d, MOTOR_AD), V2);
  fs.writeFileSync(path.join(d, K.ESLIK_AD), E);
  ana(['--kaynak', path.join(d, MOTOR_AD), '--hedef', o.d, '--surum', '2026.11.5.1']);
  assert.deepEqual(oku().gManifest, { set: '72378', surum: '2.0.21', onceki: '2.0.20' }, 'çapa silinmedi');
  // CDN'e aynı günün eski (2.0.20) imzalı manifesti + eski motor konur.
  const r3 = await K.esitle({ ayar: o.ayar, getir: cdn(cdnKur(V0, '2.0.20', '2.0.19')), doldur: gercekDoldur });
  assert.equal(r3.durum, 'dogrulanamadi', JSON.stringify(r3));
  assert.equal(r3.tur, 'yeniden-oynatma');
  assert.equal(oku().sha12, sha12(V2), 'kanonik eski motora geri sarılmadı');
});

test('Ö2: doldur merkezle eşleşmeyen motor yazarsa önceki kanonik (json + motor) geri konur', async () => {
  const o = ortam();
  const once = fs.readFileSync(o.ayar.kanonikYol);
  const BASKA = Buffer.from('/* başka */ var z = 9; /* kanca: 2b111a3aee86ed32e95ac48.js */\n');
  const r = await K.esitle({ ayar: o.ayar, getir: cdn(CDN),
    doldur: async () => { kanonikYaz(o.d, BASKA, ESLIK, '2026.10.21'); return ''; } });
  assert.equal(r.durum, 'dogrulanamadi');
  assert.equal(r.tur, 'uyusmazlik');
  assert.match(r.sebep, /önceki kanonik geri kondu/);
  assert.deepEqual(fs.readFileSync(o.ayar.kanonikYol), once);
  assert.deepEqual(fs.readFileSync(path.join(o.d, MOTOR_AD)), ESKI_MOTOR);
  assert.equal(MOTOR_SURUMU.kanonikDogrulaEsz(o.ayar.kanonikYol).sha12, sha12(ESKI_MOTOR));
});

test('Ö2: doldur yarıda düşerse (motor yazıldı, kanonik.json yazılmadı) önceki kanonik geçerli kalır', async () => {
  const o = ortam();
  const r = await K.esitle({ ayar: o.ayar, getir: cdn(CDN), doldur: async () => {
    fs.writeFileSync(path.join(o.d, MOTOR_AD), MOTOR);
    throw new Error('HATA: çöktü');
  } });
  assert.equal(r.durum, 'dogrulanamadi');
  assert.equal(r.tur, 'doldur');
  assert.match(r.sebep, /çöktü; önceki kanonik geri kondu/);
  assert.deepEqual(fs.readFileSync(path.join(o.d, MOTOR_AD)), ESKI_MOTOR);
  assert.equal(MOTOR_SURUMU.kanonikDogrulaEsz(o.ayar.kanonikYol).sha12, sha12(ESKI_MOTOR));
});

test('Ö2: önceki kanonik yoksa (ilk kurulum) uyuşmayan kanonik.json yana alınır, kanonik YOK sayılır', async () => {
  const o = ortam({ eski: false });
  const BASKA = Buffer.from('/* başka */ var z = 8; /* kanca: 2b111a3aee86ed32e95ac48.js */\n');
  const r = await K.esitle({ ayar: o.ayar, getir: cdn(CDN),
    doldur: async () => { kanonikYaz(o.d, BASKA, ESLIK, '2026.10.21'); return ''; } });
  assert.equal(r.durum, 'dogrulanamadi');
  assert.equal(fs.existsSync(o.ayar.kanonikYol), false);
  assert.ok(fs.readdirSync(o.d).some((f) => /^kanonik\.json\.reddedildi-\d+$/.test(f)), 'silinmedi, yana alındı');
  assert.equal(MOTOR_SURUMU.kanonikDogrulaEsz(o.ayar.kanonikYol), null);
});

// GERÇEK 48 bit çakışma çifti: sha256'nın ilk 12 hanesi aynı (586154dbdeba), devamı farklı. Bir kez
// hesaplandı (Floyd rho, 14,1 M adım, 83 sn; betik oturum çalışma alanında `sha12-carpisma.py`).
const carpisan = (x) => Buffer.from(`/* motor ${x} */ var x = 1; /* kanca: 2b111a3aee86ed32e95ac48.js */\n`);
const CARPISMA_A = carpisan('236df4f43173');
const CARPISMA_B = carpisan('0bab7e9341b5');

test('Ö2: sha12 (48 bit) çakışan motor yazılırsa TAM sha256 kıyası reddeder ve önceki kanoniği geri koyar [GÜVENLİK]', async () => {
  assert.equal(sha12(CARPISMA_A), sha12(CARPISMA_B), 'çift 48 bitte çakışmalı');
  assert.notEqual(sha256(CARPISMA_A), sha256(CARPISMA_B));
  const o = ortam();
  const once = fs.readFileSync(o.ayar.kanonikYol);
  // İmzalı yayın A'yı bildirir; diske (geçici dosya değişimi, TOCTOU) B yazılır. sha12 kaydı ikisinde aynı.
  const yayin = { [`${TABAN}/${MOTOR_AD}`]: CARPISMA_A, [`${TABAN}/${K.ESLIK_AD}`]: ESLIK,
    ...manifestKur({ motor: CARPISMA_A }) };
  const r = await K.esitle({ ayar: o.ayar, getir: cdn(yayin),
    doldur: async () => { kanonikYaz(o.d, CARPISMA_B, ESLIK, '2026.10.21'); return ''; } });
  assert.equal(r.durum, 'dogrulanamadi');
  assert.equal(r.tur, 'uyusmazlik');
  assert.match(r.sebep, /yazılan 43e23fce2b7009474555a77\.js imzalı manifestin tam sha256'sıyla tutmuyor/);
  assert.match(r.sebep, /önceki kanonik geri kondu/);
  assert.deepEqual(fs.readFileSync(o.ayar.kanonikYol), once);
  assert.deepEqual(fs.readFileSync(path.join(o.d, MOTOR_AD)), ESKI_MOTOR);
});
