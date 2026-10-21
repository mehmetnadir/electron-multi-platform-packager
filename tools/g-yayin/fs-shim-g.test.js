'use strict';

/**
 * KÖK `empp-fs-shim.js` G kapsamı (`--fs-shim`) — 21.10.
 *
 * Neden var: G köprüsü (eski ana süreçte G güncellemesi inince yeniden başlat + aynı sayfa) renderer
 * dosyası `empp-fs-shim.js` içindedir. Sahadaki eski paketlere bu dosya ancak G ile gider. Kapsam:
 * YALNIZ Electron ucu (Android paketinde bu dosya yok, `empp-android-shim.js` kullanılır); ana süreç
 * dosyaları (`main.js`, `empp-set-guncelleyici.js`) G kapsamına GİRMEZ.
 *
 * Gerçek `durum.js`, `yayinla.js`, GERÇEK Electron istemcisi (`kitap-guncelleyici`, gerçek HTTP
 * 127.0.0.1) ve GERÇEK Android istemcisi (`empp-g-istemci.js`) kullanılır; Android ağ köprüsü sahtedir.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const y = require('./yayinla');
const anahtar = require('./anahtar');
const durum = require('./durum');
const kg = require('../../src/runtime/kitap-guncelleyici');
const G = require('../../src/platforms/android/empp-g-istemci.js');
const kabuk = require('../../src/packaging/set-kabuk');

const S = durum.FS_SHIM_DOSYA_ADI;
const M = durum.MOTOR_DOSYA_ADI;
const SET = '81902';
const TABAN = 'https://ornek.invalid/guncelleme';
const PAKET_SHIM = path.join(__dirname, '..', '..', 'src', 'platforms', 'common', 'fs-shim.js');
const sha = (v) => crypto.createHash('sha256').update(v).digest('hex');
const { spawnSync } = require('child_process');

/**
 * Kapı tabanı git HEAD'dir (21.10): testler geliştiricinin çalışma ağacına bağlı kalmasın diye
 * paketleyicinin shim'i geçici bir depoya COMMITLENİR (`ops.gitKok`). `veri` verilmezse bugünkü shim.
 */
function gitDeposu(veri) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'g-fs-shim-git-'));
  const hedef = path.join(d, y.PAKET_FS_SHIM_GIT);
  fs.mkdirSync(path.dirname(hedef), { recursive: true });
  fs.writeFileSync(hedef, veri == null ? fs.readFileSync(PAKET_SHIM) : veri);
  const git = (...a) => {
    const r = spawnSync('git', ['-C', d, '-c', 'user.name=t', '-c', 'user.email=t@t.invalid', ...a], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  git('init', '-q');
  git('add', '-A');
  git('commit', '-q', '-m', 'shim');
  return { d, hedef, commit: git('rev-parse', 'HEAD') };
}
let DEPO = null;
const depo = () => (DEPO = DEPO || gitDeposu());
const ozet = (s) => ({ sha256: sha(s), boyut: Buffer.byteLength(s) });

function ortam() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'g-fs-shim-'));
  const { privateKey } = crypto.generateKeyPairSync('ed25519');
  const anahtarYolu = path.join(d, 'test.key');
  fs.writeFileSync(anahtarYolu, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  const yaz = (ad, v) => {
    const p = path.join(d, 'girdi', ad);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, v);
    return p;
  };
  return { d, anahtarYolu, acik: anahtar.acikAnahtarB64(privateKey), yaz, cikti: path.join(d, 'c') };
}

async function uret(o, ek = {}, ops = {}) {
  return y.yayinla(
    {
      komut: 'yayinla',
      setKimligi: SET,
      taban: o.taban || TABAN,
      cikti: o.cikti,
      anahtarDosya: o.anahtarYolu,
      ilk: true,
      oncekiSurum: '2.81.1',
      panel: 81,
      fsShim: PAKET_SHIM,
      motorlar: { book1: o.yaz(M, 'motor-v1') },
      katmanMotorlar: {},
      ekle: {},
      cikar: [],
      ...ek,
    },
    { gunluk: () => {}, gitKok: depo().d, ...ops },
  );
}

const oku = (o, ...p) => fs.readFileSync(path.join(o.cikti, 'set', SET, ...p));

/** Android köprüsü (katman-motor.test.js ile aynı): ağ yerine `<cikti>/set/<id>/android/…`. */
function kopru(o, paketSurumu) {
  const aDizin = path.join(o.cikti, 'set', SET, 'android');
  const kok = `${TABAN}/set/${SET}/android`;
  const kayit = { uygula: [] };
  const yerel = {
    yapilandirma: async () => ({
      metin: JSON.stringify({ setKimligi: SET, taban: TABAN, imza: { alg: 'ed25519', acikAnahtar: o.acik } }),
      paket: JSON.stringify({ surum: paketSurumu }),
    }),
    durum: async () => ({ surum: null }),
    getir: async ({ adres }) => {
      if (!adres.startsWith(kok + '/')) return { durum: 404 };
      const p = path.join(aDizin, ...adres.slice(kok.length + 1).split('/').map(decodeURIComponent));
      if (!fs.existsSync(p)) return { durum: 404 };
      return { durum: 200, b64: fs.readFileSync(p).toString('base64') };
    },
    ozetler: async ({ yollar }) => ({ ozetler: Object.fromEntries(yollar.map((x) => [x, null])) }),
    yaz: async () => ({ tamam: true }),
    kitapKur: async () => {
      throw new Error('kitap yok');
    },
    uygula: async (p) => {
      kayit.uygula.push(p);
      return { surum: p.surum };
    },
  };
  return { yerel, kayit };
}

/* ------------------------------------------------------------------ durum.js */

test('durum: kök empp-fs-shim.js G kapsamında; ana süreç ve başka kök dosyaları DEĞİL', () => {
  assert.equal(S, 'empp-fs-shim.js');
  assert.equal(durum.gYoluMu(S), true);
  for (const y2 of [
    'main.js', 'electron.js', 'package.json', 'empp-set-guncelleyici.js', 'empp-icerik-guncelleme.js',
    'empp-set.json', 'empp-android-shim.js', 'empp-ag-politikasi.js', 'app-update.yml',
    `book1/${S}`, `kapak/${S}`, `${S}.bak`, 'EMPP-FS-SHIM.JS',
  ]) {
    assert.equal(durum.gYoluMu(y2), false, y2);
  }
});

test('durum: kök shim Android dışıdır; index/motor/menü Android kapsamında kalır', () => {
  assert.equal(durum.androidDisiMi(S), true);
  for (const y2 of ['index.html', M, `book1/${M}`, ...durum.MENU_YOLLARI]) {
    assert.equal(durum.androidDisiMi(y2), false, y2);
  }
});

test('durum.birlestir: yalnız shim yeterli değişikliktir; bozuk özet ve aynı yayında --dusur RED', () => {
  const r = durum.birlestir(null, { shim: ozet('shim-v1') });
  assert.deepEqual(r.kabuk, [{ yol: S, ...ozet('shim-v1') }]);
  assert.deepEqual(r.ozet.degisenKabuk, [S]);
  assert.throws(() => durum.birlestir(null, { shim: { sha256: 'x', boyut: 1 } }), /fs-shim özeti bozuk/);
  const onceki = { kabuk: [{ yol: S, ...ozet('shim-v1') }], kitaplar: [] };
  assert.throws(() => durum.birlestir(onceki, { shim: ozet('shim-v2'), dusur: [S] }), /yeniden yazılıyor/);
  // Önceki imzalı durumdan taşınır; --dusur ile düşer.
  const t = durum.birlestir(onceki, { index: ozet('<html>') });
  assert.ok(t.ozet.tasinanKabuk.includes(S));
  const d = durum.birlestir(onceki, { dusur: [S] });
  assert.deepEqual(d.ozet.dusenKabuk, [S]);
});

test('durum.oncekiDurum: önceki manifestte main.js / empp-set-guncelleyici.js kabuk girdisi RED', () => {
  for (const yol of ['main.js', 'empp-set-guncelleyici.js']) {
    assert.throws(
      () => durum.birlestir({ kabuk: [{ yol, ...ozet('x') }], kitaplar: [] }, { shim: ozet('s') }),
      /G kapsamı dışında/,
      yol,
    );
  }
});

test('istemci: ana süreç dosyaları örtüde etkisiz kalır (ORTU_ETKISIZ_KOK değişmedi), kök shim etkili', () => {
  for (const yol of ['main.js', 'empp-set-guncelleyici.js', 'empp-icerik-guncelleme.js', 'package.json']) {
    assert.equal(kg.ortudeEtkisizMi(yol), true, yol);
  }
  assert.equal(kg.ortudeEtkisizMi(S), false);
});

/* ------------------------------------------------------- yayinla: Electron ucu */

test('yayinla --fs-shim: canonical manifestte kök shim, sha256 = paketleyicinin shim\'i; android manifestinde YOK', async () => {
  const o = ortam();
  const r = await uret(o);
  const paket = fs.readFileSync(PAKET_SHIM);
  const m = JSON.parse(oku(o, 'manifest.json'));
  const a = JSON.parse(oku(o, 'android', 'manifest.json'));
  const g = m.kabuk.find((x) => x.yol === S);
  assert.ok(g, 'kök shim canonical manifestte');
  assert.equal(g.sha256, sha(paket));
  assert.equal(g.boyut, paket.length);
  assert.ok(oku(o, 'dosya', S).equals(paket), 'yayınlanan dosya paketteki shim ile bayt-aynı');
  assert.deepEqual(a.kabuk.map((x) => x.yol), [`book1/${M}`], 'android manifestinde shim yok');
  for (const alan of ['sema', 'kanal', 'setKimligi', 'surum', 'onceki', 'uretim', 'anahtar', 'kitaplar']) {
    assert.deepEqual(a[alan], m[alan], `android.${alan} canonical ile aynı`);
  }
  assert.ok(anahtar.dogrula(oku(o, 'manifest.json'), oku(o, 'manifest.json.sig').toString('utf8'), o.acik));
  assert.ok(anahtar.dogrula(oku(o, 'android', 'manifest.json'), oku(o, 'android', 'manifest.json.sig').toString('utf8'), o.acik));
  assert.ok(!fs.existsSync(path.join(o.cikti, 'set', SET, 'android', 'dosya', S)), 'android/dosya altında shim yok');
  const plan = JSON.parse(fs.readFileSync(r.plan, 'utf8'));
  assert.ok(plan.yukle.some((p) => p.anahtar === `guncelleme/set/${SET}/dosya/${S}`));
  assert.ok(!plan.yukle.some((p) => p.anahtar.includes(`android/dosya/${S}`)), 'yükleme planı Android\'e shim taşımaz');
  const d = y.ciktiDogrula({ cikti: o.cikti, setKimligi: SET, acik: o.acik });
  assert.equal(d.gecti, true, d.hatalar.join('; '));
});

test('sentinel: paketleyici kök shim\'i PAKET_FS_SHIM\'den bayt-aynı kopyalar (yayınlanan sha256 = paketteki)', () => {
  assert.equal(path.resolve(y.PAKET_FS_SHIM), path.resolve(PAKET_SHIM));
  const ps = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'packaging', 'packagingService.js'), 'utf8');
  assert.match(
    ps,
    /fs\.copy\(path\.join\(__dirname, '\.\.\/platforms\/common\/fs-shim\.js'\), path\.join\(appPath, 'empp-fs-shim\.js'\)\)/,
  );
});

test('android istemcisi (GERÇEK kod): shim\'li yayının android ucu KABUL, uygulanan dosyalarda shim yok', async () => {
  const o = ortam();
  await uret(o);
  const k = kopru(o, '2.81.1');
  const r = await G.guncellemeyiCalistir({ yerel: k.yerel, kabuk, subtle: crypto.webcrypto.subtle });
  assert.equal(r.durum, 'guncellendi', JSON.stringify(r));
  assert.deepEqual(k.kayit.uygula[0].dosyalar.map((x) => x.yol), [`book1/${M}`]);
});

test('Electron istemcisi (GERÇEK kod, gerçek HTTP): kök shim örtüye girer, nesne baytları paketteki shim', async () => {
  const o = ortam();
  const sunucu = http.createServer((istek, yanit) => {
    const yol = decodeURIComponent(istek.url.split('?')[0]);
    const p = yol.startsWith('/guncelleme/') ? path.join(o.cikti, ...yol.slice(12).split('/')) : null;
    if (!p || !p.startsWith(o.cikti + path.sep) || !fs.existsSync(p) || !fs.statSync(p).isFile()) {
      yanit.statusCode = 404;
      yanit.end('yok');
      return;
    }
    yanit.end(fs.readFileSync(p));
  });
  await new Promise((c) => sunucu.listen(0, '127.0.0.1', c));
  try {
    o.taban = `http://127.0.0.1:${sunucu.address().port}/guncelleme`;
    await uret(o);
    const kok = path.join(o.d, 'kurulum', 'resources', 'app.asar');
    fs.mkdirSync(path.join(kok, 'book1'), { recursive: true });
    fs.writeFileSync(path.join(kok, 'index.html'), '<html>menu</html>');
    fs.writeFileSync(path.join(kok, S), '/* eski shim */');
    fs.writeFileSync(path.join(kok, 'book1', M), 'motor-v0');
    const ortuKoku = path.join(path.dirname(kok), 'empp-guncelleme');
    const set = { sema: 2, setKimligi: SET, taban: o.taban, imza: { alg: 'ed25519', acikAnahtar: o.acik } };
    const r = await kg.guncellemeyiCalistir({ taban: o.taban, set, kok, ortuKoku, zamanAsimi: 5000, gunluk: () => {} });
    assert.equal(r.durum, 'guncellendi', JSON.stringify(r));
    const d = kg.ortuDurumuYukle({ kok, ortuKoku, set });
    assert.equal(d.gecerli, true, d.sebep);
    assert.equal(d.surum, r.surum || d.surum);
    assert.ok(d.ortuYollari.has(S), 'etkin örtü yolları kök shim\'i içerir');
    const hedef = kg.ortuCozMutlak(d, kok, path.join(kok, S));
    assert.ok(hedef && hedef.tur === 'ortu', 'kök shim örtüden çözülür');
    assert.ok(fs.readFileSync(hedef.yol).equals(fs.readFileSync(PAKET_SHIM)), 'sunulan baytlar paketteki shim');
    assert.equal(kg.ortuCozMutlak(d, kok, path.join(kok, 'main.js')), null, 'main.js örtüden sunulmaz');
  } finally {
    await new Promise((c) => sunucu.close(c));
  }
});

/* ------------------------------------------------------------------- kapılar */

test('kapı: paketleyicinin shim\'i olmayan JS RED (yayın yok)', async () => {
  const o = ortam();
  await assert.rejects(uret(o, { fsShim: o.yaz('baska.js', 'console.log(1);\n') }), /paketleyicinin shim'i değil/);
  assert.ok(!fs.existsSync(path.join(o.cikti, 'set', SET, 'manifest.json')));
});

test('kapı: sözdizimi bozuk shim RED (node --check)', async () => {
  const o = ortam();
  const bozuk = o.yaz(S, 'function ( {\n');
  await assert.rejects(uret(o, { fsShim: bozuk }, { paketShim: bozuk }), /node --check\) geçmedi/);
  assert.ok(!fs.existsSync(path.join(o.cikti, 'set', SET, 'manifest.json')));
});

test('kapı: paketleyicinin shim\'i node --check geçer; geçici kopya kalmaz', () => {
  const g = fs.mkdtempSync(path.join(os.tmpdir(), 'g-fs-shim-k-'));
  const r = y.fsShimDenetle(fs.readFileSync(PAKET_SHIM), PAKET_SHIM, g, { gitKok: depo().d });
  assert.deepEqual(fs.readdirSync(g), []);
  assert.deepEqual(r, { commit: depo().commit, sha256: sha(fs.readFileSync(PAKET_SHIM)), kaynak: 'git HEAD:' + y.PAKET_FS_SHIM_GIT });
});

test('kapı (21.10): çalışma ağacında değiştirilmiş, commitlenmemiş shim RED — dosya kendisiyle karşılaştırılmaz', () => {
  const g = fs.mkdtempSync(path.join(os.tmpdir(), 'g-fs-shim-k-'));
  const rp = gitDeposu('/* commitli shim */\n');
  fs.writeFileSync(rp.hedef, '/* commitlenmemiş değişiklik */\n');
  // Belgelenen kullanım: --fs-shim <depo>/src/platforms/common/fs-shim.js (aynı dosya).
  assert.throws(() => y.fsShimDenetle(fs.readFileSync(rp.hedef), rp.hedef, g, { gitKok: rp.d }), /commitlenmeden yayınlanmaz/);
  const r = y.fsShimDenetle(Buffer.from('/* commitli shim */\n'), rp.hedef, g, { gitKok: rp.d });
  assert.equal(r.commit, rp.commit);
});

test('kapı (21.10): git deposu yoksa ya da shim HEAD\'de yoksa RED (kapalı yönde)', () => {
  const g = fs.mkdtempSync(path.join(os.tmpdir(), 'g-fs-shim-k-'));
  const bos = fs.mkdtempSync(path.join(os.tmpdir(), 'g-fs-shim-depo-yok-'));
  assert.throws(() => y.fsShimDenetle(fs.readFileSync(PAKET_SHIM), PAKET_SHIM, g, { gitKok: bos }), /git HEAD'den okunamadı/);
});

test('sentinel: PAKET_FS_SHIM_GIT depo köküne göre paketleyicinin shim yolu', () => {
  assert.equal(path.resolve(__dirname, '..', '..', y.PAKET_FS_SHIM_GIT), path.resolve(PAKET_SHIM));
});

test('yayinla raporu: kök shim kaynağı (commit + sha256) yazılır', async () => {
  const o = ortam();
  const r = await uret(o);
  assert.deepEqual(r.kokFsShim, { commit: depo().commit, sha256: sha(fs.readFileSync(PAKET_SHIM)), kaynak: 'git HEAD:' + y.PAKET_FS_SHIM_GIT });
  assert.deepEqual(JSON.parse(fs.readFileSync(r.plan, 'utf8')).kokFsShim, r.kokFsShim);
  assert.equal(r.kopruKapali, false);
  assert.ok(!('kopru' in JSON.parse(oku(o, 'manifest.json'))), 'bayrak yoksa manifest alanı yok');
});

test('--kopru-kapali: imzalı manifestte kopru:false; istemci kabul eder; köprü bu sürümü kapalı görür', async () => {
  assert.equal(y.argsAyristir(['--kopru-kapali']).kopruKapali, true);
  assert.equal(y.argsAyristir([]).kopruKapali, false);
  const o = ortam();
  const sunucu = http.createServer((istek, yanit) => {
    const yol = decodeURIComponent(istek.url.split('?')[0]);
    const p = yol.startsWith('/guncelleme/') ? path.join(o.cikti, ...yol.slice(12).split('/')) : null;
    if (!p || !fs.existsSync(p) || !fs.statSync(p).isFile()) { yanit.statusCode = 404; yanit.end('yok'); return; }
    yanit.end(fs.readFileSync(p));
  });
  await new Promise((c) => sunucu.listen(0, '127.0.0.1', c));
  try {
    o.taban = `http://127.0.0.1:${sunucu.address().port}/guncelleme`;
    const r = await uret(o, { kopruKapali: true });
    assert.equal(r.kopruKapali, true);
    const m = JSON.parse(oku(o, 'manifest.json'));
    assert.equal(m.kopru, false);
    assert.ok(anahtar.dogrula(oku(o, 'manifest.json'), oku(o, 'manifest.json.sig').toString('utf8'), o.acik), 'imzalı');
    assert.equal(JSON.parse(oku(o, 'android', 'manifest.json')).kopru, false);
    const kok = path.join(o.d, 'kurulum', 'resources', 'app.asar');
    fs.mkdirSync(path.join(kok, 'book1'), { recursive: true });
    fs.writeFileSync(path.join(kok, 'index.html'), '<html>menu</html>');
    fs.writeFileSync(path.join(kok, 'book1', M), 'motor-v0');
    const ortuKoku = path.join(path.dirname(kok), 'empp-guncelleme');
    const set = { sema: 2, setKimligi: SET, taban: o.taban, imza: { alg: 'ed25519', acikAnahtar: o.acik } };
    fs.writeFileSync(path.join(kok, 'empp-set.json'), JSON.stringify(set));
    const k = await kg.guncellemeyiCalistir({ taban: o.taban, set, kok, ortuKoku, zamanAsimi: 5000, gunluk: () => {} });
    assert.equal(k.durum, 'guncellendi', JSON.stringify(k));
    const d = kg.ortuDurumuYukle({ kok, ortuKoku, set });
    assert.equal(d.gecerli, true, d.sebep);
    const kopruShim = require('../../src/platforms/common/fs-shim');
    assert.equal(kopruShim.gkKopruKapali(fs, path, ortuKoku, d, kg), true, 'köprü kapalı görür');
  } finally {
    await new Promise((c) => sunucu.close(c));
  }
});

// 2. inceleme Y1 (21.10): kapatma bayrağı yalnız o yayının manifestindeydi; bayraksız otomatik yayın
// v(N+1), v(N)'i görmeyen tahtada hatalı köprüyü yeniden açardı. Bayrak önceki imzalı manifestten devralınır.
test('Y1: kapatma bayrağı BİRİKİMLİ — bayraksız sonraki yayın devralır; --kopru-acik kaldırır [GERİLEME]', async () => {
  assert.equal(y.argsAyristir(['--kopru-acik']).kopruAcik, true);
  assert.equal(y.argsAyristir([]).kopruAcik, false);
  const o = ortam();
  const m = () => JSON.parse(oku(o, 'manifest.json'));
  const imzaliMi = () => anahtar.dogrula(oku(o, 'manifest.json'), oku(o, 'manifest.json.sig').toString('utf8'), o.acik);
  const r1 = await uret(o, { kopruKapali: true });
  assert.equal(r1.kopruKapali, true);
  assert.equal(r1.kopruDevralindi, false);
  const r2 = await uret(o, { ilk: false, oncekiSurum: null, motorlar: { book1: o.yaz(`motor-v2/${M}`, 'motor-v2') } });
  assert.equal(m().surum, r2.surum);
  assert.equal(m().kopru, false, 'bayraksız sonraki yayın kapatmayı korur');
  assert.equal(JSON.parse(oku(o, 'android', 'manifest.json')).kopru, false);
  assert.ok(imzaliMi());
  assert.equal(r2.kopruKapali, true);
  assert.equal(r2.kopruDevralindi, true);
  const r3 = await uret(o, { ilk: false, oncekiSurum: null, kopruAcik: true, motorlar: { book1: o.yaz(`motor-v3/${M}`, 'motor-v3') } });
  assert.ok(!('kopru' in m()), '--kopru-acik bayrağı kaldırır');
  assert.ok(imzaliMi());
  assert.equal(r3.kopruKapali, false);
  const r4 = await uret(o, { ilk: false, oncekiSurum: null, motorlar: { book1: o.yaz(`motor-v4/${M}`, 'motor-v4') } });
  assert.ok(!('kopru' in m()), 'açıldıktan sonra devralınacak bayrak yok');
  assert.equal(r4.kopruKapali, false);
  await assert.rejects(uret(o, { ilk: false, oncekiSurum: null, kopruAcik: true, kopruKapali: true,
    motorlar: { book1: o.yaz(`motor-v5/${M}`, 'motor-v5') } }), /birlikte verilemez/);
});

test('Y1: otomatik yayının üretim komutu da bayrağı devralır (komutlariKur → yayinla)', async () => {
  const o = ortam();
  await uret(o, { kopruKapali: true });
  const oto = require('./otomatik-yayin');
  const komut = oto.komutlariKur({ setKimligi: SET, taban: TABAN, cikti: o.cikti, panel: 81, paketSurum: '2.81.1',
    ilk: false, dizinler: ['book1'], motorYolu: o.yaz(`motor-oto/${M}`, 'motor-oto'), tahminiSurum: '2.81.3' })
    .find((k) => k.ad === 'uret');
  assert.ok(!komut.arg.includes('--kopru-acik') && !komut.arg.includes('--kopru-kapali'), 'otomatik yayın bayrak vermez');
  const a = y.argsAyristir(komut.arg);
  // Canlı yerine yerel imzalı durum + test anahtarı (ağ ve Anahtar Zinciri yok).
  Object.assign(a, { anahtarZinciri: false, anahtarDosya: o.anahtarYolu,
    oncekiManifest: path.join(o.cikti, 'set', SET, 'manifest.json') });
  const r = await y.yayinla(a, { gunluk: () => {}, gitKok: depo().d });
  assert.equal(r.kopruDevralindi, true);
  assert.equal(JSON.parse(oku(o, 'manifest.json')).kopru, false);
});

test('Y1: --kopru-acik + --kopru-kapali çelişkisi anahtar ve girdi okunmadan düşer', async () => {
  const o = ortam();
  const a = y.argsAyristir(['--set-kimligi', SET, '--taban', TABAN, '--cikti', o.cikti, '--panel', '81',
    '--kopru-acik', '--kopru-kapali']);
  Object.assign(a, { anahtarZinciri: false, anahtarDosya: path.join(o.cikti, 'yok', 'anahtar.pem') });
  await assert.rejects(y.yayinla(a, { gunluk: () => {}, gitKok: depo().d }), /birlikte verilemez/);
});

test('kopruKarari: saf karar tablosu', () => {
  assert.equal(y.kopruKarari({}, null), false);
  assert.equal(y.kopruKarari({}, { kopru: false }), true);
  assert.equal(y.kopruKarari({}, { kopru: true }), false);
  assert.equal(y.kopruKarari({ kopruKapali: true }, null), true);
  assert.equal(y.kopruKarari({ kopruAcik: true }, { kopru: false }), false);
  assert.throws(() => y.kopruKarari({ kopruAcik: true, kopruKapali: true }, null), /birlikte verilemez/);
});

test('argsAyristir: --fs-shim <yol>; değersiz RED', () => {
  assert.equal(y.argsAyristir(['--fs-shim', '/a/empp-fs-shim.js']).fsShim, '/a/empp-fs-shim.js');
  assert.equal(y.argsAyristir([]).fsShim, null);
  assert.throws(() => y.argsAyristir(['--fs-shim']), /değer verilmedi/);
});

test('yayinla: --fs-shim yoksa manifestte shim yok, android manifesti canonical ile BAYT AYNI', async () => {
  const o = ortam();
  await uret(o, { fsShim: null });
  assert.ok(!JSON.parse(oku(o, 'manifest.json')).kabuk.some((x) => x.yol === S));
  assert.ok(oku(o, 'manifest.json').equals(oku(o, 'android', 'manifest.json')));
});
