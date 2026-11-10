'use strict';

/**
 * Yükleme bekliyor deposu + bekçi kararı + runner bağlantısı (gece üretimi, Nadir 10.11).
 * Gerçek ~/.empp-agent ve gerçek ağ YOK: geçici kökler, sahte API (http), enjekte yükleme.
 */

const test = require('node:test');
const { after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const { izoleOrtam } = require('./test-yalitim');
const YALITIM = izoleOrtam();
after(() => YALITIM.temizle());

const Y = require('./yukleme-bekliyor');
const runner = require('./runner');

const tmp = (ad) => fs.mkdtempSync(path.join(os.tmpdir(), `yukleme-bek-${ad}-`));
const JOB = (bookId = '74390', platform = 'macos') => ({
  bookId, platform, bookTitle: 'Test', publisherName: 'YDS', surum: '2.51.3', kaynakSurumu: '2.1.1',
  kanonikSurum: { motorSha12: 'abc', motorDurum: 'guncel' }, atlananUyeler: ['x'], icerikSurumleri: [{ id: '1', vs: '2' }],
});

function kur(boyut = 4000) {
  const cfg = { ...Y.ayarlar({}), yuklemeBekleyenKok: path.join(tmp('kok'), 'yb') };
  const work = tmp('work');
  const govde = crypto.randomBytes(boyut);
  const paket = path.join(work, 'artifact.dmg');
  fs.writeFileSync(paket, govde);
  return { cfg, paket, govde };
}

test('ayarlar: kök env ile ezilir, ömür 72 sa; anahtar bookId-platform-sürüm', () => {
  assert.equal(Y.ayarlar({ EMPP_YUKLEME_BEKLIYOR_KOK: '/x/y' }).yuklemeBekleyenKok, '/x/y');
  assert.equal(Y.ayarlar({}).yuklemeBekleyenOmurMs, 72 * 3600 * 1000);
  assert.match(Y.ayarlar({}).yuklemeBekleyenKok, /\.empp-agent[\\/]yukleme-bekliyor$/);
  assert.equal(Y.anahtar('74390', 'macos', '2.51.3'), '74390-macos-2.51.3');
  assert.equal(Y.anahtar('a b', 'mac/os', '1 2'), 'a-b-mac-os-1-2');
  assert.equal(Y.surumOf({ surum: '3', kaynakSurumu: '2' }), '3');
  assert.equal(Y.surumOf({ kaynakSurumu: '2' }), '2');
  assert.equal(Y.surumOf({}), 'surumsuz');
});

test('koy: kopya + manifest (sha256, boyut, job alanları, durum); kaynak yerinde; liste bulur', async () => {
  const { cfg, paket, govde } = kur();
  const k = await Y.koy({ paket, job: JOB(), surum: '2.51.3', cfg });
  assert.equal(path.basename(k.dizin), '74390-macos-2.51.3');
  assert.deepEqual(fs.readFileSync(path.join(k.dizin, 'artifact.dmg')), govde);
  assert.ok(fs.existsSync(paket), 'kaynak silinmez (iş dizinini runner temizler)');
  const m = await Y.manifestOku(k.dizin);
  assert.equal(m.sha256, crypto.createHash('sha256').update(govde).digest('hex'));
  assert.equal(m.boyut, govde.length);
  assert.equal(m.durum, 'yukleme-bekliyor');
  assert.equal(m.dosya, 'artifact.dmg');
  assert.equal(m.job.bookId, '74390');
  assert.deepEqual(m.job.kanonikSurum, { motorSha12: 'abc', motorDurum: 'guncel' });
  assert.deepEqual(m.job.atlananUyeler, ['x']);
  assert.deepEqual(m.job.icerikSurumleri, [{ id: '1', vs: '2' }]);
  const l = await Y.liste(cfg);
  assert.equal(l.length, 1);
  assert.equal(l[0].paketYolu, path.join(k.dizin, 'artifact.dmg'));
});

test('koy: aynı kimlik yeniden gelince eskisi eskiler/ altına TAŞINIR (silinmez)', async () => {
  const { cfg, paket } = kur();
  await Y.koy({ paket, job: JOB(), surum: '2.51.3', cfg });
  await Y.koy({ paket, job: JOB(), surum: '2.51.3', cfg });
  const eskiler = fs.readdirSync(path.join(cfg.yuklemeBekleyenKok, 'eskiler'));
  assert.equal(eskiler.length, 1);
  assert.match(eskiler[0], /^74390-macos-2\.51\.3-\d{8}-\d{6}/);
  assert.equal((await Y.liste(cfg)).length, 1);
});

test('liste: alt dizinler, geçici dizinler ve manifestsiz dizinler sayılmaz; en eskiden yeniye', async () => {
  const { cfg, paket } = kur();
  const a = await Y.koy({ paket, job: JOB('1'), surum: 's', cfg });
  const b = await Y.koy({ paket, job: JOB('2'), surum: 's', cfg });
  const ma = await Y.manifestOku(a.dizin);
  await Y.manifestYaz(a.dizin, { ...ma, zaman: '2026-11-10T02:00:00.000Z' });
  await Y.manifestYaz(b.dizin, { ...(await Y.manifestOku(b.dizin)), zaman: '2026-11-10T01:00:00.000Z' });
  fs.mkdirSync(path.join(cfg.yuklemeBekleyenKok, 'bos-dizin'));
  fs.mkdirSync(path.join(cfg.yuklemeBekleyenKok, '.gecici'));
  const l = await Y.liste(cfg);
  assert.deepEqual(l.map((x) => x.manifest.bookId), ['2', '1']);
});

test('sonuclandir: alt dizine taşır, manifest durum/sebep yazar, dosya korunur (silme yok)', async () => {
  const { cfg, paket } = kur();
  const k = await Y.koy({ paket, job: JOB(), surum: 's', cfg });
  const yeni = await Y.sonuclandir(cfg, k, 'yuklendi', { r2ObjectKey: 'k/anahtar' });
  assert.ok(!fs.existsSync(k.dizin));
  assert.ok(yeni.includes(`${path.sep}yuklendi${path.sep}`));
  assert.ok(fs.existsSync(path.join(yeni, 'artifact.dmg')));
  const m = await Y.manifestOku(yeni);
  assert.equal(m.durum, 'yuklendi');
  assert.equal(m.r2ObjectKey, 'k/anahtar');
});

test('kayitKarari: 72 sa → suresi-doldu; sha uyuşmaz/dosya yok → tutulmadi; aksi yukle', () => {
  const simdi = Date.parse('2026-11-13T12:00:00Z');
  const taze = { zaman: '2026-11-13T01:00:00Z' };
  assert.deepEqual(Y.kayitKarari({ manifest: taze, dosyaVar: true, shaUyuyor: true, simdiMs: simdi }), { eylem: 'yukle' });
  assert.equal(Y.kayitKarari({ manifest: taze, dosyaVar: true, shaUyuyor: false, simdiMs: simdi }).eylem, 'tutulmadi');
  assert.equal(Y.kayitKarari({ manifest: taze, dosyaVar: false, shaUyuyor: false, simdiMs: simdi }).eylem, 'tutulmadi');
  const eski = { zaman: '2026-11-10T11:00:00Z' }; // 73 sa
  assert.equal(Y.kayitKarari({ manifest: eski, dosyaVar: true, shaUyuyor: true, simdiMs: simdi }).eylem, 'suresi-doldu');
  const sinir = { zaman: '2026-11-10T12:00:00Z' }; // tam 72 sa → hâlâ yukle
  assert.equal(Y.kayitKarari({ manifest: sinir, dosyaVar: true, shaUyuyor: true, simdiMs: simdi }).eylem, 'yukle');
});

test('yuklemeHatasiKarari: 409/lease_not_held → tutulmadi; ağ/5xx/diğer → bekle', () => {
  assert.equal(Y.yuklemeHatasiKarari(new Error('result(completed) rejected: HTTP 409 {"error":"lease_not_held"}')), 'tutulmadi');
  assert.equal(Y.yuklemeHatasiKarari(new Error('lease_not_held')), 'tutulmadi');
  assert.equal(Y.yuklemeHatasiKarari({ response: { status: 409 } }), 'tutulmadi');
  assert.equal(Y.yuklemeHatasiKarari(new Error('result(completed) rejected: HTTP 503 {}')), 'bekle');
  assert.equal(Y.yuklemeHatasiKarari(new Error('R2 PUT failed after 6 attempts (last curl exit 56)')), 'bekle');
  assert.equal(Y.yuklemeHatasiKarari(new Error('ECONNRESET')), 'bekle');
  assert.equal(Y.yuklemeHatasiKarari(undefined), 'bekle');
});

function dizinAdlari(cfg, alt) {
  try { return fs.readdirSync(path.join(cfg.yuklemeBekleyenKok, alt)); } catch (_) { return []; }
}

test('bekciAdim: başarı → yuklendi/, /result için manifest job alanları yükleyiciye gider, nabızda TEK yükleme', async () => {
  const { cfg, paket } = kur();
  await Y.koy({ paket, job: JOB('1'), surum: 's', cfg });
  await Y.koy({ paket, job: JOB('2', 'android'), surum: 's', cfg });
  const cagri = [];
  const r = await Y.bekciAdim({
    cfg, olaganBirak: async () => {},
    yukle: async (job, yol) => { cagri.push({ job, yol }); return { r2ObjectKey: 'k1' }; },
  });
  assert.equal(r.yuklenen, '1-macos-s');
  assert.equal(cagri.length, 1);
  assert.equal(cagri[0].job.bookId, '1');
  assert.equal(cagri[0].job.kanonikSurum.motorSha12, 'abc');
  assert.equal(dizinAdlari(cfg, 'yuklendi').length, 1);
  assert.equal((await Y.liste(cfg)).length, 1, 'ikincisi sonraki nabıza kaldı');
  const r2 = await Y.bekciAdim({ cfg, olaganBirak: async () => {}, yukle: async () => ({}) });
  assert.equal(r2.yuklenen, '2-android-s');
  assert.equal((await Y.liste(cfg)).length, 0);
});

test('bekciAdim: sha uyuşmaz → tutulmadi/ + sunucuya olağan bırakma, YÜKLEME YOK', async () => {
  const { cfg, paket } = kur();
  const k = await Y.koy({ paket, job: JOB(), surum: 's', cfg });
  fs.appendFileSync(path.join(k.dizin, 'artifact.dmg'), 'bozuk'); // boyut da değişir
  const birak = [];
  let yuklendi = false;
  const r = await Y.bekciAdim({
    cfg, olaganBirak: async (j, s) => { birak.push({ j, s }); },
    yukle: async () => { yuklendi = true; return {}; },
  });
  assert.equal(yuklendi, false);
  assert.equal(birak.length, 1);
  assert.equal(birak[0].j.bookId, '74390');
  assert.match(birak[0].s, /^\[yukleme-bekliyor\]/);
  assert.equal(dizinAdlari(cfg, 'tutulmadi').length, 1);
  assert.equal(r.olaylar[0].eylem, 'tutulmadi');
});

test('bekciAdim: aynı boyutta içerik değişikliği de sha ile yakalanır', async () => {
  const { cfg, paket, govde } = kur();
  const k = await Y.koy({ paket, job: JOB(), surum: 's', cfg });
  const bozuk = Buffer.from(govde); bozuk[10] ^= 0xff;
  fs.writeFileSync(path.join(k.dizin, 'artifact.dmg'), bozuk);
  let yuklendi = false;
  await Y.bekciAdim({ cfg, olaganBirak: async () => {}, yukle: async () => { yuklendi = true; } });
  assert.equal(yuklendi, false);
  assert.equal(dizinAdlari(cfg, 'tutulmadi').length, 1);
});

test('bekciAdim: yükleme 409 lease_not_held → tutulmadi/ (olağan bırakma YOK), sıradaki kayda geçer', async () => {
  const { cfg, paket } = kur();
  await Y.koy({ paket, job: JOB('1'), surum: 's', cfg });
  await Y.koy({ paket, job: JOB('2'), surum: 's', cfg });
  await Y.manifestYaz(path.join(cfg.yuklemeBekleyenKok, '1-macos-s'),
    { ...(await Y.manifestOku(path.join(cfg.yuklemeBekleyenKok, '1-macos-s'))), zaman: '2026-11-10T00:00:00.000Z' });
  const birak = [];
  const sira = [];
  const r = await Y.bekciAdim({
    cfg, simdiMs: Date.parse('2026-11-10T05:00:00Z'),
    olaganBirak: async (j) => { birak.push(j.bookId); },
    yukle: async (job) => {
      sira.push(job.bookId);
      if (job.bookId === '1') throw new Error('result(completed) rejected: HTTP 409 {"error":"lease_not_held"}');
      return {};
    },
  });
  assert.deepEqual(sira, ['1', '2']);
  assert.deepEqual(birak, []);
  assert.equal(dizinAdlari(cfg, 'tutulmadi').length, 1);
  assert.equal(dizinAdlari(cfg, 'yuklendi').length, 1);
  assert.equal(r.yuklenen, '2-macos-s');
});

test('bekciAdim: ağ/5xx → YERİNDE kalır (taşınmaz), sonraki nabızda yeniden denenir', async () => {
  const { cfg, paket } = kur();
  await Y.koy({ paket, job: JOB(), surum: 's', cfg });
  let n = 0;
  const r = await Y.bekciAdim({
    cfg, olaganBirak: async () => {},
    yukle: async () => { n += 1; throw new Error('result(completed) rejected: HTTP 503 {}'); },
  });
  assert.equal(n, 1);
  assert.equal(r.yuklenen, null);
  assert.equal((await Y.liste(cfg)).length, 1);
  assert.equal(dizinAdlari(cfg, 'tutulmadi').length + dizinAdlari(cfg, 'yuklendi').length, 0);
  const r2 = await Y.bekciAdim({ cfg, olaganBirak: async () => {}, yukle: async () => ({ r2ObjectKey: 'k' }) });
  assert.equal(r2.yuklenen, '74390-macos-s');
});

test('bekciAdim: 72 saatten eski → sunucuya olağan bırakma + suresi-doldu/, yükleme YOK', async () => {
  const { cfg, paket } = kur();
  const k = await Y.koy({ paket, job: JOB(), surum: 's', cfg });
  await Y.manifestYaz(k.dizin, { ...(await Y.manifestOku(k.dizin)), zaman: '2026-11-10T00:00:00.000Z' });
  const birak = [];
  let yuklendi = false;
  const r = await Y.bekciAdim({
    cfg, simdiMs: Date.parse('2026-11-13T01:00:00Z'),
    olaganBirak: async (j, s) => { birak.push(s); },
    yukle: async () => { yuklendi = true; },
  });
  assert.equal(yuklendi, false);
  assert.equal(birak.length, 1);
  assert.equal(dizinAdlari(cfg, 'suresi-doldu').length, 1);
  assert.equal(r.olaylar[0].eylem, 'suresi-doldu');
  assert.equal((await Y.liste(cfg)).length, 0);
});

test('bekciAdim: bırakma düşse de (fırlatsa) kayıt taşınır, bekçi çökmez', async () => {
  const { cfg, paket } = kur();
  const k = await Y.koy({ paket, job: JOB(), surum: 's', cfg });
  await Y.manifestYaz(k.dizin, { ...(await Y.manifestOku(k.dizin)), zaman: '2020-01-01T00:00:00.000Z' });
  await Y.bekciAdim({ cfg, olaganBirak: async () => { throw new Error('ağ'); }, yukle: async () => {} });
  assert.equal(dizinAdlari(cfg, 'suresi-doldu').length, 1);
});

// --- runner bağlantısı: kira bırakma gövdesi + tutuldu yoksa tutulmadi ---------------------
const AUTH = { agentId: 'ajan-test', token: 'tok-123' };

async function sahteApi(yanit, govde) {
  const istekler = [];
  const sunucu = http.createServer((req, res) => {
    let g = '';
    req.on('data', (c) => { g += c; });
    req.on('end', () => { istekler.push({ url: req.url, govde: g }); yanit(res); });
  });
  await new Promise((r) => sunucu.listen(0, '127.0.0.1', r));
  const onceki = runner.CONFIG.apiBase;
  runner.CONFIG.apiBase = `http://127.0.0.1:${sunucu.address().port}`;
  try { return await govde(istekler); } finally {
    runner.CONFIG.apiBase = onceki;
    await new Promise((r) => sunucu.close(r));
  }
}

function runnerKokuAyarla() {
  const onceki = runner.CONFIG.yuklemeBekleyenKok;
  runner.CONFIG.yuklemeBekleyenKok = path.join(tmp('rk'), 'yb');
  return () => { runner.CONFIG.yuklemeBekleyenKok = onceki; };
}

test('yuklemeBekliyoreAl: /release gövdesi durum=yukleme-bekliyor + sebep etiketi; tutuldu:true → depoda kalır', async () => {
  const geri = runnerKokuAyarla();
  try {
    const { paket } = kur();
    await sahteApi((res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"status":"ok","tutuldu":true}'); },
      async (istekler) => {
        const r = await runner.yuklemeBekliyoreAl(AUTH, JOB(), paket);
        assert.equal(r.tutuldu, true);
        assert.equal(istekler.length, 1);
        assert.equal(istekler[0].url, '/agents/ajan-test/release');
        const g = JSON.parse(istekler[0].govde);
        assert.equal(g.durum, 'yukleme-bekliyor');
        assert.equal(g.hazir, '74390-macos-2.51.3');
        assert.match(g.sebep, /^\[yukleme-bekliyor\] gece üretimi, ofiste yüklenecek/);
        assert.equal(g.bookId, '74390');
        assert.equal((await Y.liste(runner.CONFIG)).length, 1);
        assert.equal(dizinAdlari(runner.CONFIG, 'tutulmadi').length, 0);
      });
  } finally { geri(); }
});

test('yuklemeBekliyoreAl: yanıtta tutuldu YOKSA (eski sunucu) kayıt tutulmadi/ altına taşınır', async () => {
  const geri = runnerKokuAyarla();
  try {
    const { paket } = kur();
    await sahteApi((res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"status":"ok"}'); },
      async () => {
        const r = await runner.yuklemeBekliyoreAl(AUTH, JOB(), paket);
        assert.equal(r.tutuldu, false);
        assert.equal((await Y.liste(runner.CONFIG)).length, 0);
        const t = dizinAdlari(runner.CONFIG, 'tutulmadi');
        assert.equal(t.length, 1);
        const m = await Y.manifestOku(path.join(runner.CONFIG.yuklemeBekleyenKok, 'tutulmadi', t[0]));
        assert.equal(m.durum, 'tutulmadi');
        assert.match(m.sebep, /TUTMADI/);
      });
  } finally { geri(); }
});

test('kaynak sırası: yuklemeBekliyoreAl currentJob düşürmeyi release\'ten ÖNCE yapar; processJob kararı claim anında sabitler', () => {
  const k = fs.readFileSync(path.join(__dirname, 'runner.js'), 'utf8');
  const f = k.slice(k.indexOf('async function yuklemeBekliyoreAl'));
  const govde = f.slice(0, f.indexOf('\n}\n'));
  assert.ok(govde.indexOf('currentJob = null') > -1 && govde.indexOf('currentJob = null') < govde.indexOf('releaseJobYanit('));
  const pj = k.slice(k.indexOf('async function processJob'));
  assert.ok(pj.indexOf('yuklemeErtelemeKarari(') > -1 && pj.indexOf('yuklemeErtelemeKarari(') < pj.indexOf('windowsSerit.onKosul(job)'),
    'karar iş başında (claim anında, kaynak indirilmeden) verilir');
  assert.ok(pj.indexOf('yuklemeBekliyoreAl(') > pj.indexOf('await basliksizKabul('), 'depoya alma kapılardan SONRA');
});
