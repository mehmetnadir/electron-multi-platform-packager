'use strict';

/**
 * otomatik-yayin.js — DB çıktısı (TSV) ve HTTP sahte; ağ, ssh, rclone, Anahtar Zinciri YOK.
 * Canlı manifest fikstürü test ed25519 anahtarıyla imzalanır (üretim anahtarına dokunulmaz).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const oy = require('./otomatik-yayin');
const anahtar = require('./anahtar');

const MOTOR = '43e23fce2b7009474555a77.js';
const KATMAN = '2b111a3aee86ed32e95ac48.js';
const KATMAN_SHA = 'edda08373b53' + 'b'.repeat(52);
const KANONIK_SHA = '03e8af70a0f3' + 'a'.repeat(52);
const KANONIK = { sha12: '03e8af70a0f3', sha256: KANONIK_SHA, boyut: 548196,
  yol: '/x/motor/' + MOTOR };
const TABAN = 'https://cdn.ydspublishing.com/guncelleme';
/** Eski (dört platform zorunlu) davranış. */
const DORT = { G_OTO_GEREKLI: 'windows,pardus,mac,android' };
// Koşu kabuğundan gelen G_OTO_GEREKLI varsayılan-davranış testlerini bozmasın.
delete process.env.G_OTO_GEREKLI;

const { privateKey: OZEL } = crypto.generateKeyPairSync('ed25519');
const ACIK = anahtar.acikAnahtarB64(OZEL);

function geciciDizin() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'g-otomatik-test-'));
}

function tsv(basliklar, satirlar) {
  return [basliklar.join('\t'), ...satirlar.map((s) => s.join('\t'))].join('\n') + '\n';
}

const KITAP_B = ['book_id', 'book_title', 'publisher_name', 'set_paket_sayaci'];
const PLAT_B = ['book_id', 'platform', 'status', 'paket_sayaci', 'motor_sha12', 'motor_durum',
  'kabuk_surum', 'kabuk_durum', 'last_run_at'];
const BUILD_B = ['set_id', 'surum', 'sha256', 'boyut', 'durum', 'kitaplar'];

const KITAPLAR4 = JSON.stringify([1, 2, 3, 4].map((n) => ({ n, id: String(25770 + n), vs: 1 })));
const KITAPLAR5 = JSON.stringify([1, 2, 3, 4, 5].map((n) => ({ n, id: String(25770 + n), vs: 1 })));

function platSatirlari(id, ops = {}) {
  return ['windows', 'pardus', 'mac', 'android'].map((p) => [
    id, p, (ops.status || {})[p] || 'completed', (ops.sayac || {})[p] || '7',
    ((ops.motor || {})[p] || ['03e8af70a0f3', 'guncel'])[0],
    ((ops.motor || {})[p] || ['03e8af70a0f3', 'guncel'])[1],
    (ops.kabuk || {})[p] || '1.13.14', 'guncel', '2026-10-06 11:02:16',
  ]);
}

/** Sahte pipeline-sql: sorgu türüne göre TSV. */
function sahteSql({ id = '45550', plat, gecerliKitaplar = KITAPLAR4,
  oncekiKitaplar = KITAPLAR4 } = {}) {
  const sorgular = [];
  const f = async (sql) => {
    sorgular.push(sql);
    assert.ok(!sql.includes(';'), 'pipeline-sql tek SELECT, ; yok');
    if (sql.includes('FROM pipeline_book_summaries b WHERE')) {
      return tsv(KITAP_B, [[id, 'Shall We?! 6 Set', 'YDS Publishing', '7']]);
    }
    if (sql.includes('pipeline_platform_summaries')) return tsv(PLAT_B, plat || platSatirlari(id));
    if (sql.includes('kaynak_build_surumleri')) {
      return tsv(BUILD_B, [
        [id, '2.25.7', 'b'.repeat(64), '1029604690', 'gecerli', gecerliKitaplar],
        [id, '2.25.6', 'c'.repeat(64), '1032002954', 'yedek', oncekiKitaplar],
      ]);
    }
    throw new Error('beklenmeyen sorgu: ' + sql);
  };
  f.sorgular = sorgular;
  return f;
}

function imzaliManifest(id, surum, kabuk) {
  const govde = Buffer.from(JSON.stringify({ sema: 1, kanal: 'G', setKimligi: id, surum,
    onceki: null, uretim: '2026-10-06T00:00:00Z', anahtar: 'x', kabuk, kitaplar: [] }));
  return { govde, imza: crypto.sign(null, govde, OZEL).toString('base64') };
}

/** Sahte getir: adres → {durum, govde}; tanımsız adres 404. İstekler kaydedilir. */
function sahteGetir(tablo) {
  const istekler = [];
  const f = async (adres) => {
    istekler.push(adres);
    const v = tablo[adres];
    if (v === undefined) return { durum: 404, govde: Buffer.from('') };
    if (typeof v === 'number') return { durum: v, govde: Buffer.from('') };
    return { durum: 200, govde: Buffer.from(v) };
  };
  f.istekler = istekler;
  return f;
}

function canliTablo(id, { surum = '2.25.8', motorSha = KANONIK_SHA, android = true,
  index = null, katmanSha = null } = {}) {
  const kok = `${TABAN}/set/${id}`;
  const kabuk = [1, 2, 3, 4].map((n) => ({ yol: `book${n}/${MOTOR}`, sha256: motorSha,
    boyut: 548196 }));
  if (katmanSha) {
    for (const n of [1, 2, 3, 4]) {
      kabuk.push({ yol: `book${n}/${KATMAN}`, sha256: katmanSha, boyut: 352602 });
    }
  }
  if (index !== null) {
    kabuk.push({ yol: 'index.html', sha256: 'd'.repeat(64), boyut: index.length });
  }
  const m = imzaliManifest(id, surum, kabuk);
  const t = {
    [`${kok}/surum.json`]: JSON.stringify({ surum, setKimligi: id }),
    [`${kok}/manifest.json`]: m.govde,
    [`${kok}/manifest.json.sig`]: m.imza,
  };
  if (android) t[`${kok}/android/surum.json`] = JSON.stringify({ surum });
  if (index !== null) t[`${kok}/android/dosya/index.html`] = index;
  return t;
}

function ortam(ek = {}) {
  const d = geciciDizin();
  const bildirimler = [];
  return {
    d,
    bildirimler,
    ops: {
      kanonik: KANONIK,
      zipListe: null,
      acik: ACIK,
      logYolu: path.join(d, 'g-otomatik.log'),
      kilitYolu: path.join(d, 'kilit'),
      bildirimYolu: path.join(d, 'bildirim.json'),
      bildir: (m) => bildirimler.push(m),
      simdi: Date.parse('2026-10-06T12:00:00Z'),
      ...ek,
    },
  };
}

function logSatirlari(yol) {
  return fs.readFileSync(yol, 'utf8').trim().split('\n').map((s) => JSON.parse(s));
}

/* ------------------------------------------------------------------ saf parçalar */

test('argsAyristir: varsayılan kuru; set listesi ya da --tum-yds zorunlu; kimlik sayı', () => {
  const a = oy.argsAyristir(['45550', '--set', '11845,45550']);
  assert.equal(a.kip, 'kuru');
  assert.deepEqual(a.setler, ['45550', '11845']);
  assert.equal(oy.argsAyristir(['--tum-yds', '--uygula']).kip, 'uygula');
  assert.throws(() => oy.argsAyristir([]), /set listesi/);
  assert.throws(() => oy.argsAyristir(['45550;drop']), /sayı olmalı/);
  assert.throws(() => oy.argsAyristir(['--bilinmez']), /bilinmeyen/);
});

test('tsvAyristir: başlık + NULL → null; boş çıktı (0 satır) → []', () => {
  const r = oy.tsvAyristir('a\tb\n1\tNULL\n');
  assert.deepEqual(r, [{ a: '1', b: null }]);
  assert.deepEqual(oy.tsvAyristir(''), []);
});

test('sqlleriKur: tek SELECT, ; yok, kimlik yalnız rakam', () => {
  const q = oy.sqlleriKur({ setler: ['45550', '11845'], tumYds: false });
  for (const s of Object.values(q)) {
    assert.ok(s.startsWith('SELECT '));
    assert.ok(!s.includes(';'));
  }
  assert.match(q.kitaplar, /IN \(45550,11845\)/);
  assert.match(oy.sqlleriKur({ setler: [], tumYds: true }).platformlar, /YDS Publishing/);
  assert.throws(() => oy.sqlleriKur({ setler: ["1' OR 1=1"] }), /kimlik/);
});

test('paketSurumu: 2.<build paneli>.<en büyük sayaç>', () => {
  const g = { surum: '2.25.7' };
  assert.equal(oy.paketSurumu(g, [{ paket_sayaci: '7' }, { paket_sayaci: '8' }], {}), '2.25.8');
  assert.equal(oy.paketSurumu(g, [], { set_paket_sayaci: '7' }), '2.25.7');
  // (d) Gerekli olmayan, henüz queued android satırının sayacı da hesaba girer (monoton sürüm).
  const satir = platSatirlari('1', { status: { android: 'queued' }, sayac: { android: '11' } })
    .map((r) => Object.fromEntries(PLAT_B.map((b, i) => [b, r[i]])));
  assert.equal(oy.paketSurumu(g, satir, { set_paket_sayaci: '7' }), '2.25.11');
});

test('motorDizinleri: yerel build listesi kesin (A1 → kok), yoksa DB n', () => {
  const zip = [`book1/${MOTOR}`, `book3/${MOTOR}`, `book1/assets/1/etk/${MOTOR}`, MOTOR];
  assert.deepEqual(oy.motorDizinleri({ kitaplar: KITAPLAR4 }, zip).dizinler, ['book1', 'book3']);
  // A1 düzeni: bookN yok, kökte motor → kök (oynatıcı kök motoru yükler).
  const a1 = oy.motorDizinleri({ kitaplar: KITAPLAR4 }, [MOTOR, 'kapak/index.html']);
  assert.deepEqual(a1.dizinler, ['kok']);
  // Hiç motor yoksa boş (kök de bookN de).
  const yok = oy.motorDizinleri({ kitaplar: KITAPLAR4 }, ['kapak/index.html', 'main.html']);
  assert.deepEqual(yok.dizinler, []);
  const db = oy.motorDizinleri({ kitaplar: KITAPLAR4 }, null);
  assert.deepEqual(db, { dizinler: ['book1', 'book2', 'book3', 'book4'], kaynak: 'db-kitaplar' });
});

test('bilesimKiyasla: ekleme/çıkarma/değişim; önceki yoksa değişmedi + not', () => {
  const e = oy.bilesimKiyasla({ kitaplar: KITAPLAR5 }, { kitaplar: KITAPLAR4 });
  assert.equal(e.degisti, true);
  assert.deepEqual(e.eklenen, [5]);
  const d = oy.bilesimKiyasla({ kitaplar: '[{"n":1,"id":"9"}]' },
    { kitaplar: '[{"n":1,"id":"8"}]' });
  assert.deepEqual(d.degisen, [1]);
  assert.equal(oy.bilesimKiyasla({ kitaplar: KITAPLAR4 }, null).sebep, 'onceki-build-yok');
  assert.equal(oy.bilesimKiyasla({ kitaplar: KITAPLAR4 }, { kitaplar: KITAPLAR4 }).degisti, false);
});

test('motorDenetle: gerekli platformun motor_sha12 kanonikten farklıysa tamam değil', () => {
  const satir = platSatirlari('1').map((r) => Object.fromEntries(PLAT_B.map((b, i) => [b, r[i]])));
  assert.equal(oy.motorDenetle(satir, KANONIK).tamam, true);
  satir[2].motor_sha12 = 'ffffffffffff';
  // Varsayılan (windows+pardus): mac farkı engellemez, bekleyen olarak döner.
  const v = oy.motorDenetle(satir, KANONIK);
  assert.equal(v.tamam, true);
  assert.deepEqual(v.bekleyen, ['mac:motor-ffffffffffff/guncel']);
  // Dört platform listesi: eski davranış — mac farkı engeller.
  const gerekli4 = oy.gerekliCoz(DORT.G_OTO_GEREKLI);
  assert.match(oy.motorDenetle(satir, KANONIK, gerekli4).sebep, /mac:ffffffffffff/);
  satir[1].motor_durum = 'eski';
  assert.match(oy.motorDenetle(satir, KANONIK).sebep, /^motor-kanonik-uyusmaz\(pardus:/);
  assert.equal(oy.motorDenetle(satir, null).sebep, 'kanonik-motor-yok');
});

test('gerekliCoz / G_OTO_GEREKLI: varsayılan windows+pardus; boşluk/büyük harf; bilinmeyen RED', () => {
  assert.deepEqual(oy.VARSAYILAN_GEREKLI, ['windows', 'pardus']);
  assert.deepEqual(oy.gerekliCoz(undefined), ['windows', 'pardus']);
  assert.deepEqual(oy.gerekliCoz('  '), ['windows', 'pardus']);
  assert.deepEqual(oy.gerekliCoz(' Android , windows,windows'), ['windows', 'android']);
  assert.deepEqual(oy.gerekliCoz(DORT.G_OTO_GEREKLI), ['windows', 'pardus', 'mac', 'android']);
  assert.throws(() => oy.gerekliCoz('windows,linux'), /bilinmeyen platform: linux/);
  assert.deepEqual(oy.argsAyristir(['1'], {}).gerekli, ['windows', 'pardus']);
  assert.deepEqual(oy.argsAyristir(['1'], { G_OTO_GEREKLI: 'pardus' }).gerekli, ['pardus']);
  assert.throws(() => oy.argsAyristir(['1'], { G_OTO_GEREKLI: 'winows' }), /G_OTO_GEREKLI/);
});

test('kanonikMotorOku: sha256 öneki ve boyut tutmalı', () => {
  const d = geciciDizin();
  const dosya = path.join(d, MOTOR);
  fs.writeFileSync(dosya, 'motor içeriği');
  const sha = crypto.createHash('sha256').update('motor içeriği').digest('hex');
  const json = path.join(d, 'kanonik.json');
  const boyut = fs.statSync(dosya).size;
  fs.writeFileSync(json, JSON.stringify({ sha12: sha.slice(0, 12), boyut }));
  assert.equal(oy.kanonikMotorOku(json, dosya).sha256, sha);
  fs.writeFileSync(json, JSON.stringify({ sha12: '000000000000' }));
  assert.equal(oy.kanonikMotorOku(json, dosya), null);
});

/* ------------------------------------------------ gerekli platformlar (G_OTO_GEREKLI, 06.10) */

test('(a) mac/android queued, windows+pardus güncel → seçilir; bekleyen karar/log/özette', async () => {
  const { ops } = ortam();
  const getir = sahteGetir({});
  const plat = platSatirlari('45550', { status: { android: 'queued', mac: 'queued' },
    motor: { android: ['eskieskieski', 'eski'] } });
  const r = await oy.kos(oy.argsAyristir(['45550'], {}), { ...ops, getir, sql: sahteSql({ plat }) });
  const s = r.setler[0];
  assert.equal(s.karar, 'sec');
  assert.match(s.sebep, /^ilk/);
  // android hem queued hem motor eski: platform başına tek bekleyen girdisi.
  assert.deepEqual(s.bekleyen, ['mac:queued', 'android:queued']);
  assert.deepEqual(r.gerekli, ['windows', 'pardus']);
  assert.ok(getir.istekler.length > 0, 'canlıya gidildi');
  const log = logSatirlari(ops.logYolu)[0];
  assert.deepEqual(log.bekleyen, ['mac:queued', 'android:queued']);
  const m = await oy.main(['45550'], { ...ops, ortam: {}, getir: sahteGetir({}),
    sql: sahteSql({ plat }) });
  assert.match(m.metin, /gerekli windows\+pardus/);
  assert.match(m.metin, /bekleyen: \[mac:queued, android:queued\]/);
});

test('(a2) gerekli olmayan android motoru eski (completed) → yayın engellenmez, bekleyen', async () => {
  const { ops } = ortam();
  const plat = platSatirlari('45550', { motor: { android: ['eskieskieski', 'eski'] } });
  const r = await oy.kos(oy.argsAyristir(['45550'], {}),
    { ...ops, getir: sahteGetir({}), sql: sahteSql({ plat }) });
  assert.equal(r.setler[0].karar, 'sec');
  assert.deepEqual(r.setler[0].bekleyen, ['android:motor-eskieskieski/eski']);
});

test('(b) pardus queued → seçilmez (bitmemis), canlıya gidilmez; mac bekleyen olarak yazılır', async () => {
  const { ops } = ortam();
  const getir = sahteGetir({});
  const plat = platSatirlari('45550', { status: { pardus: 'queued', mac: 'queued' } });
  const r = await oy.kos(oy.argsAyristir(['45550'], {}), { ...ops, getir, sql: sahteSql({ plat }) });
  const s = r.setler[0];
  assert.equal(s.karar, 'bitmemis');
  assert.equal(s.sebep, 'pardus:queued');
  assert.deepEqual(s.bekleyen, ['mac:queued']);
  assert.equal(getir.istekler.length, 0);
  // windows motoru kanonik değilse de engeller (gerekli).
  const plat2 = platSatirlari('45550', { motor: { windows: ['ffffffffffff', 'guncel'] } });
  const r2 = await oy.kos(oy.argsAyristir(['45550'], {}),
    { ...ops, getir: sahteGetir({}), sql: sahteSql({ plat: plat2 }) });
  assert.equal(r2.setler[0].karar, 'atla');
  assert.match(r2.setler[0].sebep, /motor-kanonik-uyusmaz\(windows:ffffffffffff\/guncel\)/);
});

test('(c) G_OTO_GEREKLI dört platform → eski davranış: mac/android queued bitmemis', async () => {
  const { ops } = ortam();
  const getir = sahteGetir({});
  const plat = platSatirlari('45550', { status: { android: 'queued', mac: 'queued' } });
  const r = await oy.kos(oy.argsAyristir(['45550'], DORT),
    { ...ops, getir, sql: sahteSql({ plat }) });
  assert.equal(r.setler[0].karar, 'bitmemis');
  assert.equal(r.setler[0].sebep, 'mac:queued,android:queued');
  assert.deepEqual(r.setler[0].bekleyen, []);
  assert.equal(getir.istekler.length, 0);
  assert.equal(r.cikis, 0);
  assert.equal(logSatirlari(ops.logYolu)[0].bekleyen, undefined, 'eski log biçimi');
  // mac motoru kanonik değil → atla (eski davranış).
  const plat2 = platSatirlari('45550', { motor: { mac: ['ffffffffffff', 'guncel'] } });
  const r2 = await oy.kos(oy.argsAyristir(['45550'], DORT),
    { ...ops, getir: sahteGetir({}), sql: sahteSql({ plat: plat2 }) });
  assert.equal(r2.setler[0].karar, 'atla');
  assert.equal(r2.setler[0].sebep, 'motor-kanonik-uyusmaz(mac:ffffffffffff/guncel)');
  // Hepsi tamam → aynı seçim ve aynı sürümler (eski davranışla birebir).
  const r3 = await oy.kos(oy.argsAyristir(['45550'], DORT),
    { ...ops, getir: sahteGetir({}), sql: sahteSql() });
  assert.equal(r3.setler[0].karar, 'sec');
  assert.equal(r3.setler[0].paketSurum, '2.25.7');
  assert.equal(r3.setler[0].tahminiSurum, '2.25.8');
});

test('(d) sürüm hesabı dört platform sayacını kullanır (queued mac sayacı dahil)', async () => {
  const { ops } = ortam();
  const plat = platSatirlari('45550', { status: { mac: 'queued', android: 'queued' },
    sayac: { mac: '9' } });
  const r = await oy.kos(oy.argsAyristir(['45550'], {}),
    { ...ops, getir: sahteGetir({}), sql: sahteSql({ plat }) });
  const s = r.setler[0];
  assert.equal(s.karar, 'sec');
  assert.equal(s.paketSurum, '2.25.9', 'yalnız windows+pardus (7) değil, dördünün en büyüğü');
  assert.equal(s.tahminiSurum, '2.25.10');
  const uret = s.komutlar[0].arg;
  assert.equal(uret[uret.indexOf('--onceki-surum') + 1], '2.25.9');
});

test('android gerekli değilken android-shim kapısı yine çalışır (shim\'siz canlı index → nadir)', async () => {
  const { ops } = ortam();
  const t = canliTablo('45550', { motorSha: 'e'.repeat(64),
    index: '<html><head><script src="empp-fs-shim.js"></script>' });
  const plat = platSatirlari('45550', { status: { android: 'queued' } });
  const r = await oy.kos(oy.argsAyristir(['45550', '--uygula'], {}),
    { ...ops, getir: sahteGetir(t), sql: sahteSql({ plat }),
      adimKos: async () => assert.fail('donuk sette adım koşmamalı') });
  assert.equal(r.setler[0].karar, 'nadir');
  assert.match(r.setler[0].sebep, /android-donuk-index/);
  assert.deepEqual(r.setler[0].bekleyen, ['android:queued']);
});

test('main: G_OTO_GEREKLI bilinmeyen platform → çıkış 2', async () => {
  const m = await oy.main(['45550'], { ortam: { G_OTO_GEREKLI: 'windows,ios' } });
  assert.equal(m.cikis, 2);
  assert.match(m.metin, /G_OTO_GEREKLI bilinmeyen platform: ios/);
});

/* ------------------------------------------------------------------ istenen beş senaryo */

test('kabuk sürümü hedef değil → bitmemis', async () => {
  const { ops } = ortam();
  const plat = platSatirlari('45550', { kabuk: { pardus: '1.13.3' } });
  const r = await oy.kos(oy.argsAyristir(['45550']),
    { ...ops, getir: sahteGetir({}), sql: sahteSql({ plat }) });
  assert.equal(r.setler[0].karar, 'bitmemis');
  assert.match(r.setler[0].sebep, /pardus:kabuk-1\.13\.3/);
});

test('surum.json 404 → seçilir (ilk); plan --ilk + kanonik motor + canlı önceki', async () => {
  const { ops } = ortam();
  const r = await oy.kos(oy.argsAyristir(['45550']),
    { ...ops, getir: sahteGetir({}), sql: sahteSql() });
  const s = r.setler[0];
  assert.equal(s.karar, 'sec');
  assert.match(s.sebep, /^ilk/);
  assert.equal(s.paketSurum, '2.25.7');
  assert.equal(s.tahminiSurum, '2.25.8');
  const uret = s.komutlar[0].arg;
  assert.ok(uret.includes('--ilk'));
  assert.ok(uret.includes('--anahtar-zinciri'));
  assert.ok(!uret.includes('--index'), 'index otomatik yayınlanmaz');
  assert.ok(!uret.includes('--ekle'));
  assert.equal(uret[uret.indexOf('--onceki-surum') + 1], '2.25.7');
  assert.equal(uret[uret.indexOf('--onceki-manifest') + 1], `${TABAN}/set/45550/manifest.json`);
  assert.equal(uret.filter((x) => x === '--motor').length, 4);
  assert.ok(uret.includes(`book4=${KANONIK.yol}`));
  assert.deepEqual(s.komutlar.map((k) => k.ad), ['uret', 'yukle', 'dogrula']);
  assert.ok(s.komutlar[1].arg.includes('--onayli'));
  assert.equal(s.plan.length, 3);
  // Kuru kip: hiçbir adım koşmaz, bildirim gitmez.
  assert.equal(s.uygulama, undefined);
});

test('G sürümü güncel (motorlar kanonik, android ucu var) → seçilmez', async () => {
  const { ops } = ortam();
  const r = await oy.kos(oy.argsAyristir(['45550']),
    { ...ops, getir: sahteGetir(canliTablo('45550')), sql: sahteSql() });
  assert.equal(r.setler[0].karar, 'guncel');
  assert.equal(r.setler[0].komutlar, undefined);
});

test('canlı G var ama motor farklı → seçilir, yeni sürüm canlıdan büyük', async () => {
  const { ops } = ortam();
  const getir = sahteGetir(canliTablo('45550', { surum: '2.25.9', motorSha: 'e'.repeat(64) }));
  const r = await oy.kos(oy.argsAyristir(['45550']), { ...ops, getir, sql: sahteSql() });
  const s = r.setler[0];
  assert.equal(s.karar, 'sec');
  assert.match(s.sebep, /motor-farki\(book1,book2,book3,book4\)/);
  assert.equal(s.tahminiSurum, '2.25.10');
  assert.ok(!s.komutlar[0].arg.includes('--ilk'));
});

test('canlı manifest imzası tutmuyor → hata, plan yok', async () => {
  const { ops } = ortam();
  const t = canliTablo('45550');
  t[`${TABAN}/set/45550/manifest.json.sig`] = crypto.sign(null, Buffer.from('baska'), OZEL)
    .toString('base64');
  const r = await oy.kos(oy.argsAyristir(['45550']),
    { ...ops, getir: sahteGetir(t), sql: sahteSql() });
  assert.equal(r.setler[0].karar, 'hata');
  assert.match(r.setler[0].sebep, /doğrulanmadı/);
  assert.equal(r.cikis, 1);
});

test('canlı index android-shim taşımıyor → Nadir listesi, yayın yok', async () => {
  const { ops } = ortam();
  const t = canliTablo('45550', { motorSha: 'e'.repeat(64),
    index: '<html><head><script src="empp-fs-shim.js"></script>' });
  const r = await oy.kos(oy.argsAyristir(['45550', '--uygula']),
    { ...ops, getir: sahteGetir(t), sql: sahteSql(),
      adimKos: async () => assert.fail('donuk sette adım koşmamalı') });
  assert.equal(r.setler[0].karar, 'nadir');
  assert.match(r.setler[0].sebep, /android-donuk-index/);
  assert.equal(r.setler[0].komutlar, undefined);
  assert.deepEqual(r.nadirKarari.map((n) => n.set), ['45550']);
});

test('canlı index düşürülmüş (kabuk=[], R2\'de eski shim\'siz index duruyor) → kapı geçer', async () => {
  // 45550, 06.10: 2.25.9 `--dusur index.html` ile yayınlandı; R2'den silme yok, eski
  // android/dosya/index.html (shim'siz) yerinde kalır. Kapı canlı manifeste bakar → geçer.
  const { ops } = ortam();
  const kok = `${TABAN}/set/45550`;
  const m = imzaliManifest('45550', '2.25.9', []);
  const t = {
    [`${kok}/surum.json`]: JSON.stringify({ surum: '2.25.9', setKimligi: '45550' }),
    [`${kok}/manifest.json`]: m.govde,
    [`${kok}/manifest.json.sig`]: m.imza,
    [`${kok}/android/surum.json`]: JSON.stringify({ surum: '2.25.9' }),
    [`${kok}/android/dosya/index.html`]: '<html><head><script src="empp-fs-shim.js"></script>',
  };
  const getir = sahteGetir(t);
  const r = await oy.kos(oy.argsAyristir(['45550']), { ...ops, getir, sql: sahteSql() });
  const s = r.setler[0];
  assert.equal(s.canli.androidIndexShimli, null, 'manifestte index yok → index hiç sorulmaz');
  assert.equal(s.karar, 'sec');
  assert.match(s.sebep, /motor-farki/);
  assert.equal(s.tahminiSurum, '2.25.10');
  assert.ok(!s.komutlar[0].arg.includes('--index'), 'index geri getirilmez');
  assert.deepEqual(r.nadirKarari, []);
});

test('canlı index android-shim taşıyor → kapı geçer', async () => {
  const { ops } = ortam();
  const t = canliTablo('45550', { motorSha: 'e'.repeat(64),
    index: '<html><head><script src="empp-android-shim.js"></script>' });
  const r = await oy.kos(oy.argsAyristir(['45550']),
    { ...ops, getir: sahteGetir(t), sql: sahteSql() });
  assert.equal(r.setler[0].karar, 'sec');
});

test('ekleme var → Nadir listesi, yayınlanmaz, canlıya gidilmez', async () => {
  const { ops, bildirimler } = ortam();
  const getir = sahteGetir({});
  const r = await oy.kos(oy.argsAyristir(['45550', '--uygula']),
    { ...ops, getir, sql: sahteSql({ gecerliKitaplar: KITAPLAR5 }),
      adimKos: async () => assert.fail('nadir sette adım koşmamalı') });
  assert.equal(r.setler[0].karar, 'nadir');
  assert.deepEqual(r.nadirKarari.map((n) => n.set), ['45550']);
  assert.deepEqual(r.nadirKarari[0].bilesim.eklenen, [5]);
  assert.equal(getir.istekler.length, 0);
  assert.equal(bildirimler.length, 1);
  assert.match(bildirimler[0], /G 45550 nadir/);
});

test('kilit doluysa çıkış 75, DB okunmaz, log satırı yazılır', async () => {
  const { ops } = ortam();
  fs.writeFileSync(ops.kilitYolu, JSON.stringify({ pid: 424242, zaman: 'x' }));
  const sql = async () => assert.fail('kilit doluyken DB okunmamalı');
  const r = await oy.kos(oy.argsAyristir(['45550']),
    { ...ops, sql, yasiyorMu: (pid) => pid === 424242 });
  assert.equal(r.cikis, oy.CIKIS_KILIT);
  assert.equal(r.kilitDolu, true);
  assert.equal(logSatirlari(ops.logYolu)[0].olay, 'kilit-dolu');
  // Başkasının kilidi yerinde kalır.
  assert.equal(JSON.parse(fs.readFileSync(ops.kilitYolu, 'utf8')).pid, 424242);
  const m = await oy.main(['45550'], { ...ops, sql, yasiyorMu: () => true });
  assert.equal(m.cikis, 75);
  assert.match(m.metin, /KİLİT DOLU/);
});

test('ölü sahibin kilidi devralınır; koşu sonunda kilit bırakılır', async () => {
  const { ops } = ortam();
  fs.writeFileSync(ops.kilitYolu, JSON.stringify({ pid: 999999, zaman: 'x' }));
  const r = await oy.kos(oy.argsAyristir(['45550']),
    { ...ops, getir: sahteGetir({}), sql: sahteSql(), yasiyorMu: () => false });
  assert.equal(r.cikis, 0);
  assert.equal(fs.existsSync(ops.kilitYolu), false);
});

/* ------------------------------------------------------------------ uygula kipi (sahte adım) */

test('uygula: beyaz liste dışı set atlanır + bildirim (24 sa tekrar etmez)', async () => {
  const { ops, bildirimler } = ortam();
  // 06.10: 45550 artık listede (36 YDS seti). Liste dışı ama YDS yayıncılı (tabanı bilinen)
  // 99999 kullanılır: 'taban-bilinmiyor' değil, 'beyaz-liste-disi' yoluna düşmeli.
  const ek = { ...ops, getir: sahteGetir({}), sql: sahteSql({ id: '99999' }),
    adimKos: async () => assert.fail('beyaz liste dışında adım koşmamalı') };
  const r = await oy.kos(oy.argsAyristir(['99999', '--uygula']), ek);
  assert.equal(r.setler[0].karar, 'atla');
  assert.match(r.setler[0].sebep, /beyaz-liste-disi/);
  assert.equal(bildirimler.length, 1);
  await oy.kos(oy.argsAyristir(['99999', '--uygula']), ek);
  assert.equal(bildirimler.length, 1, 'aynı durum 24 saatte bir bildirilir');
});

test('uygula: beyaz listedeki set üç adımla koşar; doğrula yeni sürümle; log kanıtı', async () => {
  const { ops, bildirimler } = ortam();
  const kosulan = [];
  const adimKos = async (arg) => {
    kosulan.push(arg);
    if (arg[0] === 'yayinla') {
      return { kod: 0, stdout: JSON.stringify({ surum: '2.25.8' }), stderr: '' };
    }
    if (arg[0] === 'yukle') {
      return { kod: 0, stdout: JSON.stringify({ yuklenen: ['a', 'b'], cakisma: [],
        dogrula: { gecti: true } }), stderr: '' };
    }
    const ok = { gecti: true, surum: '2.25.8', hatalar: [] };
    return { kod: 0, stdout: JSON.stringify(ok), stderr: '' };
  };
  // 74390 yükleme beyaz listesinde (yukle.js).
  const r = await oy.kos(oy.argsAyristir(['74390', '--uygula']),
    { ...ops, getir: sahteGetir({}), sql: sahteSql({ id: '74390' }), adimKos });
  const s = r.setler[0];
  assert.equal(s.karar, 'yayinlandi');
  assert.deepEqual(kosulan.map((x) => x[0]), ['yayinla', 'yukle', 'dogrula']);
  assert.equal(kosulan[2][kosulan[2].length - 1], '2.25.8');
  const log = logSatirlari(ops.logYolu)[0];
  assert.equal(log.set, '74390');
  assert.equal(log.http, 404);
  assert.equal(log.yeniSurum, '2.25.8');
  assert.equal(log.dogrula, true);
  assert.equal(bildirimler.length, 1);
});

test('uygula: üret adımı düşerse sonrakiler koşmaz, karar hata, çıkış 1', async () => {
  const { ops } = ortam();
  const kosulan = [];
  const adimKos = async (arg) => {
    kosulan.push(arg[0]);
    return { kod: 1, stdout: '', stderr: 'HATA: anahtar zinciri okunamadı' };
  };
  const r = await oy.kos(oy.argsAyristir(['74390', '--uygula']),
    { ...ops, getir: sahteGetir({}), sql: sahteSql({ id: '74390' }), adimKos });
  assert.deepEqual(kosulan, ['yayinla']);
  assert.equal(r.setler[0].karar, 'hata');
  assert.equal(r.cikis, 1);
});

test('DB hatası: koşu hatası log + çıkış 1, kilit bırakılır', async () => {
  const { ops } = ortam();
  const r = await oy.kos(oy.argsAyristir(['45550']), { ...ops, sql: async () => {
    throw new Error('pipeline-sql başarısız (çıkış 255)');
  } });
  assert.equal(r.cikis, 1);
  assert.match(r.hata, /255/);
  assert.equal(fs.existsSync(ops.kilitYolu), false);
});

test('plan komutları yayinla.js ayrıştırıcısından geçer; Android ekleme kapısı ilgisiz', () => {
  const y = require('./yayinla');
  const k = oy.komutlariKur({ setKimligi: '45550', taban: TABAN, cikti: '/x', panel: 25,
    paketSurum: '2.25.7', ilk: false, dizinler: ['book1', 'book2'], motorYolu: '/m.js',
    tahminiSurum: '2.25.9' });
  const [u, yk, d] = k.map((c) => y.argsAyristir(c.arg));
  assert.equal(u.komut, 'yayinla');
  assert.deepEqual(u.motorlar, { book1: '/m.js', book2: '/m.js' });
  assert.equal(u.anahtarZinciri, true);
  assert.equal(u.ilk, false);
  assert.deepEqual(y.androidEklemeKapisi(u), []);
  assert.equal(yk.komut, 'yukle');
  assert.equal(yk.onayli, true);
  assert.equal(d.komut, 'dogrula');
  assert.equal(d.uzak, TABAN);
  assert.equal(d.surum, '2.25.9');
});

test('main: argüman hatası çıkış 2; --json geçerli JSON', async () => {
  assert.equal((await oy.main([])).cikis, 2);
  const { ops } = ortam();
  const m = await oy.main(['45550', '--json'], { ...ops, getir: sahteGetir({}), sql: sahteSql() });
  assert.equal(JSON.parse(m.metin).setler[0].karar, 'sec');
});

test('sentetik set id: menü panel listesinden kurulamıyorsa açık sebeple atlanır', async () => {
  const { ops } = ortam();
  const id = '9000001';
  const r = await oy.kos(oy.argsAyristir([id]), {
    ...ops,
    getir: sahteGetir({}),
    sql: sahteSql({ id }),
  });
  assert.equal(r.setler[0].karar, 'atla');
  assert.match(r.setler[0].sebep, /sentetik set — menü panel listesinden kurulamadı/);
});

/* ------------------------------------------------ katman motoru (2b111) ve kök (A1) */

function sha256Hex(v) {
  return crypto.createHash('sha256').update(v).digest('hex');
}

/** Geçici motor dizini: kancalı/kancasız 43e23 + eşlik + kanonik.json. */
function motorDizini({ kancali = true, eslik = 'dogru', katmanIcerik = 'katman motoru içeriği' } = {}) {
  const d = geciciDizin();
  const motor = Buffer.from(kancali ? `motor ${KATMAN} kancası` : 'motor kancasız');
  const katman = Buffer.from(katmanIcerik);
  fs.writeFileSync(path.join(d, MOTOR), motor);
  fs.writeFileSync(path.join(d, KATMAN), katman);
  const gercek = Buffer.from('katman motoru içeriği');
  const kayit = { ad: KATMAN, sha12: sha256Hex(gercek).slice(0, 12), boyut: gercek.length };
  const json = { sha12: sha256Hex(motor).slice(0, 12), boyut: motor.length };
  if (eslik === 'dogru') json.eslik = [kayit];
  else if (eslik === 'sha-yanlis') json.eslik = [{ ...kayit, sha12: '000000000000' }];
  else if (eslik === 'boyut-yanlis') json.eslik = [{ ...kayit, boyut: kayit.boyut + 1 }];
  else if (eslik === 'baska-ad') json.eslik = [{ ...kayit, ad: 'baska.js' }];
  fs.writeFileSync(path.join(d, 'kanonik.json'), JSON.stringify(json));
  return { d, json: path.join(d, 'kanonik.json'), dosya: path.join(d, MOTOR),
    katmanYolu: path.join(d, KATMAN), katmanSha: sha256Hex(katman) };
}

test('kanonikMotorOku: kancalı motor eşlik (2b111) kaydı ve dosyasıyla birlikte okunur', () => {
  const m = motorDizini();
  const k = oy.kanonikMotorOku(m.json, m.dosya);
  assert.ok(k);
  assert.equal(k.katman.sha256, m.katmanSha);
  assert.equal(k.katman.yol, m.katmanYolu);
  assert.equal(k.katman.sha12, m.katmanSha.slice(0, 12));
});

test('kanonikMotorOku: kancalı motorda eşlik yok/yanlış/bozuk → kanonik YOK (null)', () => {
  for (const eslik of ['yok', 'sha-yanlis', 'boyut-yanlis', 'baska-ad']) {
    const m = motorDizini({ eslik });
    assert.equal(oy.kanonikMotorOku(m.json, m.dosya), null, eslik);
  }
  // Kayıt doğru ama dosya içeriği değişmiş (sha12 tutmaz).
  const b = motorDizini({ katmanIcerik: 'başka içerik' });
  assert.equal(oy.kanonikMotorOku(b.json, b.dosya), null);
  // Eşlik dosyası hiç yok.
  const y = motorDizini();
  fs.unlinkSync(y.katmanYolu);
  assert.equal(oy.kanonikMotorOku(y.json, y.dosya), null);
});

test('kanonikMotorOku: kancasız motorda eşlik aranmaz (katman null, eski davranış)', () => {
  const m = motorDizini({ kancali: false, eslik: 'yok' });
  const k = oy.kanonikMotorOku(m.json, m.dosya);
  assert.ok(k);
  assert.equal(k.katman, null);
});

function canliKabuk(girdiler) {
  return { http: 200, surum: '2.0.5', hata: null, androidHttp: 200,
    manifest: { kabuk: girdiler.map(([yol, sha256]) => ({ yol, sha256 })) } };
}

test('canliKarari: katman sha256 de kanonik olmalı (bookN ve kok); katmansız → eski karar', () => {
  const tam = canliKabuk([[`book1/${MOTOR}`, KANONIK_SHA], [`book1/${KATMAN}`, KATMAN_SHA]]);
  assert.equal(oy.canliKarari(tam, ['book1'], KANONIK_SHA, KATMAN_SHA).karar, 'guncel');
  // Motor kanonik ama katman girdisi canlıda yok → seç.
  const eksik = canliKabuk([[`book1/${MOTOR}`, KANONIK_SHA]]);
  const e = oy.canliKarari(eksik, ['book1'], KANONIK_SHA, KATMAN_SHA);
  assert.equal(e.karar, 'sec');
  assert.match(e.sebep, /^katman-motor-farki\(book1\)$/);
  // Katman başka hash → seç.
  const eski = canliKabuk([[`book1/${MOTOR}`, KANONIK_SHA], [`book1/${KATMAN}`, 'f'.repeat(64)]]);
  assert.equal(oy.canliKarari(eski, ['book1'], KANONIK_SHA, KATMAN_SHA).karar, 'sec');
  // Kancasız kanonik (katman sha yok): eski davranış, katman girdisi aranmaz.
  assert.equal(oy.canliKarari(eksik, ['book1'], KANONIK_SHA).karar, 'guncel');
  // Kök (A1): yollar dizinsiz.
  const kok = canliKabuk([[MOTOR, KANONIK_SHA], [KATMAN, KATMAN_SHA]]);
  assert.equal(oy.canliKarari(kok, ['kok'], KANONIK_SHA, KATMAN_SHA).karar, 'guncel');
  const kokEksik = canliKabuk([[MOTOR, KANONIK_SHA]]);
  assert.match(oy.canliKarari(kokEksik, ['kok'], KANONIK_SHA, KATMAN_SHA).sebep,
    /katman-motor-farki\(kok\)/);
  // Motor önce denetlenir (ikisi de farklıysa sebep motor-farki).
  const ikisi = canliKabuk([[`book1/${MOTOR}`, 'e'.repeat(64)]]);
  assert.match(oy.canliKarari(ikisi, ['book1'], KANONIK_SHA, KATMAN_SHA).sebep, /^motor-farki/);
});

test('komutlariKur: --katman-motor her dizine; yayinla ayrıştırıcısı bookN ve kok kabul eder', () => {
  const y = require('./yayinla');
  const k = oy.komutlariKur({ setKimligi: '45550', taban: TABAN, cikti: '/x', panel: 25,
    paketSurum: '2.25.7', ilk: false, dizinler: ['book1', 'kok'], motorYolu: '/m.js',
    tahminiSurum: '2.25.9', katmanYolu: '/k.js' });
  const u = y.argsAyristir(k[0].arg);
  assert.deepEqual(u.motorlar, { book1: '/m.js', kok: '/m.js' });
  assert.deepEqual(u.katmanMotorlar, { book1: '/k.js', kok: '/k.js' });
  // Katman yolu yoksa (kancasız kanonik ya da yalnız menü yayını) bayrak üretilmez.
  const s = oy.komutlariKur({ setKimligi: '45550', taban: TABAN, cikti: '/x', panel: 25,
    paketSurum: '2.25.7', ilk: false, dizinler: ['book1'], motorYolu: '/m.js',
    tahminiSurum: '2.25.9' });
  assert.equal(s[0].arg.includes('--katman-motor'), false);
  assert.deepEqual(y.argsAyristir(s[0].arg).katmanMotorlar, {});
});

const KANONIK_KATMANLI = { ...KANONIK, katman: { sha12: KATMAN_SHA.slice(0, 12),
  sha256: KATMAN_SHA, boyut: 352602, yol: '/x/motor/' + KATMAN } };

test('kos: A1 seti (bookN yok, kökte motor) artık atlanmaz → kok + --katman-motor planı', async () => {
  const { ops } = ortam({ kanonik: KANONIK_KATMANLI,
    zipListe: [MOTOR, 'kapak/index.html', 'index.html'] });
  const r = await oy.kos(oy.argsAyristir(['45550'], {}),
    { ...ops, getir: sahteGetir({}), sql: sahteSql() });
  const s = r.setler[0];
  assert.equal(s.karar, 'sec');
  assert.deepEqual(s.motorDizinleri, ['kok']);
  assert.equal(r.kanonikKatman, KATMAN_SHA.slice(0, 12));
  const uret = s.plan[0];
  assert.ok(uret.includes(`--motor kok=/x/motor/${MOTOR}`), uret);
  assert.ok(uret.includes(`--katman-motor kok=/x/motor/${KATMAN}`), uret);
});

test('kos: bookN seti motoru güncel ama katman canlıda yok → seçilir (katman-motor-farki)', async () => {
  const { ops } = ortam({ kanonik: KANONIK_KATMANLI,
    zipListe: [`book1/${MOTOR}`, `book2/${MOTOR}`, MOTOR] });
  const eksik = await oy.kos(oy.argsAyristir(['45550'], {}),
    { ...ops, getir: sahteGetir(canliTablo('45550')), sql: sahteSql() });
  assert.equal(eksik.setler[0].karar, 'sec');
  assert.match(eksik.setler[0].sebep, /^katman-motor-farki\(book1,book2\)/);
  assert.ok(eksik.setler[0].plan[0].includes(`--katman-motor book2=/x/motor/${KATMAN}`));
  assert.equal(eksik.setler[0].plan[0].includes('kok='), false, 'bookN setinde kök yayınlanmaz');
  // Katman da canlıda kanonikse güncel.
  const { ops: ops2 } = ortam({ kanonik: KANONIK_KATMANLI,
    zipListe: [`book1/${MOTOR}`, `book2/${MOTOR}`, MOTOR] });
  const tam = await oy.kos(oy.argsAyristir(['45550'], {}),
    { ...ops2, getir: sahteGetir(canliTablo('45550', { katmanSha: KATMAN_SHA })),
      sql: sahteSql() });
  assert.equal(tam.setler[0].karar, 'guncel');
});
