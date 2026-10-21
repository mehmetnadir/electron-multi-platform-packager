'use strict';

/**
 * KÖK SHIM WINDOWS GÜVENCESİ (2026-10-21). G köprülü `empp-fs-shim.js` G ile bütün Electron setlerine
 * gider; Electron manifesti Windows'la ortaktır, Windows istemcisi (yerinde kip) dosyayı kurulum
 * dizinine yazar. Shim her sayfada ilk betiktir: atarsa kitap açılmaz. Bu dosya üç şeyi kanıtlar:
 *   1. Köprü dışı kod sahadaki shim'le (dee81ae = f71b466) BAYT-AYNI; köprü win32'de hiçbir yan etki
 *      üretmeden çıkar (renderer benzetimi: eski ve yeni shim aynı işlemlerde aynı sonucu verir).
 *   2. Windows yerinde kipte G istemcisi shim'i `<kök>/empp-fs-shim.js`'e yazar (gerçek g-yayin çıktısı,
 *      gerçek HTTP); ana süreç dosyalarına dokunmaz.
 *   3. Atan bir shim yazılsa bile sonraki G güncellemesi onu düzeltir: G ana süreçte, pencereden
 *      bağımsız koşar (main.js bloğu), renderer'ı hiç yüklemez.
 * Renderer GERÇEK kaynakla `vm` içinde koşar (script etiketi gibi); `process` platformu taklittir.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const http = require('node:http');
const crypto = require('node:crypto');
const nodeUrl = require('node:url');
const { execFileSync } = require('node:child_process');

const kg = require('../../runtime/kitap-guncelleyici');
const Y = require('../../runtime/kitap-guncelleyici-ortu.yardimci');
const enjekte = require('../../packaging/guncelleyici-enjekte');

const KOK_REPO = path.resolve(__dirname, '..', '..', '..');
const SHIM_YOLU = path.join(__dirname, 'fs-shim.js');
const YENI = fs.readFileSync(SHIM_YOLU, 'utf8');
/**
 * Sahadaki paketlerin shim'i: dee81ae (05.10 21:57) = f71b466 (bu dalın tabanı; ProBook .impark'ında 33405 B).
 * G istemcili ilk Windows paketleri (26.09 10:21 sonrası) ded619e / 9529d11 shim'ini taşır — Windows'ta
 * shim ve G istemcisi AYNI commit'le (ded619e) geldi; daha eski Windows paketinde G yoktur.
 */
const SAHA_COMMIT = 'dee81ae';
const SAHA_ESKI = ['9529d11', 'ded619e'];
const tmp = (ad) => fs.mkdtempSync(path.join(os.tmpdir(), `shim-win-${ad}-`));
const sessiz = () => {};

function sahaShim(commit = SAHA_COMMIT) {
  try {
    return execFileSync('git', ['show', `${commit}:src/platforms/common/fs-shim.js`], {
      cwd: KOK_REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch (e) {
    return null;
  }
}

/* ------------------------------------------------------------ renderer benzetimi */

/**
 * Shim kaynağını renderer'daki gibi koşturur: `window`/`document` var → `install(window)`.
 * `process` taklittir (platform). Bütün yan etkiler kaydedilir.
 */
function renderer(kaynak, platform, kok, work) {
  const kayit = { require: [], ls: [], zamanlayici: 0, dinleyici: [], konsol: [] };
  const D = {
    hidden: false,
    addEventListener: (t) => { kayit.dinleyici.push(t); },
    querySelectorAll: () => [],
    getElementById: () => null,
    createElement: () => ({ setAttribute() {}, appendChild() {}, addEventListener() {}, style: {} }),
    body: { appendChild() {} },
    head: { appendChild() {} },
  };
  const adres = nodeUrl.pathToFileURL(path.join(kok, 'index.html')).toString();
  const W = {
    location: { pathname: path.join(kok, 'index.html'), href: adres, search: '', replace() {} },
    localStorage: {
      getItem: (k) => { kayit.ls.push('get:' + k); return null; },
      setItem: (k) => { kayit.ls.push('set:' + k); },
      removeItem: (k) => { kayit.ls.push('rm:' + k); },
    },
    setTimeout: () => { kayit.zamanlayici += 1; return 1; },
    setInterval: () => { kayit.zamanlayici += 1; return 1; },
    clearInterval() {},
    close() {},
    fetch: async (u) => ({ ok: true, status: 200, url: String(u), text: async () => 'AG:' + u }),
  };
  W.require = (n) => { kayit.require.push(n); return require(n); };
  W.window = W;
  W.top = W;
  W.document = D;
  const proc = {
    platform,
    versions: { electron: '27.3.11', node: process.versions.node },
    env: { EMPP_WORK_DIR: work, HOME: path.dirname(work) },
    pid: 4242,
    execPath: path.join(path.dirname(path.dirname(kok)), 'kitap.exe'),
  };
  const ctx = vm.createContext({
    window: W, document: D, process: proc, __dirname: kok, Buffer, URL, Response, Date,
    setTimeout: () => { kayit.zamanlayici += 1; return 1; },
    console: { warn: (...a) => kayit.konsol.push(a.join(' ')), info: sessiz, log: sessiz, error: sessiz },
  });
  let hata = null;
  try { vm.runInContext(kaynak, ctx, { filename: 'empp-fs-shim.js' }); } catch (e) { hata = e; }
  return { W, kayit, hata };
}

/** Kurulum kökü: asarsız Windows düzeni `<kurulum>/resources/app`. */
function kurulumKur(o = {}) {
  const kok = path.join(tmp('kurulum'), 'resources', 'app');
  const dosyalar = Object.assign({
    'index.html': '<html><script src="empp-fs-shim.js"></script>MENU</html>',
    'book1/index.html': '<html>kitap</html>',
    'book1/43e23fce2b7009474555a77.js': '/* motor v1 */',
    'main.js': 'app.whenReady() /* ana süreç */',
    'empp-fs-shim.js': o.shim || sahaShim() || '/* saha shim */',
  }, o.ek || {});
  for (const [y, v] of Object.entries(dosyalar)) {
    fs.mkdirSync(path.dirname(path.join(kok, y)), { recursive: true });
    fs.writeFileSync(path.join(kok, y), v);
  }
  return kok;
}

function agac(d) {
  const r = {};
  const gez = (k) => {
    if (!fs.existsSync(k)) return;
    for (const a of fs.readdirSync(k).sort()) {
      const p = path.join(k, a);
      if (fs.statSync(p).isDirectory()) gez(p);
      else r[path.relative(d, p)] = crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').slice(0, 16);
    }
  };
  gez(d);
  return r;
}

/** Yayıncı motorunun tipik fs/fetch işlemleri (anahtar deposu, kullanıcı verisi, paket okuması). */
async function islemler(W, kok) {
  const f = W.require('fs');
  const sonuc = [];
  const dene = async (ad, fn) => {
    try { const v = await fn(); sonuc.push([ad, v === undefined ? 'tamam' : JSON.stringify(v)]); }
    catch (e) { sonuc.push([ad, 'HATA:' + (e && e.code)]); }
  };
  await dene('yaz-anahtar', () => f.writeFileSync('classlibraries/ImWin32.dll', 'ANAHTAR'));
  await dene('oku-anahtar', () => f.readFileSync('classlibraries/ImWin32.dll', 'utf8'));
  await dene('var-anahtar', () => f.existsSync('classlibraries/ImWin32.dll'));
  await dene('var-paket', () => f.existsSync(path.join(kok, 'index.html')));
  await dene('oku-paket', () => f.readFileSync(path.join(kok, 'book1', 'index.html'), 'utf8'));
  await dene('mkdir', () => { f.mkdirSync('temp/data', { recursive: true }); });
  await dene('yaz-veri', () => f.writeFileSync('temp/data/storage.im', 'S1'));
  await dene('ad-degis', () => f.renameSync('temp/data/storage.im', 'temp/data/storage2.im'));
  await dene('liste-veri', () => f.readdirSync('temp/data').sort());
  await dene('liste-kok', () => f.readdirSync(kok).sort());
  await dene('sil', () => f.unlinkSync('temp/data/storage2.im'));
  await dene('oku-yok', () => f.readFileSync('yok.txt'));
  await dene('fetch-anahtar', async () => (await W.fetch('classlibraries/ImWin32.dll')).text());
  return sonuc;
}

/* ===================================================== 1. köprü dışı kod aynı */

test('kaynak: köprü dışında sahadaki shim (dee81ae) ile BAYT-AYNI — yalnız 3 ekleme', (t) => {
  const saha = sahaShim();
  if (saha == null) { t.skip('git geçmişi yok'); return; }
  const s = YENI.split('\n');
  const bas = s.findIndex((x) => x.includes('* G KÖPRÜSÜ — eski ana süreç için yeniden başlatma')) - 1;
  const son = s.findIndex((x) => x.startsWith("  if (typeof module !== 'undefined' && module.exports) module.exports"));
  assert.ok(bas > 0 && son > bas, 'köprü bloğu bulunamadı');
  assert.match(s[bas], /^ {2}\/\* =+$/);
  const ayiklanmis = s.slice(0, bas).concat(s.slice(son))
    .filter((x) => !x.includes('// G köprüsü (2026-10-21)') && !x.includes('win.__emppGKopru = gKopruKur('))
    .join('\n')
    .replace('kapakFetchYolu,\n    gKopruKur, gkKarar, gkYokla, gkDonusAdresi, gkAnaArgv, gkAnaSurec, gkIkili, gkDonus, gkRozet,\n    gkKopruKapali, GK_BETIK, GK_YB_DOSYA };', 'kapakFetchYolu };');
  assert.equal(ayiklanmis, saha, 'köprü dışı kod değişmiş');
});

test('kaynak: köprü dışında platforma bağlı dal YOK; köprünün yalnız-linux çıkışı ilk denetimlerde', () => {
  const s = YENI.split('\n');
  const bas = s.findIndex((x) => x.includes('* G KÖPRÜSÜ — eski ana süreç'));
  const dis = s.slice(0, bas - 1);
  assert.ok(!dis.some((x) => /\.platform\b|win32/.test(x.replace(/\/\/.*$/, '').replace(/^\s*\*.*$/, ''))),
    'köprü dışı kodda platform dalı');
  const kur = YENI.slice(YENI.indexOf('function gKopruKur('));
  const ilk = kur.slice(0, kur.indexOf('var ls ='));
  assert.match(ilk, /proc\.platform !== 'linux'\) \{ dur\.durum = 'kapsam-disi'; return dur; \}/);
});

for (const platform of ['win32', 'darwin', 'linux']) {
  test(`renderer (${platform}): eski ve yeni shim aynı işlemlerde aynı sonuç + aynı WORK/paket ağacı`, async (t) => {
    const saha = sahaShim();
    if (saha == null) { t.skip('git geçmişi yok'); return; }
    const kosu = async (kaynak) => {
      const kok = kurulumKur({ shim: kaynak, ek: { 'empp-set-guncelleyici.js': `module.exports = require(${JSON.stringify(path.resolve(__dirname, '../../runtime/kitap-guncelleyici.js'))});\n` } });
      const work = path.join(tmp('work'), 'work');
      const once = agac(kok);
      const r = renderer(kaynak, platform, kok, work);
      assert.equal(r.hata, null, `shim yüklenirken attı: ${r.hata && r.hata.stack}`);
      assert.ok(r.W.__emppFsShim, 'shim kuruldu');
      const sonuc = await islemler(r.W, kok);
      return { sonuc, work: agac(work), kokDegisti: JSON.stringify(agac(kok)) !== JSON.stringify(once), r };
    };
    const eski = await kosu(saha);
    const yeni = await kosu(YENI);
    assert.deepEqual(yeni.sonuc, eski.sonuc);
    assert.deepEqual(yeni.work, eski.work);
    assert.equal(yeni.kokDegisti, false, 'paket köküne yazılmadı');
    assert.equal(eski.kokDegisti, false);
    assert.equal(eski.r.W.__emppGKopru, undefined);
    if (platform === 'win32' || platform === 'darwin') {
      assert.equal(yeni.r.W.__emppGKopru.durum, 'kapsam-disi');
      // Köprü win32 ve darwin'de (21.10 inceleme: yalnız linux) HİÇBİR yan etki üretmez: require,
      // localStorage, zamanlayıcı, dinleyici aynı.
      assert.deepEqual(yeni.r.kayit, eski.r.kayit);
    } else {
      assert.notEqual(yeni.r.W.__emppGKopru.durum, 'kapsam-disi');
    }
  });
}

for (const commit of SAHA_ESKI) {
  test(`renderer (win32): G istemcili ilk Windows shim'i (${commit}) ile yeni shim aynı fs sonucu + aynı WORK`, async (t) => {
    const saha = sahaShim(commit);
    if (saha == null) { t.skip('git geçmişi yok'); return; }
    const kosu = async (kaynak) => {
      const kok = kurulumKur({ shim: kaynak });
      const work = path.join(tmp('work'), 'work');
      const once = agac(kok);
      const r = renderer(kaynak, 'win32', kok, work);
      assert.equal(r.hata, null);
      assert.ok(r.W.__emppFsShim);
      const sonuc = await islemler(r.W, kok);
      return { sonuc, work: agac(work), kok: JSON.stringify(agac(kok)) === JSON.stringify(once), r };
    };
    const eski = await kosu(saha);
    const yeni = await kosu(YENI);
    assert.deepEqual(yeni.sonuc, eski.sonuc);
    assert.deepEqual(yeni.work, eski.work);
    assert.equal(yeni.kok, true);
    assert.deepEqual(yeni.r.kayit, eski.r.kayit, 'win32 yan etkileri aynı');
  });
}

test('renderer (win32): köprü içeride atsa bile shim kurulumu etkilenmez (install try/catch)', () => {
  const bozuk = YENI.replace("var dur = { durum: 'yok', surum: '', karar: [], donus: null, sebep: '', hata: '', gunluk: [] };",
    "var dur = { durum: 'yok', surum: '', karar: [], donus: null, sebep: '', hata: '', gunluk: [] }; throw new Error('kopru-patladi');");
  assert.notEqual(bozuk, YENI);
  const kok = kurulumKur({ shim: bozuk });
  const r = renderer(bozuk, 'win32', kok, path.join(tmp('work'), 'work'));
  assert.equal(r.hata, null);
  assert.ok(r.W.__emppFsShim, 'shim kuruldu');
  assert.equal(r.W.__emppGKopru, undefined, 'gKopruKur dışına kaçan istisnayı install\'ın try/catch\'i yuttu');
  assert.ok(!r.kayit.konsol.some((k) => k.includes('kurulamadı')), 'install yarıda kalmadı');
  // İçeriden atan (gKopruKur'un kendi try'ı): durum 'hata', shim yine kurulu.
  const ic = YENI.replace("      var win = o.win, proc = o.proc || {}", "      if (1) throw new Error('ic');\n      var win = o.win, proc = o.proc || {}");
  assert.notEqual(ic, YENI);
  const r2 = renderer(ic, 'win32', kurulumKur({ shim: ic }), path.join(tmp('work'), 'work'));
  assert.equal(r2.hata, null);
  assert.ok(r2.W.__emppFsShim);
  assert.equal(r2.W.__emppGKopru.durum, 'hata');
  r.W.require('fs').writeFileSync('classlibraries/ImWin32.dll', 'A');
  assert.equal(r.W.require('fs').readFileSync('classlibraries/ImWin32.dll', 'utf8'), 'A');
});

/* ========================================== 2. Windows yerinde kip: yazılan yol */

const { publicKey: ACIK_K, privateKey: OZEL } = crypto.generateKeyPairSync('ed25519');
const ACIK = ACIK_K.export({ type: 'spki', format: 'der' }).toString('base64');
const imzala = (b) => crypto.sign(null, Buffer.from(b), OZEL).toString('base64');
const SET = { sema: 2, setKimligi: '7202', taban: '', imza: { alg: 'ed25519', acikAnahtar: ACIK } };

async function sunucu(rotalar) {
  const s = http.createServer((istek, yanit) => {
    const r = rotalar[decodeURIComponent(istek.url.split('?')[0])];
    if (r == null) { yanit.statusCode = 404; yanit.end('yok'); return; }
    yanit.end(Buffer.isBuffer(r) ? r : Buffer.from(typeof r === 'string' ? r : JSON.stringify(r)));
  });
  await new Promise((c) => s.listen(0, '127.0.0.1', c));
  return { taban: 'http://127.0.0.1:' + s.address().port, kapat: () => new Promise((c) => s.close(c)) };
}

/** Windows ana sürecinin yaptığı: yerinde kip (örtü yok) — dosyalar paket köküne yazılır. */
async function yerindeUygula(kok, surum, kabuk) {
  const s = await Y.sunucuKurVeYayinla(sunucu, (taban) => Y.yayinRotalari({
    tabanUrl: taban, imzala, setKimligi: SET.setKimligi, surum, kabuk,
  }));
  try {
    const set = Object.assign({}, SET, { taban: s.taban });
    assert.equal(kg.kipBelirle({ kok, platform: 'win32', env: {} }).tur, 'yerinde');
    return await kg.guncellemeyiCalistir({ taban: s.taban, set, kok, zamanAsimi: 5000, gunluk: sessiz });
  } finally {
    await s.kapat();
  }
}

test('Windows yerinde: G kök shim\'i <kök>/empp-fs-shim.js yoluna yazar; main.js ve G modülü değişmez', async () => {
  const gModul = '/* paketteki G modülü */';
  const kok = kurulumKur({ ek: { 'empp-set-guncelleyici.js': gModul } });
  const once = agac(kok);
  const r = await yerindeUygula(kok, '2.0.40', { 'empp-fs-shim.js': YENI });
  assert.equal(r.durum, 'guncellendi', JSON.stringify(r));
  assert.notEqual(r.mod, 'ortu');
  assert.equal(fs.readFileSync(path.join(kok, 'empp-fs-shim.js'), 'utf8'), YENI);
  const sonra = agac(kok);
  for (const y of ['main.js', 'empp-set-guncelleyici.js', 'index.html', 'book1/index.html', 'book1/43e23fce2b7009474555a77.js']) {
    assert.equal(sonra[y], once[y], `${y} değişmedi`);
  }
  // Yazılan shim win32 renderer'da kurulur, köprü kapalı.
  const rr = renderer(fs.readFileSync(path.join(kok, 'empp-fs-shim.js'), 'utf8'), 'win32', kok, path.join(tmp('work'), 'work'));
  assert.equal(rr.hata, null);
  assert.ok(rr.W.__emppFsShim);
  assert.equal(rr.W.__emppGKopru.durum, 'kapsam-disi');
});

/* ============================== 3. atan shim sonraki G güncellemesiyle düzelir */

test('atan shim (N) → sayfa kırılır; N+1 G güncellemesi ana süreçte onu düzeltir', async () => {
  const ATAN = "throw new Error('shim-patladi');\n";
  const kok = kurulumKur();
  const n = await yerindeUygula(kok, '2.0.41', { 'empp-fs-shim.js': ATAN });
  assert.equal(n.durum, 'guncellendi');
  const kirik = renderer(fs.readFileSync(path.join(kok, 'empp-fs-shim.js'), 'utf8'), 'win32', kok, path.join(tmp('work'), 'work'));
  assert.ok(kirik.hata, 'atan shim sayfayı kırar');
  assert.equal(kirik.W.__emppFsShim, undefined);
  // Ana süreç: G aynı modülle, renderer'ı hiç yüklemeden koşar.
  const n1 = await yerindeUygula(kok, '2.0.42', { 'empp-fs-shim.js': YENI });
  assert.equal(n1.durum, 'guncellendi', JSON.stringify(n1));
  assert.equal(fs.readFileSync(path.join(kok, 'empp-fs-shim.js'), 'utf8'), YENI);
  const duz = renderer(fs.readFileSync(path.join(kok, 'empp-fs-shim.js'), 'utf8'), 'win32', kok, path.join(tmp('work'), 'work'));
  assert.equal(duz.hata, null);
  assert.ok(duz.W.__emppFsShim, 'düzeltilmiş shim kuruldu');
});

test('ana süreç G bloğu renderer\'dan bağımsız: whenReady + setTimeout, shim\'i yüklemez', () => {
  const blok = enjekte.blokUret(5000);
  assert.match(blok, /__emppApp\.whenReady\(\)\.then\(function \(\) \{\s*setTimeout\(function \(\) \{[\s\S]*guncellemeyiBaslat\(/);
  assert.ok(!/fs-shim|webContents|BrowserWindow|did-finish-load/.test(blok), 'blok pencere/shim olayına bağlı değil');
  const g = fs.readFileSync(path.resolve(__dirname, '../../runtime/kitap-guncelleyici.js'), 'utf8');
  assert.ok(!/require\([^)]*fs-shim/.test(g), 'G modülü shim\'i require etmez');
});
